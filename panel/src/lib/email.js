// =============================================================================
// email — panelde e-posta normalleştirme + Supabase Auth ile AYNI doğrulama
// =============================================================================
// Supabase Auth (GoTrue) adresi HTML standardındaki katı kalıpla doğrular:
// YALNIZ ASCII. Eskiden panel gevşek /x@y.z/ kalıbını kullanıyordu; Türkçe
// karakterli adres formdan geçip sunucuda "Unable to validate email address:
// invalid format" ile düşüyordu.
//
// En sinsi durum BÜYÜK İ: Türkçe klavyede baş harf "İ" olunca
// "İbrahim@…".toLowerCase() → "i̇brahim@…" (i + U+0307 birleşik nokta) —
// ekranda normal görünür, Auth reddeder. İ ve görünmez karakterler (kopyala-
// yapıştırdan gelen sıfır genişlikli boşluk, NBSP) burada temizlenir.
//
// ⚠️ ş/ı/ğ/ü/ö/ç SESSİZCE ÇEVRİLMEZ: "şule@" → "sule@" başka birinin
// adresi olabilir; kullanıcıya açık bir hata gösterilir.
// supabase/functions/panel-users/index.ts aynı kuralları uygular.

const INVISIBLE = /[\s ​-‍⁠﻿]/g;

// GoTrue'nun e-posta kalıbı (HTML living standard "valid e-mail address").
export const AUTH_EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function normalizeEmail(raw) {
  return String(raw || "")
    .normalize("NFC")
    .replace(INVISIBLE, "")
    .replace(/İ/g, "i")
    .toLowerCase()
    // toLowerCase'in "I" dışında bıraktığı birleşik nokta (U+0307) artığı
    .replace(/̇/g, "");
}

/** Hata mesajı (Türkçe) ya da geçerliyse null. normalizeEmail sonrası çağır. */
export function emailError(email) {
  if (!email) return "E-posta gir";
  if (/[çğıöşü]/i.test(email)) {
    return "E-postada Türkçe karakter olamaz (ç, ğ, ı, ö, ş, ü) — adresi İngilizce harflerle yaz";
  }
  if (/[^\x21-\x7E]/.test(email)) return "E-postada geçersiz karakter var";
  if (!AUTH_EMAIL_RE.test(email)) return "Geçerli bir e-posta gir (ör. ad@ornek.com)";
  return null;
}
