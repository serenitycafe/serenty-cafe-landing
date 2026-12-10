import { useEffect, useRef, useState } from "react";
import { errText } from "../../lib/api";
import { useSettings } from "../../lib/hooks";
import { releaseReplaced, uploadImage as uploadMedia } from "../../lib/media";
import { canEditSetting, usePanelAccess } from "../../lib/panelAccess";
import { useToast } from "../../components/Toast.jsx";
import { LoadState, ReadOnlyNote } from "./shared.jsx";
import { itemText } from "../../lib/loyaltyItem";
import { ItemChips } from "../../components/ItemPlaceholders.jsx";

// Ayarlar → Görünüm › Açılış & Karşılama (Koordinat SettingsPanel "splash" sekmesi birebir).
//
//   splash.config      { image_url, duration_ms, background_color }  → mobil src/components/SplashOverlay.js
//   onboarding.config  { enabled, show_skip, auth_title, labels{swipe,continue,finish,skip}, slides[] }
//                      → mobil src/app/onboarding.js (+ giriş ekranı başlığı)
// Görseller Cloudflare R2'ye yüklenir (lib/media.js, modül "settings"); kaydedince
// değiştirilen/kaldırılan eski görseller R2'den bırakılır.

const BASE = import.meta.env.BASE_URL;

// Uygulamanın native açılış zemini (app.json expo-splash-screen backgroundColor).
const SPLASH_BG = "#193B24";
const DEFAULT_SPLASH = { image_url: "", duration_ms: 5000, background_color: SPLASH_BG };

// Uygulamaya gömülü karşılama sayfaları (src/app/onboarding.js) — kayıt yoksa bunlar görünür.
// Başlıkta **çift yıldız** arası vurgulu yazılır, Enter satır kırar.
// focus: görselin kırpılırken kadrajda tutulacak noktası (0–100 %).
const DEFAULT_ONBOARDING = {
  enabled: true,
  show_skip: true,
  auth_title: "Huzur Kartına hoş geldin",
  labels: { swipe: "Kaydır ve Başla", continue: "Devam", finish: "Başlayalım", skip: "Atla" },
  slides: [
    {
      title: "Acele etmeyenler\niçin bir **köşe**",
      text: "Şelalelerin ve defne ağaçlarının gölgesinde; taze kahve, ev yapımı lezzetler ve seni bekleyen sakin bir masa.",
      alt: "Harbiye'de defne ağaçları arasında Serenity Cafe",
    },
    {
      title: "Her fincan\n**özenle**",
      text: "Çekirdeklerimizi taze öğütüyor, her fincanı elde hazırlıyoruz. Serenity Latte’den defne-ıhlamura bütün menü cebinde.",
      alt: "Barista tezgâhında elde hazırlanan kahve",
    },
    {
      title: "Her {urun}\nbir **yaprak**",
      text: "Kasada kartını okut, yaprakları topla. Kart dolunca bir {urun} bizden; çark ve oyunlarla çok daha fazlası.",
      alt: "Huzur Kartı ve kahve fincanı",
    },
  ].map((s) => ({ ...s, image_url: "", video_url: "", focus: { x: 50, y: 50 } })),
};
// Görsel yüklenmemiş sayfada uygulamanın gömülü fotoğrafı görünür (aynı sırayla).
const BUNDLED_PHOTOS = ["s3", "s1", "s4"];

const ONBOARDING_LABEL_FIELDS = [
  { key: "swipe", label: "İlk sayfa (kaydırma)", max: 24 },
  { key: "continue", label: "Ara sayfa butonu", max: 20 },
  { key: "finish", label: "Son sayfa butonu", max: 20 },
  { key: "skip", label: "Atla bağlantısı", max: 12 },
];

// Uygulama en fazla 8 sayfa çizer; en az 2 sayfa olmalı.
const OB_MIN = 2;
const OB_MAX = 8;
const EMPTY_SLIDE = { image_url: "", video_url: "", title: "", text: "", alt: "", focus: { x: 50, y: 50 } };
// Uygulamadaki vurgu rengi (başlıktaki **kalın** kısım — theme.colors.primary).
const OB_BRAND_GREEN = "#2D5925";

const clampPct = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : 50);
const HEX6 = /^#[0-9a-f]{6}$/i;

