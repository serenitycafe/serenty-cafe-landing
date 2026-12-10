import { supabase } from "./supabase";
import { itemText } from "./loyaltyItem";

// =============================================================================
// Sunucu çağrıları için ortak katman.
//   * RPC'ler iş hatalarını { ok:false, code } olarak döndürür → Türkçe mesaja çevrilir.
//   * Yetkisiz çağrıda RPC 'forbidden' exception'ı atar (errcode 42501).
//   * Tablo yazmalarında Postgres hata kodları (unique, FK, check…) anlaşılır mesaja çevrilir.
// Hepsi `ApiError` fırlatır: { message (Türkçe), code }.
// =============================================================================

export const ERROR_TEXT = {
  forbidden: "Bu işlem için yetkin yok.",
  not_authenticated: "Oturumun sona erdi, yeniden giriş yap.",
  account_disabled: "Hesabın pasif durumda.",
  invalid: "Geçersiz değer.",
  invalid_stamps: "Geçersiz yaprak sayısı (1–10).",
  invalid_prize: "Çark dilimi bulunamadı.",
  not_found: "Kayıt bulunamadı.",
  get no_reward() { return itemText("Müşterinin kullanılabilir ücretsiz {urun.poss3} yok."); },
  coupon_not_found: "Kupon bulunamadı.",
  coupon_used: "Bu kupon daha önce kullanılmış.",
  coupon_expired: "Kuponun süresi dolmuş.",
  get too_large() { return itemText("Düzeltme çok büyük (yaprak ±100, ücretsiz {urun} ±20)."); },
  note_required: "Açıklama notu zorunlu (en az 3 karakter).",
  self: "Bu işlemi kendi hesabına uygulayamazsın.",
  not_staff: "Modül yetkileri yalnız personel rolündeki hesaplara verilir.",
  invalid_status: "Bu bildirim mevcut durumunda gönderilemez.",
  publish_failed: "Bildirim yayımlanamadı.",
  push_failed: "Bildirim yayımlandı ama push gönderimi başarısız oldu.",
  month_not_finished: "Bu ay henüz bitmedi; yalnız geçmiş aylar ödüllendirilebilir.",
  rate_limited: "Çok sık deneme yapıldı, biraz sonra tekrar dene.",
  exists: "Bu e-posta ile kayıtlı bir hesap zaten var.",
  weak_password: "Şifre en az 10 karakter olmalı ve büyük harf, küçük harf ve rakam içermeli.",
  not_panel_user: "Yalnız panel kullanıcılarının şifresi sıfırlanabilir.",
  unknown_action: "Bilinmeyen işlem.",
};

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export const isForbidden = (e) => e?.code === "forbidden" || e?.code === "42501";

/** Supabase/PostgREST hatasını Türkçe ApiError'a çevirir. */
export function toApiError(error, codes = {}) {
  if (!error) return new ApiError("Bilinmeyen hata.", "unknown");
  if (error instanceof ApiError) return error;
  const msg = String(error.message || "");
  const pg = error.code;
  if (pg === "42501" || /forbidden|permission denied|row-level security/i.test(msg)) {
    return new ApiError(codes.forbidden || ERROR_TEXT.forbidden, "forbidden");
  }
  if (/not_authenticated|JWT expired|invalid JWT/i.test(msg) || pg === "PGRST301" || pg === "28000") {
    return new ApiError(ERROR_TEXT.not_authenticated, "not_authenticated");
  }
  if (pg === "23505") return new ApiError(codes.unique || "Bu kimlik/anahtar zaten kullanılıyor.", "unique");
  if (pg === "23503") {
    return new ApiError(
      codes.fk || "Bu kayıt başka kayıtlarda kullanılıyor ya da bağlı olduğu kayıt yok. Önce bağlı kayıtları güncelle.",
      "fk",
    );
  }
  if (pg === "23514") return new ApiError(codes.check || "Bir alan izin verilen değerin dışında: " + shortDetail(msg), "check");
  if (pg === "23502") return new ApiError("Zorunlu bir alan boş bırakıldı: " + shortDetail(msg), "not_null");
  if (pg === "22P02" || pg === "22007" || pg === "22008") return new ApiError("Geçersiz biçim: " + shortDetail(msg), "format");
  if (pg === "PGRST202") return new ApiError("Sunucu fonksiyonu bulunamadı — veritabanı migration'ları kurulu mu?", "missing_fn");
  if (pg === "PGRST116") return new ApiError(codes.not_found || ERROR_TEXT.not_found, "not_found");
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return new ApiError("Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.", "network");
  }
  return new ApiError(msg || "Beklenmeyen hata.", pg || "unknown");
}

