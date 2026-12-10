import { Plus, Trash2 } from "lucide-react";
import { Field } from "./ui.jsx";

// İşletme (business.info) ve şirket (company.info) bilgisi düzenleyicileri.
// Ayarlar → Şirket & Site ve Yasal metinler sayfası kullanır.

/* ---------- İşletme bilgileri (business.info) ---------- */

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

export function validateBusinessInfo(v) {
  if (!v || typeof v !== "object") return "İşletme bilgileri boş olamaz.";
  if (!String(v.name || "").trim()) return "İşletme adı zorunlu.";
  if (v.phoneTel && !/^tel:\+?[0-9]{6,15}$/.test(v.phoneTel)) return "Telefon bağlantısı tel:+90… biçiminde olmalı.";
  for (const k of ["mapsUrl", "instagramUrl"]) if (v[k] && !/^https:\/\//.test(v[k])) return "Bağlantılar https:// ile başlamalı.";
  if ((v.hours || []).some((h) => !String(h.day || "").trim() || !String(h.time || "").trim())) return "Çalışma saatlerinde boş satır bırakma.";
  return null;
}

export function BusinessInfoEditor({ value, onChange, disabled }) {
  const v = value && typeof value === "object" ? value : {};
  const hours = Array.isArray(v.hours) ? v.hours : [];
  const set = (patch) => onChange({ ...v, ...patch });
  const setHour = (i, patch) => set({ hours: hours.map((h, j) => (j === i ? { ...h, ...patch } : h)) });
  return (
    <div className="sub-fieldset">
      <div className="form-grid">
        {INFO_FIELDS.map(([k, label, max, ph]) => (
          <Field key={k} label={label} id={`bi-${k}`} className={k === "address" || k === "slogan" ? "span-2" : ""}>
            <input id={`bi-${k}`} value={v[k] || ""} maxLength={max} placeholder={ph} disabled={disabled} onChange={(e) => set({ [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="field">
        <span className="field-label">Çalışma saatleri</span>
        <div className="hours-list">
          {hours.map((h, i) => (
            <div key={i} className="hours-row">
              <input aria-label="Gün" value={h.day || ""} maxLength={40} placeholder="Hafta içi" disabled={disabled} onChange={(e) => setHour(i, { day: e.target.value })} />
              <input aria-label="Saat" value={h.time || ""} maxLength={40} placeholder="08:00 – 00:00" disabled={disabled} onChange={(e) => setHour(i, { time: e.target.value })} />
              <button type="button" className="icon-btn danger" aria-label="Satırı sil" disabled={disabled} onClick={() => set({ hours: hours.filter((_, j) => j !== i) })}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {!disabled && (
            <button type="button" className="mini-btn" onClick={() => set({ hours: [...hours, { day: "", time: "" }] })}>
              <Plus size={13} aria-hidden="true" /> Satır ekle
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Şirket bilgileri (company.info) ---------- */

export const COMPANY_FIELDS = [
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

export function validateCompanyInfo(v) {
  if (!v || typeof v !== "object") return "Şirket bilgileri boş olamaz.";
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return "E-posta adresi geçerli değil.";
  if (v.taxNumber && !/^[0-9]{10,11}$/.test(v.taxNumber)) return "Vergi numarası 10, T.C. kimlik numarası 11 haneli olmalı.";
  if (v.siteUrl && !/^https:\/\/[^\s/]+/.test(v.siteUrl)) return "Web sitesi adresi https:// ile başlamalı.";
  return null;
}

export function CompanyInfoEditor({ value, onChange, disabled }) {
  const v = value && typeof value === "object" ? value : {};
  const set = (patch) => onChange({ ...v, ...patch });
  return (
    <div className="sub-fieldset">
      <div className="form-grid">
        {COMPANY_FIELDS.map(([k, label, max, ph]) => (
          <Field key={k} label={label} id={`co-${k}`} className={k === "address" || k === "legalName" ? "span-2" : ""}>
            <input
              id={`co-${k}`}
              value={v[k] || ""}
              maxLength={max}
              placeholder={ph}
              disabled={disabled}
              inputMode={k === "taxNumber" ? "numeric" : k === "email" ? "email" : undefined}
              onChange={(e) => set({ [k]: k === "taxNumber" ? e.target.value.replace(/\D/g, "") : e.target.value })}
            />
          </Field>
        ))}
      </div>
    </div>
  );
}

