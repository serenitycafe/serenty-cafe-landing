// Sitenin verisi: işletme, şirket (veri sorumlusu) ve yasal metinler.
//
// Varsayılanlar site.config.mjs ve src/content/legal/*.md dosyalarından gelir. Yayındaki sitede
// bunların üzerine yönetim panelindeki veriler (Supabase: company.info, business.info,
// legal_documents) yazılır: Cloudflare Worker her istekte applySiteData() ile güncel veriyi
// kurar, sonra sayfayı çizer (bkz. src/live.ts, worker/index.js).
//
// `company`, `business` ve `legalDocs` canlı bağlamalardır (export let): bileşenler onları
// çizim anında okur, modül yüklenirken kopyalamaz.
import defaultLegalDocs, { type LegalDocData } from "virtual:legal-docs";
import config from "../site.config.mjs";

type Nullable<T> = { [K in keyof T]: T[K] | null };

export type Company = Nullable<{
  legalName: string;
  tradeName: string;
  address: string;
  taxOffice: string;
  taxNumber: string;
  email: string;
  phone: string;
}>;

/** Çalışma saati satırı. open/close/days yalnız biçim tanındıysa dolu (JSON-LD için). */
export type Hours = { label: string; time: string; days: string[]; open?: string; close?: string };

export type Business = {
  name: string;
  slogan: string;
  neighborhood: string;
  district: string;
  city: string;
  address: string;
  phone: string;
  phoneTel: string;
  mapsUrl: string;
  instagramUrl: string;
  instagramHandle: string;
  hours: Hours[];
};

export type SiteData = { company: Company; business: Business; legal: LegalDocData[] };

export type MenuItem = { id: string; name: string; price: number; photo: string; desc: string; signature?: boolean };
export type MenuCategory = { id: string; title: string; items: MenuItem[] };

export const SITE_URL: string = config.siteUrl.replace(/\/$/, "");
export const loyalty = config.loyalty;
export const menu = config.menu as MenuCategory[];

export const app = config.app as {
  name: string;
  iosBundleId: string;
  androidPackage: string;
  appStoreUrl: string | null;
  googlePlayUrl: string | null;
};

const COMPANY_KEYS = ["legalName", "tradeName", "address", "taxOffice", "taxNumber", "email", "phone"] as const;

/** site.config.mjs + .md dosyalarından gelen varsayılan veri (panel verisi yoksa ya da alınamazsa). */
export function defaultSiteData(): SiteData {
  const c = config.company as Record<string, string | null | undefined>;
  const b = config.business;
  return {
    company: Object.fromEntries(COMPANY_KEYS.map((k) => [k, c[k] ?? null])) as Company,
    business: {
      ...b,
      hours: b.hours.map((h) => ({ label: h.label, time: `${h.open} – ${h.close}`, days: h.days, open: h.open, close: h.close })),
    },
    legal: defaultLegalDocs,
  };
}

export let company: Company;
export let business: Business;
export let legalDocs: LegalDocData[];

/** Çizimden önce çağrılır: bundan sonra çizilen sayfalar bu veriyi kullanır. */
export function applySiteData(data: SiteData) {
  company = data.company;
  business = data.business;
  legalDocs = data.legal;
}
applySiteData(defaultSiteData());

const MISSING: Record<keyof Company, string> = {
  legalName: "[Ticari unvan girilecek]",
  tradeName: "[İşletme adı girilecek]",
  address: "[Açık adres girilecek]",
  taxOffice: "[Vergi dairesi girilecek]",
  taxNumber: "[Vergi numarası girilecek]",
  email: "[E-posta adresi girilecek]",
  phone: "[Telefon numarası girilecek]",
};

/** Şirket alanı: değer ya da görünür "[… girilecek]" işareti. */
export function companyField(key: keyof Company): { value: string; missing: boolean } {
  const v = company[key];
  if (v == null || String(v).trim() === "") return { value: MISSING[key], missing: true };
  return { value: String(v), missing: false };
}

/** Boş şirket alanları (ör. ["company.legalName"]). */
export const missingCompanyFields = () => COMPANY_KEYS.filter((k) => companyField(k).missing).map((k) => `company.${k}`);

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "").replace(/^0/, "+90")}`;

const tl = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
export const price = (n: number) => `${tl.format(n)} ₺`;

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "2026-12-10" → "10 Aralık 2026" */
export const formatDate = (iso: string) => dateFmt.format(new Date(`${iso}T00:00:00Z`));

export const signatureItems = menu.flatMap((c) => c.items).filter((i) => i.signature);
