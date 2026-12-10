import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { deleteImage, uploadImage } from "../lib/media";
import { mdToHtml } from "../components/MarkdownEditor.jsx";
import { useToast } from "../components/Toast.jsx";
import { fromLocalInput, toLocalInput } from "../components/smart/ContentExtras.jsx";

// =============================================================================
// Koordinat Blog — yazı yönetimi (sade)
// =============================================================================
// Mobil uygulamada: anasayfadaki "Koordinat Blog" şeridi + blog modülü.
// Veri: public.blog_posts (supabase/blog.sql). Okunma analizi: Analiz → Blog.
//
// AKIŞ — tek ekran, tek düğme:
//   kapak + başlık + kanca → metin → [Yayınla]
//   "Yayınla" yazıyı kaydeder VE yayına alır (ayrı bir "yayında" anahtarı
//   yok). Yayındaki yazıda düğme "Güncelle" olur. Yayından kaldırmak
//   isteğe bağlı, Ayarlar'da.
// GÖRSELLER: yalnız DİKEY (yüksekliği genişliğinden büyük — 4:5, 9:16…).
//   Metne yapıştır (⌘V), sürükle-bırak ya da 🖼 — ölçü markdown'a otomatik
//   yazılır (uygulama yer tutucuyu doğru oranda açar).
// R2 TEMİZLİĞİ: kapak değiştirilince/kaldırılınca eski görsel O ANDA bırakılır;
//   metinden silinen görseller kayıtta, kaydedilmeden kapatılan editörün bu
//   oturumda yüklediği görseller kapanışta, silinen yazının tüm görselleri
//   silmede bırakılır. Sunucu (media-upload "release") görsel veritabanında
//   hâlâ kullanılıyorsa SİLMEZ — kayıtlı bir yazının görseli kaydedilene kadar
//   güvende, kayıttan sonra yeniden denenir.
// Kısa ad (URL) başlıktan otomatik; çakışırsa sonuna sayı eklenir.
// Okuma süresi kelime sayısından otomatik (~200 kelime/dk).
// =============================================================================

const MEDIA_FOLDER = "home"; // media-upload CONTENT_FOLDERS içinde

const EMPTY = {
  id: null,
  slug: "",
  title: "",
  excerpt: "",
  cover_image: "",
  cover_w: null,
  cover_h: null,
  body: "",
  category: "Genel",
  tags: [],
  question: "",
  featured: true,
  is_published: false,
  published_at: null,
  sort_order: 0,
  author_name: "Koordinat Coffee",
};

const bgImage = (url) => ({ backgroundImage: `url(${JSON.stringify(url)})` });

function slugify(s) {
  const map = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", Ö: "o", Ş: "s", Ü: "u" };
  return String(s || "")
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => map[c] || c)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

