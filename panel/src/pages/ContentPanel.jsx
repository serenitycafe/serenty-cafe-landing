import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { deleteImage as deleteMedia, uploadImage as uploadMedia } from "../lib/media";
import { useLoyaltyConfig } from "../lib/useStampGoal";
import { useToast } from "../components/Toast.jsx";
import BlogPanel from "./BlogPanel.jsx";
import { ScheduleFields, ScheduleBadge, EnFields } from "../components/smart/ContentExtras.jsx";

// =============================================================================
// Anasayfa İçeriği — liste + düzenleme paneli
// =============================================================================
// ⚠️ NEDEN BU DÜZEN: eskiden her sekmede TÜM kartların TÜM alanları alt alta
// açıktı; 20 ürünlük bir listede tek bir fiyatı değiştirmek için sayfa
// boyunca kaydırmak gerekiyordu (şikâyetin kaynağı). Artık her sekme küçük
// önizlemeli bir ızgara; karta tıklayınca sağda düzenleme paneli açılır.
//
// Görsel yalnızca YÜKLEME ile girilir (URL kutusu kaldırıldı): elle
// yapıştırılan Drive/Dropbox linkleri mobilde açılmıyordu. Eski kayıtlardaki
// harici URL'ler görüntülenmeye devam eder.
//
// Kaydetme bölüm bazlıdır (home_content satırı = sekme). Kaydedilmemiş
// değişiklik sekmede nokta ve çubukta uyarıyla gösterilir; sayfadan çıkarken
// tarayıcı sorar.

// Duyuru ikonu seçenekleri (uygulamada Ionicons ile eşleşir).
// emoji: panelde görsel önizleme için (uygulamada Ionicons render edilir).
const ICON_OPTIONS = [
  { key: "cafe", emoji: "☕", label: "Kahve" },
  { key: "ribbon", emoji: "🎗️", label: "Rozet" },
  { key: "gift", emoji: "🎁", label: "Hediye" },
  { key: "star", emoji: "⭐", label: "Yıldız" },
  { key: "megaphone", emoji: "📣", label: "Duyuru" },
  { key: "sparkles", emoji: "✨", label: "Parıltı" },
];
const iconEmoji = (key) =>
  ICON_OPTIONS.find((o) => o.key === key)?.emoji || "☕";

// CSS arka plan görseli — adres TIRNAKLI yazılır: boşluk/parantez içeren
// adresler tırnaksız url() içinde CSS'i bozup görseli gizliyordu.
const bgImage = (url) => ({ backgroundImage: `url(${JSON.stringify(url)})` });

const newId = () => String(Date.now()) + Math.random().toString(36).slice(2, 6);

// ⚠️ SAYILAR YER TUTUCU İLE YAZILIR: {damga} → eşik, {bedava} → ödül adedi
// (ikisi de Ayarlar → Sadakat'ten gelir). Uygulama yer tutucuları sunucudan
// gelen ayarlarla değiştirir (bkz. components/home/homeFallback.js →
// withStampGoal), yani metin ayar değişince kendiliğinden doğru kalır.
// Uygulamadaki fallback ile BİREBİR (components/home/homeFallback.js).
const DEFAULT_HOW_IT_WORKS = {
  eyebrow: "Kolay ve keyifli",
  title: "Koordinat Kart Nasıl Çalışır?",
  subtitle: "Daha fazla kahve, daha fazla ödül. Sadece 3 adımda hemen başla.",
  steps: [
    {
      title: "Kasadaki QR kodu okut",
      text: "Sipariş vermeden önce uygulamadaki QR kodunu göster, Papağanlarını biriktir.",
    },
    {
      title: "Her kahvede bir Papağan kazan",
      text: "Yaptığın her harcamada Papağan kazan, seviyeni yükselt.",
    },
    {
      title: "{damga} Papağan {bedava} kahve bedava!",
      text: "{damga} Papağan biriktirdiğinde seçili kahvelerden {bedava} tanesini ücretsiz al.",
    },
  ],
};
// Uygulamada adımlar tek satırda yan yana; 4'ten fazlası telefonda sığmıyor.
const HIW_MAX_STEPS = 4;
// Görsel yüklenmemiş adımda uygulama kendi görselini sırayla kullanır.
const HIW_DEFAULT_ART = [1, 2, 3].map((n) => `/how-it-works/step-${n}.webp`);

// ⚠️ KAYIT BİÇİMİ ESKİ SÜRÜMLERLE UYUMLU: uygulamanın 10.4.3 ve öncesi her
// adımı düz metin olarak <Text>{step}</Text> içinde çiziyor — adım nesne
// olarak kaydedilirse bu sürümler ANASAYFADA ÇÖKER. Bu yüzden adım
// "Başlık\nAçıklama" metni olarak yazılır (yeni sürüm ilk satır sonundan
// böler, bkz. parseHowItWorksStep), görseller ayrı `step_images` dizisinde,
// eyebrow/subtitle üst düzeyde durur — eski sürümler bunları yok sayar.
function parseStep(step, i) {
  const fallbackText = DEFAULT_HOW_IT_WORKS.steps[i]?.text ?? "";
  if (step && typeof step === "object") {
    return { title: step.title ?? "", text: step.text ?? fallbackText };
  }
  const raw = typeof step === "string" ? step : "";
  // Uygulamayla aynı kural: satır sonu önce ve trim'den önce ("Başlık\n" =
  // açıklamasız adım).
  const nl = raw.indexOf("\n");
  if (nl >= 0) return { title: raw.slice(0, nl).trim(), text: raw.slice(nl + 1).trim() };
  const s = raw.trim();
  const m = s.match(/^(.*?)\s\|\s([\s\S]*)$/);
  return m ? { title: m[1].trim(), text: m[2].trim() } : { title: s, text: fallbackText };
}

