import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { deleteImage as deleteMedia, uploadImage as uploadMedia } from "../lib/media";
import { can, usePanelAccess } from "../lib/panelAccess";
import { errText } from "../lib/api";
import { imageSrc } from "../lib/images";
import { slugify } from "../lib/format";
import { PRODUCT_ARTS } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import AppImagePicker from "../components/AppImagePickerSerenity.jsx";
import { fromLocalInput, toLocalInput, ScheduleFields, ScheduleBadge } from "../components/smart/ContentExtras.jsx";
import { useLoyaltyConfig } from "../lib/useStampGoal";
import BlogPanel from "./BlogPanel.jsx";
import "../styles/ContentPanel.css";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";
import { ItemChips } from "../components/ItemPlaceholders.jsx";

// =============================================================================
// Anasayfa İçeriği — liste + düzenleme paneli (Koordinat düzeni, Serenity verisi)
// =============================================================================
// Her sekme küçük önizlemeli bir ızgara; karta tıklayınca sağda düzenleme
// paneli açılır. Kaydetme sekme bazlıdır: Koordinat'taki home_content satırı
// yerine Serenity'de her sekme kendi tablosudur (offers, campaigns, stories,
// products, menu_categories, product_picks). "Kaydet" sekmedeki değişiklikleri
// tabloya yansıtır: silinen satırlar silinir, yeni satırlar eklenir, değişen
// satırlar ve sıra (sort) güncellenir. Kaydedilmemiş değişiklik sekmede nokta
// ve çubukta uyarıyla gösterilir; sayfadan çıkarken tarayıcı sorar.
//
// Yetki: her sekme kendi panel modülüne bağlı (campaigns · content · menu).
// Görme yetkisi yoksa sekme gizlenir; düzenleme yetkisi yoksa ekle / kaydet /
// sil / sırala gizlenir ve form salt okunur açılır.
//
// Görsel: yükleme R2'ye (lib/media → worker). image_key = uygulamaya gömülü
// hazır görsel; image_url boşsa uygulama onu çizer (bkz. lib/images.js).

const bgImage = (url) => ({ backgroundImage: `url(${JSON.stringify(url)})` });

// Duyuru ikonu seçenekleri (uygulamada Lucide ikonuyla eşleşir).
// emoji: panelde görsel önizleme için.
const ICON_OPTIONS = [
  { key: "cafe", emoji: "☕", label: "Kahve" },
  { key: "ribbon", emoji: "🎗️", label: "Rozet" },
  { key: "gift", emoji: "🎁", label: "Hediye" },
  { key: "star", emoji: "⭐", label: "Yıldız" },
  { key: "megaphone", emoji: "📣", label: "Duyuru" },
  { key: "sparkles", emoji: "✨", label: "Parıltı" },
];
const iconEmoji = (key) => ICON_OPTIONS.find((o) => o.key === key)?.emoji || "☕";

// "Nasıl Çalışır" — app_settings 'home.how_it_works' (herkese açık ayar).
// ⚠️ SAYILAR YER TUTUCU İLE YAZILIR: {damga} → kart hedefi, {bedava} → ödül adedi,
// {urun} / {urun.poss2} … → ödül ürünü (Ayarlar → Sadakat › Ödül ürünü, lib/loyaltyItem.js)
// (Ayarlar → Sadakat). Uygulama yer tutucuları sunucudaki ayarla değiştirir
// (serentycafe-app src/components/home/HowItWorks.js), metin ayar değişince doğru kalır.
const HIW_KEY = "home.how_it_works";
const HIW_TAB = "how_it_works";
const DEFAULT_HOW_IT_WORKS = {
  eyebrow: "Kolay ve keyifli",
  title: "Huzur Kartı Nasıl Çalışır?",
  subtitle: "Daha fazla {urun}, daha fazla ödül. Sadece 3 adımda hemen başla.",
  steps: [
    { title: "Kasadaki QR kodu okut", text: "Ödemeden önce kasadaki QR kodu uygulamayla okut, yaprağını al." },
    { title: "Her {urun.loc} bir yaprak kazan", text: "Her alışverişte yaprak biriktir, seviyeni yükselt." },
    { title: "{damga} yaprak, {bedava} {urun} bedava!", text: "{damga} yaprak biriktirdiğinde {bedava} {urun.poss2} bizden." },
  ],
};
// Uygulamada adımlar tek satırda yan yana; 4'ten fazlası telefonda sığmıyor.
const HIW_MAX_STEPS = 4;
// Görsel yüklenmemiş adımda uygulama kendi görselini sırayla kullanır.
const HIW_DEFAULT_ART = [1, 2, 3].map((n) => `${import.meta.env.BASE_URL}how-it-works/step-${n}.webp`);

// Panel durumu: adımlar { id, title, text, image } — id yalnız panelde.
function hiwFromDb(h) {
  const src = h && typeof h === "object" ? h : DEFAULT_HOW_IT_WORKS;
  const steps = Array.isArray(src.steps) && src.steps.length ? src.steps : DEFAULT_HOW_IT_WORKS.steps;
  return {
    // `??`: panelde bilerek boşaltılan alan uygulamada da gizli kalır.
    eyebrow: src.eyebrow ?? DEFAULT_HOW_IT_WORKS.eyebrow,
    title: src.title || DEFAULT_HOW_IT_WORKS.title,
    subtitle: src.subtitle ?? DEFAULT_HOW_IT_WORKS.subtitle,
    steps: steps.map((s, i) => ({
      id: newId(),
      title: typeof s === "string" ? s : s?.title ?? "",
      text: typeof s === "string" ? DEFAULT_HOW_IT_WORKS.steps[i]?.text ?? "" : s?.text ?? "",
      image: typeof s?.image === "string" ? s.image : "",
    })),
  };
}
const hiwToDb = (h) => ({
  eyebrow: h.eyebrow,
  title: h.title,
  subtitle: h.subtitle,
  steps: h.steps.map((s) => ({ title: s.title, text: s.text, image: s.image || "" })),
});
const hiwImages = (h) => new Set(h.steps.map((s) => s.image).filter(Boolean));

const newId = () => String(Date.now()) + Math.random().toString(36).slice(2, 6);

const HEX = /^#[0-9A-Fa-f]{6}$/;
const NEW_TAG = "Yeni";
const TAG_SUGGESTIONS = ["İmza", "Yeni", "Klasik", "Yöresel", "Huzur", "Hafta sonu", "Vegan", "Sezonluk"];
const str = (v) => (v == null ? "" : String(v));
const trimOrNull = (v) => str(v).trim() || null;
const num = (v) => Number(str(v).replace(",", "."));

// Kimlik (id / key): başlıktan üretilir, tabloda varsa -2, -3… eklenir.
function uniqueKey(base, taken, max = 60) {
  let root = slugify(base, max) || "kayit";
  if (root.length < 2) root = `${root}-1`;
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const k = `${root.slice(0, max - String(i).length - 1)}-${i}`;
    if (!taken.has(k)) return k;
  }
}

// Tarih aralıklı kayıtların durumu (offers / campaigns).
function scheduleState(it, now = Date.now()) {
  if (!it.is_active) return "off";
  if (it.starts_at && Date.parse(it.starts_at) > now) return "scheduled";
  if (it.ends_at && Date.parse(it.ends_at) <= now) return "ended";
  return "live";
}
const fmtShort = (iso) =>
  iso ? new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

function StateBadge({ it, dated }) {
  if (!dated) return it.is_active === false ? <span className="sm-sched-badge ended">Pasif</span> : null;
  const st = scheduleState(it);
  if (st === "live") return null;
  const label = st === "off" ? "Pasif" : st === "scheduled" ? `🕒 ${fmtShort(it.starts_at)}` : "⏹ Süresi doldu";
  return <span className={"sm-sched-badge " + (st === "scheduled" ? "scheduled" : "ended")}>{label}</span>;
}

