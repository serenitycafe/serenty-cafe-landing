// Yasal metinleri (src/content/legal/*.md) okur ve {{...}} yer tutucularını
// site.config.mjs değerleriyle doldurur.
//
// Saf Node modülüdür (TypeScript/Vite yok): hem site build'i (vite.config.ts)
// hem de mobil uygulamanın Supabase seed betiği bu dosyayı kullanır.
//
//   import { loadLegalDocs } from "<landing>/scripts/legal.mjs";
//   const docs = loadLegalDocs();
//   // → [{ slug, title, version, updated, markdown }]
//
// Doğrudan çalıştırınca özet ve eksik alan listesi yazdırır:
//   node scripts/legal.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import siteConfig from "../site.config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Yasal metinlerin klasörü (mutlak yol). */
export const LEGAL_DIR = resolve(HERE, "../src/content/legal");

/** Sitede ve uygulamada gösterim sırası. Listede olmayan belgeler sona, ada göre eklenir. */
export const LEGAL_ORDER = [
  "kullanim-kosullari",
  "gizlilik-politikasi",
  "kvkk-aydinlatma-metni",
  "acik-riza-metni",
  "cerez-politikasi",
  "topluluk-kurallari",
  "hesap-silme",
];

/** Doldurulmamış alanlar için görünür işaretler (kimse gerçek veri sanmasın). */
const MISSING_LABEL = {
  "company.legalName": "[Ticari unvan girilecek]",
  "company.tradeName": "[İşletme adı girilecek]",
  "company.address": "[Açık adres girilecek]",
  "company.email": "[E-posta adresi girilecek]",
  "company.phone": "[Telefon numarası girilecek]",
  "company.kep": "[KEP adresi girilecek]",
  "company.mersis": "[MERSİS numarası girilecek]",
  "company.taxOffice": "[Vergi dairesi girilecek]",
  "company.taxNumber": "[Vergi numarası girilecek]",
  siteUrl: "[Site adresi girilecek]",
  "app.name": "[Uygulama adı girilecek]",
};

/** Bu alanlarda "" (boş metin) "kayıt yok" anlamına gelir ve "—" olarak yazılır. */
const OPTIONAL_EMPTY = new Set(["company.mersis", "company.kep"]);

/** Metinlerde kullanılabilen yer tutucular. */
export const PLACEHOLDERS = Object.keys(MISSING_LABEL);

const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * Bir yer tutucunun değeri.
 * @returns {{ value: string, missing: boolean }}
 */
export function resolvePlaceholder(key, config = siteConfig) {
  if (!(key in MISSING_LABEL)) throw new Error(`legal: bilinmeyen yer tutucu {{${key}}}`);
  const raw = get(config, key);
  if (raw === "" && OPTIONAL_EMPTY.has(key)) return { value: "—", missing: false };
  if (raw == null || String(raw).trim() === "") return { value: MISSING_LABEL[key], missing: true };
  return { value: String(raw).trim(), missing: false };
}

/** Doldurulması gereken ama boş olan config alanları (ör. ["company.legalName", …]). */
export function missingConfigFields(config = siteConfig) {
  return PLACEHOLDERS.filter((k) => resolvePlaceholder(k, config).missing);
}

/** Basit frontmatter ayrıştırıcı: `---` blokları arasında `anahtar: değer` satırları. */
export function parseFrontmatter(source, file = "") {
  const m = source.replace(/^﻿/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`legal: frontmatter bulunamadı (${file})`);
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const i = line.indexOf(":");
    if (i < 0) throw new Error(`legal: geçersiz frontmatter satırı "${line}" (${file})`);
    data[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return { data, body: m[2] };
}

const PH = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

/**
 * Yer tutucuları doldurur. Değeri eksik bir yer tutucu bir bağlantının adresinde
 * geçiyorsa (ör. mailto:{{company.email}}) bağlantı kaldırılır, yalnızca metni kalır.
 */
export function fillPlaceholders(markdown, config = siteConfig) {
  const urlHasMissing = (url) => [...url.matchAll(PH)].some(([, k]) => resolvePlaceholder(k, config).missing);
  const unlinked = markdown.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (all, text, url) =>
    urlHasMissing(url) ? text : all,
  );
  return unlinked.replace(PH, (_, key) => resolvePlaceholder(key, config).value);
}

/**
 * Tüm yasal belgeleri yükler.
 * @param {{ config?: object, dir?: string }} [options]
 * @returns {{ slug: string, title: string, version: string, updated: string, markdown: string }[]}
 *   updated: "YYYY-MM-DD"; markdown: yer tutucuları doldurulmuş CommonMark gövdesi (frontmatter hariç)
 */
export function loadLegalDocs({ config = siteConfig, dir = LEGAL_DIR } = {}) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  const docs = files.map((file) => {
    const { data, body } = parseFrontmatter(readFileSync(join(dir, file), "utf8"), file);
    for (const k of ["slug", "title", "version", "updated"]) {
      if (!data[k]) throw new Error(`legal: "${k}" alanı eksik (${file})`);
    }
    if (`${data.slug}.md` !== file) throw new Error(`legal: slug (${data.slug}) dosya adıyla aynı olmalı (${file})`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.updated)) throw new Error(`legal: updated YYYY-MM-DD olmalı (${file})`);
    return {
      slug: data.slug,
      title: data.title,
      version: String(data.version),
      updated: data.updated,
      markdown: fillPlaceholders(body, config).trim() + "\n",
    };
  });
  const rank = (s) => (LEGAL_ORDER.includes(s) ? LEGAL_ORDER.indexOf(s) : LEGAL_ORDER.length);
  return docs.sort((a, b) => rank(a.slug) - rank(b.slug) || a.slug.localeCompare(b.slug));
}

// `node scripts/legal.mjs` → özet
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const docs = loadLegalDocs();
  for (const d of docs) console.log(`${d.slug.padEnd(24)} v${d.version}  ${d.updated}  ${d.markdown.length} karakter`);
  const missing = missingConfigFields();
  if (missing.length) console.warn(`\n⚠️  site.config.mjs içinde eksik alanlar: ${missing.join(", ")}`);
}