// Panel durumu: adımlar { id, title, text, image } — id yalnız panelde.
function hiwFromDb(h) {
  const src = h || DEFAULT_HOW_IT_WORKS;
  const images = Array.isArray(src.step_images) ? src.step_images : [];
  const steps = Array.isArray(src.steps) && src.steps.length ? src.steps : DEFAULT_HOW_IT_WORKS.steps;
  return {
    // `??`: panelde bilerek boşaltılan alan uygulamada da gizli kalır.
    eyebrow: src.eyebrow ?? DEFAULT_HOW_IT_WORKS.eyebrow,
    title: src.title || DEFAULT_HOW_IT_WORKS.title,
    subtitle: src.subtitle ?? DEFAULT_HOW_IT_WORKS.subtitle,
    steps: steps.map((s, i) => ({
      id: newId(),
      ...parseStep(s, i),
      image: typeof images[i] === "string" ? images[i] : "",
    })),
  };
}

function hiwToDb(h) {
  return {
    eyebrow: h.eyebrow,
    title: h.title,
    subtitle: h.subtitle,
    steps: h.steps.map((s) => `${s.title}\n${s.text}`),
    step_images: h.steps.map((s) => s.image || ""),
  };
}

const hiwImages = (h) => new Set(h.steps.map((s) => s.image).filter(Boolean));

// Liste bölümleri. `key` = home_content.section.
// ⚠️ "carousel" bölümünün UYGULAMADAKİ ADI "Sana Özel Fırsatlar"; veritabanı
// anahtarı tarihsel sebeple korunuyor. "Koordinat'tan" = afiş şeridi (posters).
const SECTIONS = {
  carousel: {
    label: "Sana Özel Fırsatlar",
    noun: "kart",
    add: "Kart ekle",
    aspect: "16 / 9",
    image: true,
    intro:
      "Anasayfanın üstündeki kaydırmalı kartlar. Başlık, rozet ve açıklama boşsa kart yalnızca görsel olarak gösterilir ve tıklanmaz.",
    empty: () => ({
      id: newId(),
      title: "",
      subtitle: "",
      text: "",
      image: "",
      gradient: ["#732E00", "#D95600"],
    }),
    tileTitle: (it) => it.title?.trim() || "Yalnızca görsel",
    tileSub: (it) => it.subtitle?.trim() || it.text?.trim() || "",
  },
  // Uygulamada YALNIZCA görsel görünür. title/body doluysa afişe dokunmak
  // detay sheet'ini açar (bkz. components/home/PosterCarousel.js).
  posters: {
    label: "Koordinat'tan",
    noun: "afiş",
    add: "Afiş ekle",
    aspect: "16 / 9",
    image: true,
    intro:
      "Afişler uygulamada yalnızca görsel olarak kaydırılır. Detay başlığı girersen afişe dokununca bilgi paneli açılır.",
    empty: () => ({ id: newId(), image: "", title: "", body: "" }),
    tileTitle: (it) => it.title?.trim() || "Detaysız afiş",
    tileSub: (it) => (it.title?.trim() ? "Tıklanınca detay açılır" : "Tıklanamaz"),
  },
  // Görsel kartı TAMAMEN kaplar (kare, cover). `category` Ürünlerimiz
  // ekranındaki filtre çiplerini besler; boşsa "Diğer" grubuna düşer.
  // `is_new: true` uygulamada "YENİ" rozeti gösterir (components/ui/NewBadge).
  // Yalnız true iken yazılır; kapatınca alan silinir.
  products: {
    label: "Ürünler",
    noun: "ürün",
    add: "Ürün ekle",
    aspect: "1 / 1",
    image: true,
    intro:
      "“Koordinat'ta Denediniz mi?” şeridi ve Ürünlerimiz ekranı. Görsel kare kırpılır; ürünün ortada olduğu görseller en iyi sonucu verir.",
    empty: () => ({ id: newId(), name: "", category: "", image: "", desc: "", price: "" }),
    tileTitle: (it) => it.name?.trim() || "Adsız ürün",
    tileSub: (it) =>
      [it.category?.trim() || "Diğer", it.price?.trim()].filter(Boolean).join(" · "),
  },
  announcements: {
    label: "Duyurular",
    noun: "duyuru",
    add: "Duyuru ekle",
    image: false,
    intro: "Anasayfadaki kısa bilgilendirme satırları.",
    empty: () => ({ id: newId(), title: "", text: "", icon: "cafe" }),
    tileTitle: (it) => it.title?.trim() || "Başlıksız duyuru",
    tileSub: (it) => it.text?.trim() || "",
  },
};
const LIST_KEYS = Object.keys(SECTIONS);
// Ürün filtresinde "Yeni" çipi — gerçek bir kategori adıyla çakışmasın diye sembol.
const NEW_FILTER = Symbol("new");
// "blog" bir home_content bölümü DEĞİL: Koordinat Blog yönetimi (BlogPanel)
// eskiden sidebar'da ayrı sayfaydı; uygulamada "Koordinat'tan" şeridinin
// hemen altında durduğu için burada, o sekmenin sağında. Kendi kaydetme ve
// editör akışı var — ortak eylem çubuğu/kaydet onu kapsamaz.
const BLOG_TAB = "blog";
const TABS = LIST_KEYS.flatMap((k) => {
  const t = { key: k, label: SECTIONS[k].label };
  return k === "posters" ? [t, { key: BLOG_TAB, label: "Koordinat Blog" }] : [t];
}).concat({ key: "how_it_works", label: "Nasıl Çalışır" });

const withIds = (items) =>
  (Array.isArray(items) ? items : []).map((it) => (it?.id ? it : { ...it, id: newId() }));
const imagesOf = (items) =>
  new Set((Array.isArray(items) ? items : []).map((it) => it?.image).filter(Boolean));

