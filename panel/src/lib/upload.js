import { supabase } from "./supabase";
import { ApiError, toApiError } from "./api";

// Görsel yükleme: tarayıcıda en fazla 1280px'e küçültülür, ~280 KB hedefle sıkıştırılır, WebP (desteklenmiyorsa JPEG)
// olarak kodlanır ve Cloudflare R2'ye yazılır (worker/media.js → `<modül>/<id>-<zaman>-<ek>.<uzantı>`).
// Dönen değer herkese açık URL'dir: https://<alan adı>/media/… (image_url sütununa yazılır).
// Eski görseller Supabase Storage'daki public-media kovasında kalır ve çalışmaya devam eder.

const MEDIA_API = `${import.meta.env.BASE_URL}api/media`;
const LEGACY_BUCKET = "public-media";
// Boyut hedefi: telefon ekranı (≈430pt × 3) için 1280px yeterli. WebP kalite 0.80'de bir menü
// fotoğrafı tipik olarak 120–250 KB olur → 10 GB'a ~40.000 görsel sığar.
const MAX_SIDE = 1280;
const TARGET_BYTES = 280 * 1024; // bunun altına inene kadar kalite/boyut kademeli düşürülür
const MAX_BYTES = 1024 * 1024; // hiçbir koşulda aşılmaz (sunucu sınırı 2 MB)
const QUALITY = 0.8;
const MIN_QUALITY = 0.62; // bunun altı gözle görülür bozulma yapar; daha fazla küçültme boyuttan yapılır

async function loadBitmap(file) {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* bazı tarayıcılar seçeneği desteklemez → <img> yolu */
    }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ApiError("Görsel okunamadı.", "image"));
    };
    img.src = url;
  });
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

let webpOk;
function canWebp() {
  if (webpOk === undefined) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    webpOk = c.toDataURL("image/webp").startsWith("data:image/webp");
  }
  return webpOk;
}

function draw(src, w, h, opaque) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (opaque) {
    ctx.fillStyle = "#FFFFFF"; // JPEG saydamlık taşımaz
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return canvas;
}

/**
 * Görseli küçültüp yeniden kodlar (EXIF/konum bilgisi de böylece silinir). { blob, ext, type } döner.
 * Önce kalite (0.80 → 0.62), yetmezse boyut (%85 adımlarla, en az 640px) düşürülür.
 */
export async function resizeImage(file, maxSide = MAX_SIDE) {
  if (!file || !/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(file.type || "")) {
    throw new ApiError("Lütfen bir görsel dosyası seç (JPG, PNG, WebP).", "image");
  }
  const src = await loadBitmap(file);
  const webp = canWebp();
  const type = webp ? "image/webp" : "image/jpeg";
  let side = Math.min(maxSide, Math.max(src.width, src.height));
  let blob = null;
  try {
    for (;;) {
      const scale = side / Math.max(src.width, src.height);
      const w = Math.max(1, Math.round(src.width * scale));
      const h = Math.max(1, Math.round(src.height * scale));
      const canvas = draw(src, w, h, !webp);
      for (let q = QUALITY; q >= MIN_QUALITY - 1e-9; q -= 0.06) {
        blob = await toBlob(canvas, type, q);
        if (!blob || blob.size <= TARGET_BYTES) break;
      }
      if (!blob || blob.size <= TARGET_BYTES || side <= 640) break;
      side = Math.round(side * 0.85);
    }
  } finally {
    src.close?.();
  }
  if (!blob) throw new ApiError("Görsel dönüştürülemedi.", "image");
  if (blob.size > MAX_BYTES) throw new ApiError("Görsel küçültülemedi (1 MB üstü). Başka bir görsel dene.", "image");
  return { blob, type, ext: webp ? "webp" : "jpg" };
}

/** Panel oturumunun erişim token'ı (worker yetkiyi bununla Supabase'e sorar). */
async function authHeader() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError("Oturum süresi doldu, tekrar giriş yap.", "auth");
  return { Authorization: `Bearer ${token}` };
}

async function readError(res) {
  const body = await res.json().catch(() => null);
  const msg = body?.error || `Görsel işlemi başarısız (HTTP ${res.status}).`;
  return new ApiError(msg, res.status === 403 ? "forbidden" : "image");
}

/**
 * Görseli Cloudflare R2'ye yükler (worker: /serenity-p/api/media), herkese açık URL döndürür.
 * @param {File} file
 * @param {string} module  ör. "menu", "campaigns"
 * @param {string} id      kayıt kimliği (dosya adına girer)
 */
export async function uploadImage(file, module, id) {
  const { blob, type } = await resizeImage(file);
  const q = new URLSearchParams({ module, id: String(id || "yeni") });
  let res;
  try {
    res = await fetch(`${MEDIA_API}?${q}`, { method: "POST", headers: { ...(await authHeader()), "Content-Type": type }, body: blob });
  } catch (err) {
    throw toApiError(err);
  }
  if (!res.ok) throw await readError(res);
  const { url } = await res.json();
  return url;
}

/**
 * Panelden yüklenmiş bir görseli siler. R2 (/media/…) ve eski Supabase (public-media) adreslerini tanır;
 * başka URL'lere dokunmaz.
 */
export async function removeUploaded(url) {
  if (!url) return;
  const legacy = `/storage/v1/object/public/${LEGACY_BUCKET}/`;
  const i = url.indexOf(legacy);
  if (i >= 0) {
    const path = decodeURIComponent(url.slice(i + legacy.length).split("?")[0]);
    await supabase.storage.from(LEGACY_BUCKET).remove([path]);
    return;
  }
  if (!url.includes("/media/")) return;
  const res = await fetch(`${MEDIA_API}?${new URLSearchParams({ url })}`, { method: "DELETE", headers: await authHeader() });
  if (!res.ok) throw await readError(res);
}
