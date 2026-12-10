// =============================================================================
// Akıllı Modüller — büyüme modüllerinin aç/kapa + ayar merkezi
// =============================================================================
// HEPSİ VARSAYILAN KAPALI. (Dil desteği modül değil: hep açık, cihaz diline göre.
// Hava kampanyaları Otomasyonlar'ın içinde; Kişisel Anasayfa kaldırıldı.) Bir modül kapalıyken yalnız açıklaması ve anahtarı
// görünür; açılınca ayrıntıları (ayarlar, listeler, istatistikler) açılır ve
// uygulamada çalışmaya başlar. Sunucu tarafı da kapalı modülde hiçbir şey
// yapmaz (serentycafe-app/supabase/migrations/20261212100200_smart_modules.sql).
//
// Sekme seçimi ?modul=<anahtar> ile adreste tutulur (yer imi / geri tuşu).
// =============================================================================
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useToast } from "../components/Toast.jsx";
import { fetchModuleStates, useModuleSetting } from "../components/smart/useModuleSetting.js";
import { itemText } from "../lib/loyaltyItem";

const ChurnModule = lazy(() => import("../components/smart/ChurnModule.jsx"));
const ContentCalendarModule = lazy(() => import("../components/smart/ContentCalendarModule.jsx"));
const AutomationsModule = lazy(() => import("../components/smart/AutomationsModule.jsx"));

export const MODULES = [
  {
    key: "churn", section: "smart.churn", icon: "💔", label: "Kayıp Tahmini",
    title: "Müşteri Kaybı Tahmini (Churn)",
    get desc() { return itemText("Ziyaret sıklığı düşen müdavimleri her gece tespit eder, risk puanı verir ve \"Seni özledik\" kampanyası (ücretsiz {urun} / indirim kuponu) önerir."); },
    Comp: ChurnModule,
  },
  {
    key: "calendar", section: "smart.content_calendar", icon: "🗓️", label: "İçerik Takvimi",
    title: "İçerik Takvimi & Zamanlanmış Yayın",
    desc: "Google Takvim gibi: dilediğin güne/saate zamanlanmış bildirim, açılış ekranı görseli, anasayfa kartı, hikâye kartı ya da Journal yazısı ekle; tek seferlik veya her gün / hafta / ay / yıl tekrarlı. Zamanı gelince kendiliğinden yayınlanır, süresi bitince kalkar.",
    Comp: ContentCalendarModule,
  },
  {
    key: "automation", section: "smart.automations", icon: "⚡", label: "Otomasyonlar",
    title: "Otomasyon Akışları",
    get desc() { return itemText("Tetikleyiciye bağlı otomatik kampanyalar tek yerde: müşteri akışları (hoş geldin, “kartının dolmasına 1 kaldı ve 5 gündür gelmedin”, geri kazanma, ücretsiz {urun} hakkı hatırlatma) ve hava durumu tetikleyicileri (yağmur, kar, soğuk, sıcak). Yaprak / ücretsiz {urun} / indirim hediyesi ya da yalnız bildirim; metinleri ve kampanyaları AI hazırlayabilir."); },
    Comp: AutomationsModule,
  },
];