// Bölümler. `mod` = panel modülü (yetki + görsel yükleme klasörü), `table` /
// `pk` = Serenity tablosu ve birincil anahtarı.
const SECTIONS = {
  offers: {
    mod: "campaigns",
    table: "offers",
    pk: "id",
    label: "Sana Özel Fırsatlar",
    noun: "kart",
    add: "Kart ekle",
    aspect: "16 / 9",
    image: true,
    dated: true,
    imageGroups: ["Fırsat"],
    intro:
      "Anasayfadaki “Sana özel” kaydırmalı kartlar. Başlıkta {ad} yazarsan uygulama müşterinin adını koyar. Tarih aralığı dışındaki ve pasif kartlar uygulamada gösterilmez.",
    empty: () => ({
      eyebrow: "",
      title: "",
      text: "",
      expires_label: "",
      campaign_id: null,
      min_tier: null,
      highlight: false,
      image_url: null,
      image_key: null,
      starts_at: null,
      ends_at: null,
      is_active: true,
    }),
    keyFrom: (it) => str(it.title).replace(/\{ad\}/g, ""),
    tileTitle: (it) => it.title?.trim() || "Başlıksız kart",
    tileSub: (it) => it.text?.trim() || it.eyebrow?.trim() || "",
    validate: (it) => {
      if (!str(it.title).trim()) return "Bu kartın başlığı eksik.";
      if (it.starts_at && it.ends_at && new Date(it.ends_at) <= new Date(it.starts_at))
        return "Bitiş, başlangıçtan sonra olmalı.";
      return null;
    },
    toDb: (it) => ({
      campaign_id: it.campaign_id || null,
      eyebrow: trimOrNull(it.eyebrow),
      title: str(it.title).trim(),
      text: str(it.text).trim(),
      expires_label: trimOrNull(it.expires_label),
      highlight: !!it.highlight,
      min_tier: it.min_tier || null,
      image_key: it.image_key || null,
      image_url: it.image_url || null,
      starts_at: it.starts_at || null,
      ends_at: it.ends_at || null,
      is_active: !!it.is_active,
    }),
  },
  campaigns: {
    mod: "campaigns",
    table: "campaigns",
    pk: "id",
    label: "Kampanyalar",
    noun: "kampanya",
    add: "Kampanya ekle",
    aspect: "16 / 9",
    image: true,
    dated: true,
    imageGroups: ["Fırsat"],
    intro:
      "Uygulamanın kampanya vitrini ve kampanya detay sayfaları. Görsel yoksa kart, seçtiğin iki renkle degrade çizilir. Silinen kampanyaya bağlı fırsat kartları da silinir.",
    empty: () => ({
      eyebrow: "",
      title: "",
      text: "",
      detail: "",
      badge: "",
      icon: "ticket-percent",
      colors: ["#2D5925", "#193B24"],
      image_url: null,
      image_key: null,
      starts_at: null,
      ends_at: null,
      is_active: true,
    }),
    keyFrom: (it) => it.title,
    tileTitle: (it) => it.title?.trim() || "Başlıksız kampanya",
    tileSub: (it) => it.eyebrow?.trim() || it.text?.trim() || "",
    validate: (it) => {
      if (!str(it.title).trim()) return "Bu kampanyanın başlığı eksik.";
      if (!HEX.test(it.colors?.[0] || "") || !HEX.test(it.colors?.[1] || ""))
        return "Kart renkleri #RRGGBB biçiminde olmalı.";
      if (it.starts_at && it.ends_at && new Date(it.ends_at) <= new Date(it.starts_at))
        return "Bitiş, başlangıçtan sonra olmalı.";
      return null;
    },
    toDb: (it) => ({
      eyebrow: trimOrNull(it.eyebrow),
      title: str(it.title).trim(),
      text: str(it.text).trim(),
      detail: str(it.detail).trim(),
      colors: (it.colors || []).map((c) => str(c).toUpperCase()),
      icon: str(it.icon).trim() || "ticket-percent",
      badge: trimOrNull(it.badge),
      image_key: it.image_key || null,
      image_url: it.image_url || null,
      starts_at: it.starts_at || null,
      ends_at: it.ends_at || null,
      is_active: !!it.is_active,
    }),
  },
  stories: {
    mod: "content",
    table: "stories",
    pk: "id",
    label: "Hikâyeler",
    noun: "hikâye",
    add: "Hikâye ekle",
    aspect: "1 / 1",
    image: true,
    imageGroups: ["Hikâye"],
    intro:
      "Anasayfanın üstündeki yuvarlak hikâyeler. Bir Journal yazısına bağlarsan dokununca o yazı açılır. Görsel yuvarlak kırpılır.",
    empty: () => ({ eyebrow: "", title: "", post_id: null, image_url: null, image_key: null, is_active: true }),
    keyFrom: (it) => it.title,
    tileTitle: (it) => it.title?.trim() || "Başlıksız hikâye",
    tileSub: (it) => it.eyebrow?.trim() || "",
    validate: (it) => (!str(it.title).trim() ? "Bu hikâyenin başlığı eksik." : null),
    toDb: (it) => ({
      eyebrow: trimOrNull(it.eyebrow),
      title: str(it.title).trim(),
      post_id: it.post_id || null,
      image_key: it.image_key || null,
      image_url: it.image_url || null,
      is_active: !!it.is_active,
    }),
  },
  // Ürünler: Koordinat'taki ürün ızgarası. "Yeni" etiketi = tags içindeki
  // "Yeni"; kategori = menu_categories (Kategoriler sekmesi).
  menu: {
    mod: "menu",
    table: "products",
    pk: "id",
    label: "Ürünler",
    noun: "ürün",
    add: "Ürün ekle",
    aspect: "1 / 1",
    image: true,
    imageGroups: ["Ürün"],
    intro:
      "Uygulamadaki Menü ekranı. Görsel kare kırpılır; fotoğraf yoksa uygulama ürün için seçilen illüstrasyonu çizer. Ürünler kategorilerinin içinde bu sırayla görünür.",
    empty: () => ({
      name: "",
      category_key: "",
      description: "",
      price: "",
      art: "latte",
      tint: "#C9A27A",
      tags: [],
      kcal: "",
      popular: false,
      image_url: null,
      image_key: null,
      is_available: true,
      is_active: true,
    }),
    keyFrom: (it) => it.name,
    tileTitle: (it) => it.name?.trim() || "Adsız ürün",
    validate: (it) => {
      if (!str(it.name).trim()) return "Bu ürünün adı eksik.";
      if (!it.category_key) return "Bu ürünün kategorisi seçilmemiş.";
      if (str(it.price).trim() === "" || !(num(it.price) >= 0)) return "Bu ürünün fiyatı geçersiz.";
      if (str(it.kcal).trim() !== "" && !(num(it.kcal) >= 0 && num(it.kcal) <= 3000)) return "Kalori 0–3000 arası olmalı.";
      if (!HEX.test(it.tint || "")) return "Ton rengi #RRGGBB biçiminde olmalı.";
      return null;
    },
    toDb: (it) => ({
      category_key: it.category_key,
      name: str(it.name).trim(),
      description: str(it.description).trim(),
      price: num(it.price),
      art: it.art || "latte",
      tint: str(it.tint).toUpperCase(),
      tags: (it.tags || []).slice(0, 4),
      kcal: str(it.kcal).trim() === "" ? null : Math.round(num(it.kcal)),
      popular: !!it.popular,
      image_key: it.image_key || null,
      image_url: it.image_url || null,
      is_available: !!it.is_available,
      is_active: !!it.is_active,
    }),
  },
  categories: {
    mod: "menu",
    table: "menu_categories",
    pk: "key",
    keyMax: 30,
    label: "Kategoriler",
    noun: "kategori",
    add: "Kategori ekle",
    image: false,
    intro:
      "Menüdeki kategori sekmeleri, bu sırayla. İçinde ürün olan kategori silinemez — önce ürünleri başka kategoriye taşı. Yalnız gizlemek için “Aktif”i kapat.",
    empty: () => ({ label: "", is_active: true }),
    keyFrom: (it) => it.label,
    tileTitle: (it) => it.label?.trim() || "Adsız kategori",
    validate: (it) => (!str(it.label).trim() ? "Bu kategorinin adı eksik." : null),
    toDb: (it) => ({ label: str(it.label).trim(), is_active: !!it.is_active }),
  },
  picks: {
    mod: "menu",
    table: "product_picks",
    pk: "product_id",
    label: "Denediniz mi?",
    noun: "öneri",
    add: "Öneri ekle",
    image: false,
    intro:
      "Anasayfadaki “Serenity’de denediniz mi?” şeridi. Müşterinin henüz denemediği ürünler arasından bu sırayla gösterilir.",
    empty: () => ({ product_id: "", reason: "", note: "", is_active: true }),
    keyFrom: (it) => it.product_id,
    tileTitle: () => "",
    tileSub: (it) => it.reason?.trim() || "",
    validate: (it) => {
      if (!it.product_id) return "Bu öneri için ürün seçilmemiş.";
      if (!str(it.reason).trim()) return "Bu önerinin nedeni (kısa başlık) eksik.";
      return null;
    },
    toDb: (it) => ({ reason: str(it.reason).trim(), note: str(it.note).trim(), is_active: !!it.is_active }),
  },
  // Duyurular: anasayfadaki kısa bilgilendirme satırları. starts_at / ends_at
  // İçerik Takvimi açıkken panelde planlanır; uygulama pencere dışındakini göstermez.
  announcements: {
    mod: "content",
    table: "home_announcements",
    pk: "id",
    label: "Duyurular",
    noun: "duyuru",
    add: "Duyuru ekle",
    image: false,
    scheduled: true,
    intro: "Anasayfadaki kısa bilgilendirme satırları.",
    empty: () => ({ title: "", text: "", icon: "cafe", starts_at: null, ends_at: null, is_active: true }),
    keyFrom: (it) => str(it.title).trim() || str(it.text).slice(0, 40) || "duyuru",
    tileTitle: (it) => it.title?.trim() || "Başlıksız duyuru",
    tileSub: (it) => it.text?.trim() || "",
    validate: (it) => {
      if (!str(it.title).trim() && !str(it.text).trim()) return "Bu duyurunun başlığı ve metni boş.";
      if (it.starts_at && it.ends_at && new Date(it.ends_at) <= new Date(it.starts_at))
        return "Yayından kaldırma zamanı, yayın zamanından sonra olmalı.";
      return null;
    },
    toDb: (it) => ({
      title: str(it.title).trim().slice(0, 80),
      text: str(it.text).trim().slice(0, 240),
      icon: it.icon || "cafe",
      starts_at: it.starts_at || null,
      ends_at: it.ends_at || null,
      is_active: it.is_active !== false,
    }),
  },
};
// ScheduleFields / ScheduleBadge (Koordinat) publish_at / unpublish_at okur;
// Serenity tablosunda starts_at / ends_at.
const schedOf = (it) => ({ publish_at: it.starts_at || "", unpublish_at: it.ends_at || "" });
const SCHED_FIELD = { publish_at: "starts_at", unpublish_at: "ends_at" };
const LIST_KEYS = Object.keys(SECTIONS);
// Ürün filtresinde "Yeni" çipi — gerçek bir kategori anahtarıyla çakışmasın diye sembol.
const NEW_FILTER = Symbol("new");
// "journal" bir tablo bölümü DEĞİL: Serenity Journal yönetimi (BlogPanel)
// kendi kaydetme ve editör akışıyla gelir — ortak eylem çubuğu onu kapsamaz.
const JOURNAL_TAB = "journal";
const TABS = LIST_KEYS.flatMap((k) => {
  const t = { key: k, label: SECTIONS[k].label, mod: SECTIONS[k].mod };
  return k === "campaigns" ? [t, { key: JOURNAL_TAB, label: "Serenity Journal", mod: "content" }] : [t];
}).concat({ key: HIW_TAB, label: "Nasıl Çalışır", mod: "content" });
// Ürünler sekmesinin alt bölümleri (Serenity'ye özel: kategori yönetimi ve
// "Denediniz mi?" önerileri). Üst sırada tek "Ürünler" sekmesi görünür; alt
// bölümler sekme altındaki çip satırından seçilir (?tab=categories / ?tab=picks).
const MENU_GROUP = ["menu", "categories", "picks"];
const SUB_LABEL = { menu: "Ürünler", categories: "Kategoriler", picks: "“Denediniz mi?” önerileri" };

