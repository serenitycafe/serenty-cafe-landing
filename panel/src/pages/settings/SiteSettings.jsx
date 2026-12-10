import { LoadState, ReadOnlyNote, SaveButton, useSettingsForm } from "./shared.jsx";

// Ayarlar → Şirket & Site (Serenity ek modülü). app_settings: company.info ve
// business.info — web sitesi (serenitycafetr.com), uygulama ve yasal metinler
// bu bilgilerle doldurulur. Modül: content (ya da settings).

const COMPANY_FIELDS = [
  ["legalName", "Ticari unvan / ad soyad", 160, "Vergi levhasındaki tam ad (şahıs işletmesi: Ad Soyad)"],
  ["tradeName", "İşletme adı", 80, "Serenity Cafe"],
  ["address", "Açık adres", 240, "Tebligata elverişli adres"],
  ["taxOffice", "Vergi dairesi", 80, "Antakya"],
  ["taxNumber", "Vergi / T.C. kimlik numarası", 11, "10 veya 11 hane"],
  ["email", "E-posta", 120, "KVKK ve hesap silme talepleri bu adrese gelir"],
  ["phone", "Telefon", 30, "0551 706 31 31"],
  ["siteUrl", "Web sitesi adresi", 120, "https://serenitycafetr.com"],
  ["appName", "Uygulama adı", 60, "Serenity Cafe"],
];
const WIDE_COMPANY = new Set(["legalName", "address"]);

const INFO_FIELDS = [
  ["name", "İşletme adı", 60],
  ["slogan", "Slogan", 120],
  ["phone", "Telefon (görünen)", 30, "0551 706 31 31"],
  ["phoneTel", "Telefon bağlantısı", 40, "tel:+905517063131"],
  ["region", "Bölge", 80, "Harbiye, Defne / Hatay"],
  ["address", "Adres", 200],
  ["mapsUrl", "Harita bağlantısı", 300, "https://maps.app.goo.gl/…"],
  ["instagram", "Instagram kullanıcı adı", 60],
  ["instagramUrl", "Instagram bağlantısı", 300, "https://www.instagram.com/…"],
];
const WIDE_INFO = new Set(["slogan", "address"]);

function validateCompany(v) {
  if (!v || typeof v !== "object") return "Şirket bilgileri boş olamaz.";
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return "E-posta adresi geçerli değil.";
  if (v.taxNumber && !/^[0-9]{10,11}$/.test(v.taxNumber)) return "Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalı.";
  if (v.siteUrl && !/^https:\/\/[^\s/]+/.test(v.siteUrl)) return "Web sitesi adresi https:// ile başlamalı.";
  return null;
}