function normalizeOnboarding(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const slides = Array.isArray(r.slides) ? r.slides : [];
  const l = r.labels && typeof r.labels === "object" ? r.labels : {};
  return {
    enabled: r.enabled !== false,
    show_skip: r.show_skip === undefined ? DEFAULT_ONBOARDING.show_skip : r.show_skip === true,
    auth_title: r.auth_title || DEFAULT_ONBOARDING.auth_title,
    labels: Object.fromEntries(Object.entries(DEFAULT_ONBOARDING.labels).map(([k, d]) => [k, l[k] || d])),
    slides: Array.from({ length: Math.max(OB_MIN, Math.min(OB_MAX, slides.length || DEFAULT_ONBOARDING.slides.length)) }, (_, i) => {
      const d = DEFAULT_ONBOARDING.slides[i] || EMPTY_SLIDE;
      return {
        image_url: slides[i]?.image_url || "",
        video_url: slides[i]?.video_url || "",
        title: slides[i]?.title || d.title,
        text: slides[i]?.text ?? d.text,
        alt: slides[i]?.alt || d.alt,
        focus: { x: clampPct(slides[i]?.focus?.x ?? 50), y: clampPct(slides[i]?.focus?.y ?? 50) },
      };
    }),
  };
}

// Uygulamadaki parseEmphasis ile aynı: "**kalın**" → <b>, \n → <br>. innerHTML YOK.
function renderEmphasis(input) {
  const parts = String(input || "").split("**");
  if (parts.length % 2 === 0) {
    const tail = parts.pop();
    parts[parts.length - 1] += `**${tail}`;
  }
  return parts.map((t, i) => {
    const lines = t.split("\n").flatMap((ln, j) => (j ? [<br key={`b${j}`} />, ln] : [ln]));
    return i % 2 ? <b key={i}>{lines}</b> : <span key={i}>{lines}</span>;
  });
}