// Panel durumu: satır + `_k` (panel kimliği) + `_pk` (kayıtlıysa tablo anahtarı).
const fromRows = (section, rows) =>
  (rows || []).map((r) => {
    const it = { ...r, _k: newId(), _pk: r[SECTIONS[section].pk] };
    if (section === "menu") {
      it.price = r.price == null ? "" : String(r.price);
      it.kcal = r.kcal == null ? "" : String(r.kcal);
      it.tags = r.tags || [];
    }
    return it;
  });
const rowJson = (section, it, sort) => JSON.stringify({ ...SECTIONS[section].toDb(it), sort });
const imagesOf = (items) =>
  new Set((Array.isArray(items) ? items : []).map((it) => it?.image_url).filter(Boolean));
const isBlankNew = (section, it) => {
  if (!it || it._pk) return false;
  const { _k, _pk, ...rest } = it;
  return JSON.stringify(rest) === JSON.stringify(SECTIONS[section].empty());
};

// -----------------------------------------------------------------------------
// Görsel alanı — tıkla veya sürükle-bırak; önizleme + Değiştir / Kaldır
// -----------------------------------------------------------------------------
function ImagePicker({ value, aspect, uploading, onFile, onClear, required, disabled }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const pick = () => !uploading && !disabled && inputRef.current?.click();

  return (
    <div
      className={"ct-img" + (over ? " over" : "") + (value ? " has" : "")}
      style={{ aspectRatio: aspect }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !disabled) onFile(f);
      }}
    >
      {value ? (
        <>
          <div className="ct-img-bg" style={bgImage(value)} />
          {!disabled && (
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
          )}
        </>
      ) : (
        <button type="button" className="ct-img-empty" onClick={pick} disabled={uploading || disabled}>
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

// Koordinat'ın "Yeni etiketi" anahtarıyla aynı görünüm.
function Toggle({ on, onChange, title, hint }) {
  return (
    <label className={"ct-new-switch" + (on ? " on" : "")}>
      <input type="checkbox" checked={!!on} onChange={(e) => onChange(e.target.checked)} />
      <span className="ct-new-track" aria-hidden="true" />
      <span>
        <b>{title}</b>
        {hint ? <span className="ct-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

export default function ContentPanel() {
  useLoyaltyItem(); // önizlemeler ödül ürünüyle ({urun}) çizilir
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const access = usePanelAccess();

  const tabs = useMemo(() => TABS.filter((t) => can(access, t.mod)), [access]);
  const visibleKeys = useMemo(
    () => LIST_KEYS.filter((k) => can(access, SECTIONS[k].mod)),
    [access],
  );
  const canEditMod = (mod) => can(access, mod, true);

  const [lists, setLists] = useState(() => Object.fromEntries(LIST_KEYS.map((k) => [k, []])));
  // Seçim listeleri: seviye (fırsat), Journal yazıları (hikâye bağlantısı).
  const [tiers, setTiers] = useState([]);
  const [postOptions, setPostOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null);
  const [uploading, setUploading] = useState(null); // `${section}:${_k}`
  // ?tab=journal / ?tab=menu … — eski /menu ve /kampanyalar adresleri buraya yönlenir (bkz. App.jsx).
  const [searchParams] = useSearchParams();
  const pickTab = (want) => (tabs.some((t) => t.key === want) ? want : tabs[0]?.key || "offers");
  const [tab, setTab] = useState(() => pickTab(searchParams.get("tab")));
  const [editing, setEditing] = useState(null); // { section, id: _k }
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(null); // NEW_FILTER = yalnız yeniler
  const [dragId, setDragId] = useState(null);
  // "Nasıl Çalışır" (app_settings) ve sayılar için sadakat ayarı.
  const loyalty = useLoyaltyConfig();
  const [howItWorks, setHowItWorks] = useState(() => hiwFromDb(null));
  // Akıllı Modüller → İçerik Takvimi: açıkken duyurularda yayın/bitiş planlama alanları.
  const [calendarOn, setCalendarOn] = useState(false);

  // Veritabanındaki son hâl (JSON) — "kaydedilmemiş değişiklik" tespiti.
  const [savedJson, setSavedJson] = useState({});
  // Kayıtlı satırlar: section → Map(pk → toDb+sort JSON). Kaydetmede fark buradan çıkar.
  const savedRowsRef = useRef({});
  // Bölümlerin KAYITLI görsel URL'leri. ⚠️ R2 silme YALNIZCA başarılı kayıttan
  // sonra, bu kümeden düşen URL'ler için yapılır.
  const savedImagesRef = useRef({});

  // Kenar çubuğundan / başka sayfadan ?tab= ile gelinince sekmeyi izle.
  const tabParam = searchParams.get("tab");
  useEffect(() => {
    if (tabParam && tabs.some((t) => t.key === tabParam)) setTab(tabParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);

  const applySection = useCallback((section, rows) => {
    const items = fromRows(section, rows);
    savedRowsRef.current[section] = new Map(items.map((it) => [it._pk, rowJson(section, it, it.sort)]));
    savedImagesRef.current[section] = imagesOf(items);
    setLists((l) => ({ ...l, [section]: items }));
    setSavedJson((s) => ({ ...s, [section]: JSON.stringify(items) }));
  }, []);

  const fetchSection = (section) => {
    const sec = SECTIONS[section];
    let q = supabase.from(sec.table).select("*").order("sort", { ascending: true });
    q = q.order(sec.pk, { ascending: true });
    return q;
  };

  const load = useCallback(async () => {
    setLoading(true);
    const keys = visibleKeys;
    const extra = [];
    if (keys.includes("offers")) extra.push(supabase.from("tiers").select("id, name, min_coffee").order("min_coffee"));
    else extra.push(Promise.resolve({ data: [] }));
    if (keys.includes("stories")) extra.push(supabase.from("posts").select("id, title").order("published_at", { ascending: false }));
    else extra.push(Promise.resolve({ data: [] }));
    const hiwOn = can(access, "content");
    extra.push(
      hiwOn ? supabase.from("app_settings").select("value").eq("key", HIW_KEY).maybeSingle() : Promise.resolve({ data: null }),
    );
    extra.push(hiwOn ? supabase.rpc("content_calendar_enabled") : Promise.resolve({ data: false }));
    const [res, [tr, po, hw, cal]] = await Promise.all([Promise.all(keys.map(fetchSection)), Promise.all(extra)]);
    if (hiwOn) {
      const hiw = hiwFromDb(hw.data?.value);
      savedImagesRef.current[HIW_TAB] = hiwImages(hiw);
      setHowItWorks(hiw);
      setSavedJson((s) => ({ ...s, [HIW_TAB]: JSON.stringify(hiw) }));
      setCalendarOn(cal.data === true);
    }
    const failed = res.find((r) => r.error);
    if (failed) {
      console.error(failed.error);
      toastRef.current.error("İçerik yüklenemedi: " + errText(failed.error));
    }
    keys.forEach((k, i) => applySection(k, res[i].data || []));
    setTiers(tr.data || []);
    setPostOptions(po.data || []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKeys, applySection]);

  useEffect(() => {
    load();
  }, [load]);

  const dirty = useMemo(() => {
    const d = Object.fromEntries(
      LIST_KEYS.map((k) => [k, savedJson[k] !== undefined && JSON.stringify(lists[k]) !== savedJson[k]]),
    );
    d[HIW_TAB] = savedJson[HIW_TAB] !== undefined && JSON.stringify(howItWorks) !== savedJson[HIW_TAB];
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

  // Kayıttan sonra bağlı tabloları sessizce tazele (FK cascade / set null).
  // Kullanıcının o sekmedeki kaydedilmemiş değişikliği ezilmez.
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const savedJsonRef = useRef(savedJson);
  savedJsonRef.current = savedJson;
  const refreshSilently = async (section) => {
    if (!visibleKeys.includes(section)) return;
    if (JSON.stringify(listsRef.current[section]) !== savedJsonRef.current[section]) return;
    const { data, error } = await fetchSection(section);
    if (error || JSON.stringify(listsRef.current[section]) !== savedJsonRef.current[section]) return;
    applySection(section, data || []);
  };

  // --- liste yardımcıları ---
  const setList = (section, fn) => setLists((l) => ({ ...l, [section]: fn(l[section]) }));
  const patchItem = (section, id, key, val) =>
    setList(section, (arr) => arr.map((it) => (it._k === id ? { ...it, [key]: val } : it)));
  const patchMany = (section, id, obj) =>
    setList(section, (arr) => arr.map((it) => (it._k === id ? { ...it, ...obj } : it)));
  const toggleNew = (id) =>
    setList("menu", (arr) =>
      arr.map((it) => {
        if (it._k !== id) return it;
        const tags = it.tags || [];
        if (tags.includes(NEW_TAG)) return { ...it, tags: tags.filter((t) => t !== NEW_TAG) };
        if (tags.length >= 4) {
          toastRef.current.error("Bir üründe en fazla 4 etiket olabilir.");
          return it;
        }
        return { ...it, tags: [NEW_TAG, ...tags] };
      }),
    );
  const moveItem = (section, id, dir) =>
    setList(section, (arr) => {
      const i = arr.findIndex((it) => it._k === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return arr;
      const copy = [...arr];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  const dropOn = (section, targetId) =>
    setList(section, (arr) => {
      const from = arr.findIndex((it) => it._k === dragId);
      const to = arr.findIndex((it) => it._k === targetId);
      if (from < 0 || to < 0 || from === to) return arr;
      const copy = [...arr];
      const [m] = copy.splice(from, 1);
      copy.splice(to, 0, m);
      return copy;
    });

  function addItem(section) {
    const it = { ...SECTIONS[section].empty(), _k: newId(), _pk: null };
    if (section === "menu") {
      const cat = typeof category === "string" ? category : lists.categories.find((c) => c._pk)?.key || "";
      it.category_key = cat;
    }
    setList(section, (arr) => [...arr, it]);
    setEditing({ section, id: it._k });
  }

  function removeItem(section, id) {
    if (!window.confirm(`Bu ${SECTIONS[section].noun} silinsin mi?`)) return;
    setList(section, (arr) => arr.filter((it) => it._k !== id));
    if (editing?.id === id) setEditing(null);
    toast.info("Silindi — kaydetmeyi unutma");
  }

  async function uploadFor(section, id, file) {
    if (!file.type.startsWith("image/")) return toast.error("Lütfen bir resim dosyası seç.");
    if (file.size > 10 * 1024 * 1024) return toast.error("Görsel 10 MB'den küçük olmalı.");
    setUploading(`${section}:${id}`);
    try {
      // Eski görsel BURADA silinmez; kayıt başarılı olunca save() temizler.
      const it = lists[section].find((x) => x._k === id);
      const slug = it?._pk || slugify(SECTIONS[section].keyFrom(it || {}) || "", 40) || "panel";
      const url = await uploadMedia(file, SECTIONS[section].mod, { id: slug });
      patchItem(section, id, "image_url", url);
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setUploading(null);
    }
  }

  async function save(section) {
    const sec = SECTIONS[section];
    const items = lists[section];
    const bad = items.find((p) => sec.validate(p));
    if (bad) {
      setEditing({ section, id: bad._k });
      return toast.error(sec.validate(bad));
    }
    if (section === "picks") {
      const seen = new Set();
      const dup = items.find((p) => (seen.has(p.product_id) ? true : (seen.add(p.product_id), false)));
      if (dup) {
        setEditing({ section, id: dup._k });
        return toast.error("Bu ürün zaten önerilerde var.");
      }
    }

    setSaving(section);
    const saved = savedRowsRef.current[section] || new Map();
    const keep = new Set(items.filter((it) => it._pk).map((it) => it._pk));
    const removed = [...saved.keys()].filter((k) => !keep.has(k));
    const assigned = {}; // _k → yeni pk
    let failure = null;
    try {
      if (removed.length) {
        const { error } = await supabase.from(sec.table).delete().in(sec.pk, removed);
        if (error) throw error;
        removed.forEach((k) => saved.delete(k));
      }
      const taken = new Set([...saved.keys()]);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const sort = (i + 1) * 10;
        const row = { ...sec.toDb(it), sort };
        const json = JSON.stringify(row);
        if (!it._pk) {
          const pk = section === "picks" ? it.product_id : uniqueKey(sec.keyFrom(it), taken, sec.keyMax || 60);
          const { error } = await supabase.from(sec.table).insert({ ...row, [sec.pk]: pk });
          if (error) throw Object.assign(error, { _k: it._k });
          taken.add(pk);
          saved.set(pk, json);
          assigned[it._k] = pk;
        } else if (saved.get(it._pk) !== json) {
          const { error } = await supabase.from(sec.table).update(row).eq(sec.pk, it._pk);
          if (error) throw Object.assign(error, { _k: it._k });
          saved.set(it._pk, json);
        }
      }
    } catch (e) {
      failure = e;
    }

    // Eklenen satırlara anahtarlarını yaz (yarıda kalan kayıt tekrar eklenmesin).
    const next = items.map((it, i) => {
      const pk = assigned[it._k];
      const withPk = pk ? { ...it, _pk: pk, [sec.pk]: pk } : it;
      return failure ? withPk : { ...withPk, sort: (i + 1) * 10 };
    });
    setList(section, () => next);
    setSaving(null);

    if (failure) {
      console.error(failure);
      if (failure._k) setEditing({ section, id: failure._k });
      return toast.error("Kaydedilemedi: " + errText(failure));
    }
    setSavedJson((s) => ({ ...s, [section]: JSON.stringify(next) }));
    toast.success(sec.label + " kaydedildi");

    // Artık hiçbir kartta kullanılmayan eski görselleri R2'den temizle.
    const now = imagesOf(next);
    (savedImagesRef.current[section] || new Set()).forEach((url) => {
      if (!now.has(url)) deleteMedia(url);
    });
    savedImagesRef.current[section] = now;

    // Silme zincirleri: kampanya → fırsatlar, ürün → öneriler.
    if (removed.length) {
      if (section === "campaigns") refreshSilently("offers");
      if (section === "menu") refreshSilently("picks");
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
    setUploading(`${HIW_TAB}:${id}`);
    try {
      // Eski görsel BURADA silinmez; kayıt başarılı olunca saveHowItWorks() temizler.
      const url = await uploadMedia(file, "content", { id: "nasil-calisir" });
      patchStep(id, "image", url);
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setUploading(null);
    }
  }

  async function saveHowItWorks() {
    const cleaned = {
      eyebrow: (howItWorks.eyebrow || "").trim(),
      title: (howItWorks.title || "").trim() || DEFAULT_HOW_IT_WORKS.title,
      subtitle: (howItWorks.subtitle || "").trim(),
      steps: howItWorks.steps
        .map((s) => ({
          ...s,
          // Başlık tek satır.
          title: s.title.replace(/\s*\n\s*/g, " ").trim(),
          text: s.text.trim(),
        }))
        .filter((s) => s.title || s.text || s.image),
    };
    if (!cleaned.steps.length) return toast.error("En az bir adım ekleyin.");
    if (cleaned.steps.some((s) => !s.title)) return toast.error("Her adımın bir başlığı olmalı.");
    setSaving(HIW_TAB);
    const { data, error } = await supabase
      .from("app_settings")
      .update({ value: hiwToDb(cleaned) })
      .eq("key", HIW_KEY)
      .select("key");
    setSaving(null);
    if (error || !data?.length) {
      console.error(error);
      return toast.error("Kaydedilemedi: " + (error ? errText(error) : "ayar bulunamadı (migration çalıştırılmalı)"));
    }
    toast.success("Nasıl Çalışır kaydedildi");
    setHowItWorks(cleaned);
    setSavedJson((s) => ({ ...s, [HIW_TAB]: JSON.stringify(cleaned) }));
    const now = hiwImages(cleaned);
    (savedImagesRef.current[HIW_TAB] || new Set()).forEach((url) => {
      if (!now.has(url)) deleteMedia(url);
    });
    savedImagesRef.current[HIW_TAB] = now;
  }

  function switchTab(key) {
    // Hikâye → yazı bağlantısı listesi Journal'daki değişikliklerden sonra güncel olsun.
    if (key === "stories") {
      supabase
        .from("posts")
        .select("id, title")
        .order("published_at", { ascending: false })
        .then(({ data, error }) => !error && setPostOptions(data || []));
    }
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
          const it = l[cur.section].find((x) => x._k === cur.id);
          return isBlankNew(cur.section, it)
            ? { ...l, [cur.section]: l[cur.section].filter((x) => x._k !== cur.id) }
            : l;
        });
      }
      return null;
    });
  }, []);

  // --- türetilmiş ---
  const sec = SECTIONS[tab];
  const canEdit = sec ? canEditMod(sec.mod) : false;
  const items = sec ? lists[tab] : [];
  const catLabel = (key) => lists.categories.find((c) => c.key === key)?.label || key || "Kategorisiz";
  const productOf = (id) => lists.menu.find((p) => p.id === id);
  const filtering = tab === "menu" && (query.trim() || category);
  const newCount = lists.menu.filter((p) => (p.tags || []).includes(NEW_TAG)).length;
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
          (category === NEW_FILTER ? (p.tags || []).includes(NEW_TAG) : p.category_key === category)) &&
        (!q || (p.name || "").toLocaleLowerCase("tr-TR").includes(q)),
    );
  }, [items, filtering, query, category]);

  const tileSub = (section, it) => {
    if (section === "menu") {
      const price = str(it.price).trim() && num(it.price) >= 0 ? `₺${num(it.price).toLocaleString("tr-TR")}` : "";
      return [catLabel(it.category_key), price].filter(Boolean).join(" · ");
    }
    if (section === "categories") {
      const n = lists.menu.filter((p) => p.category_key === it.key && it._pk).length;
      return `${n} ürün`;
    }
    return SECTIONS[section].tileSub(it);
  };
  const tileTitle = (section, it) =>
    section === "picks" ? productOf(it.product_id)?.name || "Ürün seçilmedi" : SECTIONS[section].tileTitle(it);

  const edited = editing && lists[editing.section]?.find((it) => it._k === editing.id);
  const editedIndex = edited ? lists[editing.section].indexOf(edited) : -1;
  const editedCanEdit = editing ? canEditMod(SECTIONS[editing.section].mod) : false;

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
            Uygulama anasayfasındaki fırsatlar, kampanyalar, Journal yazıları, hikâyeler, ürünler ve duyurular.
            Düzenlemek için bir karta tıkla; değişiklikler kaydedince yayınlanır.
          </p>
        </div>
      </div>

      <div className="rv-tabs">
        {tabs
          .filter((t) => !MENU_GROUP.includes(t.key) || t.key === "menu")
          .map((t) => {
            const group = t.key === "menu" ? MENU_GROUP : [t.key];
            return (
              <button
                key={t.key}
                className={"rv-tab" + (group.includes(tab) ? " active" : "")}
                onClick={() => switchTab(t.key)}
              >
                {t.label}
                {t.key !== JOURNAL_TAB && (
                  <span className="rv-badge">
                    {t.key === HIW_TAB ? howItWorks.steps.length : lists[t.key].length}
                  </span>
                )}
                {group.some((k) => dirty[k]) && <span className="ct-dot" title="Kaydedilmemiş değişiklik" />}
              </button>
            );
          })}
      </div>

      {MENU_GROUP.includes(tab) && (
        <div className="st-subtabs ct-subtabs" role="tablist" aria-label="Ürünler">
          {MENU_GROUP.map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={"st-subtab" + (tab === k ? " active" : "")}
              onClick={() => switchTab(k)}
            >
              {SUB_LABEL[k]} · {lists[k].length}
              {dirty[k] && <span className="ct-dot" title="Kaydedilmemiş değişiklik" />}
            </button>
          ))}
        </div>
      )}

      {tab === JOURNAL_TAB ? (
        <BlogPanel embedded />
      ) : tab === HIW_TAB ? (
        <>
          {/* Yapışkan eylem çubuğu */}
          <div className="ct-bar">
            <div className="ct-bar-info">
              {dirty[HIW_TAB] ? (
                <span className="ct-unsaved">● Kaydedilmemiş değişiklikler var</span>
              ) : canEditMod("content") ? (
                <span className="ct-saved">✓ Tüm değişiklikler kaydedildi</span>
              ) : (
                <span className="ct-saved">Yalnız görüntüleme yetkin var</span>
              )}
            </div>
            {canEditMod("content") && (
              <div className="ct-bar-actions">
                <button
                  className="btn-primary"
                  disabled={saving === HIW_TAB || !dirty[HIW_TAB]}
                  onClick={saveHowItWorks}
                >
                  {saving === HIW_TAB ? "Kaydediliyor…" : "Kaydet"}
                </button>
              </div>
            )}
          </div>
          {/* ============ NASIL ÇALIŞIR — tek form + canlı önizleme ============ */}
          <section className="ct-section ct-split">
            <fieldset className="ct-form bl-fieldset" disabled={!canEditMod("content")}>
              <p className="ct-intro">
                Anasayfadaki “Huzur Kartı Nasıl Çalışır?” bölümü. Uygulamadaki her metin ve görsel buradan gelir.
              </p>
              <Field label="Üst başlık" hint="Küçük, büyük harfli üst satır. Boş bırakırsan gösterilmez.">
                <input
                  value={howItWorks.eyebrow}
                  placeholder={DEFAULT_HOW_IT_WORKS.eyebrow}
                  onChange={(e) => setHowItWorks((h) => ({ ...h, eyebrow: e.target.value }))}
                />
              </Field>
              <Field
                label="Başlık"
                hint="İçinde “Nasıl Çalışır” geçerse o kısım uygulamada vurgulu renkte görünür. Tek satıra sığacak kadar kısa tut."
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
                        uploading={uploading === `${HIW_TAB}:${step.id}`}
                        disabled={!canEditMod("content")}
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
                <b>İpucu:</b> <code>{"{damga}"}</code> kart hedefine (şu an {loyalty.stampsPerCard} yaprak),{" "}
                <code>{"{bedava}"}</code> ücretsiz {itemText("{urun}")} sayısına (şu an {loyalty.freePerCard}),{" "}
                <code>{"{damga+1}"}</code> “kaçıncı {itemText("{urun}")} bedava” bilgisine dönüşür; <code>{"{urun}"}</code>,{" "}
                <code>{"{Urun}"}</code>, <code>{"{urun.poss2}"}</code> … ödül ürününün adına (şu an “{itemText("{urun}")}”).
                Sayılar ve ürün Ayarlar → Sadakat&apos;ten gelir. Görseller saydam arka planlı PNG olursa en iyi sonucu
                verir.
              </p>
              <ItemChips extra={["{damga}", "{damga+1}", "{bedava}"]} />
            </fieldset>
            <div className="ct-preview-col">
              <span className="ct-label">Uygulamadaki görünüm</span>
              <HowItWorksPreview hiw={howItWorks} loyalty={loyalty} />
            </div>
          </section>
        </>
      ) : sec ? (
        <>
          {/* Yapışkan eylem çubuğu — ekle / kaydet her zaman görünür */}
          <div className="ct-bar">
            <div className="ct-bar-info">
              {dirty[tab] ? (
                <span className="ct-unsaved">● Kaydedilmemiş değişiklikler var</span>
              ) : canEdit ? (
                <span className="ct-saved">✓ Tüm değişiklikler kaydedildi</span>
              ) : (
                <span className="ct-saved">Yalnız görüntüleme yetkin var</span>
              )}
            </div>
            {canEdit && (
              <div className="ct-bar-actions">
                <button className="btn-secondary" onClick={() => addItem(tab)}>
                  + {sec.add}
                </button>
                <button
                  className="btn-primary"
                  disabled={saving === tab || !dirty[tab]}
                  onClick={() => save(tab)}
                >
                  {saving === tab ? "Kaydediliyor…" : "Kaydet"}
                </button>
              </div>
            )}
          </div>

          <section className="ct-section">
            <p className="ct-intro">{sec.intro}</p>

            {tab === "menu" && items.length > 0 && (
              <div className="ct-filter">
                <input
                  className="ct-search"
                  type="search"
                  placeholder="Ürün ara…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {(lists.categories.length > 0 || newCount > 0) && (
                  <div className="ct-cats">
                    <button className={"chip" + (!category ? " on" : "")} onClick={() => setCategory(null)}>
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
                    {lists.categories
                      .filter((c) => c._pk)
                      .map((c) => (
                        <button
                          key={c.key}
                          className={"chip" + (category === c.key ? " on" : "")}
                          onClick={() => setCategory(category === c.key ? null : c.key)}
                        >
                          {c.label}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {items.length === 0 ? (
              <div className="ct-empty">
                <b>Henüz {sec.noun} yok</b>
                {tab === "menu" && lists.categories.length === 0 ? (
                  <span>Önce Kategoriler sekmesinden bir kategori ekle.</span>
                ) : canEdit ? (
                  <button className="btn-primary" onClick={() => addItem(tab)}>
                    + {sec.add}
                  </button>
                ) : null}
              </div>
            ) : visible.length === 0 ? (
              <div className="ct-empty">
                <b>{category === NEW_FILTER && !query.trim() ? "Yeni etiketli ürün yok" : "Aramaya uyan ürün yok"}</b>
              </div>
            ) : (
              <div className={"ct-grid" + (!sec.image ? " ct-grid-list" : sec.aspect === "1 / 1" ? " ct-grid-sq" : "")}>
                {visible.map((it) => {
                  const idx = items.indexOf(it);
                  const isUp = uploading === `${tab}:${it._k}`;
                  const img = imageSrc(it);
                  const orderable = canEdit && !filtering;
                  const pickImg = tab === "picks" ? imageSrc(productOf(it.product_id)) : null;
                  return (
                    <div
                      key={it._k}
                      className={
                        "ct-tile" +
                        (editing?.id === it._k ? " active" : "") +
                        (dragId === it._k ? " dragging" : "") +
                        (it.is_active === false ? " ct-off" : "")
                      }
                      role="button"
                      tabIndex={0}
                      draggable={orderable}
                      onDragStart={() => setDragId(it._k)}
                      onDragEnd={() => setDragId(null)}
                      onDragOver={(e) => dragId && e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        dropOn(tab, it._k);
                        setDragId(null);
                      }}
                      onClick={() => setEditing({ section: tab, id: it._k })}
                      onKeyDown={(e) =>
                        (e.key === "Enter" || e.key === " ") &&
                        (e.preventDefault(), setEditing({ section: tab, id: it._k }))
                      }
                    >
                      {sec.image ? (
                        <div className="ct-thumb" style={{ aspectRatio: sec.aspect }}>
                          {img ? (
                            <div className="ct-thumb-bg" style={bgImage(img)} />
                          ) : tab === "campaigns" ? (
                            <div
                              className="ct-thumb-bg"
                              style={{ background: `linear-gradient(135deg, ${it.colors?.[0]}, ${it.colors?.[1]})` }}
                            />
                          ) : tab === "menu" ? (
                            <>
                              <div className="ct-thumb-bg" style={{ background: HEX.test(it.tint || "") ? it.tint : undefined }} />
                              <span className="ct-thumb-missing soft">
                                {isUp ? "Yükleniyor…" : PRODUCT_ARTS[it.art] || "İllüstrasyon"}
                              </span>
                            </>
                          ) : (
                            <span className="ct-thumb-missing">{isUp ? "Yükleniyor…" : "Görsel yok"}</span>
                          )}
                          <span className="ct-num">{idx + 1}</span>
                          {tab === "menu" && canEdit && (
                            <button
                              type="button"
                              className={"ct-new-toggle" + ((it.tags || []).includes(NEW_TAG) ? " on" : "")}
                              aria-pressed={(it.tags || []).includes(NEW_TAG)}
                              title={(it.tags || []).includes(NEW_TAG) ? "“Yeni” etiketini kaldır" : "“Yeni” olarak etiketle"}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleNew(it._k);
                              }}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              {(it.tags || []).includes(NEW_TAG) ? "✓ YENİ" : "+ Yeni"}
                            </button>
                          )}
                        </div>
                      ) : tab === "picks" ? (
                        <span className="ct-ann-ic ct-ann-img" style={pickImg ? bgImage(pickImg) : undefined}>
                          {pickImg ? null : "☕"}
                        </span>
                      ) : tab === "announcements" ? (
                        <span className="ct-ann-ic">{iconEmoji(it.icon)}</span>
                      ) : (
                        <span className="ct-ann-ic">🗂️</span>
                      )}
                      <div className="ct-tile-body">
                        <b className="ct-tile-title">
                          {tileTitle(tab, it)}
                          <StateBadge it={it} dated={sec.dated} />
                          {sec.scheduled && calendarOn ? <ScheduleBadge item={schedOf(it)} /> : null}
                          {tab === "menu" && it.is_available === false ? (
                            <span className="sm-sched-badge ended">Tükendi</span>
                          ) : null}
                        </b>
                        {tileSub(tab, it) ? <span className="ct-tile-sub">{tileSub(tab, it)}</span> : null}
                      </div>
                      {orderable && (
                        <div className="ct-tile-order" onClick={(e) => e.stopPropagation()}>
                          <button
                            aria-label="Öne al"
                            title="Öne al"
                            disabled={idx === 0}
                            onClick={() => moveItem(tab, it._k, -1)}
                          >
                            {sec.image ? "‹" : "↑"}
                          </button>
                          <button
                            aria-label="Sona al"
                            title="Sona al"
                            disabled={idx === items.length - 1}
                            onClick={() => moveItem(tab, it._k, 1)}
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
            {items.length > 1 && !filtering && canEdit && (
              <p className="ct-hint ct-order-hint">
                Sıralamak için kartları sürükle ya da {sec.image ? "‹ ›" : "↑ ↓"} düğmelerini kullan —
                uygulamada bu sırayla görünür.
                {tab === "menu" && " Görselin altındaki “+ Yeni” ile ürünü tek tıkla “Yeni” olarak etiketle."}
              </p>
            )}
          </section>
        </>
      ) : (
        <div className="ct-empty">
          <b>Bu sayfada görebileceğin bir bölüm yok</b>
        </div>
      )}

      {/* ============ DÜZENLEME PANELİ ============ */}
      {edited && (
        <Drawer
          title={`${SECTIONS[editing.section].label} · ${editedIndex + 1}. ${SECTIONS[editing.section].noun}`}
          onClose={closeDrawer}
          footer={
            <>
              {editedCanEdit && (
                <button className="ct-del" onClick={() => removeItem(editing.section, edited._k)}>
                  Sil
                </button>
              )}
              <span className="ct-foot-space" />
              <button className="btn-secondary" onClick={closeDrawer}>
                Kapat
              </button>
              {editedCanEdit && (
                <button
                  className="btn-primary"
                  disabled={saving === editing.section || !dirty[editing.section]}
                  onClick={() => save(editing.section)}
                >
                  {saving === editing.section ? "Kaydediliyor…" : "Kaydet"}
                </button>
              )}
            </>
          }
        >
          <fieldset className="ct-fieldset" disabled={!editedCanEdit}>
            <Editor
              section={editing.section}
              it={edited}
              readOnly={!editedCanEdit}
              uploading={uploading === `${editing.section}:${edited._k}`}
              lists={lists}
              tiers={tiers}
              postOptions={postOptions}
              onPatch={(k, v) => patchItem(editing.section, edited._k, k, v)}
              onPatchMany={(o) => patchMany(editing.section, edited._k, o)}
              onToggleNew={() => toggleNew(edited._k)}
              onFile={(f) => uploadFor(editing.section, edited._k, f)}
            />
            {SECTIONS[editing.section].scheduled && calendarOn ? (
              <ScheduleFields
                it={schedOf(edited)}
                onPatch={(k, v) => patchItem(editing.section, edited._k, SCHED_FIELD[k], v || null)}
              />
            ) : null}
          </fieldset>
        </Drawer>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Bölüme özel form + uygulamadaki görünümün önizlemesi
// -----------------------------------------------------------------------------
function Editor({ section, it, readOnly, uploading, lists, tiers, postOptions, onPatch, onPatchMany, onFile, onToggleNew }) {
  const sec = SECTIONS[section];
  const input = (key, props = {}) => (
    <input value={str(it[key])} onChange={(e) => onPatch(key, e.target.value)} {...props} />
  );
  const area = (key, rows, props = {}) => (
    <textarea rows={rows} value={str(it[key])} onChange={(e) => onPatch(key, e.target.value)} {...props} />
  );
  const count = (key, max) => `${str(it[key]).length}/${max}`;
  const picker = (required) => (
    <ImagePicker
      value={imageSrc(it)}
      aspect={sec.aspect}
      uploading={uploading}
      required={required}
      disabled={readOnly}
      onFile={onFile}
      onClear={() => onPatchMany({ image_url: null, image_key: null })}
    />
  );
  const presets = (
    <AppImagePicker
      value={it.image_url ? null : it.image_key}
      groups={sec.imageGroups}
      disabled={readOnly}
      onPick={(k) => onPatchMany({ image_key: k, image_url: null })}
    />
  );
  const dates = (
    <div className="sm-grid-2">
      <Field label="Başlangıç" hint="Boş = hemen">
        <input
          type="datetime-local"
          value={toLocalInput(it.starts_at)}
          onChange={(e) => onPatch("starts_at", fromLocalInput(e.target.value) || null)}
        />
      </Field>
      <Field label="Bitiş" hint="Boş = süresiz">
        <input
          type="datetime-local"
          value={toLocalInput(it.ends_at)}
          onChange={(e) => onPatch("ends_at", fromLocalInput(e.target.value) || null)}
        />
      </Field>
    </div>
  );
  const active = (hint) => (
    <Toggle on={it.is_active} onChange={(v) => onPatch("is_active", v)} title="Aktif" hint={hint} />
  );

  if (section === "offers") {
    const img = imageSrc(it);
    const hasText = it.title?.trim() || it.eyebrow?.trim() || it.text?.trim();
    return (
      <>
        <Field label="Görsel">{picker(false)}</Field>
        {presets}
        <Field label="Üst satır" hint={`Rozet olarak görünür. ${count("eyebrow", 48)}`}>
          {input("eyebrow", { maxLength: 48, placeholder: "Örn. Bu hafta" })}
        </Field>
        <Field label="Başlık *" hint={`{ad} = müşterinin adı, {urun} = ödül ürünü. ${count("title", 80)}`}>
          {input("title", { maxLength: 80, placeholder: "{ad}, {urun.poss2} %15 indirimli" })}
        </Field>
        <ItemChips extra={["{ad}"]} />
        <Field label="Açıklama" hint={count("text", 120)}>
          {area("text", 2, { maxLength: 120 })}
        </Field>
        <Field label="Süre etiketi" hint="Örn. “Bugün 11:00’e kadar”">
          {input("expires_label", { maxLength: 40 })}
        </Field>
        <Field label="Bağlı kampanya" hint="Karta dokununca açılacak kampanya.">
          <select value={it.campaign_id || ""} onChange={(e) => onPatch("campaign_id", e.target.value || null)}>
            <option value="">Yok</option>
            {lists.campaigns
              .filter((c) => c._pk)
              .map((c) => (
                <option key={c._pk} value={c._pk}>
                  {c.title}
                </option>
              ))}
          </select>
        </Field>
        <Field label="En düşük seviye" hint="Bu seviye ve üstündekiler görür.">
          <select value={it.min_tier || ""} onChange={(e) => onPatch("min_tier", e.target.value || null)}>
            <option value="">Herkes</option>
            {tiers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.min_coffee}+ {itemText("{urun}")})
              </option>
            ))}
          </select>
        </Field>
        {dates}
        <Toggle
          on={it.highlight}
          onChange={(v) => onPatch("highlight", v)}
          title="“Sana özel” vurgusu"
          hint="Kartı altın çerçeveyle öne çıkarır."
        />
        {active("Pasif kart uygulamada görünmez.")}
        {img ? (
          <div className="ct-preview">
            <span className="ct-label">Uygulamadaki görünüm</span>
            <div className="cmp" style={bgImage(img)}>
              {hasText ? (
                <div className="cmp-grad">
                  {it.eyebrow?.trim() ? <span className="cmp-badge">{it.eyebrow}</span> : null}
                  {it.title?.trim() ? <b className="cmp-title">{itemText(it.title.replace(/\{ad\}/g, "Ayşe"))}</b> : null}
                  {it.text?.trim() ? <span className="cmp-text">{itemText(it.text)}</span> : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </>
    );
  }

  if (section === "campaigns") {
    const img = imageSrc(it);
    const [a, b] = it.colors || [];
    const setColor = (i, v) => onPatch("colors", [i === 0 ? v : a, i === 1 ? v : b]);
    return (
      <>
        <Field label="Görsel" hint="Boşsa kart aşağıdaki renklerle degrade çizilir.">
          {picker(false)}
        </Field>
        {presets}
        <Field label="Üst satır" hint={count("eyebrow", 48)}>
          {input("eyebrow", { maxLength: 48, placeholder: "Örn. Bu hafta" })}
        </Field>
        <Field label="Başlık *" hint={count("title", 60)}>
          {input("title", { maxLength: 60, placeholder: "Örn. Sabah kahvesi" })}
        </Field>
        <Field label="Kısa metin" hint={`Kartta görünür. ${count("text", 160)}`}>
          {area("text", 2, { maxLength: 160 })}
        </Field>
        <Field label="Detay" hint={`Kampanya sayfasında görünür. ${count("detail", 1200)}`}>
          {area("detail", 5, { maxLength: 1200 })}
        </Field>
        <ItemChips />
        <div className="sm-grid-2">
          <Field label="Rozet" hint="Örn. %15, YENİ">
            {input("badge", { maxLength: 12 })}
          </Field>
          <Field label="İkon" hint="Uygulamadaki ikon adı">
            {input("icon", { maxLength: 40, placeholder: "ticket-percent" })}
          </Field>
        </div>
        <div className="ct-field">
          <span className="ct-label">Kart renkleri (görsel yoksa degrade)</span>
          <div className="ct-colors">
            {[a, b].map((c, i) => (
              <span key={i} className="ct-color">
                <input
                  type="color"
                  aria-label={`${i + 1}. renk`}
                  value={HEX.test(c || "") ? c : "#2D5925"}
                  onChange={(e) => setColor(i, e.target.value.toUpperCase())}
                />
                <input value={str(c)} maxLength={7} onChange={(e) => setColor(i, e.target.value)} />
              </span>
            ))}
          </div>
        </div>
        {dates}
        {active("Pasif kampanya uygulamada görünmez.")}
        <div className="ct-preview">
          <span className="ct-label">Uygulamadaki görünüm</span>
          <div
            className="cmp"
            style={img ? bgImage(img) : { background: `linear-gradient(135deg, ${HEX.test(a || "") ? a : "#2D5925"}, ${HEX.test(b || "") ? b : "#193B24"})` }}
          >
            <div className="cmp-grad">
              {it.badge?.trim() ? <span className="cmp-badge">{it.badge}</span> : null}
              <b className="cmp-title">{itemText(it.title?.trim() || "Kampanya başlığı")}</b>
              {it.text?.trim() ? <span className="cmp-text">{itemText(it.text)}</span> : null}
            </div>
          </div>
        </div>
      </>
    );
  }

  if (section === "stories") {
    return (
      <>
        <div className="ct-product-top">
          <div className="ct-product-img ct-round">{picker(false)}</div>
          <div className="ct-product-fields">
            <Field label="Üst satır" hint={count("eyebrow", 30)}>
              {input("eyebrow", { maxLength: 30, placeholder: "Örn. Yeni" })}
            </Field>
            <Field label="Başlık *" hint={count("title", 60)}>
              {input("title", { maxLength: 60, placeholder: "Örn. Kavrum zamanı" })}
            </Field>
          </div>
        </div>
        {presets}
        <Field label="Bağlı yazı" hint="Hikâyeye dokununca açılacak Serenity Journal yazısı.">
          <select value={it.post_id || ""} onChange={(e) => onPatch("post_id", e.target.value || null)}>
            <option value="">Yok</option>
            {postOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </Field>
        {active("Pasif hikâye uygulamada görünmez.")}
      </>
    );
  }

  if (section === "menu") {
    const tags = it.tags || [];
    const isNew = tags.includes(NEW_TAG);
    const toggleTag = (t) =>
      onPatch("tags", tags.includes(t) ? tags.filter((x) => x !== t) : tags.length >= 4 ? tags : [...tags, t]);
    const tagChoices = [...new Set([...TAG_SUGGESTIONS, ...tags])].filter((t) => t !== NEW_TAG);
    return (
      <>
        <div className="ct-product-top">
          <div className="ct-product-img">{picker(false)}</div>
          <div className="ct-product-fields">
            <Field label="Ürün adı *">{input("name", { placeholder: "Latte", maxLength: 60 })}</Field>
            <Field label="Fiyat (₺) *">{input("price", { placeholder: "85", inputMode: "decimal" })}</Field>
            <label className={"ct-new-switch" + (isNew ? " on" : "")}>
              <input type="checkbox" checked={isNew} onChange={onToggleNew} />
              <span className="ct-new-track" aria-hidden="true" />
              <span>
                <b>“Yeni” etiketi</b>
                <span className="ct-hint">Uygulamada ürünün üstünde YENİ rozeti görünür.</span>
              </span>
            </label>
          </div>
        </div>
        {presets}
        <Field label="Kategori *" hint="Menüdeki kategori sekmesi. Yeni kategoriyi Kategoriler sekmesinden ekle.">
          <select value={it.category_key || ""} onChange={(e) => onPatch("category_key", e.target.value)}>
            <option value="">Seç…</option>
            {lists.categories
              .filter((c) => c._pk)
              .map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
          </select>
        </Field>
        {lists.categories.length > 0 && (
          <div className="ct-cat-pick">
            {lists.categories
              .filter((c) => c._pk)
              .map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={"chip" + (it.category_key === c.key ? " on" : "")}
                  onClick={() => onPatch("category_key", c.key)}
                >
                  {c.label}
                </button>
              ))}
          </div>
        )}
        <Field label="Açıklama" hint={`Ürün detayında gösterilir. ${count("description", 600)}`}>
          {area("description", 3, { maxLength: 600 })}
        </Field>
        <div className="ct-field">
          <span className="ct-label">Etiketler (en fazla 4)</span>
          <div className="ct-cat-pick ct-tags">
            {tagChoices.map((t) => (
              <button
                key={t}
                type="button"
                className={"chip" + (tags.includes(t) ? " on" : "")}
                disabled={!tags.includes(t) && tags.length >= 4}
                onClick={() => toggleTag(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="sm-grid-2">
          <Field label="İllüstrasyon" hint="Fotoğraf yoksa çizilir.">
            <select value={it.art || "latte"} onChange={(e) => onPatch("art", e.target.value)}>
              {Object.entries(PRODUCT_ARTS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <div className="ct-field">
            <span className="ct-label">Ton rengi</span>
            <span className="ct-color">
              <input
                type="color"
                aria-label="Ton rengi seç"
                value={HEX.test(it.tint || "") ? it.tint : "#C9A27A"}
                onChange={(e) => onPatch("tint", e.target.value.toUpperCase())}
              />
              <input value={str(it.tint)} maxLength={7} onChange={(e) => onPatch("tint", e.target.value)} />
            </span>
          </div>
        </div>
        <Field label="Kalori (kcal)">{input("kcal", { inputMode: "numeric", placeholder: "Boş bırakılabilir" })}</Field>
        <Toggle on={it.popular} onChange={(v) => onPatch("popular", v)} title="Popüler" hint="Menüde öne çıkar." />
        <Toggle
          on={it.is_available}
          onChange={(v) => onPatch("is_available", v)}
          title="Satışta"
          hint="Kapalıysa uygulamada “tükendi” görünür."
        />
        {active("Pasif ürün menüde görünmez.")}
      </>
    );
  }

  if (section === "announcements") {
    return (
      <>
        <Field label="Başlık">{input("title", { maxLength: 80 })}</Field>
        <Field label="Metin">{area("text", 3, { maxLength: 240 })}</Field>
        <ItemChips />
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
              <b>{itemText(it.title || "Başlık")}</b>
              <span>{itemText(it.text || "Metin")}</span>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (section === "categories") {
    return (
      <>
        <Field label="Kategori adı *" hint={count("label", 40)}>
          {input("label", { maxLength: 40, placeholder: "Sıcak Kahveler" })}
        </Field>
        {it._pk ? (
          <p className="ct-hint">
            Anahtar: <code>{it._pk}</code> — kayıttan sonra değişmez.
          </p>
        ) : (
          <p className="ct-hint">Anahtar kayıtta addan otomatik üretilir.</p>
        )}
        <p className="ct-hint">
          Bu kategoride {lists.menu.filter((p) => it._pk && p.category_key === it._pk).length} ürün var.
        </p>
        {active("Pasif kategori menüde görünmez.")}
      </>
    );
  }

  // picks
  const taken = new Set(lists.picks.filter((p) => p._k !== it._k).map((p) => p.product_id));
  const p = lists.menu.find((x) => x.id === it.product_id);
  const catName = (k) => lists.categories.find((c) => c.key === k)?.label || k;
  return (
    <>
      <Field
        label="Ürün *"
        hint={it._pk ? "Ürün değiştirilemez; silip yeniden ekle." : "Her ürün bir kez önerilebilir."}
      >
        <select
          value={it.product_id || ""}
          disabled={!!it._pk}
          onChange={(e) => onPatch("product_id", e.target.value)}
        >
          <option value="">Seç…</option>
          {lists.menu
            .filter((x) => x._pk && (!taken.has(x.id) || x.id === it.product_id))
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · {catName(x.category_key)}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Neden *" hint={`Kartın üst satırı. Örn. “Hatay’ın imzası”. ${count("reason", 40)}`}>
        {input("reason", { maxLength: 40 })}
      </Field>
      <Field label="Not" hint={count("note", 160)}>
        {area("note", 2, { maxLength: 160 })}
      </Field>
      {active("Pasif öneri gösterilmez.")}
      {p ? (
        <div className="ct-preview">
          <span className="ct-label">Uygulamadaki görünüm</span>
          <div className="ct-pick-preview">
            <span className="ct-pick-img" style={imageSrc(p) ? bgImage(imageSrc(p)) : { background: p.tint }} />
            <span>
              <small>{it.reason || "Neden"}</small>
              <b>{p.name}</b>
              {it.note ? <span>{it.note}</span> : null}
            </span>
          </div>
        </div>
      ) : null}
    </>
  );
}

// -----------------------------------------------------------------------------
// "Nasıl Çalışır" önizlemesi — uygulamadaki kartın sadeleştirilmiş kopyası
// (serentycafe-app src/components/home/HowItWorks.js): üst başlık, iki renkli
// başlık, alt metin, numaralı yan yana adım kartları.
// -----------------------------------------------------------------------------
const trUpper = (s) => s.replace(/i/g, "İ").replace(/ı/g, "I").toUpperCase();

function HowItWorksPreview({ hiw, loyalty }) {
  const fill = (t) =>
    (t || "")
      .replace(/\{damga\s*\+\s*1\}/gi, String(loyalty.stampsPerCard + 1))
      .replace(/\{damga\}/gi, String(loyalty.stampsPerCard))
      .replace(/\{bedava\}/gi, String(loyalty.freePerCard))
      .replace(/\{(?:urun|Urun)(?:\.[a-z0-9_]+)?\}/g, (m) => itemText(m));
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
