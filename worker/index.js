// Cloudflare Worker: tanıtım sitesi + yönetim paneli (/serenity-p/, tek sayfalık uygulama).
//
// Tanıtım sitesi sayfaları (/, /menu/, /iletisim/, yasal metinler, sitemap.xml) her istekte
// yönetim panelinin güncel verisiyle (Supabase: şirket ve işletme bilgileri, yasal metinler)
// çizilir. Veri en çok ~1 dakika önbellekte tutulur; süre dolunca eski veriyle hemen yanıt
// verilir ve arka planda yenilenir. Supabase'e hiç ulaşılamazsa build sırasında üretilen statik
// sayfa (dist/) döner.
//
// Görseller, CSS, yazı tipleri ve diğer dosyalar bu koda uğramaz (wrangler.jsonc →
// assets.run_worker_first); başlıkları public/_headers belirler.
//
// Panel için:
//   - Var olan dosya (JS, CSS, font, görsel, index.html) olduğu gibi döner.
//   - Uzantısız ve bulunamayan adres (/serenity-p/kasa/, /serenity-p/musteriler/123 …) panelin
//     index.html'ine düşer; yönlendirmeyi tarayıcıdaki react-router yapar.
//   - Sitenin sıkı CSP'si (connect-src 'self') panele uygulanmaz; panel Supabase'e bağlanabilmelidir.
//
// dist-ssr/ dosyaları `npm run build` ile üretilir; deploy'dan önce build şarttır.
import { applySiteData, fetchRemote, liveConfigured, renderDocument, siteDataFrom, sitemapXml } from "../dist-ssr/entry-server.js";
import shell from "../dist-ssr/shell.html";
import SITE_HEADERS from "../dist-ssr/site-headers.json";
import { MEDIA_API, MEDIA_GC_API, MEDIA_PREFIX, mediaApi, serveMedia } from "./media.js";
import { mediaGc } from "./media-gc.js";

const PANEL = "/serenity-p";

const PANEL_HEADERS = {
  "Content-Security-Policy": "script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "X-Robots-Tag": "noindex, nofollow",
};

const isPanel = (path) => path === PANEL || path.startsWith(`${PANEL}/`);
const hasExtension = (path) => /\/[^/]+\.[a-z0-9]+$/i.test(path);

function cacheControl(path) {
  if (path.startsWith(`${PANEL}/assets/`) || path.startsWith(`${PANEL}/fonts/`)) return "public, max-age=31536000, immutable";
  if (path.startsWith(`${PANEL}/app-images/`)) return "public, max-age=604800";
  return "no-cache";
}

async function servePanel(request, env, url) {
  let res = await env.ASSETS.fetch(request);
  let path = url.pathname;
  if (res.status === 404 && (request.method === "GET" || request.method === "HEAD") && !hasExtension(path)) {
    path = `${PANEL}/`;
    res = await env.ASSETS.fetch(new Request(new URL(path, url), request));
  }
  const out = new Response(res.body, res);
  out.headers.delete("Content-Security-Policy");
  out.headers.delete("Cross-Origin-Opener-Policy");
  for (const [k, v] of Object.entries(PANEL_HEADERS)) out.headers.set(k, v);
  if (res.ok) out.headers.set("Cache-Control", cacheControl(path));
  return out;
}

/* ---------- Panel verisi: bellek + Cloudflare önbelleği, ~1 dk taze ---------- */

const FRESH_MS = 60_000;
const CACHE_KEY = "https://site-data.serenity.internal/v1";
/** @type {{ at: number, remote: object, data?: object } | null} */
let entry = null;
let refreshing = null;

function refresh() {
  refreshing ??= (async () => {
    try {
      const next = { at: Date.now(), remote: await fetchRemote() };
      entry = next;
      await caches.default
        .put(CACHE_KEY, new Response(JSON.stringify(next), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=604800" } }))
        .catch(() => {});
      return next;
    } catch (err) {
      console.warn("site verisi alınamadı:", err?.message || err);
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Güncel site verisi; hiç alınamadıysa null (o zaman statik sayfa sunulur). */
async function siteData(ctx) {
  if (!liveConfigured) return null;
  if (!entry) {
    const hit = await caches.default.match(CACHE_KEY).catch(() => null);
    if (hit) entry = await hit.json().catch(() => null);
  }
  if (!entry) await refresh();
  else if (Date.now() - entry.at > FRESH_MS) ctx.waitUntil(refresh());
  if (!entry) return null;
  entry.data ??= siteDataFrom(entry.remote);
  return entry.data;
}

/* ---------- Site ---------- */

function siteResponse(request, body, status, type) {
  const headers = new Headers(SITE_HEADERS);
  headers.set("Content-Type", type);
  headers.set("Cache-Control", "no-cache");
  return new Response(request.method === "HEAD" ? null : body, { status, headers });
}

async function serveSite(request, env, ctx, url) {
  const path = url.pathname;
  const isPage = path.endsWith("/") || path.endsWith("/index.html");
  if (!(request.method === "GET" || request.method === "HEAD") || !(isPage || path === "/sitemap.xml") || path.startsWith("/app-download/")) {
    return env.ASSETS.fetch(request);
  }
  const data = await siteData(ctx);
  if (!data) return env.ASSETS.fetch(request);
  try {
    applySiteData(data);
    if (path === "/sitemap.xml") return siteResponse(request, sitemapXml(new Date().toISOString().slice(0, 10)), 200, "application/xml; charset=utf-8");
    const { status, html } = renderDocument(shell, path.replace(/index\.html$/, ""));
    return siteResponse(request, html, status, "text/html; charset=utf-8");
  } catch (err) {
    console.error("sayfa çizilemedi:", err?.stack || err);
    return env.ASSETS.fetch(request);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Görseller (R2): /media/… okuma, /serenity-p/api/media yükleme/silme — bkz. worker/media.js
    if (url.pathname.startsWith(MEDIA_PREFIX)) return serveMedia(request, env, url);
    if (url.pathname === MEDIA_API) return mediaApi(request, env, url);
    if (url.pathname === MEDIA_GC_API) return mediaGc(request, env);
    if (isPanel(url.pathname)) return servePanel(request, env, url);
    // "/menu" gibi sonu "/" olmayan sayfa adresleri: Cloudflare'in varsayılanı gibi "/menu/"e yönlendir.
    if (!url.pathname.endsWith("/") && !hasExtension(url.pathname)) {
      url.pathname += "/";
      return Response.redirect(url.toString(), 307);
    }
    return serveSite(request, env, ctx, url);
  },
};
