// =============================================================================
// Akıllı Modüller — sağ sütundaki CANLI uygulama önizlemesi
// =============================================================================
// Her modül sayfası iki sütun: solda düzenleme, sağda (sabit/sticky) telefon.
// Telefon içindeki parçalar uygulamadaki bileşenlerin sadeleştirilmiş
// kopyalarıdır (renkler config/brand.js, ölçüler components/home/*):
//   CarouselCard   ↔ components/home/HomeCarousel (16:9-ish görsel kart, 200dp)
//   WeatherDeal    ↔ SmartHomeSection WeatherDeal (turuncu çerçeveli fırsat)
//   WelcomeBack    ↔ SmartHomeSection WelcomeBack ("Seni özledik!")
//   PushNotice     ↔ kilit ekranı bildirimi
//   SplashScreen   ↔ app/index.js açılış ekranı (görsel + zemin rengi)
//   BlogCard       ↔ app/blog/index.js liste kartı
//   ScanResult     ↔ components/qr/ScanResultCard (+ PromoBanner)
// Telefon her zaman UYGULAMANIN açık temasında çizilir (panel koyu olsa da).
// Dil anahtarı (TR/EN) `_en` alanlarını önizler — uygulamadaki localized() ile
// aynı kural: EN alanı boşsa Türkçe görünür.
// =============================================================================
import { createContext, useContext, useState } from "react";
import { itemText } from "../../lib/loyaltyItem";

const LangCtx = createContext("tr");
export const usePreviewLang = () => useContext(LangCtx);

/** obj[field + "_en"] doluysa ve önizleme dili EN ise onu döner. */
// Önizlemede ödül ürünü yer tutucuları ({urun}, {Urun.poss2} …) o anki ürünle doldurulur.
export function loc(obj, field, lang) {
  if (!obj) return "";
  if (lang === "en") {
    const v = obj[`${field}_en`];
    if (typeof v === "string" && v.trim()) return itemText(v);
  }
  return itemText(obj[field] || "");
}

/** İki sütunlu modül düzeni: solda içerik, sağda yapışkan önizleme. */
export function PreviewLayout({ children, preview, title = "Uygulamada nasıl görünür?" }) {
  return (
    <div className="pv-layout">
      <div className="pv-main">{children}</div>
      <aside className="pv-side" aria-label="Uygulama önizlemesi">
        <div className="pv-side-head">👁 {title}</div>
        {preview}
      </aside>
    </div>
  );
}

/**
 * Telefon çerçevesi. `screen`: "home" (anasayfa başlığı), "lock" (kilit
 * ekranı), "bare" (başlıksız — açılış ekranı gibi tam ekran içerik).
 */
export function Phone({ children, screen = "home", caption, langToggle = true, bg }) {
  const [lang, setLang] = useState("tr");
  const now = new Date();
  const hh = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  return (
    <LangCtx.Provider value={lang}>
      {langToggle ? (
        <div className="pv-lang" role="group" aria-label="Önizleme dili">
          {["tr", "en"].map((l) => (
            <button key={l} type="button" className={lang === l ? "on" : ""} onClick={() => setLang(l)}>
              {l === "tr" ? "🇹🇷 Türkçe" : "🇬🇧 English"}
            </button>
          ))}
        </div>
      ) : null}
      <div className={"pv-phone pv-" + screen}>
        <div className="pv-notch" />
        <div className="pv-screen" style={bg ? { background: bg } : undefined}>
          {screen !== "bare" ? (
            <div className="pv-status">
              <span>{hh}</span>
              <span>▂▄▆ 5G ▮</span>
            </div>
          ) : null}
          {screen === "home" ? (
            <div className="pv-apphead">
              <div>
                <small>{lang === "en" ? "Good morning" : "Günaydın"}</small>
                <b>{lang === "en" ? "Hi, Ayşe 👋" : "Merhaba, Ayşe 👋"}</b>
              </div>
              <span className="pv-avatar">A</span>
            </div>
          ) : null}
          {screen === "lock" ? (
            <div className="pv-lockclock">
              <span>{now.toLocaleDateString(lang === "en" ? "en-GB" : "tr-TR", { weekday: "long", day: "numeric", month: "long" })}</span>
              <b>{hh}</b>
            </div>
          ) : null}
          <div className="pv-body">{children}</div>
        </div>
      </div>
      {caption ? <p className="pv-caption">{caption}</p> : null}
    </LangCtx.Provider>
  );
}

export function SectionTitle({ tr, en }) {
  const lang = usePreviewLang();
  return <div className="pv-sec">{lang === "en" ? en : tr}</div>;
}

/** Soluk "yer tutucu" blok — önizlenen öğenin anasayfadaki yerini göstermek için. */
export function Ghost({ h = 60, label }) {
  return <div className="pv-ghost" style={{ height: h }}>{label}</div>;
}

const bgImg = (url) => (url ? { backgroundImage: `url(${JSON.stringify(url)})` } : undefined);

/** "Sana Özel Fırsatlar" görsel kartı — uygulamada kartın üstünde metin YOK. */
export function CarouselCard({ item, highlight }) {
  const lang = usePreviewLang();
  const title = loc(item, "title", lang);
  return (
    <div className={"pv-card-img" + (highlight ? " hl" : "")} style={bgImg(item?.image)}>
      {!item?.image ? <span>{item?.image_loading ? "🎨 Görsel üretiliyor…" : "Görsel yok"}</span> : null}
      {title ? <i className="pv-tap" title="Dokununca detay açılır">{title} ›</i> : null}
    </div>
  );
}

