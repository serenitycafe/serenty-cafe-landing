// Yönetim panelindeki verileri (Supabase) okur ve sitenin veri biçimine çevirir.
// Hem build sırasında (scripts/prerender.mjs) hem yayında (worker/index.js) çalışır.
//
// Okunanlar (anon anahtarla, yalnız herkese açık veriler):
//   app_settings: company.info, business.info
//   rpc legal_documents_public(): yer tutucuları doldurulmuş yasal metinler
// Bir parça alınamazsa o parça için varsayılan (site.config.mjs / .md) kullanılır.
import type { LegalDocData } from "virtual:legal-docs";
import { renderMarkdown } from "../scripts/markdown.mjs";
import { defaultSiteData, type Business, type Company, type Hours, type SiteData } from "./site";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "");
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const liveConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

/** Worker'ın kullandığı Supabase adresi ve herkese açık (anon) anahtar. */
export const supabaseConfig = { url: SUPABASE_URL ?? "", anonKey: SUPABASE_KEY ?? "" };

type LegalRow = { slug: string; title: string; body_md: string; version: string; published_at: string; sort: number };

/** Supabase'den gelen ham veri (JSON olarak önbelleğe alınabilir). null = alınamadı. */
export type RemoteData = {
  company: Record<string, unknown> | null;
  business: Record<string, unknown> | null;
  legal: LegalRow[] | null;
};

async function call<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: SUPABASE_KEY!, Authorization: `Bearer ${SUPABASE_KEY}`, Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Supabase ${path}: ${res.status}`);
  return (await res.json()) as T;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Panel verisini çeker. İki istekten biri başarısız olursa yalnız o parça null döner; ikisi de olursa hata fırlatır. */
export async function fetchRemote(timeoutMs = 4000): Promise<RemoteData> {
  if (!liveConfigured) throw new Error("VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY tanımlı değil");
  const [settings, legal] = await Promise.allSettled([
    call<{ key: string; value: unknown }[]>("/rest/v1/app_settings?select=key,value&key=in.(company.info,business.info)", {}, timeoutMs),
    call<LegalRow[]>("/rest/v1/rpc/legal_documents_public", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, timeoutMs),
  ]);
  if (settings.status === "rejected" && legal.status === "rejected") throw settings.reason;
  const rows = settings.status === "fulfilled" ? settings.value : null;
  const value = (key: string) => {
    const v = rows?.find((r) => r.key === key)?.value;
    return isObject(v) ? v : null;
  };
  return {
    company: rows ? value("company.info") : null,
    business: rows ? value("business.info") : null,
    legal: legal.status === "fulfilled" && Array.isArray(legal.value) ? legal.value : null,
  };
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_NAMES: Record<string, string[]> = {
  "hafta içi": WEEK.slice(0, 5),
  "hafta sonu": WEEK.slice(5),
  "her gün": WEEK,
  "pazartesi": ["Monday"],
  "salı": ["Tuesday"],
  "çarşamba": ["Wednesday"],
  "perşembe": ["Thursday"],
  "cuma": ["Friday"],
  "cumartesi": ["Saturday"],
  "pazar": ["Sunday"],
};
const TR_DAYS = ["pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi", "pazar"];

/** "Hafta içi", "Pazartesi – Cuma", "Cumartesi" → schema.org gün adları (tanınmazsa []). */
function parseDays(label: string): string[] {
  const l = label.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
  if (DAY_NAMES[l]) return DAY_NAMES[l];
  const range = l.match(/^(\S+)\s*[–—-]\s*(\S+)$/);
  if (range) {
    const a = TR_DAYS.indexOf(range[1]);
    const b = TR_DAYS.indexOf(range[2]);
    if (a >= 0 && b >= a) return WEEK.slice(a, b + 1);
  }
  return [];
}

/** Paneldeki { day: "Hafta içi", time: "08:00 – 00:00" } satırı. */
function parseHours(h: unknown): Hours | null {
  if (!isObject(h)) return null;
  const label = text(h.day);
  const time = text(h.time);
  if (!label || !time) return null;
  const m = time.match(/^(\d{1,2})[:.](\d{2})\s*[–—-]\s*(\d{1,2})[:.](\d{2})$/);
  if (!m) return { label, time, days: [] };
  const open = `${m[1].padStart(2, "0")}:${m[2]}`;
  const close = `${m[3].padStart(2, "0")}:${m[4]}`;
  return { label, time: `${open} – ${close}`, days: parseDays(label), open, close };
}

function businessFrom(b: Record<string, unknown> | null, def: Business): Business {
  if (!b) return def;
  const hours = Array.isArray(b.hours) ? b.hours.map(parseHours).filter((h): h is Hours => !!h) : [];
  const phone = text(b.phone) ?? def.phone;
  return {
    ...def,
    name: text(b.name) ?? def.name,
    slogan: text(b.slogan) ?? def.slogan,
    address: text(b.address) ?? def.address,
    phone,
    phoneTel: text(b.phoneTel) ?? (text(b.phone) ? `tel:${phone.replace(/[^\d+]/g, "").replace(/^0/, "+90")}` : def.phoneTel),
    mapsUrl: text(b.mapsUrl) ?? def.mapsUrl,
    instagramUrl: text(b.instagramUrl) ?? def.instagramUrl,
    instagramHandle: text(b.instagram)?.replace(/^@/, "") ?? def.instagramHandle,
    hours: hours.length ? hours : def.hours,
  };
}

function companyFrom(c: Record<string, unknown> | null, def: Company): Company {
  if (!c) return def;
  const out = { ...def };
  for (const k of Object.keys(def) as (keyof Company)[]) {
    // Panelde kayıtlı alan (boş olsa bile) geçerlidir; hiç olmayan alan varsayılana düşer.
    if (k in c) out[k] = text(c[k]);
  }
  return out;
}

const istanbulDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

function legalFrom(rows: LegalRow[] | null, def: LegalDocData[]): LegalDocData[] {
  if (!rows) return def;
  return rows
    .filter((r) => r && /^[a-z0-9-]{2,40}$/.test(r.slug) && text(r.title))
    .map((r) => {
      const { html, headings } = renderMarkdown(r.body_md || "");
      const published = new Date(r.published_at);
      return {
        slug: r.slug,
        title: r.title.trim(),
        version: String(r.version || "1.0"),
        updated: Number.isNaN(published.getTime()) ? def.find((d) => d.slug === r.slug)?.updated ?? "2026-01-01" : istanbulDate.format(published),
        html,
        headings,
      };
    });
}

/** Ham panel verisi → sitenin verisi. remote null ise tamamen varsayılan. */
export function siteDataFrom(remote: RemoteData | null): SiteData {
  const def = defaultSiteData();
  if (!remote) return def;
  return {
    company: companyFrom(remote.company, def.company),
    business: businessFrom(remote.business, def.business),
    legal: legalFrom(remote.legal, def.legal),
  };
}