function shortDetail(msg) {
  const m = msg.match(/constraint "([^"]+)"/) || msg.match(/column "([^"]+)"/);
  return m ? m[1] : msg.slice(0, 120);
}

export function codeText(code, codes = {}) {
  return codes[code] || ERROR_TEXT[code] || `İşlem tamamlanamadı (${code || "bilinmeyen"}).`;
}

/**
 * RPC çağırır. { ok:false, code } dönerse ApiError fırlatır.
 * codes: bu çağrıya özel kod → mesaj eşlemesi (ör. { not_found: "Kod bulunamadı" }).
 */
export async function rpc(name, args = {}, codes = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toApiError(error, codes);
  if (data && typeof data === "object" && !Array.isArray(data) && data.ok === false) {
    throw new ApiError(codeText(data.code, codes), data.code);
  }
  return data;
}

/** Edge Function çağırır; { ok:false, code, message } gövdesini ApiError'a çevirir. */
export async function invokeFn(name, body, codes = {}) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let j = null;
    try {
      j = await error.context?.json?.();
    } catch {
      /* gövde JSON değil */
    }
    const code = j?.code || (error.context?.status === 403 ? "forbidden" : error.context?.status === 401 ? "not_authenticated" : null);
    if (code) throw new ApiError(codes[code] || ERROR_TEXT[code] || j?.message || code, code);
    if (error.name === "FunctionsFetchError") {
      throw new ApiError(`"${name}" fonksiyonuna ulaşılamadı. Edge function yayında mı?`, "network");
    }
    throw new ApiError(j?.message || error.message || "Fonksiyon hatası.", "fn_error");
  }
  if (data && data.ok === false) {
    throw new ApiError(codes[data.code] || ERROR_TEXT[data.code] || data.message || codeText(data.code), data.code);
  }
  return data;
}

/** Tablo sorgusu sonucu: hata varsa ApiError fırlatır, yoksa data döner. */
export function unwrap({ data, error }, codes) {
  if (error) throw toApiError(error, codes);
  return data;
}

/**
 * Güncelle/ekle ve etkilenen satırı geri al. RLS'e takılan güncelleme hata vermeden
 * 0 satır döndürebildiği için boş sonuç da hata sayılır.
 */
export async function saveRow(table, values, { key = "id", original } = {}, codes) {
  const q =
    original !== undefined && original !== null
      ? supabase.from(table).update(values).eq(key, original).select()
      : supabase.from(table).insert(values).select();
  const rows = unwrap(await q, codes);
  if (!rows || !rows.length) throw new ApiError("Kaydedilemedi — bu kayıt için düzenleme yetkin olmayabilir.", "forbidden");
  return rows[0];
}

export async function deleteRow(table, keyValue, key = "id", codes) {
  const rows = unwrap(await supabase.from(table).delete().eq(key, keyValue).select(key), codes);
  if (!rows || !rows.length) throw new ApiError("Silinemedi — kayıt bulunamadı ya da yetkin yok.", "forbidden");
  return true;
}

/** Hata nesnesinden kullanıcıya gösterilecek metin. */
export const errText = (e) => (e instanceof ApiError ? e.message : toApiError(e).message);
