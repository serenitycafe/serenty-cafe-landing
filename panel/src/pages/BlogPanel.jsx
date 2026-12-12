import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { deleteImage, uploadImage } from "../lib/media";
import { useCan } from "../lib/panelAccess";
import { errText } from "../lib/api";
import { imageSrc } from "../lib/images";
import { slugify } from "../lib/format";
import { useToast } from "../components/Toast.jsx";
import { fromLocalInput, toLocalInput } from "../components/smart/ContentExtras.jsx";
import "../styles/ContentPanel.css";

// =============================================================================
// Serenity Journal — yazı yönetimi (Koordinat Blog düzeni, Serenity verisi)
// =============================================================================
// Mobil uygulamada: anasayfadaki Journal şeridi + Journal ekranı.
// Veri: public.posts (serentycafe-app/supabase/migrations/…_catalog.sql).
//
// AKIŞ — tek ekran, tek düğme:
//   kapak + başlık + giriş → metin → [Yayınla]
//   "Yayınla" yazıyı kaydeder VE yayına alır (is_active = true). Yayındaki
//   yazıda düğme "Güncelle" olur; ileri tarihli yazıda "Zamanla". Yayından
//   kaldırmak isteğe bağlı, "Diğer ayarlar"da.
// METİN: uygulama gövdeyi blok dizisi olarak çizer — paragraf (içinde
//   **kalın**), ara başlık ({h}), alıntı ({quote}), liste ({list}) ve metin içi
//   görsel ({img, w, h}). Editörde paragraflar boş satırla ayrılır; "## " ara
//   başlık, "> " alıntı, "- " liste, ![](url "GxY") görsel olur (kayıtta
//   bloklara çevrilir). Görseller yalnız DİKEY; ölçü kaydedilir → uygulama yer
//   tutucuyu doğru oranda açar.
// YORUMLAR: okurların yazdıkları editörün altında; panelden silinir
//   (post_comments). Okunma analizi: Analiz → Journal.
// ZAMANLAMA: İçerik Takvimi (Akıllı Modüller) açıkken "Yayından kaldırma"
//   alanı görünür; sunucu (content_calendar_post_schedule) o an yazıyı kaldırır.
// GÖRSEL: kapak R2'ye yüklenir (image_url) ya da uygulamaya gömülü hazır
//   görsellerden biri seçilir (image_key). Değiştirilen/kaldırılan eski
//   kapak kayıttan sonra, kaydedilmeden kapatılan editörün bu oturumda
//   yüklediği görseller kapanışta, silinen yazının kapağı silmede bırakılır.
// Kimlik (id) başlıktan otomatik; çakışırsa sonuna sayı eklenir; sonra değişmez.
// Okuma süresi kelime sayısından otomatik (~200 kelime/dk, 1–60).
// =============================================================================

const MEDIA_MODULE = "content";

const EMPTY = {
  id: null,
  title: "",
  excerpt: "",
  image_url: "",
  image_key: null,
  body: "",
  category: "Serenity",
  author: "Serenity Mutfağı",
  author_role: "",
  tags: [],
  question: "",
  featured: false,
  is_active: false,
  published_at: null,
  unpublish_at: null,
  sort: 0,
};

const bgImage = (url) => ({ backgroundImage: `url(${JSON.stringify(url)})` });