// Başka yazıda kullanılıyorsa -2, -3… ekle.
function uniqueSlug(base, posts, selfId) {
  const taken = new Set(posts.filter((p) => p.id !== selfId).map((p) => p.slug));
  const root = base || "yazi";
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

const plainText = (md) =>
  String(md || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`-]/g, " ");

const readingMinutes = (post) =>
  Math.max(
    1,
    Math.ceil(plainText(`${post.title} ${post.excerpt} ${post.body}`).split(/\s+/).filter(Boolean).length / 200)
  );

const imagesInBody = (md) =>
  [...String(md || "").matchAll(/!\[[^\]]*\]\((https:\/\/[^)\s]+)/g)].map((m) => m[1]);

const sentenceCount = (p) => (p.match(/[^.!?…]+[.!?…]+(\s|$)/g) || []).length || (p.trim() ? 1 : 0);

// Yazım önerileri (kaydı ENGELLEMEZ).
function tips(post) {
  const out = [];
  if (!post.excerpt.trim()) out.push("Kanca boş — ilk 1-2 cümle okuru içeri çeker.");
  const long = String(post.body)
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b && !/^(#|>|!\[|[-*•]\s|\d+[.)]\s|---)/.test(b))
    .filter((p) => sentenceCount(p) > 3);
  if (long.length) out.push(`${long.length} paragraf 3 cümleden uzun — böl.`);
  if (post.body.trim().length > 400 && !/^##\s/m.test(post.body)) out.push("Ara başlık (H) ekle.");
  return out;
}

function measure(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ w: img.naturalWidth, h: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve({ w: 0, h: 0 });
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

// R2 en fazla 1080 genişlik saklar → kaydedilen ölçü de o ölçeğe indirilir.
const scaled = ({ w, h }) => (w > 1080 ? { w: 1080, h: Math.round((h * 1080) / w) } : { w, h });

// embedded: Anasayfa İçeriği sayfasının "Koordinat Blog" sekmesi içinde
// çizilir (sidebar'daki ayrı sayfa kaldırıldı) — sayfa başlığı yerine sekme
// içi kısa bir araç çubuğu gösterilir; editör ve onaylar aynen çalışır.
export default function BlogPanel({ embedded = false }) {
  const toast = useToast();
  // ⚠️ useToast() her render'da YENİ nesne döndürüyor; load'u ona bağlamak
  // her bildirimden sonra listeyi yeniden yükletirdi. Ref'ten okunur.
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [posts, setPosts] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [original, setOriginal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [coverUploading, setCoverUploading] = useState(false);
  // İçerik Takvimi modülü (Akıllı Modüller): açıkken ileri tarihli yayın ve
  // otomatik yayından kaldırma alanları görünür.
  const [calendarOn, setCalendarOn] = useState(false);
  useEffect(() => {
    supabase
      .from("app_settings")
      .select("value")
      .eq("section", "mod_content_calendar")
      .maybeSingle()
      .then(({ data }) => setCalendarOn(data?.value?.enabled === true));
  }, []);
  const [query, setQuery] = useState("");
  // Bu editör oturumunda yüklenen görseller — kaydedilmeden kapatılırsa bırakılır.
  const sessionUploads = useRef(new Set());
  const release = (url) => url && deleteImage(url).catch(() => {});

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, { data: rx }] = await Promise.all([
      supabase
        .from("blog_posts")
        .select("*")
        .order("sort_order")
        .order("published_at", { ascending: false, nullsFirst: true }),
      // Yorum sayıları (liste satırında). Yönetici RLS'i tüm yorumları okur.
      supabase.from("blog_comments").select("post_id"),
    ]);
    if (error) toastRef.current.error(`Yazılar yüklenemedi: ${error.message}`);
    setPosts(data || []);
    const s = {};
    for (const r of rx || []) s[r.post_id] = (s[r.post_id] || 0) + 1;
    setStats(s);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(
    () => !!editing && JSON.stringify(editing) !== JSON.stringify(original),
    [editing, original]
  );

  useEffect(() => {
    if (!dirty) return;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const openEditor = (p) => {
    const draft = p ? { ...EMPTY, ...p, tags: p.tags || [] } : { ...EMPTY };
    sessionUploads.current = new Set();
    setEditing(draft);
    setOriginal(draft);
  };
  const close = () => {
    if (dirty && !window.confirm("Kaydedilmemiş değişiklikler kaybolacak. Kapatılsın mı?")) return;
    // Kaydedilmemiş yüklemeler: kayıtlı hâlde geçmeyen her şey bırakılır.
    const kept = new Set([original?.cover_image, ...imagesInBody(original?.body)].filter(Boolean));
    sessionUploads.current.forEach((u) => !kept.has(u) && release(u));
    sessionUploads.current = new Set();
    setEditing(null);
    setOriginal(null);
  };
  const patch = useCallback((k, v) => setEditing((e) => ({ ...e, [k]: v })), []);
  const removeCover = () =>
    setEditing((e) => {
      release(e.cover_image);
      return { ...e, cover_image: "", cover_w: null, cover_h: null };
    });

  // Görsel kuralı: yalnız görsel dosyası, ≤10 MB, DİKEY.
  const checkFile = async (file) => {
    if (!file?.type?.startsWith("image/")) {
      toast.error("Yalnız görsel dosyası eklenebilir.");
      return null;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Görsel en fazla 10 MB olabilir.");
      return null;
    }
    const dim = await measure(file);
    if (!(dim.h > dim.w)) {
      toast.error(`Yalnız dikey görsel eklenebilir (yüksekliği genişliğinden büyük). Seçilen: ${dim.w}×${dim.h}.`);
      return null;
    }
    return scaled(dim);
  };

  const uploadCover = async (file) => {
    const dim = await checkFile(file);
    if (!dim) return;
    setCoverUploading(true);
    try {
      const url = await uploadImage(file, MEDIA_FOLDER);
      sessionUploads.current.add(url);
      setEditing((e) => {
        // Eski kapak O ANDA bırakılır (kayıtlı yazıda hâlâ kullanılıyorsa
        // sunucu atlar; kayıttan sonra yeniden denenir).
        if (e.cover_image && e.cover_image !== url) release(e.cover_image);
        return { ...e, cover_image: url, cover_w: dim.w, cover_h: dim.h };
      });
    } catch (e) {
      toast.error(`Yükleme başarısız: ${e.message || e}`);
    } finally {
      setCoverUploading(false);
    }
  };

  // Gövde görseli: imlece "yükleniyor" yer tutucusu, bitince gerçek markdown.
  const uploadBodyImages = async (files, insertAt) => {
    for (const file of [...files]) {
      const dim = await checkFile(file);
      if (!dim) continue;
      const token = `⏳yükleniyor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      insertAt(`\n\n${token}\n\n`);
      setUploading((n) => n + 1);
      try {
        const url = await uploadImage(file, MEDIA_FOLDER);
        sessionUploads.current.add(url);
        setEditing((e) => ({ ...e, body: e.body.replace(token, `![](${url} "${dim.w}x${dim.h}")`) }));
      } catch (e) {
        setEditing((ed) => ({ ...ed, body: ed.body.replace(`\n\n${token}\n\n`, "\n\n") }));
        toast.error(`Görsel yüklenemedi: ${e.message || e}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  // Kaydet + yayınla. publish=false yalnız "Yayından kaldır" için.
  const save = async (publish = true) => {
    if (uploading) return toast.error("Görsel yüklemesi bitmeden kaydedilemez.");
    if (!editing.title.trim()) return toast.error("Başlık yaz.");
    if (!editing.cover_image) return toast.error("Kapak görseli ekle.");
    if (
      calendarOn && editing.unpublish_at && editing.published_at &&
      new Date(editing.unpublish_at) <= new Date(editing.published_at)
    ) {
      return toast.error("Yayından kaldırma zamanı, yayın zamanından sonra olmalı.");
    }
    setSaving(true);
    const { data: auth } = await supabase.auth.getUser();
    const row = {
      slug: uniqueSlug(editing.slug || slugify(editing.title), posts, editing.id),
      title: editing.title.trim(),
      excerpt: editing.excerpt.trim(),
      cover_image: editing.cover_image,
      cover_w: editing.cover_w || null,
      cover_h: editing.cover_h || null,
      body: editing.body,
      category: editing.category.trim() || "Genel",
      tags: editing.tags,
      question: editing.question.trim(),
      reading_minutes: Math.min(120, readingMinutes(editing)),
      featured: editing.featured,
      is_published: publish,
      published_at: editing.published_at || null,
      // unpublish_at kolonu akilli_moduller.sql ile gelir; modül kapalıyken
      // gönderilmez (eski şemada kolon olmayabilir).
      ...(calendarOn ? { unpublish_at: editing.unpublish_at || null } : {}),
      sort_order: Number(editing.sort_order) || 0,
      author_name: editing.author_name.trim() || "Koordinat Coffee",
    };
    const q = editing.id
      ? supabase.from("blog_posts").update(row).eq("id", editing.id).select().single()
      : supabase.from("blog_posts").insert({ ...row, created_by: auth?.user?.id }).select().single();
    const { data, error } = await q;
    setSaving(false);
    if (error) return toast.error(`Kaydedilemedi: ${error.message}`);

    // Artık kullanılmayan görselleri bırak: eski kayıttakiler + bu oturumda
    // yüklenip sonra metinden silinenler.
    const after = new Set([data.cover_image, ...imagesInBody(data.body)].filter(Boolean));
    [original?.cover_image, ...imagesInBody(original?.body), ...sessionUploads.current]
      .filter(Boolean)
      .forEach((u) => !after.has(u) && release(u));
    sessionUploads.current = new Set();
    const saved = { ...EMPTY, ...data, tags: data.tags || [] };
    setEditing(saved);
    setOriginal(saved);
    const future = publish && data.published_at && new Date(data.published_at) > new Date();
    toast.success(
      !publish
        ? "Yayından kaldırıldı"
        : future
          ? "Zamanlandı ✓ — " + new Date(data.published_at).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })
          : original?.is_published
            ? "Güncellendi ✓"
            : "Yayında ✓",
    );
    load();
  };

  // ONAY DİALOGU — yazı ve yorum silme için ortak.
  // confirm: { title, message, label, run: async () => void } | null
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const runConfirm = async () => {
    if (!confirm) return;
    setDeleting(true);
    try {
      await confirm.run();
    } finally {
      setDeleting(false);
      setConfirm(null);
    }
  };

  // --- Yorumlar (editörde açık yazının) ---
  const [comments, setComments] = useState(null); // null = yükleniyor
  const loadComments = useCallback(async (postId) => {
    setComments(null);
    const { data, error } = await supabase
      .from("blog_comments")
      .select("id, body, created_at, edited_at, parent_id, user_id, profiles(first_name, last_name, email)")
      .eq("post_id", postId)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) {
      toastRef.current.error(`Yorumlar yüklenemedi: ${error.message}`);
      setComments([]);
      return;
    }
    setComments(data || []);
  }, []);
  useEffect(() => {
    if (editing?.id) loadComments(editing.id);
    else setComments([]);
    // Yalnız açılan yazı değişince (her tuşta değil).
  }, [editing?.id, loadComments]);

  const askDeleteComment = (c) => {
    // Ana yorum silinince yanıtları da silinir (DB: on delete cascade).
    const replyIds = c.parent_id ? [] : (comments || []).filter((x) => x.parent_id === c.id).map((x) => x.id);
    const snippet = `“${c.body.slice(0, 120)}${c.body.length > 120 ? "…" : ""}”`;
    setConfirm({
      title: c.parent_id ? "Yanıt silinsin mi?" : "Yorum silinsin mi?",
      message: replyIds.length
        ? `${snippet} ve altındaki ${replyIds.length} yanıt kalıcı olarak silinecek.`
        : `${snippet} kalıcı olarak silinecek.`,
      label: c.parent_id ? "Yanıtı sil" : "Yorumu sil",
      run: async () => {
        const { error } = await supabase.from("blog_comments").delete().eq("id", c.id);
        if (error) return toast.error(`Silinemedi: ${error.message}`);
        const gone = new Set([c.id, ...replyIds]);
        setComments((list) => (list || []).filter((x) => !gone.has(x.id)));
        setStats((st) => ({ ...st, [c.post_id]: Math.max(0, (st[c.post_id] || gone.size) - gone.size) }));
        toast.success(c.parent_id ? "Yanıt silindi" : "Yorum silindi");
      },
    });
  };

  const askDeletePost = (post) =>
    setConfirm({
      title: "Yazı silinsin mi?",
      message: `“${post.title || "Başlıksız yazı"}” kalıcı olarak silinecek. Yorumları ve görselleri de silinir; bu işlem geri alınamaz.`,
      label: "Yazıyı sil",
      run: () => deletePost(post),
    });

  const deletePost = async (post) => {
    const { error } = await supabase.from("blog_posts").delete().eq("id", post.id);
    if (error) return toast.error(`Silinemedi: ${error.message}`);
    // Satır gitti → görseller artık hiçbir yerde kullanılmıyor; R2'den bırak.
    // Silinen yazı editörde açıksa bu oturumda yüklenenler de dahil.
    const urls = [post.cover_image, ...imagesInBody(post.body)];
    if (editing?.id === post.id) {
      urls.push(editing.cover_image, ...imagesInBody(editing.body), ...sessionUploads.current);
      sessionUploads.current = new Set();
      setEditing(null);
      setOriginal(null);
    }
    [...new Set(urls.filter(Boolean))].forEach(release);
    toast.success("Yazı silindi");
    load();
  };

  const q = query.trim().toLocaleLowerCase("tr-TR");
  const visible = posts.filter(
    (p) => !q || `${p.title} ${p.category}`.toLocaleLowerCase("tr-TR").includes(q)
  );
  const categories = [...new Set(posts.map((p) => p.category).filter(Boolean))];

  return (
    <div className={embedded ? "ct-section bl-embedded" : "wrap ct-page"}>
      {embedded ? (
        <div className="ct-bar">
          <div className="ct-bar-info">
            <span className="ct-intro" style={{ margin: 0 }}>
              Uygulamadaki blog yazıları. Okunma ve süreler: Analiz → Blog.
            </span>
          </div>
          <div className="ct-bar-actions">
            <button className="btn-primary" onClick={() => openEditor(null)}>
              + Yeni yazı
            </button>
          </div>
        </div>
      ) : (
        <div className="page-head">
          <div>
            <h1>Koordinat Blog</h1>
            <p className="page-sub">Okunma ve süreler: Analiz → Blog.</p>
          </div>
          <button className="btn-primary" onClick={() => openEditor(null)}>
            + Yeni yazı
          </button>
        </div>
      )}

      {posts.length > 6 && (
        <input
          className="ct-search bl-search"
          type="search"
          placeholder="Yazı ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      {loading ? (
        <div className="skeleton-block" style={{ height: 160 }} />
      ) : posts.length === 0 ? (
        <div className="ct-empty">
          <b>Henüz yazı yok</b>
          <button className="btn-primary" onClick={() => openEditor(null)}>
            + İlk yazıyı yaz
          </button>
        </div>
      ) : (
        <div className="bl-list">
          {visible.map((p) => (
            <div
              key={p.id}
              className="bl-row"
              role="button"
              tabIndex={0}
              onClick={() => openEditor(p)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openEditor(p))}
            >
              <span className="bl-row-thumb" style={p.cover_image ? bgImage(p.cover_image) : undefined} />
              <span className="bl-row-main">
                <b>{p.title || "(başlıksız)"}</b>
                <span>
                  {p.category} · {p.reading_minutes} dk · {stats[p.id] || 0} yorum
                </span>
              </span>
              {(() => {
                const now = Date.now();
                const sched = p.is_published && p.published_at && Date.parse(p.published_at) > now;
                const ended = p.unpublish_at && Date.parse(p.unpublish_at) <= now && !p.is_published;
                return (
                  <span className={"bl-pill " + (p.is_published && !sched ? "on" : "off")}>
                    {sched ? "Zamanlandı" : p.is_published ? "Yayında" : ended ? "Süresi doldu" : "Taslak"}
                  </span>
                );
              })()}
              <button
                type="button"
                className="bl-trash"
                title="Yazıyı sil"
                aria-label={`${p.title} yazısını sil`}
                onClick={(e) => {
                  e.stopPropagation();
                  askDeletePost(p);
                }}
              >
                <TrashIcon />
              </button>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Editor
          post={editing}
          categories={categories}
          dirty={dirty}
          saving={saving}
          uploading={uploading}
          coverUploading={coverUploading}
          onPatch={patch}
          setEditing={setEditing}
          onCover={uploadCover}
          onRemoveCover={removeCover}
          onBodyImages={uploadBodyImages}
          onPublish={() => save(true)}
          onUnpublish={() => save(false)}
          onDelete={() => askDeletePost(editing)}
          comments={comments}
          onDeleteComment={askDeleteComment}
          onClose={close}
          calendarOn={calendarOn}
        />
      )}

      {confirm && (
        <div className="modal-overlay bl-confirm" onClick={() => !deleting && setConfirm(null)}>
          <div className="modal" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>{confirm.title}</h3>
            </div>
            <p className="modal-sub">{confirm.message}</p>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setConfirm(null)} disabled={deleting}>
                Vazgeç
              </button>
              <button className="btn-primary bl-btn-danger" onClick={runConfirm} disabled={deleting}>
                {deleting ? "Siliniyor…" : confirm.label}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Panelde tek yorum/yanıt satırı — tam ad (yönetici görür), tarih, metin, sil.
function CommentItem({ c, reply, onDelete }) {
  const pr = c.profiles || {};
  const name = `${pr.first_name || ""} ${pr.last_name || ""}`.trim() || pr.email || "İsimsiz";
  return (
    <>
      <div className="bl-comment-meta">
        {reply && <span className="bl-reply-tag">↳ yanıt</span>}
        <b>{name}</b>
        <span>
          {new Date(c.created_at).toLocaleString("tr-TR", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
          {c.edited_at ? " · düzenlendi" : ""}
        </span>
        <button
          type="button"
          className="bl-trash"
          title={reply ? "Yanıtı sil" : "Yorumu sil"}
          aria-label={reply ? "Yanıtı sil" : "Yorumu sil"}
          onClick={onDelete}
        >
          <TrashIcon />
        </button>
      </div>
      <p>{c.body}</p>
    </>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

// Yazdıkça uzayan textarea. inputRef: imleç konumu için dış erişim.
function AutoText({ value, onChange, className, minRows = 1, inputRef, ...rest }) {
  const ref = useRef(null);
  const setRef = (el) => {
    ref.current = el;
    if (inputRef) inputRef.current = el;
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={setRef}
      rows={minRows}
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...rest}
    />
  );
}

// Kategori: mevcutlar açılır listede; "＋ Yeni kategori" seçilince yazı alanı.
function CategoryPicker({ value, categories, onChange }) {
  const list = [...new Set([...categories, value].filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "tr")
  );
  const [adding, setAdding] = useState(list.length === 0);
  const [draft, setDraft] = useState("");
  const commit = () => {
    const v = draft.trim();
    if (v) onChange(v);
    setDraft("");
    if (v || list.length) setAdding(false);
  };
  if (adding) {
    return (
      <div className="bl-cat">
        <input
          autoFocus
          value={draft}
          maxLength={40}
          placeholder="Yeni kategori adı"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape" && list.length) setAdding(false);
          }}
          onBlur={commit}
        />
        {list.length > 0 && (
          <button type="button" className="bl-link" onMouseDown={(e) => e.preventDefault()} onClick={() => setAdding(false)}>
            Listeden seç
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="bl-cat">
      <select
        value={value}
        onChange={(e) => (e.target.value === "__new" ? setAdding(true) : onChange(e.target.value))}
      >
        {list.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
        <option value="__new">＋ Yeni kategori…</option>
      </select>
    </div>
  );
}

function Editor({
  post,
  categories,
  dirty,
  saving,
  uploading,
  coverUploading,
  onPatch,
  setEditing,
  onCover,
  onRemoveCover,
  onBodyImages,
  onPublish,
  onUnpublish,
  onDelete,
  onClose,
  comments,
  onDeleteComment,
  calendarOn = false,
}) {
  const [preview, setPreview] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const bodyRef = useRef(null);
  const coverInput = useRef(null);
  const bodyImgInput = useRef(null);

  const minutes = readingMinutes(post);
  const hints = useMemo(() => tips(post), [post]);
  const html = useMemo(() => (preview ? mdToHtml(post.body) : ""), [preview, post.body]);

  // ⌘/Ctrl+S → Yayınla/Güncelle, Esc → kapat. Güncel fonksiyonlar ref'ten.
  const keys = useRef({ onPublish, onClose });
  keys.current = { onPublish, onClose };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") keys.current.onClose();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        keys.current.onPublish();
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  const insert = (before, after = "", placeholder = "") => {
    const ta = bodyRef.current;
    const body = post.body || "";
    const start = ta ? ta.selectionStart : body.length;
    const end = ta ? ta.selectionEnd : body.length;
    const sel = body.slice(start, end) || placeholder;
    setEditing((e) => ({ ...e, body: body.slice(0, start) + before + sel + after + body.slice(end) }));
    requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start + before.length, start + before.length + sel.length);
    });
  };
  const block = (prefix, placeholder) => insert(`\n\n${prefix}`, "\n\n", placeholder);
  const insertAtCursor = (text) => {
    const ta = bodyRef.current;
    setEditing((e) => {
      const at = ta && document.activeElement === ta ? ta.selectionStart : e.body.length;
      return { ...e, body: e.body.slice(0, at) + text + e.body.slice(at) };
    });
  };

  const addTag = () => {
    const t = tagInput.trim();
    if (t && !post.tags.includes(t)) onPatch("tags", [...post.tags, t]);
    setTagInput("");
  };

  const published = post.id && post.is_published;
  const futurePublish = calendarOn && post.published_at && Date.parse(post.published_at) > Date.now();
  const label = saving
    ? "Kaydediliyor…"
    : uploading
      ? "Görsel yükleniyor…"
      : futurePublish
        ? "Zamanla"
        : published
          ? "Güncelle"
          : "Yayınla";

  return (
    <div className="bl-ed-root" role="dialog" aria-modal="true" aria-label="Yazı düzenle">
      <header className="bl-ed-head">
        <button className="ct-x" onClick={onClose} aria-label="Kapat">
          ✕
        </button>
        <div className="bl-ed-title">
          <b>{post.id ? "Yazıyı düzenle" : "Yeni yazı"}</b>
          <span>
            {published ? (dirty ? "Yayında · kaydedilmemiş değişiklik" : "Yayında") : post.id ? "Taslak" : "Henüz yayında değil"}
            {" · "}
            {minutes} dk okuma
          </span>
        </div>
        {post.id && (
          <button className="bl-ghost bl-ghost-danger" onClick={onDelete} title="Yazıyı sil">
            <TrashIcon /> Sil
          </button>
        )}
        <button className={"bl-ghost" + (preview ? " on" : "")} onClick={() => setPreview((p) => !p)}>
          {preview ? "✎ Düzenle" : "👁 Önizle"}
        </button>
        <button
          className="btn-primary"
          onClick={onPublish}
          disabled={saving || uploading > 0 || (published && !dirty)}
        >
          {label}
        </button>
      </header>

      <div className="bl-ed-scroll">
        {preview ? (
          <div className="bl-preview">
            {post.cover_image && <img className="bl-preview-cover" src={post.cover_image} alt="" />}
            <div className="bl-preview-meta">
              {post.category} · {minutes} dk okuma
            </div>
            <h1>{post.title || "Başlık"}</h1>
            {post.excerpt && <p className="bl-preview-hook">{post.excerpt}</p>}
            <div className="bl-preview-md" dangerouslySetInnerHTML={{ __html: html }} />
            <div className="bl-preview-q">
              <b>{post.question || "Sen ne düşünüyorsun?"}</b>
              <div className="bl-preview-input">Yorumunu yaz…</div>
            </div>
          </div>
        ) : (
          <div className="bl-ed">
            {/* 1) KAPAK + BAŞLIK + KANCA + KATEGORİ */}
            <section className="bl-sec bl-top">
              <div className="bl-cover-col">
                <div
                  className={"bl-cover" + (post.cover_image ? " has" : "")}
                  style={post.cover_image ? bgImage(post.cover_image) : undefined}
                  role="button"
                  tabIndex={0}
                  title="Dikey kapak — tıkla ya da sürükle"
                  onClick={() => !coverUploading && coverInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) onCover(f);
                  }}
                >
                  {coverUploading ? (
                    "⏳"
                  ) : post.cover_image ? null : (
                    <span>
                      ＋ Kapak
                      <small>dikey görsel</small>
                    </span>
                  )}
                </div>
                {post.cover_image && !coverUploading && (
                  <div className="bl-cover-actions">
                    <button type="button" onClick={() => coverInput.current?.click()}>
                      Değiştir
                    </button>
                    <button type="button" onClick={onRemoveCover}>
                      Kaldır
                    </button>
                  </div>
                )}
                <input
                  ref={coverInput}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) onCover(f);
                  }}
                />
              </div>

              <div className="bl-top-fields">
                <label className="bl-f">
                  <span>Başlık</span>
                  <AutoText
                    className="bl-title"
                    value={post.title}
                    maxLength={140}
                    placeholder="Merak uyandıran kısa bir başlık"
                    onChange={(v) => onPatch("title", v.replace(/\n/g, " "))}
                  />
                </label>
                <label className="bl-f">
                  <span>Kısa giriş</span>
                  <AutoText
                    className="bl-hook"
                    value={post.excerpt}
                    maxLength={280}
                    placeholder="Okuru içeri çeken ilk 1-2 cümle (kartta da görünür)"
                    onChange={(v) => onPatch("excerpt", v)}
                  />
                </label>
                <div className="bl-f">
                  <span>Kategori</span>
                  <CategoryPicker
                    value={post.category}
                    categories={categories}
                    onChange={(v) => onPatch("category", v)}
                  />
                </div>
              </div>
            </section>

            {/* 2) YAZI */}
            <section className="bl-sec">
              <div className="bl-tools" role="toolbar" aria-label="Biçimlendirme">
                <span className="bl-tools-label">Yazı</span>
                <button type="button" title="Ara başlık" onClick={() => block("## ", "Ara başlık")}>
                  H
                </button>
                <button type="button" title="Kalın" onClick={() => insert("**", "**", "önemli")}>
                  <b>B</b>
                </button>
                <button type="button" title="Liste" onClick={() => block("- ", "madde")}>
                  •
                </button>
                <button type="button" title="Vurgu kutusu" onClick={() => block("> ", "Öne çıkan fikir")}>
                  ❝
                </button>
                <button type="button" title="Dikey görsel ekle" onClick={() => bodyImgInput.current?.click()}>
                  🖼
                </button>
                <input
                  ref={bodyImgInput}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    const files = [...(e.target.files || [])];
                    e.target.value = "";
                    if (files.length) onBodyImages(files, insertAtCursor);
                  }}
                />
                {hints.length > 0 && (
                  <span className="bl-hint" title={hints.join("\n")}>
                    💡 {hints[0]}
                    {hints.length > 1 ? ` (+${hints.length - 1})` : ""}
                  </span>
                )}
              </div>

              <AutoText
                className={"bl-body" + (dragOver ? " over" : "")}
                minRows={12}
                value={post.body}
                spellCheck
                placeholder={
                  "Yazmaya başla…\n\nKısa paragraflar (2-3 cümle). Görsel için yapıştır (⌘V) ya da buraya sürükle."
                }
                onChange={(v) => setEditing((e) => ({ ...e, body: v }))}
                onPaste={(e) => {
                  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
                  if (files.length) {
                    e.preventDefault();
                    onBodyImages(files, insertAtCursor);
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const files = [...(e.dataTransfer?.files || [])];
                  if (files.length) onBodyImages(files, insertAtCursor);
                }}
                inputRef={bodyRef}
              />
            </section>

            {/* 3) DİĞER — katlanır */}
            <details className="bl-more">
              <summary>Diğer ayarlar</summary>
              <div className="bl-more-grid">
                <label className="bl-f">
                  <span>Yazının sonundaki soru</span>
                  <input
                    className="bl-input"
                    value={post.question}
                    placeholder="Sen ne düşünüyorsun?"
                    onChange={(e) => onPatch("question", e.target.value)}
                  />
                </label>
                <div className="bl-f">
                  <span>Etiketler (ilgili yazılar bunlarla bulunur)</span>
                  <div className="bl-tags">
                    {post.tags.map((t) => (
                      <span key={t} className="chip on">
                        {t}
                        <button
                          type="button"
                          aria-label={`${t} etiketini kaldır`}
                          onClick={() => onPatch("tags", post.tags.filter((x) => x !== t))}
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                    <input
                      value={tagInput}
                      placeholder="Etiket + Enter"
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          addTag();
                        }
                      }}
                      onBlur={addTag}
                    />
                  </div>
                </div>
                <label className="bl-toggle">
                  <input
                    type="checkbox"
                    checked={post.featured}
                    onChange={(e) => onPatch("featured", e.target.checked)}
                  />
                  <span>Anasayfadaki blog şeridinde göster</span>
                </label>
                {calendarOn && (
                  <div className="sm-extra" style={{ marginTop: 12 }}>
                    <div className="sm-extra-head">
                      <b>🗓️ Zamanlama</b>
                      <span className="field-hint">
                        İleri bir yayın zamanı seçip “Zamanla”ya basarsan yazı o ana kadar uygulamada görünmez.
                        Kaldırma zamanı gelince otomatik yayından kalkar.
                      </span>
                    </div>
                    <div className="sm-grid-2">
                      <div className="field">
                        <label>Yayın zamanı</label>
                        <input
                          type="datetime-local"
                          value={toLocalInput(post.published_at)}
                          onChange={(e) => onPatch("published_at", fromLocalInput(e.target.value) || null)}
                        />
                      </div>
                      <div className="field">
                        <label>Yayından kaldırma</label>
                        <input
                          type="datetime-local"
                          value={toLocalInput(post.unpublish_at)}
                          onChange={(e) => onPatch("unpublish_at", fromLocalInput(e.target.value) || null)}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {post.id && (
                <div className="bl-danger">
                  {post.is_published && (
                    <button onClick={onUnpublish} disabled={saving}>
                      Yayından kaldır
                    </button>
                  )}
                </div>
              )}
            </details>

            {/* 4) YORUMLAR — okurların yazdıkları; panelden silinebilir */}
            {post.id && (
              <section className="bl-sec bl-comments">
                <div className="bl-comments-head">
                  <b>Yorumlar</b>
                  <span>{comments ? comments.length : "…"}</span>
                </div>
                {comments === null ? (
                  <div className="skeleton-block" style={{ height: 60 }} />
                ) : comments.length === 0 ? (
                  <p className="bl-comments-empty">Bu yazıya henüz yorum yapılmadı.</p>
                ) : (
                  <ul className="bl-comment-list">
                    {/* Ana yorumlar (en yeni üstte) + altında girintili yanıtları (eskiden yeniye). */}
                    {comments
                      .filter((c) => !c.parent_id)
                      .map((c) => {
                        const replies = comments
                          .filter((r) => r.parent_id === c.id)
                          .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
                        return (
                          <li key={c.id}>
                            <CommentItem c={c} onDelete={() => onDeleteComment({ ...c, post_id: post.id })} />
                            {replies.length > 0 && (
                              <ul className="bl-reply-list">
                                {replies.map((r) => (
                                  <li key={r.id}>
                                    <CommentItem
                                      c={r}
                                      reply
                                      onDelete={() => onDeleteComment({ ...r, post_id: post.id })}
                                    />
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