function validateBusiness(v) {
  if (!v || typeof v !== "object") return "İşletme bilgileri boş olamaz.";
  if (!String(v.name || "").trim()) return "İşletme adı zorunlu.";
  if (v.phoneTel && !/^tel:\+?[0-9]{6,15}$/.test(v.phoneTel)) return "Telefon bağlantısı tel:+90… biçiminde olmalı.";
  for (const k of ["mapsUrl", "instagramUrl"]) if (v[k] && !/^https:\/\//.test(v[k])) return "Bağlantılar https:// ile başlamalı.";
  if ((v.hours || []).some((h) => !String(h.day || "").trim() || !String(h.time || "").trim())) return "Çalışma saatlerinde boş satır bırakma.";
  return null;
}

const obj = (v) => (v && typeof v === "object" ? v : {});

function CompanyCard() {
  const f = useSettingsForm([{ key: "company.info", def: {}, description: "Şirket bilgileri" }]);
  if (f.loading || f.error) return <LoadState form={f} height={320} />;
  const v = obj(f.draft["company.info"]);
  const lock = !f.editable("company.info") || f.saving;
  const set = (patch) => f.set("company.info", { ...v, ...patch });

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Şirket Bilgileri</h3>
          <p className="settings-card-sub">
            Veri sorumlusu kimliği: web sitesinin alt bilgisi, İletişim sayfası ve tüm yasal metinler (uygulamadakiler
            dahil) bu bilgilerle doldurulur. Boş alanlar sitede “[… girilecek]” olarak görünür.
          </p>
        </div>
        {f.canEdit && (
          <SaveButton
            saving={f.saving}
            onClick={() => f.save("Şirket bilgileri", { validate: (d) => validateCompany(d["company.info"]) })}
          />
        )}
      </div>
      {!f.canEdit && <ReadOnlyNote keys={["company.info"]} />}
      <div className="settings-grid-2">
        {COMPANY_FIELDS.map(([k, label, max, ph]) => (
          <div key={k} className={"field" + (WIDE_COMPANY.has(k) ? " st-span-2" : "")}>
            <label htmlFor={`co-${k}`}>{label}</label>
            <input
              id={`co-${k}`}
              value={v[k] || ""}
              maxLength={max}
              placeholder={ph}
              disabled={lock}
              inputMode={k === "taxNumber" ? "numeric" : k === "email" ? "email" : undefined}
              onChange={(e) => set({ [k]: k === "taxNumber" ? e.target.value.replace(/\D/g, "") : e.target.value })}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function BusinessCard() {
  const f = useSettingsForm([{ key: "business.info", def: {}, description: "İşletme bilgileri" }]);
  if (f.loading || f.error) return <LoadState form={f} height={320} />;
  const v = obj(f.draft["business.info"]);
  const hours = Array.isArray(v.hours) ? v.hours : [];
  const lock = !f.editable("business.info") || f.saving;
  const set = (patch) => f.set("business.info", { ...v, ...patch });
  const setHour = (i, patch) => set({ hours: hours.map((h, j) => (j === i ? { ...h, ...patch } : h)) });

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>İşletme Bilgileri</h3>
          <p className="settings-card-sub">
            Uygulamanın ana sayfası, profil ve iletişim ekranlarında ve web sitesinde görünür: adres, telefon, çalışma
            saatleri, harita ve Instagram.
          </p>
        </div>
        {f.canEdit && (
          <SaveButton
            saving={f.saving}
            onClick={() => f.save("İşletme bilgileri", { validate: (d) => validateBusiness(d["business.info"]) })}
          />
        )}
      </div>
      {!f.canEdit && <ReadOnlyNote keys={["business.info"]} />}
      <div className="settings-grid-2">
        {INFO_FIELDS.map(([k, label, max, ph]) => (
          <div key={k} className={"field" + (WIDE_INFO.has(k) ? " st-span-2" : "")}>
            <label htmlFor={`bi-${k}`}>{label}</label>
            <input
              id={`bi-${k}`}
              value={v[k] || ""}
              maxLength={max}
              placeholder={ph}
              disabled={lock}
              onChange={(e) => set({ [k]: e.target.value })}
            />
          </div>
        ))}
      </div>

      <div className="settings-subhead">Çalışma saatleri</div>
      <div className="st-hours">
        {hours.length === 0 && <p className="hint" style={{ margin: "8px 0 0" }}>Henüz satır yok.</p>}
        {hours.map((h, i) => (
          <div key={i} className="st-hours-row">
            <input
              aria-label="Gün"
              value={h.day || ""}
              maxLength={40}
              placeholder="Hafta içi"
              disabled={lock}
              onChange={(e) => setHour(i, { day: e.target.value })}
            />
            <input
              aria-label="Saat"
              value={h.time || ""}
              maxLength={40}
              placeholder="08:00 – 00:00"
              disabled={lock}
              onChange={(e) => setHour(i, { time: e.target.value })}
            />
            {!lock && (
              <button
                type="button"
                className="mini-btn danger"
                aria-label="Satırı sil"
                onClick={() => set({ hours: hours.filter((_, j) => j !== i) })}
              >
                ✕
              </button>
            )}
          </div>
        ))}
        {!lock && (
          <button type="button" className="btn-secondary st-hours-add" onClick={() => set({ hours: [...hours, { day: "", time: "" }] })}>
            + Satır Ekle
          </button>
        )}
      </div>
    </div>
  );
}

export default function SiteSettings() {
  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Şirket & Site</h2>
      </div>
      <p className="hint">
        Web sitesinde (serenitycafetr.com) ve uygulamada görünen şirket ve işletme bilgileri. Kaydettiğin değişiklik
        siteye yaklaşık 1 dakikada yansır.
      </p>
      <CompanyCard />
      <BusinessCard />
    </section>
  );
}
