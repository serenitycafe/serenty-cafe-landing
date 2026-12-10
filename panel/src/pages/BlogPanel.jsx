import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { deleteImage, uploadImage } from "../lib/media";
import { useCan } from "../lib/panelAccess";
import { errText } from "../lib/api";
import { imageSrc } from "../lib/images";
import { slugify } from "../lib/format";
import { useToast } from "../components/Toast.jsx";
import AppImagePicker from "../components/AppImagePickerSerenity.jsx";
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
// METİN: uygulama gövdeyi blok dizisi olarak çizer — paragraf, ara başlık
//   ({h}), alıntı ({quote}). Editörde paragraflar boş satırla ayrılır;
//   "## " ara başlık, "> " alıntı olur (kayıtta bloklara çevrilir).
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
  featured: false,
  is_active: false,
  published_at: null,
  sort: 0,
};

const bgImage = (url) => ({ backgroundImage: `url(${JSON.stringify(url)})` });

// Blok dizisi ⇄ editör metni.
function blocksToText(body) {
  return (Array.isArray(body) ? body : [])
    .map((b) =>
      typeof b === "string" ? b : b && "h" in b ? `## ${b.h}` : b && "quote" in b ? `> ${b.quote}` : "",
    )
    .filter((s) => s.trim())
    .join("\n\n");
}
function textToBlocks(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const h = p.match(/^#{1,6}\s+([\s\S]*)$/);
      if (h) return { h: h[1].replace(/\s*\n\s*/g, " ").trim() };
      if (p.startsWith(">")) return { quote: p.replace(/^>\s?/gm, "").replace(/\s*\n\s*/g, " ").trim() };
      return p;
    })
    .filter((b) => (typeof b === "string" ? b : b.h ?? b.quote));
}

const fromDb = (p) => ({
  ...EMPTY,
  ...p,
  image_url: p.image_url || "",
  author_role: p.author_role || "",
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
        `${post.title} ${post.excerpt} ${String(post.body).replace(/^(#+|>)\s?/gm, "")}`.split(/\s+/).filter(Boolean)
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
    .filter((b) => b && !/^(#|>)/.test(b))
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
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [original, setOriginal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [query, setQuery] = useState("");
  // Bu editör oturumunda yüklenen görseller — kaydedilmeden kapatılırsa bırakılır.
  const sessionUploads = useRef(new Set());
  const release = (url) => url && deleteImage(url).catch(() => {});

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("posts")
      .select("*")
      .order("sort", { ascending: true })
      .order("published_at", { ascending: false });
    if (error) toastRef.current.error(`Yazılar yüklenemedi: ${errText(error)}`);
    setPosts(data || []);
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
    sessionUploads.current.forEach((u) => u !== original?.image_url && release(u));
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

  // Kaydet + yayınla. publish=false yalnız "Yayından kaldır" için.
  const save = async (publish = true) => {
    if (!canEdit) return;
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
    setSaving(false);
    if (error) return toast.error(`Kaydedilemedi: ${errText(error)}`);

    // Artık kullanılmayan görselleri bırak: eski kayıttaki kapak + bu
    // oturumda yüklenip sonra değiştirilenler.
    [original?.image_url, ...sessionUploads.current]
      .filter(Boolean)
      .forEach((u) => u !== data.image_url && release(u));
    sessionUploads.current = new Set();
    const saved = fromDb(data);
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

  const askDeletePost = (post) =>
    setConfirm({
      title: "Yazı silinsin mi?",
      message: `“${post.title || "Başlıksız yazı"}” kalıcı olarak silinecek. Bu yazıya bağlı hikâyelerin bağlantısı kaldırılır; bu işlem geri alınamaz.`,
      label: "Yazıyı sil",
      run: () => deletePost(post),
    });

  const deletePost = async (post) => {
    const { error } = await supabase.from("posts").delete().eq("id", post.id);
    if (error) return toast.error(`Silinemedi: ${errText(error)}`);
    // Satır gitti → kapak artık hiçbir yerde kullanılmıyor; R2'den bırak.
    const urls = [post.image_url];
    if (editing?.id === post.id) {
      urls.push(editing.image_url, ...sessionUploads.current);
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
              Uygulamadaki Serenity Journal yazıları. İleri tarihli yazı o zamana kadar görünmez.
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
            <p className="page-sub">İleri tarihli yazı o zamana kadar uygulamada görünmez.</p>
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
                    {p.category} · {p.minutes} dk · {p.author}
                  </span>
                </span>
                {p.featured && p.is_active ? <span className="bl-pill home">Öne çıkan</span> : null}
                {(() => {
                  const sched = p.is_active && p.published_at && Date.parse(p.published_at) > Date.now();
                  return (
                    <span className={"bl-pill " + (p.is_active && !sched ? "on" : "off")}>
                      {sched ? "Zamanlandı" : p.is_active ? "Yayında" : "Taslak"}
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
          coverUploading={coverUploading}
          onPatch={patch}
          setEditing={setEditing}
          onCover={uploadCover}
          onRemoveCover={removeCover}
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
  coverUploading,
  onPatch,
  setEditing,
  onCover,
  onRemoveCover,
  onPublish,
  onUnpublish,
  onDelete,
  onClose,
}) {
  const [preview, setPreview] = useState(false);
  const bodyRef = useRef(null);
  const coverInput = useRef(null);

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

  const published = post.id && post.is_active;
  const futurePublish = post.published_at && Date.parse(post.published_at) > Date.now();
  const label = saving ? "Kaydediliyor…" : futurePublish ? "Zamanla" : published ? "Güncelle" : "Yayınla";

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
          <button className="btn-primary" onClick={onPublish} disabled={saving || (published && !dirty)}>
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
                  <p key={i}>{b}</p>
                ) : "h" in b ? (
                  <h2 key={i}>{b.h}</h2>
                ) : (
                  <blockquote key={i}>“{b.quote}”</blockquote>
                ),
              )}
            </div>
            <div className="bl-preview-meta">
              {post.author}
              {post.author_role ? ` · ${post.author_role}` : ""}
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
                  <button type="button" title="Alıntı" onClick={() => block("> ", "Öne çıkan fikir")}>
                    ❝
                  </button>
                  {hints.length > 0 && (
                    <span className="bl-hint" title={hints.join("\n")}>
                      💡 {hints[0]}
                      {hints.length > 1 ? ` (+${hints.length - 1})` : ""}
                    </span>
                  )}
                </div>

                <AutoText
                  className="bl-body"
                  minRows={12}
                  value={post.body}
                  spellCheck
                  placeholder={
                    "Yazmaya başla…\n\nKısa paragraflar (2-3 cümle), aralarında boş satır. “## ” ara başlık, “> ” alıntı olur."
                  }
                  onChange={(v) => setEditing((e) => ({ ...e, body: v }))}
                  inputRef={bodyRef}
                />
              </section>

              {/* 3) DİĞER — katlanır */}
              <details className="bl-more">
                <summary>Diğer ayarlar</summary>
                <div className="bl-more-grid">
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
                  <div className="bl-f">
                    <span>Kapak yerine hazır görsel</span>
                    <AppImagePicker
                      value={post.image_url ? null : post.image_key}
                      groups={["Journal"]}
                      disabled={!canEdit}
                      onPick={(k) => setEditing((e) => ({ ...e, image_key: k, image_url: "" }))}
                    />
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
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}
