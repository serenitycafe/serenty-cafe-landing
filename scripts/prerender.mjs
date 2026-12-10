// Her sayfayı statik HTML olarak üretir (JavaScript'siz, SEO ve mağaza incelemesi için).
// `vite build` (CSS + public/) ve `vite build --ssr src/entry-server.tsx --outDir dist-ssr` sonrasında çalışır.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { missingConfigFields } from "./legal.mjs";

const OUT = "dist";
const SSR = "dist-ssr";
const { render, headTags, sitemapXml, robotsTxt, appDownloadHtml, ROUTES } = await import(pathToFileURL(join(SSR, "entry-server.js")).href);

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

const page = (route, pathname) =>
  template
    .replace("<!--head-->", () => [headTags(route), ...fontPreloads].join("\n    "))
    .replace('<div id="root"></div>', () => `<div id="root">${render(pathname)}</div>`);

const write = (file, html) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
};

for (const route of ROUTES) {
  write(route.path === "/" ? join(OUT, "index.html") : join(OUT, route.path, "index.html"), page(route, route.path));
}
write(join(OUT, "404.html"), page(null, "/404/"));
write(join(OUT, "app-download", "index.html"), appDownloadHtml());
write(join(OUT, "sitemap.xml"), sitemapXml(new Date().toISOString().slice(0, 10)));
write(join(OUT, "robots.txt"), robotsTxt());

rmSync(SSR, { recursive: true, force: true });
console.log(`prerender: ${ROUTES.length} sayfa + 404.html + app-download, sitemap.xml, robots.txt`);

const missing = missingConfigFields();
if (missing.length) {
  console.warn(
    `\n\x1b[33m⚠️  YAYINDAN ÖNCE: site.config.mjs içinde ${missing.length} alan boş → ${missing.join(", ")}\n` +
      `   Sayfalarda "[… girilecek]" olarak görünüyorlar.\x1b[0m\n`,
  );
}
