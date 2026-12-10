// Biçimlendirme yardımcıları. Saatler Türkiye saatine (Europe/Istanbul, UTC+3) göre gösterilir.

export const TZ = "Europe/Istanbul";
const TR_OFFSET_MS = 3 * 60 * 60 * 1000; // Türkiye sabit UTC+3
const DAY_MS = 24 * 60 * 60 * 1000;

export const isNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
export const fmt = (n) => (isNum(n) ? Number(n).toLocaleString("tr-TR") : "—");
export const fmtPct = (n, digits = 1) =>
  isNum(n) ? "%" + Number(n).toLocaleString("tr-TR", { maximumFractionDigits: digits }) : "—";
export const fmtTL = (n) =>
  isNum(n) ? "₺" + Number(n).toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : "—";

export const fmtDateTime = (v, opts = {}) =>
  v
    ? new Date(v).toLocaleString("tr-TR", {
        timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", ...opts,
      })
    : "—";
export const fmtDate = (v, opts = {}) =>
  v ? new Date(v).toLocaleDateString("tr-TR", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", ...opts }) : "—";
export const fmtTime = (v) =>
  v ? new Date(v).toLocaleTimeString("tr-TR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—";

// TR takvim günü "YYYY-MM-DD"
export const trYmd = (ms) => new Date(ms + TR_OFFSET_MS).toISOString().slice(0, 10);
export const todayYmd = () => trYmd(Date.now());
export const ymdAdd = (ymd, n) => trYmd(Date.parse(`${ymd}T00:00:00Z`) - TR_OFFSET_MS + n * DAY_MS);
export const dayStartMs = (ymd) => Date.parse(`${ymd}T00:00:00Z`) - TR_OFFSET_MS;
export const dayStartIso = (ymd) => new Date(dayStartMs(ymd)).toISOString();
export const dayEndIso = (ymd) => new Date(dayStartMs(ymd) + DAY_MS - 1).toISOString();

// "YYYY-MM-DD" → "12 Eki"
export const fmtDayKey = (ymd, opts) =>
  ymd
    ? new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`).toLocaleDateString("tr-TR", {
        timeZone: "UTC", day: "numeric", month: "short", ...opts,
      })
    : "—";

// "bugün 14:21", "dün 03:17", "12 Eki 2026 03:17"
export function fmtRel(v) {
  if (!v) return "—";
  const ms = new Date(v).getTime();
  const d = trYmd(ms);
  const hm = fmtTime(v);
  if (d === todayYmd()) return `bugün ${hm}`;
  if (d === ymdAdd(todayYmd(), -1)) return `dün ${hm}`;
  return fmtDateTime(v);
}

// "3 dk önce", "2 sa önce", "5 gün önce"
export function fmtAgo(v) {
  if (!v) return "—";
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} gün önce`;
  return fmtDate(v);
}

/** timestamptz → <input type="datetime-local"> değeri (TR saati). */
export function toLocalInput(v) {
  if (!v) return "";
  return new Date(new Date(v).getTime() + TR_OFFSET_MS).toISOString().slice(0, 16);
}
/** <input type="datetime-local"> değeri (TR saati) → ISO. */
export function fromLocalInput(s) {
  if (!s) return null;
  return new Date(Date.parse(`${s}:00Z`) - TR_OFFSET_MS).toISOString();
}

export const fullName = (p) => [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim() || "İsimsiz";
export const shortName = (p) => {
  const f = (p?.first_name || "").trim();
  const l = (p?.last_name || "").trim();
  return (f + (l ? " " + l[0] + "." : "")).trim() || "Müşteri";
};
export const initials = (name) => {
  const parts = String(name || "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "") || "M").toLocaleUpperCase("tr-TR");
};

/** Türkçe karakterleri sadeleştirip kimlik (slug) üretir: "Künefe Latte" → "kunefe-latte". */
export function slugify(s, max = 60) {
  const map = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  return String(s || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıİöşüâîû]/g, (c) => map[c] || c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
}

/** CSV indir (Excel uyumlu, ; ayraçlı, UTF-8 BOM). */
export function downloadCsv(filename, rows, columns) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => esc(c.label)).join(";");
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === "function" ? c.value(r) : r[c.key])).join(";"));
  const blob = new Blob(["﻿" + [head, ...body].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Kimlik: girilmişse o, yoksa addan üretilen slug. */
export const resolveId = (id, name, max = 60) => (id && id.trim()) || slugify(name, max);
export const ID_RE = (max = 60) => new RegExp(`^[a-z0-9-]{2,${max}}$`);
