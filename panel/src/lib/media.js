// =============================================================================
// media — Koordinat panelinin görsel API'si (uploadImage / deleteImage /
// releaseReplaced), Serenity'nin R2 yükleyicisine (lib/upload.js → worker
// /serenity-p/api/media) bağlanır.
//
//   const url = await uploadImage(file, "content");   // ikinci argüman = PANEL MODÜLÜ
//   await deleteImage(url);
//   releaseReplaced(eskiDeğer, yeniDeğer);            // kayıttan sonra: çıkan görselleri sil
//
// ⚠️ İkinci argüman Serenity'de bir panel modül anahtarıdır (content, campaigns,
// menu, notifications, loyalty, wheel, games, settings …): worker, yükleyenin o
// modülde düzenleme yetkisi olup olmadığına bakar. Koordinat'taki klasör adları
// ("home", "blog" …) aşağıdaki FOLDER_MODULE tablosuyla modüle çevrilir.
// =============================================================================

import { removeUploaded, uploadImage as r2Upload } from "./upload";

const FOLDER_MODULE = {
  home: "content",
  blog: "content",
  stories: "content",
  posts: "content",
  products: "menu",
  menu: "menu",
  offers: "campaigns",
  campaigns: "campaigns",
  notifications: "notifications",
  settings: "settings",
  splash: "settings",
  tiers: "loyalty",
  achievements: "loyalty",
  wheel: "wheel",
  games: "games",
};

export const isR2Url = (url) => typeof url === "string" && (url.includes("/media/") || url.includes("/public-media/"));

/** Görseli yükler, herkese açık URL döndürür. opts.id dosya adına girer. */
export async function uploadImage(file, folder, opts = {}) {
  const module = FOLDER_MODULE[folder] || folder || "content";
  return r2Upload(file, module, opts.id || "panel");
}

/** Panelden yüklenmiş görseli siler; hata kullanıcıyı durdurmaz. */
export async function deleteImage(url) {
  if (!isR2Url(url)) return;
  try {
    await removeUploaded(url);
  } catch (e) {
    console.error("Görsel silme hatası:", e);
  }
}

const URL_RE = /https?:\/\/[^"\s\\,)<>]+\/(?:media|storage\/v1\/object\/public\/public-media)\/[^"\s\\,)<>]+/g;
const urlsIn = (v) => new Set(JSON.stringify(v ?? null).match(URL_RE) || []);

/** Kayıttan SONRA çağır: eski değerde olup yenisinde olmayan görselleri siler. */
export function releaseReplaced(oldValue, newValue) {
  const now = urlsIn(newValue);
  for (const url of urlsIn(oldValue)) if (!now.has(url)) deleteImage(url);
}
