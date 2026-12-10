// R2 bakımı: hiçbir yerde kullanılmayan görselleri temizler.
//
// Kim çağırır: Supabase pg_cron, ayda bir (public.run_media_gc → POST /serenity-p/api/media/gc).
// İstek gövdesi: { refs: ["menu/…webp", …], dry_run?: bool, force?: bool }
//   refs = veritabanında (tüm tablolar, tüm metin/JSON sütunları) geçen /media/… görselleri.
//   Mobil uygulama da site de görselleri yalnız veritabanından okur; veritabanında adı geçmeyen
//   bir R2 görseli hiçbir ekranda gösterilemez.
// Yetki: x-gc-secret başlığı = Cloudflare sırrı MEDIA_GC_SECRET (Supabase Vault: media_gc_secret).
//
// Güvenlik kemerleri (yanlışlıkla kullanılan görsel silinmesin diye):
//   1. Yeni yüklenen görsel 30 gün dokunulmaz (panelde yüklenip henüz kaydedilmemiş olabilir).
//   2. İki aşamalı: ilk bakımda "aday" diye işaretlenir; en az 25 gün sonraki bakımda hâlâ
//      kullanılmıyorsa silinir. Arada bir kayıtta kullanılmaya başlarsa adaylıktan çıkar.
//      → Kullanılmayan bir görsel en erken ~2 ay sonra silinir.
//   3. Veritabanı boş görünüyorsa (refs boş ama R2'de görsel var) hiçbir şey silinmez.
//   4. Tek seferde görsellerin yarısından fazlası (ve 20'den çok) silinecekse durur; rapor yazar.
//      Bilerek yapılacaksa force: true ile elle çalıştırılır.
// Durum ve son rapor R2'de saklanır: _gc/state.json, _gc/last-report.json (dışarıdan okunamaz).
import { KEY_RE } from "./media.js";

const DAY = 86_400_000;
const GRACE_DAYS = 30;
const CONFIRM_DAYS = 25;
const STATE_KEY = "_gc/state.json";
const REPORT_KEY = "_gc/last-report.json";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

/** Zamanlamaya dayalı sızıntı olmadan karşılaştırır. */
function safeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function listAll(bucket) {
  const out = [];
  let cursor;
  do {
    const page = await bucket.list({ cursor, limit: 1000 });
    for (const o of page.objects) if (KEY_RE.test(o.key)) out.push({ key: o.key, uploaded: o.uploaded.getTime(), size: o.size });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function readState(bucket) {
  const obj = await bucket.get(STATE_KEY);
  const state = obj ? await obj.json().catch(() => null) : null;
  return state && typeof state.candidates === "object" ? state : { candidates: {} };
}

export async function mediaGc(request, env) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const secret = env.MEDIA_GC_SECRET;
  if (!secret || secret.length < 32) return json({ error: "MEDIA_GC_SECRET tanımlı değil." }, 503);
  if (!safeEqual(request.headers.get("x-gc-secret") || "", secret)) return json({ error: "Yetkisiz." }, 401);
  if (!env.MEDIA) return json({ error: "Görsel deposu (R2) bağlı değil." }, 503);

  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.refs) || !body.refs.every((r) => typeof r === "string")) {
    return json({ error: "Gövde: { refs: string[] } bekleniyor." }, 400);
  }
  const dryRun = body.dry_run === true;
  const force = body.force === true;
  const refs = new Set(body.refs.filter((r) => KEY_RE.test(r)));
  const now = Date.now();

  const objects = await listAll(env.MEDIA);
  const state = await readState(env.MEDIA);
  const prev = state.candidates;
  const candidates = {};
  const toDelete = [];
  let protectedNew = 0;
  let inUse = 0;

  for (const o of objects) {
    if (refs.has(o.key)) {
      inUse++;
      continue;
    }
    if (now - o.uploaded < GRACE_DAYS * DAY) {
      protectedNew++;
      continue;
    }
    const since = Date.parse(prev[o.key] || "");
    if (Number.isFinite(since) && now - since >= CONFIRM_DAYS * DAY) toDelete.push(o);
    else candidates[o.key] = Number.isFinite(since) ? prev[o.key] : new Date(now).toISOString();
  }

  const report = {
    at: new Date(now).toISOString(),
    dry_run: dryRun,
    objects: objects.length,
    total_mb: +(objects.reduce((n, o) => n + o.size, 0) / 1048576).toFixed(1),
    referenced: refs.size,
    in_use: inUse,
    protected_new: protectedNew,
    marked: Object.keys(candidates).length,
    deleted: 0,
    freed_mb: 0,
    aborted: null,
  };

  if (objects.length > 0 && refs.size === 0) {
    report.aborted = "Veritabanında hiç görsel başvurusu yok (boş ya da hatalı veri?) — hiçbir şey silinmedi.";
  } else if (!force && toDelete.length > 20 && toDelete.length > objects.length / 2) {
    report.aborted = `${toDelete.length} görsel silinecekti (toplamın yarısından fazlası) — güvenlik için durduruldu. Bilerek yapılacaksa force: true ile çalıştırın.`;
  }

  if (report.aborted) {
    // Adaylar yine de güncellenir ama silinecek olanlar aday olarak kalır (tarihleri korunur).
    for (const o of toDelete) candidates[o.key] = prev[o.key];
  } else if (!dryRun) {
    for (let i = 0; i < toDelete.length; i += 1000) await env.MEDIA.delete(toDelete.slice(i, i + 1000).map((o) => o.key));
    report.deleted = toDelete.length;
    report.freed_mb = +(toDelete.reduce((n, o) => n + o.size, 0) / 1048576).toFixed(1);
  } else {
    report.would_delete = toDelete.map((o) => o.key);
  }

  if (!dryRun) {
    await env.MEDIA.put(STATE_KEY, JSON.stringify({ updated: report.at, candidates }), { httpMetadata: { contentType: "application/json" } });
  }
  await env.MEDIA.put(REPORT_KEY, JSON.stringify(report, null, 2), { httpMetadata: { contentType: "application/json" } });
  console.log("media-gc", JSON.stringify({ ...report, would_delete: undefined }));
  return json(report, report.aborted ? 409 : 200);
}
