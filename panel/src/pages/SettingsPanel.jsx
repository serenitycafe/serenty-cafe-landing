import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import PanelUsers from "../components/PanelUsers.jsx";
import { can, usePanelAccess } from "../lib/panelAccess";
import { getStoredTheme, setTheme } from "../lib/theme";
import GamesSettings from "./settings/GamesSettings.jsx";
import WheelSettings from "./settings/WheelSettings.jsx";
import { BirthdaySection, LoyaltySection } from "./settings/LoyaltySettings.jsx";
import { LoyaltyItemSection } from "./settings/LoyaltyItemSettings.jsx";
import VersionSettings from "./settings/VersionSettings.jsx";
import SiteSettings from "./settings/SiteSettings.jsx";
import AuditLog from "./settings/AuditLog.jsx";
import AdvancedSettings from "./settings/AdvancedSettings.jsx";
import SplashSettings from "./settings/SplashSettings.jsx";
import FalSettings from "./settings/FalSettings.jsx";
import CampaignSettings from "./settings/CampaignSettings.jsx";
import StaffNoteSettings from "./settings/StaffNoteSettings.jsx";
import "../styles/SettingsPanel.css";

// Tema seçenekleri — "Görünüm" sekmesi. Tercih cihaza (localStorage) yazılır,
// app_settings'e DEĞİL: bu panelin görünümüdür, mobil uygulamayı etkilemez.
const THEME_OPTIONS = [
  { key: "light", emoji: "☀️", label: "Açık", desc: "Aydınlık ortam / gündüz" },
  { key: "dark", emoji: "🌙", label: "Koyu", desc: "Loş ortam / akşam vardiyası" },
  { key: "system", emoji: "🖥", label: "Sistem", desc: "Cihaz ayarını izler" },
];

/**
 * Sekme listesi (Koordinat düzeni + Serenity ek modülleri).
 *
 * Benzer ayarlar tek ana sekmede toplanır; birden çok bölümü olan grupta altta
 * küçük bir alt sekme satırı çıkar. `tab` state'i ALT sekme anahtarını tutar →
 * ?sekme=games gibi bağlantılar doğrudan o bölümü açar.
 *
 * modules: alt sekmeyi GÖRMEK için gereken modüllerden biri (yoksa gizlenir;
 * null = herkese açık). Düzenleme yetkisi her bölümün içinde ayrıca denetlenir
 * (can(…, true) / canEditSetting).
 *
 * Sekme düzeni Koordinat ile aynı; Şirket & Site, Denetim Kaydı ve Gelişmiş Serenity eki.
 */
const TAB_GROUPS = [
  {
    key: "look",
    label: "Görünüm",
    subs: [
      { key: "appearance", label: "Panel Teması", modules: null },
      { key: "splash", label: "Açılış & Karşılama", modules: ["settings"] },
    ],
  },
  {
    key: "fun",
    label: "Oyun & Fal",
    subs: [
      { key: "games", label: "Oyunlar", modules: ["games", "analytics"] },
      { key: "fal", label: "Fal & Görev", modules: ["games", "settings"] },
      { key: "wheel", label: "Günün Çarkı", modules: ["wheel", "analytics"] },
    ],
  },
  {
    key: "loyalty",
    label: "Sadakat & Kampanya",
    subs: [
      { key: "loyalty", label: "Sadakat", modules: ["loyalty", "settings"] },
      { key: "birthday", label: "Doğum Günü", modules: ["loyalty", "settings"] },
      { key: "campaign", label: "Kampanya", modules: ["loyalty", "settings"] },
    ],
  },
  { key: "kasa", label: "Hatırlatma", subs: [{ key: "staff_note", label: "Hatırlatma Notu", modules: ["settings", "qr"] }] },
  { key: "version", label: "Sürüm", subs: [{ key: "version", label: "Sürüm", modules: ["settings"] }] },
  // Panel hesapları + modül yetkileri — yalnız yöneticiye görünür
  // (personel kendine/başkasına yetki veremez; sunucu da reddeder).
  {
    key: "panel_users",
    label: "Panel Kullanıcıları",
    adminOnly: true,
    subs: [{ key: "panel_users", label: "Panel Kullanıcıları", modules: null }],
  },
  // Serenity ek sekmeleri
  { key: "site", label: "Şirket & Site", subs: [{ key: "site", label: "Şirket & Site", modules: ["content", "settings"] }] },
  { key: "audit", label: "Denetim Kaydı", subs: [{ key: "audit", label: "Denetim Kaydı", modules: ["audit"] }] },
  { key: "advanced", label: "Gelişmiş", subs: [{ key: "advanced", label: "Gelişmiş", modules: ["settings"] }] },
];

function visibleGroups(access) {
  const isAdmin = access?.role === "admin";
  return TAB_GROUPS.filter((g) => !g.adminOnly || isAdmin)
    .map((g) => ({ ...g, subs: g.subs.filter((t) => !t.modules || can(access, t.modules)) }))
    .filter((g) => g.subs.length > 0);
}