// Blok dizisi ⇄ editör metni.
function blocksToText(body) {
  return (Array.isArray(body) ? body : [])
    .map((b) => {
      if (typeof b === "string") return b;
      if (!b || typeof b !== "object") return "";
      if ("h" in b) return `## ${b.h}`;
      if ("quote" in b) return `> ${b.quote}`;
      if (Array.isArray(b.list)) return b.list.map((x) => `- ${x}`).join("\n");
      if (b.img) return `![](${b.img}${b.w && b.h ? ` "${b.w}x${b.h}"` : ""})`;
      return "";
    })
    .filter((s) => s.trim())
    .join("\n\n");
}
const IMG_RE = /^!\[[^\]]*\]\((https:\/\/[^)\s]+)(?:\s+"(\d+)x(\d+)")?\)$/;
function textToBlocks(text) {
  const out = [];
  for (const raw of String(text || "").split(/\n\s*\n/)) {
    const p = raw.trim();
    if (!p) continue;
    const h = p.match(/^#{1,6}\s+([\s\S]*)$/);
    if (h) {
      out.push({ h: h[1].replace(/\s*\n\s*/g, " ").trim() });
      continue;
    }
    if (p.startsWith(">")) {
      out.push({ quote: p.replace(/^>\s?/gm, "").replace(/\s*\n\s*/g, " ").trim() });
      continue;
    }
    // Paragraf içinde görsel ve liste satırları kendi bloğuna ayrılır.
    let para = [];
    let list = null;
    const flush = () => {
      if (para.length) out.push(para.join(" "));
      if (list) out.push({ list });
      para = [];
      list = null;
    };
    for (const lineRaw of p.split("\n")) {
      const line = lineRaw.trim();
      if (!line) continue;
      const img = line.match(IMG_RE);
      const li = line.match(/^[-*•]\s+(.+)$/);
      if (img) {
        flush();
        out.push(img[2] ? { img: img[1], w: Number(img[2]), h: Number(img[3]) } : { img: img[1] });
      } else if (li) {
        if (para.length) {
          out.push(para.join(" "));
          para = [];
        }
        (list ||= []).push(li[1].trim());
      } else {
        if (list) {
          out.push({ list });
          list = null;
        }
        para.push(line);
      }
    }
    flush();
  }
  return out.filter((b) => (typeof b === "string" ? b : b.h ?? b.quote ?? b.img ?? b.list?.length));
}
const imagesInBody = (md) =>
  [...String(md || "").matchAll(/!\[[^\]]*\]\((https:\/\/[^)\s]+)/g)].map((m) => m[1]);

// Satır içi **kalın** → önizleme için React düğümleri.
function inline(text) {
  return String(text)
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) => (/^\*\*[^*]+\*\*$/.test(part) ? <b key={i}>{part.slice(2, -2)}</b> : part));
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

const fromDb = (p) => ({
  ...EMPTY,
  ...p,
  image_url: p.image_url || "",
  author_role: p.author_role || "",
  tags: p.tags || [],
  question: p.question || "",
  unpublish_at: p.unpublish_at || null,
  body: blocksToText(p.body),
});

// Başka yazıda kullanılıyorsa -2, -3… ekle.
function uniqueSlug(base, posts) {
  const taken = new Set(posts.map((p) => p.id));
  let root = base || "yazi";
  if (root.length < 2) root = "yazi";
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const k = `${root.slice(0, 57)}-${i}`;
    if (!taken.has(k)) return k;
  }
}

const readingMinutes = (post) =>
  Math.min(
    60,
    Math.max(
      1,
      Math.ceil(
        `${post.title} ${post.excerpt} ${String(post.body)
          .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
          .replace(/^(#+|>|[-*•])\s?/gm, "")
          .replace(/\*\*/g, "")}`.split(/\s+/).filter(Boolean)
          .length / 200,
      ),
    ),
  );

const sentenceCount = (p) => (p.match(/[^.!?…]+[.!?…]+(\s|$)/g) || []).length || (p.trim() ? 1 : 0);

