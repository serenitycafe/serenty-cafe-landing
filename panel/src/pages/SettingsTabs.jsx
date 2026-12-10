import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import SettingsForm from "../components/SettingsForm.jsx";
import { BusinessInfoEditor, CompanyInfoEditor, validateBusinessInfo, validateCompanyInfo } from "../components/SiteInfo.jsx";
import { PageHead, Section } from "../components/ui.jsx";
import { getStoredTheme, setTheme } from "../lib/theme";
import { PlatformPair, SEMVER } from "./SettingsPanel.jsx";

// Ayarlar sayfasının sekmeleri (Gelişmiş = SettingsPanel, Panel Kullanıcıları,
// Denetim Kaydı ayrı dosyalarda).

const THEME_OPTS = [
  { key: "light", label: "Açık", icon: Sun, desc: "Açık yeşil zemin, beyaz kartlar" },
  { key: "dark", label: "Koyu", icon: Moon, desc: "Orman yeşili zemin" },
  { key: "system", label: "Sistem", icon: Monitor, desc: "Cihazın tercihini izler" },
];

export function AppearanceSettings() {
  const [pref, setPref] = useState(getStoredTheme);
  useEffect(() => {
    const on = (e) => setPref(e.detail);
    window.addEventListener("serenity-theme-change", on);
    return () => window.removeEventListener("serenity-theme-change", on);
  }, []);
  return (
    <>
      <PageHead sub="Panelin görünümü. Seçim yalnız bu cihazda saklanır; kasa tableti ve bilgisayar farklı tema kullanabilir." />
      <Section title="Panel teması">
        <div className="theme-picker" role="radiogroup" aria-label="Panel teması">
          {THEME_OPTS.map((o) => (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={pref === o.key}
              className={"theme-opt theme-" + o.key + (pref === o.key ? " on" : "")}
              onClick={() => setPref(setTheme(o.key))}
            >
              <span className="theme-swatch" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="theme-opt-txt">
                <b>
                  <o.icon size={15} aria-hidden="true" /> {o.label}
                </b>
                <small>{o.desc}</small>
              </span>
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

export function LoyaltySettings() {
  return (
    <>
      <PageHead sub="Huzur Kartı: her kahve bir yaprak, kart dolunca bir kahve bizden. Kasa QR sınırları, davet ve hediye kuralları." />
      <SettingsForm
        title="Huzur Kartı ve kasa QR kuralları"
        fields={[
          { key: "loyalty.stamp_goal", label: "Ücretsiz kahve için yaprak", type: "int", min: 1, max: 50, hint: "Uygulamada kart bu kadar yaprakla dolar." },
          { key: "loyalty.welcome_stamps", label: "Yeni üyeye hoş geldin yaprağı", type: "int", min: 0, max: 10 },
          { key: "loyalty.qr_ttl_seconds", label: "Kasa QR geçerlilik süresi (sn)", type: "int", min: 30, max: 900, is_public: false },
          { key: "loyalty.max_stamps_per_qr", label: "Tek QR ile en fazla yaprak", type: "int", min: 1, max: 10, is_public: false },
          { key: "loyalty.max_qr_per_day", label: "Müşteri başı günlük en fazla yaprak okutma", type: "int", min: 1, max: 100, is_public: false },
          { key: "loyalty.birthday_notification", label: "Doğum günü kutlama bildirimi", type: "bool", is_public: false, hint: "Doğum gününde sabah 10:00 civarı tek bildirim gider." },
        ]}
      />
      <SettingsForm
        title="Davet ve kahve hediyesi"
        fields={[
          { key: "referral.reward_stamps", label: "Davet ödülü (yaprak, iki tarafa)", type: "int", min: 0, max: 10, hint: "Davet edilen ilk kahvesini aldığında verilir." },
          { key: "referral.window_days", label: "Davet kodu girme süresi (gün)", type: "int", min: 1, max: 90 },
          { key: "gift.enabled", label: "Ücretsiz kahveyi arkadaşa hediye etme", type: "bool", hint: "Üye numarasıyla bir arkadaşın kartına kahve gönderilir." },
        ]}
      />
    </>
  );
}

export function VersionSettings() {
  return (
    <>
      <PageHead sub="Uygulamanın sürümü en düşük sürümün altındaysa kullanıcı mağazaya, güncellemeye yönlendirilir." />
      <SettingsForm
        title="Uygulama sürümü ve mağazalar"
        fields={[
          {
            key: "app.min_version",
            label: "Zorunlu güncelleme için en düşük sürüm",
            wide: true,
            validate: (v) => (["ios", "android"].every((k) => !v?.[k] || SEMVER.test(v[k])) ? null : "Sürüm 1.2.3 biçiminde olmalı."),
            render: (v, set, { disabled }) => (
              <div className="field">
                <span className="field-label">Zorunlu güncelleme için en düşük sürüm</span>
                <PlatformPair kind="version" value={v} onChange={set} disabled={disabled} />
              </div>
            ),
          },
          {
            key: "app.store_urls",
            label: "Mağaza bağlantıları",
            wide: true,
            validate: (v) => (["ios", "android"].every((k) => !v?.[k] || /^https:\/\//.test(v[k])) ? null : "Mağaza bağlantıları https:// ile başlamalı."),
            render: (v, set, { disabled }) => (
              <div className="field">
                <span className="field-label">Mağaza bağlantıları</span>
                <PlatformPair kind="url" value={v} onChange={set} disabled={disabled} />
              </div>
            ),
          },
        ]}
      />
    </>
  );
}

export function CompanyForm({ title = "Şirket bilgileri", sub } = {}) {
  return (
    <SettingsForm
      title={title}
      sub={
        sub ??
        "Veri sorumlusu kimliği: web sitesinin alt bilgisi, İletişim sayfası ve tüm yasal metinler (uygulamadakiler dahil) bu bilgilerle doldurulur. Boş alanlar sitede “[… girilecek]” olarak görünür."
      }
      fields={[
        {
          key: "company.info",
          label: "Şirket bilgileri",
          wide: true,
          validate: validateCompanyInfo,
          render: (v, set, { disabled }) => <CompanyInfoEditor value={v} onChange={set} disabled={disabled} />,
        },
      ]}
    />
  );
}

export function SiteSettings() {
  return (
    <>
      <PageHead sub="Web sitesinde (serenitycafetr.com) ve uygulamada görünen şirket ve işletme bilgileri. Kaydettiğin değişiklik siteye yaklaşık 1 dakikada yansır." />
      <CompanyForm />
      <SettingsForm
        title="İşletme bilgileri"
        sub="Uygulamanın ana sayfası, profil ve iletişim ekranlarında ve web sitesinde görünür: adres, telefon, çalışma saatleri, harita ve Instagram."
        fields={[
          {
            key: "business.info",
            label: "İşletme bilgileri",
            wide: true,
            validate: validateBusinessInfo,
            render: (v, set, { disabled }) => <BusinessInfoEditor value={v} onChange={set} disabled={disabled} />,
          },
        ]}
      />
    </>
  );
}