// -----------------------------------------------------------------------------
// Görsel alanı — tıkla veya sürükle-bırak; önizleme + Değiştir / Kaldır
// -----------------------------------------------------------------------------
function ImagePicker({ value, aspect, uploading, onFile, onClear, required }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const pick = () => !uploading && inputRef.current?.click();

  return (
    <div
      className={"ct-img" + (over ? " over" : "") + (value ? " has" : "")}
      style={{ aspectRatio: aspect }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFile(f);
      }}
    >
      {value ? (
        <>
          <div className="ct-img-bg" style={bgImage(value)} />
          <div className="ct-img-actions">
            <button type="button" className="ct-chip-btn" onClick={pick} disabled={uploading}>
              {uploading ? "Yükleniyor…" : "Değiştir"}
            </button>
            {!required && (
              <button type="button" className="ct-chip-btn" onClick={onClear} disabled={uploading}>
                Kaldır
              </button>
            )}
          </div>
        </>
      ) : (
        <button type="button" className="ct-img-empty" onClick={pick} disabled={uploading}>
          <span className="ct-img-ic">{uploading ? "⏳" : "🖼️"}</span>
          <b>{uploading ? "Yükleniyor…" : "Görsel yükle"}</b>
          <span>Tıkla veya dosyayı buraya sürükle · en fazla 10 MB</span>
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // aynı dosya tekrar seçilebilsin
          if (f) onFile(f);
        }}
      />
    </div>
  );
}

// Sağdan açılan düzenleme paneli (mobilde tam ekran).
function Drawer({ title, onClose, footer, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="ct-drawer-root">
      <div className="ct-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="ct-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <header className="ct-drawer-head">
          <h3>{title}</h3>
          <button className="ct-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </header>
        <div className="ct-drawer-body">{children}</div>
        <footer className="ct-drawer-foot">{footer}</footer>
      </aside>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="ct-field">
      <span className="ct-label">{label}</span>
      {children}
      {hint ? <span className="ct-hint">{hint}</span> : null}
    </label>
  );
}

