// Görseller: Cloudflare R2 (bağlama: MEDIA, wrangler.jsonc → r2_buckets).
//
//   GET/HEAD /media/<modül>/<dosya>       herkese açık okuma (uygulama, site, panel)
//   POST     /serenity-p/api/media?module=<modül>&id=<kayıt>   panelden yükleme
//   DELETE   /serenity-p/api/media?url=<görsel adresi>          panelden silme
//   POST     /serenity-p/api/media/gc                            bakım: kullanılmayan görselleri temizler
//            (Supabase pg_cron ayda bir çağırır; bkz. worker/media-gc.js)
//
// R2'ye erişim anahtarı (S3 Access Key) kullanılmaz: worker bucket'a doğrudan bağlıdır.
// Yetki: isteğin Authorization başlığındaki panel oturumu (Supabase JWT) ile
// has_panel_perm(<modül>, true) çağrılır; Supabase token'ı doğrular, yetkiyi veritabanı söyler.
import { supabaseConfig } from "../dist-ssr/entry-server.js";

export const MEDIA_PREFIX = "/media/";
export const MEDIA_API = "/serenity-p/api/media";
export const MEDIA_GC_API = "/serenity-p/api/media/gc";
const MAX_BYTES = 2 * 1024 * 1024; // panel ≤1 MB üretir; pay bırakıldı
const MODULE_RE = /^[a-z_]{2,30}$/;
export const KEY_RE = /^[a-z_]{2,30}\/[a-z0-9-]{1,80}\.(webp|jpg|png)$/;
const TYPES = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

/** Dosyanın ilk baytlarından gerçek türü bulur (istemcinin söylediğine güvenilmez). */
function sniff(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

async function canEdit(request, module) {
  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer \S+$/.test(auth) || !supabaseConfig.url) return false;
  const res = await fetch(`${supabaseConfig.url}/rest/v1/rpc/has_panel_perm`, {
    method: "POST",
    headers: { apikey: supabaseConfig.anonKey, Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ p_module: module, p_edit: true }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!res?.ok) return false;
  return (await res.json().catch(() => false)) === true;
}

/** Aynı kökenden gelmeyen istekleri reddeder (panel yalnız kendi alan adından çağırır). */
function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return !origin || origin === url.origin;
}

export async function serveMedia(request, env, url) {
  if (!(request.method === "GET" || request.method === "HEAD")) return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const key = decodeURIComponent(url.pathname.slice(MEDIA_PREFIX.length));
  if (!KEY_RE.test(key) || !env.MEDIA) return new Response("Not found", { status: 404 });

  const obj = request.method === "HEAD" ? await env.MEDIA.head(key) : await env.MEDIA.get(key, { onlyIf: request.headers, range: request.headers });
  if (!obj) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("ETag", obj.httpEtag);
  // Dosya adları benzersizdir (zaman damgası + rastgele ek), içerik hiç değişmez.
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  headers.set("Access-Control-Allow-Origin", "*");

  if (request.method === "HEAD") return new Response(null, { headers });
  if (!("body" in obj)) return new Response(null, { status: 304, headers }); // onlyIf (If-None-Match) tuttu
  if (obj.range && request.headers.has("Range")) {
    const { offset = 0, length = obj.size } = obj.range;
    headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    return new Response(obj.body, { status: 206, headers });
  }
  return new Response(obj.body, { headers });
}

export async function mediaApi(request, env, url) {
  if (!env.MEDIA) return json({ error: "Görsel deposu (R2) bağlı değil." }, 503);
  if (!sameOrigin(request, url)) return json({ error: "Geçersiz köken." }, 403);

  if (request.method === "POST") {
    const module = url.searchParams.get("module") || "";
    if (!MODULE_RE.test(module)) return json({ error: "Geçersiz modül." }, 400);
    const size = Number(request.headers.get("Content-Length") || 0);
    if (size > MAX_BYTES) return json({ error: "Görsel 2 MB sınırını aşıyor." }, 413);
    if (!(await canEdit(request, module))) return json({ error: "Görsel yükleme yetkin yok (ilgili modülde düzenleme yetkisi gerekir)." }, 403);

    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: "Boş dosya." }, 400);
    if (body.byteLength > MAX_BYTES) return json({ error: "Görsel 2 MB sınırını aşıyor." }, 413);
    const ext = sniff(body);
    if (!ext) return json({ error: "Yalnız JPG, PNG ve WebP görselleri yüklenebilir." }, 415);

    const id = (url.searchParams.get("id") || "yeni").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 50) || "yeni";
    const rand = crypto.randomUUID().slice(0, 8);
    const key = `${module}/${id}-${Date.now()}-${rand}.${ext}`;
    await env.MEDIA.put(key, body, {
      httpMetadata: { contentType: TYPES[ext], cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { module },
    });
    return json({ key, url: `${url.origin}${MEDIA_PREFIX}${key}` }, 201);
  }

  if (request.method === "DELETE") {
    let key = "";
    try {
      const target = new URL(url.searchParams.get("url") || "", url.origin);
      if (target.pathname.startsWith(MEDIA_PREFIX)) key = decodeURIComponent(target.pathname.slice(MEDIA_PREFIX.length));
    } catch {
      /* geçersiz adres */
    }
    if (!KEY_RE.test(key)) return json({ error: "Geçersiz görsel adresi." }, 400);
    if (!(await canEdit(request, key.split("/")[0]))) return json({ error: "Bu görseli silme yetkin yok." }, 403);
    await env.MEDIA.delete(key);
    return json({ ok: true });
  }

  return new Response(null, { status: 405, headers: { Allow: "POST, DELETE" } });
}