const sekmeOf = (search) => new URLSearchParams(search).get("sekme");

export default function SettingsPanel() {
  const access = usePanelAccess();
  const isPanelAdmin = access?.role === "admin";
  const groups = visibleGroups(access);
  const location = useLocation();

  // ⚠️ Görebildiği ilk grubun ilk alt sekmesi — sabit bir anahtar YAZILMAZ.
  // ?sekme=games gibi bir bağlantı doğrudan o sekmeyi açar.
  const pick = (q) => (groups.some((g) => g.subs.some((t) => t.key === q)) ? q : groups[0].subs[0].key);
  const [tab, setTab] = useState(() => pick(sekmeOf(location.search)));
  // Sayfa açıkken başka bir ?sekme= bağlantısına gidilirse (ör. menüden) o sekmeye geç.
  useEffect(() => {
    const q = sekmeOf(location.search);
    if (q) setTab(pick(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const activeGroup = groups.find((g) => g.subs.some((t) => t.key === tab)) || groups[0];
  // Gruba geri dönünce en son bakılan alt sekme açılır.
  const lastSub = useRef({});
  lastSub.current[activeGroup.key] = tab;
  // Tema tercihi — anında uygulanır, "Kaydet" gerektirmez (yerel tercih).
  const [theme, setThemePref] = useState(getStoredTheme);

  function pickTheme(key) {
    setThemePref(setTheme(key));
  }

  return (
    <div className="wrap content-panel">
      <div className="page-head">
        <div>
          <h1>Uygulama Ayarları</h1>
          <p className="page-sub">Profil sayfasındaki menü öğelerini ve başlık metinlerini yönet.</p>
        </div>
      </div>

      {/* Sekmeler */}
      <div className="rv-tabs st-tabs" role="tablist">
        {groups.map((g) => (
          <button
            key={g.key}
            role="tab"
            aria-selected={activeGroup.key === g.key}
            className={"rv-tab" + (activeGroup.key === g.key ? " active" : "")}
            onClick={() => {
              const last = lastSub.current[g.key];
              setTab(g.subs.some((t) => t.key === last) ? last : g.subs[0].key);
            }}
          >
            {g.label}
          </button>
        ))}
      </div>
      {activeGroup.subs.length > 1 && (
        <div className="st-subtabs" role="tablist" aria-label={activeGroup.label}>
          {activeGroup.subs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              className={"st-subtab" + (tab === t.key ? " active" : "")}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* ============ GÖRÜNÜM (TEMA) ============ */}
      {tab === "appearance" && (
        <section className="content-section">
          <div className="content-head">
            <h2>Panel Teması</h2>
          </div>
          <p className="hint">
            Bu tercih yalnızca <b>bu cihazdaki yönetim panelini</b> etkiler; mobil uygulamaya ve diğer bilgisayarlara
            yansımaz. Seçim anında uygulanır, kaydetmeye gerek yoktur.
          </p>

          <div className="theme-grid">
            {THEME_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                className={"theme-card" + (theme === o.key ? " on" : "")}
                aria-pressed={theme === o.key}
                onClick={() => pickTheme(o.key)}
              >
                <span className="theme-card-emoji">{o.emoji}</span>
                <b>{o.label}</b>
                <span className="theme-card-desc">{o.desc}</span>
                {/* Minyatür önizleme: seçenek uygulanmadan önce nasıl görüneceği */}
                <span className={"theme-swatch theme-swatch-" + o.key}>
                  <i className="tsw-side" />
                  <span className="tsw-body">
                    <i className="tsw-line" />
                    <i className="tsw-line short" />
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ============ AÇILIŞ & KARŞILAMA ============ */}
      {tab === "splash" && <SplashSettings />}

      {/* ============ OYUN & FAL ============ */}
      {tab === "games" && <GamesSettings />}
      {tab === "fal" && <FalSettings />}
      {tab === "wheel" && <WheelSettings />}

      {/* ============ SADAKAT ============ */}
      {tab === "loyalty" && (
        <>
          <LoyaltySection />
          <LoyaltyItemSection />
        </>
      )}
      {tab === "birthday" && <BirthdaySection />}
      {tab === "campaign" && <CampaignSettings />}

      {/* ============ HATIRLATMA NOTU ============ */}
      {tab === "staff_note" && <StaffNoteSettings />}

      {/* ============ SÜRÜM (zorunlu güncelleme) ============ */}
      {tab === "version" && <VersionSettings />}

      {/* ============ ŞİRKET & SİTE ============ */}
      {tab === "site" && <SiteSettings />}

      {/* ============ PANEL KULLANICILARI (yalnız yönetici) ============ */}
      {isPanelAdmin && tab === "panel_users" && <PanelUsers />}

      {/* ============ DENETİM KAYDI ============ */}
      {tab === "audit" && <AuditLog />}

      {/* ============ GELİŞMİŞ ============ */}
      {tab === "advanced" && <AdvancedSettings />}
    </div>
  );
}