export default function SplashSettings() {
  const toast = useToast();
  const access = usePanelAccess();
  const s = useSettings(["splash.config", "onboarding.config"]);
  const [splash, setSplash] = useState(DEFAULT_SPLASH);
  const [splashUploading, setSplashUploading] = useState(false);
  const [onboarding, setOnboarding] = useState(DEFAULT_ONBOARDING);
  // Hangi karşılama sayfasının görseli yükleniyor (index) — null = hiçbiri.
  const [obUploading, setObUploading] = useState(null);
  const [saving, setSaving] = useState(null);
  // Son KAYDEDİLMİŞ değerler: kaydedince değişen görselleri R2'den bırakmak için.
  const savedRef = useRef({});

  useEffect(() => {
    if (s.loading) return;
    const sp = s.values["splash.config"] || {};
    savedRef.current = { "splash.config": s.values["splash.config"], "onboarding.config": s.values["onboarding.config"] };
    setSplash({
      image_url: sp.image_url || "",
      duration_ms: sp.duration_ms ?? DEFAULT_SPLASH.duration_ms,
      background_color: sp.background_color || SPLASH_BG,
    });
    setOnboarding(normalizeOnboarding(s.values["onboarding.config"]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.loading]);

  if (s.loading || s.error) return <LoadState form={s} height={260} />;

  const canSplash = canEditSetting(access, "splash.config", !!s.rows["splash.config"]);
  const canOb = canEditSetting(access, "onboarding.config", !!s.rows["onboarding.config"]);

  // Dosya doğrulaması — iki yükleyicide ortak. Geçersizse toast + false.
  function validImage(file) {
    if (!file) return false;
    if (!file.type.startsWith("image/")) {
      toast.error("Lütfen bir resim dosyası seç.");
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Görsel 10 MB'den küçük olmalı.");
      return false;
    }
    return true;
  }

  async function uploadOnboarding(i, file) {
    if (!validImage(file)) return;
    setObUploading(i);
    try {
      const url = await uploadMedia(file, "settings", { id: "onboarding" });
      setOnboarding((o) => ({
        ...o,
        // Yeni görselde eski odak noktası anlamsız — ortaya döner.
        slides: o.slides.map((sl, j) => (j === i ? { ...sl, image_url: url, focus: { x: 50, y: 50 } } : sl)),
      }));
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setObUploading(null);
    }
  }

  async function uploadSplash(file) {
    if (!validImage(file)) return;
    setSplashUploading(true);
    try {
      const url = await uploadMedia(file, "splash", { id: "splash" });
      setSplash((v) => ({ ...v, image_url: url }));
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setSplashUploading(false);
    }
  }

  async function save(key, value, label, description) {
    setSaving(key);
    try {
      await s.save(key, value, { is_public: true, description });
      // Değiştirilen/kaldırılan görseller R2'den bırakılır; sunucu hâlâ kullanılan bir görsele dokunmaz.
      releaseReplaced(savedRef.current[key], value);
      savedRef.current = { ...savedRef.current, [key]: value };
      toast.success(label + " kaydedildi");
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSaving(null);
    }
  }

  const bg = HEX6.test(splash.background_color || "") ? splash.background_color : SPLASH_BG;

  return (
    <>
      {/* ============ AÇILIŞ EKRANI ============
          Uygulama açılırken gösterilen 9:16 görsel. Yüklenmezse zemin + Serenity logosu görünür. */}
      <section className="content-section">
        <div className="content-head">
          <h2>Açılış Ekranı</h2>
          <div className="content-actions">
            {canSplash && !!splash.image_url && (
              <button
                className="btn-secondary"
                onClick={() => {
                  if (window.confirm("Görsel kaldırılsın mı? Açılışta yalnızca logo görünür.")) {
                    setSplash((v) => ({ ...v, image_url: "" }));
                  }
                }}
              >
                Görseli Kaldır
              </button>
            )}
            {canSplash && (
              <button
                className="btn-primary"
                disabled={saving === "splash.config" || splashUploading}
                onClick={() =>
                  save(
                    "splash.config",
                    {
                      image_url: splash.image_url || "",
                      duration_ms: Math.max(1000, Math.min(10000, Number(splash.duration_ms) || 5000)),
                      background_color: bg,
                    },
                    "Açılış ekranı",
                    "Açılış ekranı görseli",
                  )
                }
              >
                {saving === "splash.config" ? "Kaydediliyor…" : "Kaydet"}
              </button>
            )}
          </div>
        </div>
        {!canSplash && <ReadOnlyNote keys={["splash.config"]} />}

        {/* ÖNİZLEME SOLDA SABİT, AYARLAR SAĞDA. */}
        <div className="splash-layout">
          <div className="splash-preview-col">
            <div className="splash-phone" style={{ background: bg }}>
              {splash.image_url ? (
                <img src={splash.image_url} alt="Açılış görseli önizleme" />
              ) : (
                <div className="splash-phone-empty">
                  <img src={`${BASE}logo-sm.png`} alt="" style={{ width: 64, height: 64, objectFit: "contain" }} />
                  <span>Yalnızca logo</span>
                </div>
              )}
            </div>
            <span className="splash-phone-cap">
              Telefonda böyle görünür · {(Number(splash.duration_ms) || 5000) / 1000}s
            </span>
          </div>

          <div className="splash-fields">
            {/* ⚠️ URL ALANI YOK — yalnızca dosya yükleme (yanlış adres açılışı sessizce boşaltırdı). */}
            <div className="splash-field">
              <span className="lnum-label">Görsel</span>
              <div className="splash-upload-row">
                <label className="btn-secondary upload-btn">
                  {splashUploading ? "Yükleniyor…" : splash.image_url ? "📤 Değiştir" : "📤 Görsel Yükle"}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={splashUploading || !canSplash}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      uploadSplash(f);
                    }}
                  />
                </label>
              </div>
              <span className="lnum-hint">
                <b>9:16 dikey</b> (ör. 1080×1920). Ekranı tam kaplar, kenarlardan birkaç piksel kırpılabilir — önemli
                öğeleri ortada tutun.
              </span>
            </div>

            {/* Açılış ekranının EN AZ ne kadar görüneceği. */}
            <div className="splash-field">
              <span className="lnum-label">Gösterim süresi</span>
              <div className="splash-inline">
                <input
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  disabled={!canSplash}
                  value={(Number(splash.duration_ms) || 5000) / 1000}
                  onChange={(e) => setSplash((v) => ({ ...v, duration_ms: Math.round(Number(e.target.value) * 1000) }))}
                  onBlur={(e) => {
                    // Kırpma onBlur'da: onChange'de kırpmak kutuyu silip yazmayı imkânsızlaştırıyordu.
                    const sec = Number(e.target.value);
                    const safe = Number.isFinite(sec) ? Math.max(1, Math.min(10, sec)) : 5;
                    setSplash((v) => ({ ...v, duration_ms: Math.round(safe * 1000) }));
                  }}
                />
                <span className="splash-unit">saniye</span>
              </div>
              <span className="lnum-hint">1–10 arası (varsayılan 5)</span>
            </div>

            {/* Görsel yüklenene kadar (ve görsel hiç yoksa) logonun arkasındaki renk. */}
            <div className="splash-field">
              <span className="lnum-label">Zemin rengi</span>
              <div className="splash-inline">
                <input
                  type="color"
                  className="splash-swatch"
                  value={bg}
                  disabled={!canSplash}
                  onChange={(e) => setSplash((v) => ({ ...v, background_color: e.target.value }))}
                  aria-label="Açılış zemin rengi"
                />
                <input
                  className="splash-hex"
                  value={splash.background_color || ""}
                  spellCheck={false}
                  placeholder={SPLASH_BG}
                  disabled={!canSplash}
                  onChange={(e) => setSplash((v) => ({ ...v, background_color: e.target.value }))}
                />
                {canSplash && splash.background_color !== SPLASH_BG && (
                  <button
                    className="btn-secondary"
                    onClick={() => setSplash((v) => ({ ...v, background_color: SPLASH_BG }))}
                    title={`Varsayılan: ${SPLASH_BG}`}
                  >
                    ↺
                  </button>
                )}
              </div>
              {/* ⚠️ GERÇEK BİR SINIR: ilk kareyi işletim sistemi derleme zamanındaki zeminle çizer. */}
              {splash.background_color !== SPLASH_BG && (
                <span className="lnum-hint splash-warn">
                  ⚠️ Varsayılan ({SPLASH_BG}) dışı renkte açılışın ilk anında kısa bir renk geçişi görünür — ilk kareyi
                  işletim sistemi koyu yeşil çiziyor.
                </span>
              )}
            </div>

            <p className="hint">
              Değişiklik kullanıcıya <b>bir sonraki açılışta</b> yansır: açılış ekranı ağı bekleyemediği için görsel
              cihazda önbellekten okunur.
            </p>
          </div>
        </div>
      </section>

      {/* ============ KARŞILAMA (ONBOARDING) ============
          Uygulamayı ilk kez açan (oturumu olmayan) kullanıcıya BİR KEZ gösterilir. */}
      <section className="content-section">
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Karşılama Ekranları</h3>
              <p className="settings-card-sub">
                İlk açılışta gösterilen tanıtım sayfaları (her biri dikey görselli) ve giriş ekranı başlığı.
              </p>
            </div>
            {canOb && (
              <button
                className="btn-primary"
                disabled={saving === "onboarding.config" || obUploading !== null}
                onClick={() =>
                  save(
                    "onboarding.config",
                    {
                      enabled: onboarding.enabled !== false,
                      show_skip: onboarding.show_skip === true,
                      auth_title: (onboarding.auth_title || "").trim(),
                      labels: Object.fromEntries(Object.entries(onboarding.labels).map(([k, v]) => [k, (v || "").trim()])),
                      slides: onboarding.slides.map((sl) => ({
                        image_url: sl.image_url || "",
                        video_url: /^https:\/\//i.test((sl.video_url || "").trim()) ? sl.video_url.trim() : "",
                        title: (sl.title || "").trim(),
                        text: (sl.text || "").trim(),
                        alt: (sl.alt || "").trim(),
                        focus: { x: clampPct(sl.focus?.x), y: clampPct(sl.focus?.y) },
                      })),
                    },
                    "Karşılama ekranları",
                    "Karşılama (onboarding) ekranları",
                  )
                }
              >
                {saving === "onboarding.config" ? "Kaydediliyor…" : "Kaydet"}
              </button>
            )}
          </div>
          {!canOb && <ReadOnlyNote keys={["onboarding.config"]} />}

          <fieldset disabled={!canOb} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <label className="toggle-row">
              <div className="toggle-info">
                <span className="toggle-label">Karşılama ekranlarını göster</span>
                <span className="toggle-desc">Kapalıyken yeni kullanıcı doğrudan giriş ekranına gider.</span>
              </div>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={onboarding.enabled !== false}
                  onChange={(e) => setOnboarding((o) => ({ ...o, enabled: e.target.checked }))}
                />
                <span className="slider" />
              </span>
            </label>

            <div className="field">
              <label>Giriş ekranı başlığı</label>
              <input
                type="text"
                maxLength={60}
                value={onboarding.auth_title}
                onChange={(e) => setOnboarding((o) => ({ ...o, auth_title: e.target.value }))}
              />
              <span className="field-hint">Apple / Google / E-posta ile devam butonlarının üstünde görünür.</span>
            </div>

            <label className="toggle-row">
              <div className="toggle-info">
                <span className="toggle-label">&ldquo;Atla&rdquo; bağlantısını göster</span>
                <span className="toggle-desc">Sağ üstte durur; kapalıyken kullanıcı sayfaları sırayla geçer.</span>
              </div>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={onboarding.show_skip === true}
                  onChange={(e) => setOnboarding((o) => ({ ...o, show_skip: e.target.checked }))}
                />
                <span className="slider" />
              </span>
            </label>

            <div className="ob-labels">
              {ONBOARDING_LABEL_FIELDS.map((lf) => (
                <div key={lf.key} className="field">
                  <label>{lf.label}</label>
                  <input
                    type="text"
                    maxLength={lf.max}
                    value={onboarding.labels[lf.key]}
                    onChange={(e) => setOnboarding((o) => ({ ...o, labels: { ...o.labels, [lf.key]: e.target.value } }))}
                  />
                </div>
              ))}
            </div>

            {onboarding.slides.map((sl, i) => {
              const isFirst = i === 0;
              const bundled = BUNDLED_PHOTOS[i];
              const patch = (p) =>
                setOnboarding((o) => ({ ...o, slides: o.slides.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
              return (
                <div key={i} className="splash-layout" style={{ marginTop: 24 }}>
                  <div className="splash-preview-col">
                    {/* Uygulamadaki düzenin küçültülmüşü. Fotoğrafa TIKLAMAK odak noktasını seçer. */}
                    <div className="ob-phone">
                      <div
                        className="ob-phone-img"
                        title={sl.image_url ? "Odak noktası için tıklayın" : undefined}
                        onClick={(e) => {
                          if (!sl.image_url || !canOb) return;
                          const r = e.currentTarget.getBoundingClientRect();
                          patch({
                            focus: {
                              x: clampPct(((e.clientX - r.left) / r.width) * 100),
                              y: clampPct(((e.clientY - r.top) / r.height) * 100),
                            },
                          });
                        }}
                      >
                        {sl.image_url ? (
                          <>
                            <img
                              src={sl.image_url}
                              alt={sl.alt || `Sayfa ${i + 1} önizleme`}
                              style={{ objectPosition: `${sl.focus.x}% ${sl.focus.y}%` }}
                            />
                            <span className="ob-focus-dot" style={{ left: `${sl.focus.x}%`, top: `${sl.focus.y}%` }} />
                          </>
                        ) : bundled ? (
                          <img src={`${BASE}app-images/${bundled}.webp`} alt={sl.alt || `Sayfa ${i + 1} önizleme`} />
                        ) : (
                          <div className="splash-phone-empty">
                            <span className="splash-phone-logo">☕</span>
                            <span>Görsel yok — logo görünür</span>
                          </div>
                        )}
                        <span className="ob-phone-fade" />
                      </div>
                      <div className="ob-phone-text">
                        <p className="ob-phone-title" style={{ "--ob-bold": OB_BRAND_GREEN }}>
                          {renderEmphasis(itemText(sl.title))}
                        </p>
                        {!!sl.text && <p className="ob-phone-body">{itemText(sl.text)}</p>}
                      </div>
                      <div className="ob-phone-dots">
                        {onboarding.slides.map((_, j) => (
                          <span key={j} className={j === i ? "on" : ""} />
                        ))}
                      </div>
                      {isFirst && onboarding.slides.length > 1 ? (
                        <div className="ob-phone-btn ob-phone-swipe">
                          <span className="ob-knob">
                            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                              <path d="M5 20C5 12 10 6 19 4c0 9-5 14-12 14" fill="none" stroke="#2D5925" strokeWidth="2.2" strokeLinecap="round" />
                            </svg>
                          </span>
                          <span className="ob-swipe-label">{onboarding.labels.swipe}</span>
                          <span className="ob-arrows"><i style={{ opacity: 0.35 }}>›</i><i style={{ opacity: 0.6 }}>›</i><i>›</i></span>
                        </div>
                      ) : (
                        <div className="ob-phone-btn">
                          {i === onboarding.slides.length - 1 ? onboarding.labels.finish : onboarding.labels.continue}
                        </div>
                      )}
                    </div>
                    <span className="splash-phone-cap">
                      Sayfa {i + 1}
                      {isFirst ? " · karşılama" : ""}
                    </span>
                  </div>
                  <div className="splash-fields">
                    <div className="splash-field">
                      <span className="lnum-label">Görsel</span>
                      <div className="splash-upload-row">
                        <label className="btn-secondary upload-btn">
                          {obUploading === i ? "Yükleniyor…" : sl.image_url ? "📤 Değiştir" : "📤 Görsel Yükle"}
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            disabled={obUploading !== null}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              uploadOnboarding(i, f);
                            }}
                          />
                        </label>
                        {!!sl.image_url && (
                          <button className="btn-secondary" onClick={() => patch({ image_url: "", focus: { x: 50, y: 50 } })}>
                            Kaldır
                          </button>
                        )}
                        {!isFirst && onboarding.slides.length > OB_MIN && (
                          <button
                            className="btn-secondary"
                            disabled={obUploading !== null}
                            onClick={() => {
                              if (!window.confirm(`Sayfa ${i + 1} silinsin mi?`)) return;
                              setOnboarding((o) => ({ ...o, slides: o.slides.filter((_, j) => j !== i) }));
                            }}
                          >
                            Sayfayı Sil
                          </button>
                        )}
                      </div>
                      <span className="lnum-hint">
                        <b>Dikey 9:16</b> (ör. 1080×1920). Ekranın üst ~%55&apos;ini kaplar, alt kısmın üzerine krem panel
                        biner — konuyu görselin <b>üst yarısında</b> tutun. Önizlemede fotoğrafa <b>tıklayarak</b>{" "}
                        kadrajda kalacak noktayı (tabela, eller, bardak) seçin — şu an %{sl.focus.x} / %{sl.focus.y}.
                        {bundled && !sl.image_url && <> Görsel yoksa uygulamanın <b>hazır fotoğrafı</b> görünür.</>} Başlıkta{" "}
                        <code>**…**</code> içindeki kısım <b style={{ color: OB_BRAND_GREEN }}>yeşil</b> renkte yazılır.
                      </span>
                    </div>
                    <div className="field">
                      <label>Başlık</label>
                      <textarea rows={2} maxLength={70} value={sl.title} onChange={(e) => patch({ title: e.target.value })} />
                      <span className="field-hint">
                        <code>**kelime**</code> kalın yazılır, Enter satırı kırar.
                      </span>
                    </div>
                    <div className="field">
                      <label>Arka plan videosu (isteğe bağlı)</label>
                      <input
                        type="url"
                        placeholder="https://…/karsilama.mp4"
                        value={sl.video_url || ""}
                        onChange={(e) => patch({ video_url: e.target.value })}
                      />
                      <span className="field-hint">
                        Sessiz ve döngülü oynar; fotoğraf poster olarak kalır.
                        <b> MP4 (H.264), dikey, ≤ 3 MB</b> önerilir. Yalnız <code>https://</code> bağlantıları kabul edilir.
                      </span>
                    </div>
                    <div className="field">
                      <label>Görsel açıklaması (ekran okuyucu)</label>
                      <input type="text" maxLength={120} value={sl.alt} onChange={(e) => patch({ alt: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>Açıklama (isteğe bağlı)</label>
                      <input type="text" maxLength={160} value={sl.text} onChange={(e) => patch({ text: e.target.value })} />
                      <ItemChips />
                    </div>
                  </div>
                </div>
              );
            })}

            {onboarding.slides.length < OB_MAX && (
              <button
                className="btn-secondary"
                style={{ marginTop: 24 }}
                disabled={obUploading !== null}
                onClick={() =>
                  setOnboarding((o) => ({ ...o, slides: [...o.slides, { ...EMPTY_SLIDE, title: "Yeni **Sayfa**" }] }))
                }
              >
                + Sayfa Ekle ({onboarding.slides.length}/{OB_MAX})
              </button>
            )}
          </fieldset>

          <p className="hint">
            Değişiklik <b>yeni kurulumlarda</b> ve henüz karşılamayı görmemiş kullanıcılarda görünür; görseller cihazda
            önbelleğe alınır.
          </p>
        </div>
      </section>
    </>
  );
}