/** Detay sayfası (kart/afiş metni varsa dokununca açılır). */
export function PromoDetail({ item }) {
  const lang = usePreviewLang();
  return (
    <div className="pv-detail">
      <div className="pv-card-img flat" style={bgImg(item?.image)} />
      {loc(item, "subtitle", lang) ? <span className="pv-badge">{loc(item, "subtitle", lang)}</span> : null}
      <b>{loc(item, "title", lang) || (lang === "en" ? "Title" : "Başlık")}</b>
      <p>{loc(item, "text", lang)}</p>
    </div>
  );
}

const WEATHER_EMOJI = { rain: "🌧️", snow: "❄️", storm: "⛈️", cold: "🥶", hot: "☀️", clear: "☀️", cloudy: "☁️", any: "⚡" };
const WEATHER_LABEL = {
  tr: { rain: "Yağmurlu", snow: "Karlı", storm: "Fırtınalı", cold: "Soğuk", hot: "Sıcak", clear: "Güneşli", cloudy: "Bulutlu" },
  en: { rain: "Rainy", snow: "Snowy", storm: "Stormy", cold: "Cold", hot: "Hot", clear: "Sunny", cloudy: "Cloudy" },
};

/** Hava fırsatı kartı. `reward` metni çağıran hazırlar (tipine göre). */
export function WeatherDeal({ condition, temp, title, subtitle, rewardLine, until, highlight }) {
  const lang = usePreviewLang();
  const wl = [WEATHER_LABEL[lang][condition], typeof temp === "number" ? `${Math.round(temp)}°C` : null].filter(Boolean).join(" · ");
  return (
    <div className={"pv-deal" + (highlight ? " hl" : "")}>
      <div className="pv-deal-top">
        <span className="pv-bubble">{WEATHER_EMOJI[condition] || "⚡"}</span>
        <div>
          <small>{lang === "en" ? "Live now" : "Şimdi aktif"}{wl ? ` · ${wl}` : ""}</small>
          <b>{title || (lang === "en" ? "Campaign title" : "Kampanya başlığı")}</b>
        </div>
      </div>
      {subtitle ? <p>{subtitle}</p> : null}
      <div className="pv-deal-foot">
        <span>{rewardLine}</span>
        {until ? <em>{lang === "en" ? `Ends ${until}` : `Bitiş ${until}`}</em> : null}
      </div>
    </div>
  );
}

/** "Seni özledik!" kartı. */
export function WelcomeBack({ rewardType, amount, expires, highlight }) {
  const lang = usePreviewLang();
  const n = amount || 1;
  const reward =
    rewardType === "stamps"
      ? lang === "en" ? `${n} gift stamps added to your card` : `Kartına ${n} hediye yaprak eklendi`
      : rewardType === "free_coffee"
        ? lang === "en" ? `${n} free coffee in your account` : itemText(`${n} ücretsiz {urun} hesabında`)
        : rewardType === "discount"
          ? lang === "en" ? `A ${n}% discount just for you` : `Sana özel %${n} indirim tanımlandı`
          : lang === "en" ? itemText("A coffee break would do you good {urun.emoji}") : itemText("Bir {urun} molası iyi gelir {urun.emoji}");
  return (
    <div className={"pv-welcome" + (highlight ? " hl" : "")}>
      <span className="pv-bubble">❤️</span>
      <div>
        <b>{lang === "en" ? "We missed you!" : "Seni özledik!"}</b>
        <p>{reward}</p>
        {expires ? <small>{lang === "en" ? `Valid until ${expires}` : `${expires} tarihine kadar geçerli`}</small> : null}
      </div>
      <span className="pv-chev">›</span>
    </div>
  );
}

/** Kilit ekranı bildirimi. */
export function PushNotice({ title, body, when }) {
  const lang = usePreviewLang();
  return (
    <div className="pv-push">
      <div className="pv-push-top">
        <span className="pv-appicon">K</span>
        <small>KOORDİNAT</small>
        <small className="pv-push-when">{when || (lang === "en" ? "now" : "şimdi")}</small>
      </div>
      <b>{title || (lang === "en" ? "Notification title" : "Bildirim başlığı")}</b>
      {body ? <p>{body}</p> : null}
    </div>
  );
}

/** Uygulama açılış ekranı (tam ekran görsel, zemin rengi). */
export function SplashScreen({ image, background }) {
  return (
    <div className="pv-splash" style={{ background: background || "#FFFFFF" }}>
      {image ? <img src={image} alt="" /> : <span>Görsel seçilmedi</span>}
    </div>
  );
}

/** Blog listesindeki yazı kartı. */
export function BlogCard({ title, excerpt, cover, highlight }) {
  const lang = usePreviewLang();
  return (
    <div className={"pv-blog" + (highlight ? " hl" : "")}>
      <div className="pv-blog-cover" style={bgImg(cover)} />
      <div>
        <b>{title || (lang === "en" ? "Post title" : "Yazı başlığı")}</b>
        {excerpt ? <p>{excerpt}</p> : null}
      </div>
    </div>
  );
}

/** QR okutma sonucu (uygulama) + kampanya şeridi. */
export function ScanResult({ stamps = 3, total = 10, added = 1, promoTitle, promoSub, promoHint }) {
  const lang = usePreviewLang();
  return (
    <div className="pv-scan">
      <b>{lang === "en" ? itemText("Your coffee was added! {urun.emoji}") : itemText("{Urun.poss2} eklendi! {urun.emoji}")}</b>
      <div className="pv-dots">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i < stamps ? (i >= stamps - added ? "on new" : "on") : ""} />
        ))}
      </div>
      {promoTitle ? (
        <div className="pv-promo">
          <b>🎉 {promoTitle}</b>
          {promoSub ? <p>{promoSub}</p> : null}
          {promoHint ? <small>{promoHint}</small> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Önizleme altındaki küçük açıklama satırı. */
export function PreviewNote({ children }) {
  return <p className="pv-caption">{children}</p>;
}
