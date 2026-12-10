// Her sayfayı statik HTML olarak üretir (JavaScript'siz, SEO ve mağaza incelemesi için).
// `vite build` (CSS + public/) ve `vite build --ssr src/entry-server.tsx --outDir dist-ssr` sonrasında çalışır.
//
// Veri: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY tanımlıysa yönetim panelindeki güncel veri
// (şirket, işletme bilgileri, yasal metinler), değilse site.config.mjs + .md dosyaları.
// Yayında bu sayfaları worker/index.js panelin güncel verisiyle yeniden çizer; buradaki çıktı,
// Supabase'e ulaşılamazsa ve worker devre dışıyken kullanılan yedektir.
//
// dist-ssr/ silinmez: worker bu klasördeki entry-server.js, shell.html ve site-headers.json'u paketler.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const OUT = "dist";
const SSR = "dist-ssr";
const ssr = await import(pathToFileURL(join(SSR, "entry-server.js")).href);
const { renderDocument, sitemapXml, robotsTxt, appDownloadHtml, routes, applySiteData, siteDataFrom, fetchRemote, liveConfigured, missingCompanyFields } = ssr;

const template = readFileSync(join(OUT, "index.html"), "utf8");
if (!template.includes("<!--head-->") || !template.includes('<div id="root"></div>')) {
  throw new Error("prerender: dist/index.html şablonunda <!--head--> veya #root bulunamadı");
}
if (/<script[^>]+type="module"/.test(template)) {
  throw new Error("prerender: üretim şablonunda JavaScript olmamalı");
}

// Başlık yazı tipi (Playfair, latin + latin-ext): LCP başlığı için önceden yükle.
const cssFile = template.match(/<link rel="stylesheet"[^>]*href="(\/_app\/[^"]+\.css)"/)?.[1];
const css = cssFile ? readFileSync(join(OUT, cssFile), "utf8") : "";
const fontPreloads = [/playfair-display-latin-wght-normal-[^)"]+\.woff2/, /playfair-display-latin-ext-wght-normal-[^)"]+\.woff2/]
  .map((re) => css.match(re)?.[0])
  .filter(Boolean)
  .map((f) => `<link rel="preload" as="font" type="font/woff2" href="/_app/${f.split("/").pop()}" crossorigin />`);

// Sayfa kabuğu: <!--head--> (sayfaya özel etiketler) + yazı tipi ön yüklemeleri + boş #root.
const shell = template.replace("<!--head-->", () => ["<!--head-->", ...fontPreloads].join("\n    "));

// public/_headers içindeki "/*" kuralı → worker'ın ürettiği sayfalara da aynı güvenlik başlıkları.
function siteHeaders() {
  const lines = readFileSync(join("public", "_headers"), "utf8").split(/\r?\n/);
  const headers = {};
  let inAll = false;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      inAll = line.trim() === "/*";
      continue;
    }
    if (!inAll) continue;
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!headers["Content-Security-Policy"]) throw new Error("prerender: public/_headers içinde /* kuralı bulunamadı");
  return headers;
}

let source = "site.config.mjs";
if (liveConfigured) {
  try {
    applySiteData(siteDataFrom(await fetchRemote(10000)));
    source = "yönetim paneli (Supabase)";
  } catch (err) {
    console.warn(`\x1b[33mprerender: panel verisi alınamadı (${err.message}); site.config.mjs kullanılıyor.\x1b[0m`);
  }
} else {
  console.warn("\x1b[33mprerender: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY yok; site.config.mjs kullanılıyor.\x1b[0m");
}

const write = (file, html) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
};

write(join(SSR, "shell.html"), shell);
write(join(SSR, "site-headers.json"), JSON.stringify(siteHeaders(), null, 2));

const pages = routes();
for (const route of pages) {
  write(route.path === "/" ? join(OUT, "index.html") : join(OUT, route.path, "index.html"), renderDocument(shell, route.path).html);
}
write(join(OUT, "404.html"), renderDocument(shell, "/404/").html);
write(join(OUT, "app-download", "index.html"), appDownloadHtml());
write(join(OUT, "sitemap.xml"), sitemapXml(new Date().toISOString().slice(0, 10)));
write(join(OUT, "robots.txt"), robotsTxt());

console.log(`prerender: ${pages.length} sayfa + 404.html + app-download, sitemap.xml, robots.txt (veri: ${source})`);

const missing = missingCompanyFields();
if (missing.length) {
  console.warn(
    `\n\x1b[33m⚠️  YAYINDAN ÖNCE: ${missing.length} şirket bilgisi boş → ${missing.join(", ")}\n` +
      `   Panel → İçerik → Şirket bilgileri bölümünden doldurun. Sayfalarda "[… girilecek]" olarak görünüyorlar.\x1b[0m\n`,
  );
}
