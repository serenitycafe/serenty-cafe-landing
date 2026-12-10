// site.config.mjs'in tipli görünümü ve küçük yardımcılar.
import config from "../site.config.mjs";

type Nullable<T> = { [K in keyof T]: T[K] | null };

export type Company = Nullable<{
  legalName: string;
  tradeName: string;
  address: string;
  taxOffice: string;
  taxNumber: string;
  mersis: string;
  email: string;
  kep: string;
  phone: string;
}>;

export type MenuItem = { id: string; name: string; price: number; photo: string; desc: string; signature?: boolean };
export type MenuCategory = { id: string; title: string; items: MenuItem[] };

export const SITE_URL: string = config.siteUrl.replace(/\/$/, "");
export const company = config.company as Company;
export const business = config.business;
export const loyalty = config.loyalty;
export const menu = config.menu as MenuCategory[];

export const app = config.app as {
  name: string;
  iosBundleId: string;
  androidPackage: string;
  appStoreUrl: string | null;
  googlePlayUrl: string | null;
};

const MISSING: Record<keyof Company, string> = {
  legalName: "[Ticari unvan girilecek]",
  tradeName: "[İşletme adı girilecek]",
  address: "[Açık adres girilecek]",
  taxOffice: "[Vergi dairesi girilecek]",
  taxNumber: "[Vergi numarası girilecek]",
  mersis: "[MERSİS numarası girilecek]",
  email: "[E-posta adresi girilecek]",
  kep: "[KEP adresi girilecek]",
  phone: "[Telefon numarası girilecek]",
};

/** Şirket alanı: değer, "—" (bilerek boş) veya görünür "[… girilecek]" işareti. */
export function companyField(key: keyof Company): { value: string; missing: boolean } {
  const v = company[key];
  if (v === "" && (key === "mersis" || key === "kep")) return { value: "—", missing: false };
  if (v == null || String(v).trim() === "") return { value: MISSING[key], missing: true };
  return { value: String(v), missing: false };
}

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "").replace(/^0/, "+90")}`;

const tl = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
export const price = (n: number) => `${tl.format(n)} ₺`;

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "2026-12-10" → "10 Aralık 2026" */
export const formatDate = (iso: string) => dateFmt.format(new Date(`${iso}T00:00:00Z`));

export const signatureItems = menu.flatMap((c) => c.items).filter((i) => i.signature);
