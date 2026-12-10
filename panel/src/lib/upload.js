import { supabase } from "./supabase";
import { ApiError, toApiError } from "./api";

// Görsel yükleme: tarayıcıda en fazla 1600px'e küçültülür, WebP (desteklenmiyorsa JPEG)
// olarak kodlanır ve public-media bucket'ına `<modül>/<id>-<zaman>.<uzantı>` yoluna yazılır.
// Dönen değer herkese açık URL'dir (image_url sütununa yazılır).

const BUCKET = "public-media";
const MAX_SIDE = 1600;
const MAX_BYTES = 5 * 1024 * 1024; // bucket sınırı (5 MB)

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

/** Görseli küçültüp yeniden kodlar. { blob, ext, type } döner. */
export async function resizeImage(file, maxSide = MAX_SIDE) {
  if (!file || !/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(file.type || "")) {
    throw new ApiError("Lütfen bir görsel dosyası seç (JPG, PNG, WebP).", "image");
  }
  const src = await loadBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const webp = canWebp();
  if (!webp) {
    ctx.fillStyle = "#FFFFFF"; // JPEG saydamlık taşımaz
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  src.close?.();
  const type = webp ? "image/webp" : "image/jpeg";
  let q = 0.86;
  let blob = await toBlob(canvas, type, q);
  while (blob && blob.size > MAX_BYTES && q > 0.5) {
    q -= 0.1;
    blob = await toBlob(canvas, type, q);
  }
  if (!blob) throw new ApiError("Görsel dönüştürülemedi.", "image");
  if (blob.size > MAX_BYTES) throw new ApiError("Görsel 5 MB sınırını aşıyor.", "image");
  return { blob, type, ext: webp ? "webp" : "jpg" };
}

/**
 * Görseli yükler, herkese açık URL döndürür.
 * @param {File} file
 * @param {string} module  ör. "menu", "campaigns"
 * @param {string} id      kayıt kimliği (dosya adına girer)
 */
export async function uploadImage(file, module, id) {
  const { blob, type, ext } = await resizeImage(file);
  const safeId = String(id || "yeni").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 60) || "yeni";
  const path = `${module}/${safeId}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) {
    const e = toApiError(error);
    if (/row-level security|unauthorized|403/i.test(error.message || "")) {
      throw new ApiError("Görsel yükleme yetkin yok (ilgili modülde düzenleme yetkisi gerekir).", "forbidden");
    }
    throw e;
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

/** Panelden yüklenmiş bir görseli (public-media URL'si) siler; başka URL'lere dokunmaz. */
export async function removeUploaded(url) {
  if (!url) return;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  if (i < 0) return;
  const path = decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
  await supabase.storage.from(BUCKET).remove([path]);
}