function ModuleTab({ mod, initial, states, onStateChange }) {
  const toast = useToast();
  const raw = useModuleSetting(mod.section, initial);
  // Her kayıt üst duruma da yazılır: sekme değişip geri gelince (yeniden
  // bağlanma) en son kaydedilen ayar görünsün.
  const rawSave = raw.save;
  const save = useCallback(
    async (next) => {
      const v = await rawSave(next);
      onStateChange(mod.section, v);
      return v;
    },
    [rawSave, onStateChange, mod.section],
  );
  const setting = { ...raw, save };
  const enabled = setting.saved.enabled === true;
  const [busy, setBusy] = useState(false);

  const toggle = async (on) => {
    if (busy) return;
    if (!on && !window.confirm(`"${mod.label}" modülü kapatılsın mı? Uygulamada hemen devre dışı kalır; ayarların silinmez.`)) return;
    setBusy(true);
    try {
      // Açma/kapama yalnız "enabled"ı değiştirir; düzenlenmiş ama kaydedilmemiş
      // alanlar kaydedilmiş hâlleriyle yazılır (sessizce kaydedilmesinler).
      const pending = setting.dirty ? setting.value : null;
      await setting.save({ ...setting.saved, enabled: on });
      if (pending) setting.setValue({ ...pending, enabled: on });
      toast.success(`${mod.label} ${on ? "açıldı" : "kapatıldı"}`);
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    } finally {
      setBusy(false);
    }
  };

  const Comp = mod.Comp;
  return (
    <>
      <section className="content-section sm-hero">
        <div className="sm-hero-row">
          <div className="sm-hero-ic" aria-hidden>{mod.icon}</div>
          <div className="sm-hero-text">
            <h2>{mod.title}</h2>
            <p>{mod.desc}</p>
          </div>
          <label className="sm-hero-toggle" title={enabled ? "Açık" : "Kapalı"}>
            <span className={"sm-state " + (enabled ? "on" : "off")}>{enabled ? "AÇIK" : "KAPALI"}</span>
            <span className="switch">
              <input
                type="checkbox"
                checked={enabled}
                disabled={busy}
                onChange={(e) => toggle(e.target.checked)}
                aria-label={`${mod.label} modülü`}
              />
              <span className="slider" />
            </span>
          </label>
        </div>
        {!enabled && (
          <p className="sm-off-note">
            Modül kapalı — uygulamada görünmez ve sunucu tarafında hiçbir iş yapmaz. Ayrıntılar açıldığında görünür.
          </p>
        )}
      </section>
      {enabled && (
        <Suspense fallback={<div className="skeleton-block" style={{ height: 220 }} />}>
          <Comp setting={setting} states={states} onStateChange={onStateChange} />
        </Suspense>
      )}
    </>
  );
}

export default function SmartModulesPanel() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [states, setStates] = useState(null);
  // Eski yer imleri: ?modul=weather → Otomasyonlar > Hava tetikleyicileri;
  // ?modul=personal (kaldırıldı) → ilk modül.
  const modKey = params.get("modul") === "weather" ? "automation" : params.get("modul");
  const active = MODULES.find((m) => m.key === modKey) || MODULES[0];
  useEffect(() => {
    if (params.get("modul") === "weather") setParams({ modul: "automation", sekme: "hava" }, { replace: true });
  }, [params, setParams]);

  // ⚠️ useToast() her render'da YENİ nesne döner — bağımlılık olursa sonsuz
  // yeniden yükleme. Ref'ten okunur (BlogPanel ile aynı desen).
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const load = useCallback(async () => {
    try {
      setStates(await fetchModuleStates());
    } catch (e) {
      toastRef.current.error("Modüller yüklenemedi: " + e.message);
      setStates({});
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const onStateChange = useCallback((section, value) => {
    setStates((s) => ({ ...s, [section]: value }));
  }, []);

  return (
    <div className="wrap content-panel sm-page">
      <div className="page-head">
        <div>
          <h1>Akıllı Modüller</h1>
          <p className="page-sub">
            Büyüme özellikleri. Hepsi varsayılan olarak kapalıdır; açtığın modül uygulamada çalışmaya başlar ve
            ayrıntıları burada görünür.
          </p>
        </div>
      </div>

      <div className="rv-tabs st-tabs" role="tablist">
        {MODULES.map((m) => {
          const on = states?.[m.section]?.enabled === true;
          return (
            <button
              key={m.key}
              role="tab"
              aria-selected={active.key === m.key}
              className={"rv-tab" + (active.key === m.key ? " active" : "")}
              onClick={() => setParams({ modul: m.key }, { replace: true })}
            >
              <span aria-hidden>{m.icon}</span> {m.label}
              <span className={"sm-dot " + (on ? "on" : "off")} title={on ? "Açık" : "Kapalı"} />
            </button>
          );
        })}
      </div>

      {states === null ? (
        <div className="skeleton-block" style={{ height: 260 }} />
      ) : (
        <ModuleTab
          key={active.key}
          mod={active}
          initial={states[active.section]}
          states={states}
          onStateChange={onStateChange}
        />
      )}
    </div>
  );
}