export default function ContentPanel() {
  const loyalty = useLoyaltyConfig();
  const loyaltyGoal = loyalty.stampsPerCard;
  const toast = useToast();

  const [lists, setLists] = useState({ carousel: [], posters: [], products: [], announcements: [] });
  const [howItWorks, setHowItWorks] = useState(() => hiwFromDb(null));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null);
  const [uploading, setUploading] = useState(null); // `${section}:${id}`
  // ?tab=blog — eski /blog adresi buraya yönlenir (bkz. App.jsx).
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() =>
    TABS.some((t) => t.key === searchParams.get("tab")) ? searchParams.get("tab") : "carousel",
  );
  const [editing, setEditing] = useState(null); // { section, id }
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(null); // NEW_FILTER = yalnız yeniler
  const [dragId, setDragId] = useState(null);
  // Akıllı Modüller: İçerik Takvimi (zamanlama alanları + sunucu tarafı yayın)
  // ve Dil Desteği (İngilizce alanlar). İkisi de kapalıyken panel eskisi gibi.
  const [mods, setMods] = useState({ calendar: false, i18n: true });

  // Veritabanındaki son hâl (JSON) — "kaydedilmemiş değişiklik" tespiti.
  const [savedJson, setSavedJson] = useState({});
  // Bölümlerin KAYITLI görsel URL'leri. ⚠️ R2 silme YALNIZCA başarılı kayıttan
  // sonra, bu kümeden düşen URL'ler için yapılır; kaydetmeden çıkan yönetici
  // veritabanında silinmiş bir dosya bırakmasın.
  const savedImagesRef = useRef({});

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data, error }, modRes] = await Promise.all([
      supabase.from("home_content").select("section, items"),
      supabase.from("app_settings").select("section, value").in("section", ["mod_content_calendar"]),
    ]);
    const calendarOn = !!modRes.data?.find((r) => r.section === "mod_content_calendar")?.value?.enabled;
    setMods({ calendar: calendarOn, i18n: true }); // dil desteği hep açık
    // Takvim açıkken liste = canlı + bekleyen + süresi dolan öğeler (sıralı);
    // canlı satır yalnız yayındakileri tutar (supabase/akilli_moduller.sql).
    let scheduled = null;
    if (calendarOn && !error) {
      const res = await Promise.all(
        LIST_KEYS.map((k) => supabase.rpc("content_schedule_items", { p_section: k })),
      );
      if (res.every((r) => !r.error)) scheduled = Object.fromEntries(LIST_KEYS.map((k, i) => [k, res[i].data]));
      else toast.error("Zamanlanmış içerik okunamadı — yalnız yayındakiler gösteriliyor");
    }
    if (error) {
      console.error(error);
      toast.error("İçerik yüklenemedi: " + error.message);
      setLoading(false);
      return;
    }
    const map = {};
    (data || []).forEach((r) => (map[r.section] = Array.isArray(r.items) ? r.items : []));
    if (scheduled) LIST_KEYS.forEach((k) => (map[k] = Array.isArray(scheduled[k]) ? scheduled[k] : map[k] || []));
    const next = {};
    LIST_KEYS.forEach((k) => {
      next[k] = withIds(map[k]);
      savedImagesRef.current[k] = imagesOf(next[k]);
    });
    const hiw = hiwFromDb(map.how_it_works?.[0]);
    savedImagesRef.current.how_it_works = hiwImages(hiw);
    setLists(next);
    setHowItWorks(hiw);
    setSavedJson({
      ...Object.fromEntries(LIST_KEYS.map((k) => [k, JSON.stringify(next[k])])),
      how_it_works: JSON.stringify(hiw),
    });
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(() => {
    const d = Object.fromEntries(
      LIST_KEYS.map((k) => [k, savedJson[k] !== undefined && JSON.stringify(lists[k]) !== savedJson[k]]),
    );
    d.how_it_works =
      savedJson.how_it_works !== undefined && JSON.stringify(howItWorks) !== savedJson.how_it_works;
    return d;
  }, [lists, howItWorks, savedJson]);
  const anyDirty = Object.values(dirty).some(Boolean);

  // Kaydedilmemiş değişiklikle sekmeyi/pencereyi kapatmaya karşı uyarı.
  useEffect(() => {
    if (!anyDirty) return undefined;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [anyDirty]);

  // --- liste yardımcıları ---
  const setList = (section, fn) => setLists((l) => ({ ...l, [section]: fn(l[section]) }));
  const patchItem = (section, id, key, val) =>
    setList(section, (arr) => arr.map((it) => (it.id === id ? { ...it, [key]: val } : it)));
  const toggleNew = (id) =>
    setList("products", (arr) =>
      arr.map((it) => {
        if (it.id !== id) return it;
        const { is_new, ...rest } = it;
        return is_new ? rest : { ...rest, is_new: true };
      }),
    );
  const moveItem = (section, id, dir) =>
    setList(section, (arr) => {
      const i = arr.findIndex((it) => it.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return arr;
      const copy = [...arr];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  const dropOn = (section, targetId) =>
    setList(section, (arr) => {
      const from = arr.findIndex((it) => it.id === dragId);
      const to = arr.findIndex((it) => it.id === targetId);
      if (from < 0 || to < 0 || from === to) return arr;
      const copy = [...arr];
      const [m] = copy.splice(from, 1);
      copy.splice(to, 0, m);
      return copy;
    });

  function addItem(section) {
    const it = SECTIONS[section].empty();
    setList(section, (arr) => [...arr, it]);
    setEditing({ section, id: it.id });
  }

  function removeItem(section, id) {
    if (!window.confirm(`Bu ${SECTIONS[section].noun} silinsin mi?`)) return;
    setList(section, (arr) => arr.filter((it) => it.id !== id));
    if (editing?.id === id) setEditing(null);
    toast.info("Silindi — kaydetmeyi unutma");
  }

  async function uploadFor(section, id, file) {
    if (!file.type.startsWith("image/")) return toast.error("Lütfen bir resim dosyası seç.");
    if (file.size > 10 * 1024 * 1024) return toast.error("Görsel 10 MB'den küçük olmalı.");
    setUploading(`${section}:${id}`);
    try {
      // R2: tarayıcıda 4 boyut üretilir, media-upload admin doğrular.
      // Eski görsel BURADA silinmez; kayıt başarılı olunca save() temizler.
      const url = await uploadMedia(file, "home");
      patchItem(section, id, "image", url);
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setUploading(null);
    }
  }

  // --- "Nasıl Çalışır" adım yardımcıları ---
  const patchStep = (id, key, val) =>
    setHowItWorks((h) => ({ ...h, steps: h.steps.map((s) => (s.id === id ? { ...s, [key]: val } : s)) }));
  const moveStep = (i, dir) =>
    setHowItWorks((h) => {
      const j = i + dir;
      if (j < 0 || j >= h.steps.length) return h;
      const s = [...h.steps];
      [s[i], s[j]] = [s[j], s[i]];
      return { ...h, steps: s };
    });

  async function uploadStepImage(id, file) {
    if (!file.type.startsWith("image/")) return toast.error("Lütfen bir resim dosyası seç.");
    if (file.size > 10 * 1024 * 1024) return toast.error("Görsel 10 MB'den küçük olmalı.");
    setUploading(`how_it_works:${id}`);
    try {
      // Eski görsel BURADA silinmez; kayıt başarılı olunca save() temizler.
      const url = await uploadMedia(file, "home");
      patchStep(id, "image", url);
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setUploading(null);
    }
  }

  async function save(section) {
    let items;
    let cleanedHiw;
    if (section === "how_it_works") {
      cleanedHiw = {
        eyebrow: (howItWorks.eyebrow || "").trim(),
        title: (howItWorks.title || "").trim() || DEFAULT_HOW_IT_WORKS.title,
        subtitle: (howItWorks.subtitle || "").trim(),
        steps: howItWorks.steps
          .map((s) => ({
            ...s,
            // Başlık tek satır: ilk satır sonu başlığı açıklamadan ayırır.
            title: s.title.replace(/\s*\n\s*/g, " ").trim(),
            text: s.text.trim(),
          }))
          .filter((s) => s.title || s.text || s.image),
      };
      if (!cleanedHiw.steps.length) return toast.error("En az bir adım ekleyin.");
      if (cleanedHiw.steps.some((s) => !s.title)) return toast.error("Her adımın bir başlığı olmalı.");      items = [hiwToDb(cleanedHiw)];
    } else {
      items = lists[section];
      // Görsel ZORUNLU bölümler: görselsiz kart uygulamada sessizce gizleniyor.
      const needImage = section === "posters" || section === "products";
      const bad = items.find(
        (p) =>
          (needImage && !(p.image || "").trim()) ||
          (section === "products" && !(p.name || "").trim()),
      );
      if (bad) {
        setEditing({ section, id: bad.id });
        return toast.error(
          section === "products" ? "Bu ürünün adı veya görseli eksik." : "Bu afişin görseli eksik.",
        );
      }
    }

    // Zamanlama tutarlılığı: bitiş başlangıçtan önce olamaz.
    if (section !== "how_it_works" && mods.calendar) {
      const badRange = items.find(
        (p) => p.publish_at && p.unpublish_at && new Date(p.unpublish_at) <= new Date(p.publish_at),
      );
      if (badRange) {
        setEditing({ section, id: badRange.id });
        return toast.error("Yayından kaldırma zamanı, yayın zamanından sonra olmalı.");
      }
    }

    setSaving(section);
    const { data: u } = await supabase.auth.getUser();
    // Takvim açıkken kayıt sunucuda bölünür (yayında / bekleyen); kapalıyken
    // eskisi gibi doğrudan home_content'e yazılır.
    const { error } =
      section !== "how_it_works" && mods.calendar
        ? await supabase.rpc("content_schedule_save", { p_section: section, p_items: items })
        : await supabase
            .from("home_content")
            .upsert({ section, items, updated_by: u?.user?.id || null }, { onConflict: "section" });
    setSaving(null);
    if (error) {
      console.error(error);
      return toast.error("Kaydedilemedi: " + error.message);
    }
    toast.success((TABS.find((t) => t.key === section)?.label || "İçerik") + " kaydedildi");

    if (section === "how_it_works") {
      setHowItWorks(cleanedHiw);
      setSavedJson((s) => ({ ...s, how_it_works: JSON.stringify(cleanedHiw) }));
    } else {
      setSavedJson((s) => ({ ...s, [section]: JSON.stringify(items) }));
    }
    // Artık hiçbir kartta kullanılmayan eski görselleri R2'den temizle.
    const now = section === "how_it_works" ? hiwImages(cleanedHiw) : imagesOf(items);
    (savedImagesRef.current[section] || new Set()).forEach((url) => {
      if (!now.has(url)) deleteMedia(url);
    });
    savedImagesRef.current[section] = now;
  }

  function switchTab(key) {
    setTab(key);
    setEditing(null);
    setQuery("");
    setCategory(null);
  }

  // Eklenip hiç doldurulmadan kapatılan kart listede boş kalmasın.
  const closeDrawer = useCallback(() => {
    setEditing((cur) => {
      if (cur) {
        setLists((l) => {
          const it = l[cur.section].find((x) => x.id === cur.id);
          const blank =
            it &&
            Object.entries(it).every(
              ([k, v]) => ["id", "icon", "gradient", "is_new"].includes(k) || !String(v ?? "").trim(),
            );
          return blank ? { ...l, [cur.section]: l[cur.section].filter((x) => x.id !== cur.id) } : l;
        });
      }
      return null;
    });
  }, []);

  // --- türetilmiş ---
  const sec = SECTIONS[tab];
  const items = sec ? lists[tab] : [];
  const categories = useMemo(
    () => [...new Set(lists.products.map((p) => (p.category || "").trim()).filter(Boolean))].sort(),
    [lists.products],
  );
  const filtering = tab === "products" && (query.trim() || category);
  const newCount = lists.products.filter((p) => p.is_new).length;
  // Son "Yeni" etiketi kaldırılınca çip kaybolur; filtre ona takılı kalmasın.
  useEffect(() => {
    if (category === NEW_FILTER && newCount === 0) setCategory(null);
  }, [category, newCount]);
  const visible = useMemo(() => {
    if (!filtering) return items;
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return items.filter(
      (p) =>
        (!category ||
          (category === NEW_FILTER ? p.is_new : (p.category || "").trim() === category)) &&
        (!q || (p.name || "").toLocaleLowerCase("tr-TR").includes(q)),
    );
  }, [items, filtering, query, category]);

  const edited =
    editing && lists[editing.section]?.find((it) => it.id === editing.id);
  const editedIndex = edited ? lists[editing.section].indexOf(edited) : -1;

  if (loading) {
    return (
      <div className="wrap">
        <div className="page-head">
          <div>
            <h1>Anasayfa İçeriği</h1>
          </div>
        </div>
        <div className="skeleton-block" style={{ height: 320 }} />
      </div>
    );
  }

  return (
    <div className="wrap ct-page">
      <div className="page-head">
        <div>
          <h1>Anasayfa İçeriği</h1>
          <p className="page-sub">
            Uygulama anasayfasındaki kartlar, afişler, ürünler ve duyurular.
            Düzenlemek için bir karta tıkla; değişiklikler kaydedince yayınlanır.
          </p>
        </div>
      </div>

      <div className="rv-tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={"rv-tab" + (tab === t.key ? " active" : "")}
            onClick={() => switchTab(t.key)}
          >
            {t.label}
            {t.key !== BLOG_TAB && (
              <span className="rv-badge">
                {t.key === "how_it_works" ? howItWorks.steps.length : lists[t.key].length}
              </span>
            )}
            {dirty[t.key] && <span className="ct-dot" title="Kaydedilmemiş değişiklik" />}
          </button>
        ))}
      </div>

      {tab === BLOG_TAB ? (
        <BlogPanel embedded />
      ) : (
      <>
      {/* Yapışkan eylem çubuğu — ekle / kaydet her zaman görünür */}
      <div className="ct-bar">
        <div className="ct-bar-info">
          {dirty[tab] ? (
            <span className="ct-unsaved">● Kaydedilmemiş değişiklikler var</span>
          ) : (
            <span className="ct-saved">✓ Tüm değişiklikler kaydedildi</span>
          )}
        </div>
        <div className="ct-bar-actions">
          {sec && (
            <button className="btn-secondary" onClick={() => addItem(tab)}>
              + {sec.add}
            </button>
          )}
          <button
            className="btn-primary"
            disabled={saving === tab || !dirty[tab]}
            onClick={() => save(tab)}
          >
            {saving === tab ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>

      {sec ? (
        <section className="ct-section">
          <p className="ct-intro">{sec.intro}</p>

          {tab === "products" && items.length > 0 && (
            <div className="ct-filter">
              <input
                className="ct-search"
                type="search"
                placeholder="Ürün ara…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {(categories.length > 0 || newCount > 0) && (
                <div className="ct-cats">
                  <button
                    className={"chip" + (!category ? " on" : "")}
                    onClick={() => setCategory(null)}
                  >
                    Tümü
                  </button>
                  {newCount > 0 && (
                    <button
                      className={"chip" + (category === NEW_FILTER ? " on" : "")}
                      onClick={() => setCategory(category === NEW_FILTER ? null : NEW_FILTER)}
                    >
                      Yeni · {newCount}
                    </button>
                  )}
                  {categories.map((c) => (
                    <button
                      key={c}
                      className={"chip" + (category === c ? " on" : "")}
                      onClick={() => setCategory(category === c ? null : c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {items.length === 0 ? (
            <div className="ct-empty">
              <b>Henüz {sec.noun} yok</b>
              <button className="btn-primary" onClick={() => addItem(tab)}>
                + {sec.add}
              </button>
            </div>
          ) : visible.length === 0 ? (
            <div className="ct-empty">
              <b>{category === NEW_FILTER && !query.trim() ? "Yeni etiketli ürün yok" : "Aramaya uyan ürün yok"}</b>
            </div>
          ) : (
            <div className={"ct-grid" + (!sec.image ? " ct-grid-list" : sec.aspect === "1 / 1" ? " ct-grid-sq" : "")}>
              {visible.map((it) => {
                const idx = items.indexOf(it);
                const isUp = uploading === `${tab}:${it.id}`;
                return (
                  <div
                    key={it.id}
                    className={
                      "ct-tile" +
                      (editing?.id === it.id ? " active" : "") +
                      (dragId === it.id ? " dragging" : "")
                    }
                    role="button"
                    tabIndex={0}
                    draggable={!filtering}
                    onDragStart={() => setDragId(it.id)}
                    onDragEnd={() => setDragId(null)}
                    onDragOver={(e) => dragId && e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropOn(tab, it.id);
                      setDragId(null);
                    }}
                    onClick={() => setEditing({ section: tab, id: it.id })}
                    onKeyDown={(e) =>
                      (e.key === "Enter" || e.key === " ") &&
                      (e.preventDefault(), setEditing({ section: tab, id: it.id }))
                    }
                  >
                    {sec.image ? (
                      <div className="ct-thumb" style={{ aspectRatio: sec.aspect }}>
                        {it.image ? (
                          <div className="ct-thumb-bg" style={bgImage(it.image)} />
                        ) : (
                          <span className="ct-thumb-missing">{isUp ? "Yükleniyor…" : "Görsel yok"}</span>
                        )}
                        <span className="ct-num">{idx + 1}</span>
                        {tab === "products" && (
                          <button
                            type="button"
                            className={"ct-new-toggle" + (it.is_new ? " on" : "")}
                            aria-pressed={!!it.is_new}
                            title={it.is_new ? "“Yeni” etiketini kaldır" : "“Yeni” olarak etiketle"}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleNew(it.id);
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {it.is_new ? "✓ YENİ" : "+ Yeni"}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="ct-ann-ic">{iconEmoji(it.icon)}</span>
                    )}
                    <div className="ct-tile-body">
                      <b className="ct-tile-title">
                        {sec.tileTitle(it)}
                        {mods.calendar ? <ScheduleBadge item={it} /> : null}
                      </b>
                      {sec.tileSub(it) ? <span className="ct-tile-sub">{sec.tileSub(it)}</span> : null}
                    </div>
                    {!filtering && (
                      <div className="ct-tile-order" onClick={(e) => e.stopPropagation()}>
                        <button
                          aria-label="Öne al"
                          title="Öne al"
                          disabled={idx === 0}
                          onClick={() => moveItem(tab, it.id, -1)}
                        >
                          {sec.image ? "‹" : "↑"}
                        </button>
                        <button
                          aria-label="Sona al"
                          title="Sona al"
                          disabled={idx === items.length - 1}
                          onClick={() => moveItem(tab, it.id, 1)}
                        >
                          {sec.image ? "›" : "↓"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {items.length > 1 && !filtering && (
            <p className="ct-hint ct-order-hint">
              Sıralamak için kartları sürükle ya da {sec.image ? "‹ ›" : "↑ ↓"} düğmelerini kullan —
              uygulamada bu sırayla görünür.
              {tab === "products" && " Görselin altındaki “+ Yeni” ile ürünü tek tıkla “Yeni” olarak etiketle."}
            </p>
          )}
        </section>
      ) : (
        /* ============ NASIL ÇALIŞIR — tek form + canlı önizleme ============ */
        <section className="ct-section ct-split">
          <div className="ct-form">
            <p className="ct-intro">
              Anasayfanın en altındaki “Koordinat Kart Nasıl Çalışır?” bölümü. Uygulamadaki her
              metin ve görsel buradan gelir.
            </p>
            <Field label="Üst başlık" hint="Turuncu, büyük harfle küçük satır. Boş bırakırsan gösterilmez.">
              <input
                value={howItWorks.eyebrow}
                placeholder={DEFAULT_HOW_IT_WORKS.eyebrow}
                onChange={(e) => setHowItWorks((h) => ({ ...h, eyebrow: e.target.value }))}
              />
            </Field>
            <Field
              label="Başlık"
              hint="İçinde “Nasıl Çalışır” geçerse o kısım uygulamada turuncu görünür. Tek satıra sığacak kadar kısa tut."
            >
              <input
                value={howItWorks.title}
                placeholder={DEFAULT_HOW_IT_WORKS.title}
                onChange={(e) => setHowItWorks((h) => ({ ...h, title: e.target.value }))}
              />
            </Field>
            <Field label="Alt metin" hint="Boş bırakırsan gösterilmez.">
              <textarea
                rows={2}
                value={howItWorks.subtitle}
                placeholder={DEFAULT_HOW_IT_WORKS.subtitle}
                onChange={(e) => setHowItWorks((h) => ({ ...h, subtitle: e.target.value }))}
              />
            </Field>

            <span className="ct-label">Adımlar</span>
            {howItWorks.steps.map((step, i) => (
              <div className="hiw-edit" key={step.id}>
                <div className="hiw-edit-head">
                  <span className="step-num">{i + 1}</span>
                  <b>{i + 1}. adım</b>
                  <div className="ct-step-btns">
                    <button title="Yukarı" disabled={i === 0} onClick={() => moveStep(i, -1)}>
                      ↑
                    </button>
                    <button
                      title="Aşağı"
                      disabled={i === howItWorks.steps.length - 1}
                      onClick={() => moveStep(i, 1)}
                    >
                      ↓
                    </button>
                    <button
                      className="danger"
                      title="Sil"
                      disabled={howItWorks.steps.length === 1}
                      onClick={() =>
                        setHowItWorks((h) => ({ ...h, steps: h.steps.filter((s) => s.id !== step.id) }))
                      }
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="hiw-edit-body">
                  <div className="hiw-edit-img">
                    <ImagePicker
                      value={step.image}
                      aspect="270 / 218"
                      uploading={uploading === `how_it_works:${step.id}`}
                      onFile={(f) => uploadStepImage(step.id, f)}
                      onClear={() => patchStep(step.id, "image", "")}
                    />
                    <span className="ct-hint">
                      {step.image ? "Kaldırırsan varsayılan görsel kullanılır." : "Boşsa varsayılan görsel."}
                    </span>
                  </div>
                  <div className="hiw-edit-fields">
                    <Field label="Başlık *">
                      <input
                        value={step.title}
                        placeholder={DEFAULT_HOW_IT_WORKS.steps[i]?.title || "Adım başlığı"}
                        onChange={(e) => patchStep(step.id, "title", e.target.value)}
                      />
                    </Field>
                    <Field label="Açıklama">
                      <textarea
                        rows={3}
                        value={step.text}
                        placeholder={DEFAULT_HOW_IT_WORKS.steps[i]?.text || "Kısa açıklama"}
                        onChange={(e) => patchStep(step.id, "text", e.target.value)}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            ))}
            {howItWorks.steps.length < HIW_MAX_STEPS ? (
              <button
                className="btn-secondary ct-add-step"
                onClick={() =>
                  setHowItWorks((h) => ({
                    ...h,
                    steps: [...h.steps, { id: newId(), title: "", text: "", image: "" }],
                  }))
                }
              >
                + Adım ekle
              </button>
            ) : (
              <p className="ct-hint">
                En fazla {HIW_MAX_STEPS} adım — adımlar telefonda yan yana dizildiği için daha fazlası
                sığmıyor. 3 adım en iyi görünür.
              </p>
            )}
            <p className="ct-tip">
              <b>İpucu:</b> <code>{"{damga}"}</code> geçerli kahve sayısına (şu an {loyaltyGoal}),{" "}
              <code>{"{bedava}"}</code> ücretsiz kahve sayısına (şu an {loyalty.freePerCard}),{" "}
              <code>{"{damga+1}"}</code> “kaçıncı kahve bedava” bilgisine dönüşür. Sayılar Ayarlar →
              Sadakat&apos;ten gelir. Görseller saydam arka planlı PNG olursa en iyi sonucu verir.
            </p>
          </div>
          <div className="ct-preview-col">
            <span className="ct-label">Uygulamadaki görünüm</span>
            <HowItWorksPreview hiw={howItWorks} loyalty={loyalty} />
          </div>
        </section>
      )}
      </>
      )}

      {/* ============ DÜZENLEME PANELİ ============ */}
      {edited && (
        <Drawer
          title={`${SECTIONS[editing.section].label} · ${editedIndex + 1}. ${SECTIONS[editing.section].noun}`}
          onClose={closeDrawer}
          footer={
            <>
              <button className="ct-del" onClick={() => removeItem(editing.section, edited.id)}>
                Sil
              </button>
              <span className="ct-foot-space" />
              <button className="btn-secondary" onClick={closeDrawer}>
                Kapat
              </button>
              <button
                className="btn-primary"
                disabled={saving === editing.section || !dirty[editing.section]}
                onClick={() => save(editing.section)}
              >
                {saving === editing.section ? "Kaydediliyor…" : "Kaydet"}
              </button>
            </>
          }
        >
          <Editor
            section={editing.section}
            it={edited}
            uploading={uploading === `${editing.section}:${edited.id}`}
            categories={categories}
            onPatch={(k, v) => patchItem(editing.section, edited.id, k, v)}
            onToggleNew={() => toggleNew(edited.id)}
            onFile={(f) => uploadFor(editing.section, edited.id, f)}
          />
          {mods.i18n ? (
            <EnFields section={editing.section} it={edited} onPatch={(k, v) => patchItem(editing.section, edited.id, k, v)} />
          ) : null}
          {mods.calendar ? (
            <ScheduleFields it={edited} onPatch={(k, v) => patchItem(editing.section, edited.id, k, v)} />
          ) : null}
        </Drawer>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// "Nasıl Çalışır" önizlemesi — uygulamadaki kartın sadeleştirilmiş kopyası
// (components/home/HowItWorksCard.js): üst başlık, iki renkli başlık, alt
// metin, numaralı yan yana adım kartları.
// -----------------------------------------------------------------------------
const trUpper = (s) => s.replace(/i/g, "İ").replace(/ı/g, "I").toUpperCase();

function HowItWorksPreview({ hiw, loyalty }) {
  const fill = (t) =>
    (t || "")
      .replace(/\{damga\s*\+\s*1\}/gi, String(loyalty.stampsPerCard + 1))
      .replace(/\{damga\}/gi, String(loyalty.stampsPerCard))
      .replace(/\{bedava\}/gi, String(loyalty.freePerCard));
  const title = fill(hiw.title.trim() || DEFAULT_HOW_IT_WORKS.title);
  const cut = title.search(/nasıl\s+çalışır/i);
  const [lead, accent] = cut > 0 ? [title.slice(0, cut), title.slice(cut)] : [title, ""];

  return (
    <div className="hiw-app">
      {hiw.eyebrow.trim() ? <span className="hiw-app-eyebrow">{trUpper(fill(hiw.eyebrow))}</span> : null}
      <b className="hiw-app-title">
        {lead}
        {accent ? <em>{accent}</em> : null}
      </b>
      {hiw.subtitle.trim() ? <p className="hiw-app-sub">{fill(hiw.subtitle)}</p> : null}
      <div className="hiw-app-steps">
        {hiw.steps.map((s, i) => (
          <div className="hiw-app-card" key={s.id}>
            <span className={"hiw-app-badge b" + (i % 3)}>{i + 1}</span>
            <img src={s.image || HIW_DEFAULT_ART[i % HIW_DEFAULT_ART.length]} alt="" />
            <b>{fill(s.title) || "Başlık"}</b>
            {s.text.trim() ? <span>{fill(s.text)}</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Bölüme özel form + uygulamadaki görünümün önizlemesi
// -----------------------------------------------------------------------------
function Editor({ section, it, uploading, categories, onPatch, onFile, onToggleNew }) {
  const sec = SECTIONS[section];
  const input = (key, props = {}) => (
    <input value={it[key] || ""} onChange={(e) => onPatch(key, e.target.value)} {...props} />
  );
  const area = (key, rows, props = {}) => (
    <textarea rows={rows} value={it[key] || ""} onChange={(e) => onPatch(key, e.target.value)} {...props} />
  );
  const picker = (required) => (
    <ImagePicker
      value={it.image}
      aspect={sec.aspect}
      uploading={uploading}
      required={required}
      onFile={onFile}
      onClear={() => onPatch("image", "")}
    />
  );

  if (section === "carousel") {
    const hasText = it.title?.trim() || it.subtitle?.trim() || it.text?.trim();
    return (
      <>
        <Field label="Görsel">{picker(false)}</Field>
        <Field label="Başlık">{input("title", { placeholder: "Örn. Haftanın kahvesi" })}</Field>
        <Field label="Rozet (alt başlık)">{input("subtitle", { placeholder: "Örn. %20 indirim" })}</Field>
        <Field label="Açıklama">{area("text", 2)}</Field>
        {it.image ? (
          <div className="ct-preview">
            <span className="ct-label">Uygulamadaki görünüm</span>
            <div className="cmp" style={bgImage(it.image)}>
              {hasText ? (
                <div className="cmp-grad">
                  {it.subtitle?.trim() ? <span className="cmp-badge">{it.subtitle}</span> : null}
                  {it.title?.trim() ? <b className="cmp-title">{it.title}</b> : null}
                  {it.text?.trim() ? <span className="cmp-text">{it.text}</span> : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </>
    );
  }

  if (section === "posters") {
    return (
      <>
        <Field label="Afiş görseli *">{picker(true)}</Field>
        <Field label="Detay başlığı" hint="Boş bırakılırsa afiş tıklanamaz.">
          {input("title")}
        </Field>
        <Field label="Detay metni" hint="Afişe dokununca açılan panelde gösterilir.">
          {area("body", 4)}
        </Field>
      </>
    );
  }

  if (section === "products") {
    return (
      <>
        <div className="ct-product-top">
          <div className="ct-product-img">{picker(true)}</div>
          <div className="ct-product-fields">
            <Field label="Ürün adı *">{input("name", { placeholder: "Latte" })}</Field>
            <Field label="Fiyat">{input("price", { placeholder: "₺85" })}</Field>
            <label className={"ct-new-switch" + (it.is_new ? " on" : "")}>
              <input type="checkbox" checked={!!it.is_new} onChange={onToggleNew} />
              <span className="ct-new-track" aria-hidden="true" />
              <span>
                <b>“Yeni” etiketi</b>
                <span className="ct-hint">Uygulamada ürünün üstünde YENİ rozeti görünür.</span>
              </span>
            </label>
          </div>
        </div>
        <Field
          label="Kategori"
          hint="Ürünlerimiz ekranındaki filtre. Aynı adı yaz — “Sıcak Kahve” ile “Sıcak Kahveler” iki ayrı filtre olur."
        >
          {input("category", { placeholder: "Sıcak Kahveler", list: "ct-categories" })}
        </Field>
        <datalist id="ct-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {categories.length > 0 && (
          <div className="ct-cat-pick">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={"chip" + ((it.category || "").trim() === c ? " on" : "")}
                onClick={() => onPatch("category", c)}
              >
                {c}
              </button>
            ))}
          </div>
        )}
        <Field label="Açıklama" hint="Ürün detay panelinde gösterilir.">
          {area("desc", 3)}
        </Field>
      </>
    );
  }

  // announcements
  return (
    <>
      <Field label="Başlık">{input("title")}</Field>
      <Field label="Metin">{area("text", 3)}</Field>
      <span className="ct-label">İkon</span>
      <div className="icon-picker">
        {ICON_OPTIONS.map((ic) => (
          <button
            key={ic.key}
            type="button"
            className={"icon-opt" + ((it.icon || "cafe") === ic.key ? " on" : "")}
            title={ic.label}
            onClick={() => onPatch("icon", ic.key)}
          >
            <span className="icon-emoji">{ic.emoji}</span>
            <span className="icon-name">{ic.label}</span>
          </button>
        ))}
      </div>
      <div className="ct-preview">
        <span className="ct-label">Uygulamadaki görünüm</span>
        <div className="announce-preview" style={{ marginTop: 0 }}>
          <div className="ap-ic">{iconEmoji(it.icon)}</div>
          <div className="ap-txt">
            <b>{it.title || "Başlık"}</b>
            <span>{it.text || "Metin"}</span>
          </div>
        </div>
      </div>
    </>
  );
}
