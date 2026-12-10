// Cloudflare Worker: siteyi (statik, dist/) ve yönetim panelini (/serenity-p/, tek sayfalık uygulama) sunar.
//
// Tanıtım sitesinin istekleri bu koda hiç uğramaz: wrangler.jsonc → assets.run_worker_first yalnız
// /serenity-p adreslerini buraya yollar; sitenin dosyaları ve güvenlik başlıkları (public/_headers)
// doğrudan Cloudflare tarafından sunulur.
//
// Panel için:
//   - Var olan dosya (JS, CSS, font, görsel, index.html) olduğu gibi döner.
//   - Uzantısız ve bulunamayan adres (/serenity-p/kasa/, /serenity-p/musteriler/123 …) panelin
//     index.html'ine düşer; yönlendirmeyi tarayıcıdaki react-router yapar.
//   - Sitenin sıkı CSP'si (connect-src 'self') panele uygulanmaz; panel Supabase'e bağlanabilmelidir.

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isPanel(url.pathname)) return env.ASSETS.fetch(request);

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
  },
};