// Yazım önerileri (kaydı ENGELLEMEZ).
function tips(post) {
  const out = [];
  if (!post.excerpt.trim()) out.push("Giriş boş — ilk 1-2 cümle okuru içeri çeker.");
  const long = String(post.body)
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b && !/^(#|>|!\[|[-*•]\s)/.test(b))
    .filter((p) => sentenceCount(p) > 3);
  if (long.length) out.push(`${long.length} paragraf 3 cümleden uzun — böl.`);
  if (post.body.trim().length > 400 && !/^##\s/m.test(post.body)) out.push("Ara başlık (H) ekle.");
  return out;
}

// embedded: Anasayfa İçeriği sayfasının "Serenity Journal" sekmesi içinde
// çizilir — sayfa başlığı yerine sekme içi kısa bir araç çubuğu gösterilir;
// editör ve onaylar aynen çalışır.
export default function BlogPanel({ embedded = false }) {
  const toast = useToast();
  // ⚠️ useToast() her render'da YENİ nesne döndürüyor; load'u ona bağlamak
  // her bildirimden sonra listeyi yeniden yükletirdi. Ref'ten okunur.
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const canEdit = useCan("content", true);

  const [posts, setPosts] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [original, setOriginal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [uploading, setUploading] = useState(0);
  // İçerik Takvimi modülü (Akıllı Modüller): açıkken otomatik yayından kaldırma alanı görünür.
  const [calendarOn, setCalendarOn] = useState(false);
  const [query, setQuery] = useState("");
  // Bu editör oturumunda yüklenen görseller — kaydedilmeden kapatılırsa bırakılır.
  const sessionUploads = useRef(new Set());
  const release = (url) => url && deleteImage(url).catch(() => {});

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, { data: counts }, { data: cal }] = await Promise.all([
      supabase
        .from("posts")
        .select("*")
        .order("sort", { ascending: true })
        .order("published_at", { ascending: false }),
      // Yorum sayıları (liste satırında).
      supabase.rpc("post_comments_admin", { p_post: null }),
      supabase.rpc("content_calendar_enabled"),
    ]);
    if (error) toastRef.current.error(`Yazılar yüklenemedi: ${errText(error)}`);
    let rows = data || [];
    // Takvim açıkken yayından kaldırma zamanları (content_schedule) satırlara eklenir.
    if (cal === true) {
      const { data: sch } = await supabase
        .from("content_schedule")
        .select("target_id, ends_at")
        .eq("target", "posts");
      const ends = Object.fromEntries((sch || []).map((r) => [r.target_id, r.ends_at]));
      rows = rows.map((p) => ({ ...p, unpublish_at: ends[p.id] || null }));
    }
    setPosts(rows);
    setStats(counts && typeof counts === "object" ? counts : {});
    setCalendarOn(cal === true);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(
    () => !!editing && JSON.stringify(editing) !== JSON.stringify(original),
    [editing, original],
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
    const draft = p ? fromDb(p) : { ...EMPTY, sort: (posts.length + 1) * 10 };
    sessionUploads.current = new Set();
    setEditing(draft);
    setOriginal(draft);
  };
  const close = () => {
    if (dirty && !window.confirm("Kaydedilmemiş değişiklikler kaybolacak. Kapatılsın mı?")) return;
    // Kaydedilmemiş yüklemeler: kayıtlı hâlde geçmeyen her şey bırakılır.
    const kept = new Set([original?.image_url, ...imagesInBody(original?.body)].filter(Boolean));
    sessionUploads.current.forEach((u) => !kept.has(u) && release(u));
    sessionUploads.current = new Set();
    setEditing(null);
    setOriginal(null);
  };
  const patch = useCallback((k, v) => setEditing((e) => ({ ...e, [k]: v })), []);
  const removeCover = () =>
    setEditing((e) => {
      // Bu oturumda yüklenmiş (henüz kayıtlı olmayan) kapak hemen bırakılır;
      // kayıtlı kapak kayıttan sonra.
      if (sessionUploads.current.has(e.image_url) && e.image_url !== original?.image_url) {
        release(e.image_url);
        sessionUploads.current.delete(e.image_url);
      }
      return { ...e, image_url: "", image_key: null };
    });

  // Görsel kuralı: yalnız görsel dosyası, ≤10 MB.
  const checkFile = (file) => {
    if (!file?.type?.startsWith("image/")) {
      toast.error("Yalnız görsel dosyası eklenebilir.");
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Görsel en fazla 10 MB olabilir.");
      return false;
    }
    return true;
  };

  const uploadCover = async (file) => {
    if (!checkFile(file)) return;
    setCoverUploading(true);
    try {
      const url = await uploadImage(file, MEDIA_MODULE, { id: editing.id || slugify(editing.title, 40) || "journal" });
      sessionUploads.current.add(url);
      setEditing((e) => {
        if (e.image_url && e.image_url !== url && sessionUploads.current.has(e.image_url) && e.image_url !== original?.image_url) {
          release(e.image_url);
          sessionUploads.current.delete(e.image_url);
        }
        return { ...e, image_url: url };
      });
    } catch (e) {
      toast.error(`Yükleme başarısız: ${errText(e)}`);
    } finally {
      setCoverUploading(false);
    }
  };

  // Gövde görseli: yalnız DİKEY. İmlece "yükleniyor" yer tutucusu, bitince gerçek markdown.
  const uploadBodyImages = async (files, insertAt) => {
    for (const file of [...files]) {
      if (!checkFile(file)) continue;
      const dim = scaled(await measure(file));
      if (!(dim.h > dim.w)) {
        toast.error(`Yalnız dikey görsel eklenebilir (yüksekliği genişliğinden büyük). Seçilen: ${dim.w}×${dim.h}.`);
        continue;
      }
      const token = `⏳yükleniyor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      insertAt(`\n\n${token}\n\n`);
      setUploading((n) => n + 1);
      try {
        const url = await uploadImage(file, MEDIA_MODULE, { id: editing?.id || "journal" });
        sessionUploads.current.add(url);
        setEditing((e) => ({ ...e, body: e.body.replace(token, `![](${url} "${dim.w}x${dim.h}")`) }));
      } catch (e) {
        setEditing((ed) => ({ ...ed, body: ed.body.replace(`\n\n${token}\n\n`, "\n\n") }));
        toast.error(`Görsel yüklenemedi: ${errText(e)}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  // Kaydet + yayınla. publish=false yalnız "Yayından kaldır" için.
  const save = async (publish = true) => {
    if (!canEdit) return;
    if (uploading) return toast.error("Görsel yüklemesi bitmeden kaydedilemez.");
    if (
      calendarOn && editing.unpublish_at &&
      new Date(editing.unpublish_at) <= new Date(editing.published_at || Date.now())
    ) {
      return toast.error("Yayından kaldırma zamanı, yayın zamanından sonra olmalı.");
    }
    if (!editing.title.trim()) return toast.error("Başlık yaz.");
    if (!editing.image_url && !editing.image_key) return toast.error("Kapak görseli ekle.");
    const blocks = textToBlocks(editing.body);
    if (!blocks.length) return toast.error("Yazının metni boş.");
    setSaving(true);
    const row = {
      title: editing.title.trim().slice(0, 120),
      excerpt: editing.excerpt.trim().slice(0, 240),
      category: editing.category.trim().slice(0, 30) || "Serenity",
      author: editing.author.trim().slice(0, 60) || "Serenity Mutfağı",
      author_role: editing.author_role.trim().slice(0, 60) || null,
      minutes: readingMinutes(editing),
      body: blocks,
      tags: editing.tags.slice(0, 10),
      question: editing.question.trim().slice(0, 200),
      image_url: editing.image_url || null,
      image_key: editing.image_key || null,
      featured: !!editing.featured,
      is_active: publish,
      published_at: editing.published_at || new Date().toISOString(),
      sort: Number(editing.sort) || 0,
    };
    const q = editing.id
      ? supabase.from("posts").update(row).eq("id", editing.id).select().single()
      : supabase
          .from("posts")
          .insert({ ...row, id: uniqueSlug(slugify(editing.title, 60), posts) })
          .select()
          .single();
    const { data, error } = await q;
    if (error) {
      setSaving(false);
      return toast.error(`Kaydedilemedi: ${errText(error)}`);
    }
    // İçerik Takvimi: yayından kaldırma zamanı sunucuda planlanır (dakikalık tik kaldırır).
    let unpublishAt = null;
    if (calendarOn) {
      const had = !!original?.unpublish_at;
      const sched = !publish
        ? had
          ? await supabase.rpc("content_calendar_post_unpublish", { p_post: data.id })
          : { error: null }
        : editing.unpublish_at || had
          ? await supabase.rpc("content_calendar_post_schedule", {
              p_post: data.id,
              p_publish: data.published_at,
              p_unpublish: editing.unpublish_at || null,
            })
          : { error: null };
      if (sched.error) toast.error(`Yayından kaldırma zamanı kaydedilemedi: ${errText(sched.error)}`);
      else if (publish) unpublishAt = editing.unpublish_at || null;
    }
    setSaving(false);

    // Artık kullanılmayan görselleri bırak: eski kayıttaki kapak/gövde görselleri +
    // bu oturumda yüklenip sonra değiştirilenler.
    const after = new Set([data.image_url, ...imagesInBody(blocksToText(data.body))].filter(Boolean));
    [original?.image_url, ...imagesInBody(original?.body), ...sessionUploads.current]
      .filter(Boolean)
      .forEach((u) => !after.has(u) && release(u));
    sessionUploads.current = new Set();
    const saved = fromDb({ ...data, unpublish_at: unpublishAt });
    setEditing(saved);
    setOriginal(saved);
    const future = publish && data.published_at && new Date(data.published_at) > new Date();
    toast.success(
      !publish
        ? "Yayından kaldırıldı"
        : future
          ? "Zamanlandı ✓ — " + new Date(data.published_at).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })
          : original?.is_active
            ? "Güncellendi ✓"
            : "Yayında ✓",
    );
    load();
  };

  // ONAY DİALOGU — yazı silme.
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
    const { data, error } = await supabase.rpc("post_comments_admin", { p_post: postId });
    if (error) {
      toastRef.current.error(`Yorumlar yüklenemedi: ${errText(error)}`);
      setComments([]);
      return;
    }
    setComments(Array.isArray(data) ? data : []);
  }, []);
  useEffect(() => {
    if (editing?.id) loadComments(editing.id);
    else setComments([]);
    // Yalnız açılan yazı değişince (her tuşta değil).
  }, [editing?.id, loadComments]);

  // Şikayeti kapat: yorum kalır, açık şikayetler "dismissed" olur.
  const dismissReports = async (c) => {
    const { error } = await supabase.rpc("comment_reports_dismiss", { p_comment: c.id });
    if (error) return toastRef.current.error(`Şikayet kapatılamadı: ${errText(error)}`);
    setComments((list) => (list || []).map((x) => (x.id === c.id ? { ...x, reports: 0, report_reasons: [] } : x)));
    toastRef.current.success("Şikayet kapatıldı");
  };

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
        const { error } = await supabase.from("post_comments").delete().eq("id", c.id);
        if (error) return toast.error(`Silinemedi: ${errText(error)}`);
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
      message: `“${post.title || "Başlıksız yazı"}” kalıcı olarak silinecek. Yorumları ve görselleri de silinir, bağlı hikâyelerin bağlantısı kaldırılır; bu işlem geri alınamaz.`,
      label: "Yazıyı sil",
      run: () => deletePost(post),
    });

  const deletePost = async (post) => {
    const { error } = await supabase.from("posts").delete().eq("id", post.id);
    if (error) return toast.error(`Silinemedi: ${errText(error)}`);
    // Satır gitti → kapak artık hiçbir yerde kullanılmıyor; R2'den bırak.
    const urls = [post.image_url, ...imagesInBody(blocksToText(post.body))];
    if (editing?.id === post.id) {
      urls.push(editing.image_url, ...imagesInBody(editing.body), ...sessionUploads.current);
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
    (p) => !q || `${p.title} ${p.category}`.toLocaleLowerCase("tr-TR").includes(q),
  );
  const categories = [...new Set(posts.map((p) => p.category).filter(Boolean))];

  return (
    <div className={embedded ? "ct-section bl-embedded" : "wrap ct-page"}>
      {embedded ? (
        <div className="ct-bar">
          <div className="ct-bar-info">
            <span className="ct-intro" style={{ margin: 0 }}>
              Uygulamadaki Serenity Journal yazıları. Okunma ve süreler: Analiz → Journal.
            </span>
          </div>
          {canEdit && (
            <div className="ct-bar-actions">
              <button className="btn-primary" onClick={() => openEditor(null)}>
                + Yeni yazı
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="page-head">
          <div>
            <h1>Serenity Journal</h1>
            <p className="page-sub">Okunma ve süreler: Analiz → Journal.</p>
          </div>
          {canEdit && (
            <button className="btn-primary" onClick={() => openEditor(null)}>
              + Yeni yazı
            </button>
          )}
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
          {canEdit && (
            <button className="btn-primary" onClick={() => openEditor(null)}>
              + İlk yazıyı yaz
            </button>
          )}
        </div>
      ) : (
        <div className="bl-list">
          {visible.map((p) => {
            const cover = imageSrc(p);
            return (
              <div
                key={p.id}
                className="bl-row"
                role="button"
                tabIndex={0}
                onClick={() => openEditor(p)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openEditor(p))}
              >
                <span className="bl-row-thumb" style={cover ? bgImage(cover) : undefined} />
                <span className="bl-row-main">
                  <b>{p.title || "(başlıksız)"}</b>
                  <span>
                    {p.category} · {p.minutes} dk · {stats[p.id] || 0} yorum
                  </span>
                </span>
                {p.featured && p.is_active ? <span className="bl-pill home">Öne çıkan</span> : null}
                {(() => {
                  const now = Date.now();
                  const sched = p.is_active && p.published_at && Date.parse(p.published_at) > now;
                  const ended = p.unpublish_at && Date.parse(p.unpublish_at) <= now && !p.is_active;
                  return (
                    <span className={"bl-pill " + (p.is_active && !sched ? "on" : "off")}>
                      {sched ? "Zamanlandı" : p.is_active ? "Yayında" : ended ? "Süresi doldu" : "Taslak"}
                    </span>
                  );
                })()}
                {canEdit && (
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
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <Editor
          post={editing}
          categories={categories}
          dirty={dirty}
          saving={saving}
          canEdit={canEdit}
          uploading={uploading}
          coverUploading={coverUploading}
          onPatch={patch}
          setEditing={setEditing}
          onCover={uploadCover}
          onRemoveCover={removeCover}
          onBodyImages={uploadBodyImages}
          comments={comments}
          onDeleteComment={askDeleteComment}
          onDismissReports={dismissReports}
          calendarOn={calendarOn}
          onPublish={() => save(true)}
          onUnpublish={() => save(false)}
          onDelete={() => askDeletePost(editing)}
          onClose={close}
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
const REPORT_REASON_TR = {
  harassment: "hakaret/taciz",
  hate: "nefret söylemi",
  sexual: "cinsel/uygunsuz",
  spam: "spam",
  other: "diğer",
};

function CommentItem({ c, reply, canEdit, onDelete, onDismissReports }) {
  const pr = c.profiles || {};
  const reports = Number(c.reports) || 0;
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
        {reports > 0 && (
          <span
            className="bl-report-tag"
            title={`Şikayet sebepleri: ${(c.report_reasons || []).map((r) => REPORT_REASON_TR[r] || r).join(", ")}`}
          >
            ⚑ {reports} şikayet
          </span>
        )}
        {canEdit && reports > 0 && (
          <button type="button" className="bl-dismiss" onClick={onDismissReports} title="Yorum kalır, şikayet kapanır">
            Şikayeti kapat
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            className="bl-trash"
            title={reply ? "Yanıtı sil" : "Yorumu sil"}
            aria-label={reply ? "Yanıtı sil" : "Yorumu sil"}
            onClick={onDelete}
          >
            <TrashIcon />
          </button>
        )}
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
    a.localeCompare(b, "tr"),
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
          maxLength={30}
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
  canEdit,
  uploading = 0,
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
  onDismissReports,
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
  const blocks = useMemo(() => (preview ? textToBlocks(post.body) : []), [preview, post.body]);
  const cover = imageSrc(post);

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
    const t = tagInput.trim().slice(0, 30);
    if (t && !post.tags.includes(t) && post.tags.length < 10) onPatch("tags", [...post.tags, t]);
    setTagInput("");
  };

  const published = post.id && post.is_active;
  const futurePublish = post.published_at && Date.parse(post.published_at) > Date.now();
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
          <b>{post.id ? (canEdit ? "Yazıyı düzenle" : "Yazı") : "Yeni yazı"}</b>
          <span>
            {published ? (dirty ? "Yayında · kaydedilmemiş değişiklik" : "Yayında") : post.id ? "Taslak" : "Henüz yayında değil"}
            {" · "}
            {minutes} dk okuma
          </span>
        </div>
        {post.id && canEdit && (
          <button className="bl-ghost bl-ghost-danger" onClick={onDelete} title="Yazıyı sil">
            <TrashIcon /> Sil
          </button>
        )}
        <button className={"bl-ghost" + (preview ? " on" : "")} onClick={() => setPreview((p) => !p)}>
          {preview ? "✎ Düzenle" : "👁 Önizle"}
        </button>
        {canEdit && (
          <button className="btn-primary" onClick={onPublish} disabled={saving || uploading > 0 || (published && !dirty)}>
            {label}
          </button>
        )}
      </header>

      <div className="bl-ed-scroll">
        {preview ? (
          <div className="bl-preview">
            {cover && <img className="bl-preview-cover" src={cover} alt="" />}
            <div className="bl-preview-meta">
              {post.category} · {minutes} dk okuma
            </div>
            <h1>{post.title || "Başlık"}</h1>
            {post.excerpt && <p className="bl-preview-hook">{post.excerpt}</p>}
            <div className="bl-preview-md">
              {blocks.map((b, i) =>
                typeof b === "string" ? (
                  <p key={i}>{inline(b)}</p>
                ) : "h" in b ? (
                  <h2 key={i}>{b.h}</h2>
                ) : "quote" in b ? (
                  <blockquote key={i}>“{b.quote}”</blockquote>
                ) : b.list ? (
                  <ul key={i}>
                    {b.list.map((x, j) => (
                      <li key={j}>{inline(x)}</li>
                    ))}
                  </ul>
                ) : b.img ? (
                  <img key={i} src={b.img} alt="" />
                ) : null,
              )}
            </div>
            <div className="bl-preview-meta">
              {post.author}
              {post.author_role ? ` · ${post.author_role}` : ""}
            </div>
            <div className="bl-preview-q">
              <b>{post.question || "Sen ne düşünüyorsun?"}</b>
              <div className="bl-preview-input">Yorumunu yaz…</div>
            </div>
          </div>
        ) : (
          <fieldset className="bl-fieldset" disabled={!canEdit}>
            <div className="bl-ed">
              {/* 1) KAPAK + BAŞLIK + GİRİŞ + KATEGORİ */}
              <section className="bl-sec bl-top">
                <div className="bl-cover-col">
                  <div
                    className={"bl-cover" + (cover ? " has" : "")}
                    style={cover ? bgImage(cover) : undefined}
                    role="button"
                    tabIndex={0}
                    title="Kapak — tıkla ya da sürükle"
                    onClick={() => canEdit && !coverUploading && coverInput.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files?.[0];
                      if (f && canEdit) onCover(f);
                    }}
                  >
                    {coverUploading ? (
                      "⏳"
                    ) : cover ? null : (
                      <span>
                        ＋ Kapak
                        <small>görsel yükle</small>
                      </span>
                    )}
                  </div>
                  {cover && !coverUploading && canEdit && (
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
                      maxLength={120}
                      placeholder="Merak uyandıran kısa bir başlık"
                      onChange={(v) => onPatch("title", v.replace(/\n/g, " "))}
                    />
                  </label>
                  <label className="bl-f">
                    <span>Kısa giriş</span>
                    <AutoText
                      className="bl-hook"
                      value={post.excerpt}
                      maxLength={240}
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
                      maxLength={200}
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
                        maxLength={30}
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
                  <div className="sm-grid-2">
                    <label className="bl-f">
                      <span>Yazar</span>
                      <input
                        className="bl-input"
                        value={post.author}
                        maxLength={60}
                        placeholder="Serenity Mutfağı"
                        onChange={(e) => onPatch("author", e.target.value)}
                      />
                    </label>
                    <label className="bl-f">
                      <span>Yazarın unvanı</span>
                      <input
                        className="bl-input"
                        value={post.author_role}
                        maxLength={60}
                        placeholder="Baş barista"
                        onChange={(e) => onPatch("author_role", e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="bl-toggle">
                    <input
                      type="checkbox"
                      checked={!!post.featured}
                      onChange={(e) => onPatch("featured", e.target.checked)}
                    />
                    <span>Öne çıkan — Journal’ın en üstünde büyük kart</span>
                  </label>
                  <div className="sm-extra" style={{ marginTop: 12 }}>
                    <div className="sm-extra-head">
                      <b>🗓️ Zamanlama</b>
                      <span className="field-hint">
                        İleri bir yayın zamanı seçip “Zamanla”ya basarsan yazı o ana kadar uygulamada görünmez.
                        Boş bırakırsan yayınladığın an kullanılır.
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
                      {calendarOn && (
                        <div className="field">
                          <label>Yayından kaldırma</label>
                          <input
                            type="datetime-local"
                            value={toLocalInput(post.unpublish_at)}
                            onChange={(e) => onPatch("unpublish_at", fromLocalInput(e.target.value) || null)}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                {post.id && canEdit && (
                  <div className="bl-danger">
                    {post.is_active && (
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
                              <CommentItem
                                c={c}
                                canEdit={canEdit}
                                onDelete={() => onDeleteComment({ ...c, post_id: post.id })}
                                onDismissReports={() => onDismissReports(c)}
                              />
                              {replies.length > 0 && (
                                <ul className="bl-reply-list">
                                  {replies.map((r) => (
                                    <li key={r.id}>
                                      <CommentItem
                                        c={r}
                                        reply
                                        canEdit={canEdit}
                                        onDelete={() => onDeleteComment({ ...r, post_id: post.id })}
                                        onDismissReports={() => onDismissReports(r)}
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
          </fieldset>
        )}
      </div>
    </div>
  );
}
