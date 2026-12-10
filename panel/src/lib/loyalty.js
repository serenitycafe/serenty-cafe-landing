// =============================================================================
// Sadakat kartı ayarları — kasa paneli tarafı
// =============================================================================
// EŞİK VE ÖDÜL PANELDEN SERBESTÇE AYARLANIR (Ayarlar → Sadakat):
//
//   stamps_per_card → kart dolması için kaç kahve  (1…50)
//   free_per_card   → kart dolunca kaç bedava kahve (1…10)
//
// Ayar kaynağı: app_settings → section 'loyalty_v2', örn.
//   {"enabled": true, "stamps_per_card": 8, "free_per_card": 1}
//
// `enabled` ARTIK EŞİĞİ BELİRLEMİYOR — yalnızca ÇOKLU OKUTMAYI (kasada adet
// girişi) açıp kapatıyor. Eşik ayrı bir sayı olduğu için "8 kahve ama tek tek
// okut" gibi bir yapılandırma da mümkün.
//
// ⚠️ SAYI YOKSA SABİT 5'E DÜŞÜLÜR — çoklu okutma bayrağından BAĞIMSIZ.
// (Eski yedek `enabled ? 10 : 5` idi ve iki ayarı birbirine bağlıyordu;
// bkz. supabase/loyalty_decouple_bulk_from_threshold.sql.) Sunucudaki
// stamps_per_card() ve mobil getAppSettings aynı yedeği kullanıyor.
//
// Sunucu kaynağı: supabase/loyalty_custom_threshold.sql
//   • stamps_per_card()       → ayardan okur
//   • free_per_card()         → ayardan okur
//   • max_coffees_per_scan()  → 1 | 20 (enabled bayrağına bağlı)
// -----------------------------------------------------------------------------

/** Ayar hiç okunamadığında kullanılacak değerler (eski sistem). */
export const LEGACY = {
  stampsPerCard: 5,
  freePerCard: 1,
  maxCoffeesPerScan: 1, // 1 = çoklu okutma yok
  // Davet ödülü eklenmeden önce kaydedilmiş satırlarda bu alan YOK; sunucu da
  // (referral_stamps()) aynı varsayılana düşüyor — panel ile mobil ayrışmasın.
  referralStamps: 1,
  referralMaxStamps: 10,
};

/** Panelde girilebilecek sınırlar — sunucudaki kontrolle AYNI. */
export const LIMITS = {
  stampsPerCard: { min: 1, max: 50 },
  freePerCard: { min: 1, max: 10 },
  // Davet başına verilecek damga. min 0 = ödülü KAPAT (diğer ikisinin aksine:
  // kart eşiği 0 olamaz ama davet ödülü kapatılabilir olmalı).
  // Sunucu: supabase/referral_stamp_reward.sql → referral_stamps()
  referralStamps: { min: 0, max: 10 },
  // Bir kullanıcının davetlerden kazanabileceği TOPLAM damga tavanı.
  // 0 = sınırsız. İstismar koruması (supabase/referral_antifraud.sql).
  referralMaxStamps: { min: 0, max: 1000 },
};

/** Çoklu okutma açıkken tek okutmada basılabilecek en fazla damga. */
export const MAX_BULK_SCAN = 20;

/**
 * Sayıyı güvenli aralığa çeker. Geçersiz/boş girdi → fallback.
 *
 * Panelde anlık geri bildirim için; sunucu da aynı aralığı uyguluyor.
 */
export function clampSetting(v, { min, max }, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Panel ayar haritasından sadakat yapılandırmasını çıkarır.
 *
 * @param settingsMap `app_settings` satırlarının {section: value} haritası
 *   (bkz. SettingsPanel'in yüklediği yapı). null/eksik → eski sistem.
 */
export function loyaltyConfig(settingsMap) {
  const raw = settingsMap?.loyalty_v2;
  const bulkEnabled = raw?.enabled === true;

  // Eşik: panelden gelen sayı ("Kaç kahve alınsın?").
  //
  // ⚠️ YEDEK ÇOKLU OKUTMADAN BAĞIMSIZ. Eskiden `bulkEnabled ? 10 : 5` idi:
  // sayı okunamadığı an çoklu okutmayı AÇMAK eşiği sessizce 10'a çıkarıyor,
  // panelde "5" yazsa bile mobilde 10 damga görünüyordu. İki ayarın mantıksal
  // bağı yok (bağ tarihseldi: `enabled` bir dönem "5 mi 10 mu" anahtarıydı).
  // Sunucu ve mobil taraf da aynı şekilde düzeltildi — üçü ayrışamaz.
  const stampsPerCard = clampSetting(
    raw?.stamps_per_card,
    LIMITS.stampsPerCard,
    LEGACY.stampsPerCard
  );

  const freePerCard = clampSetting(
    raw?.free_per_card,
    LIMITS.freePerCard,
    LEGACY.freePerCard
  );

  // Davet başına damga. 0 geçerli bir değer (ödül kapalı) — bu yüzden
  // clampSetting'in fallback'i yalnızca alan YOKSA/bozuksa devreye girer.
  const referralStamps = clampSetting(
    raw?.referral_stamps,
    LIMITS.referralStamps,
    LEGACY.referralStamps
  );

  // Tavan. 0 = sınırsız, bu yüzden fallback yalnızca alan yoksa devreye girer.
  const referralMaxStamps = clampSetting(
    raw?.referral_max_stamps,
    LIMITS.referralMaxStamps,
    LEGACY.referralMaxStamps
  );

  const maxCoffeesPerScan = bulkEnabled ? MAX_BULK_SCAN : 1;

  return {
    /** Çoklu okutma açık mı? Arayüz buna göre adet girişini gösterir/gizler. */
    enabled: bulkEnabled,
    stampsPerCard,
    freePerCard,
    referralStamps,
    referralMaxStamps,
    maxCoffeesPerScan,
    bulkEnabled: bulkEnabled && maxCoffeesPerScan > 1,
  };
}

/**
 * Adedi geçerli aralığa çeker: 1 … max.
 *
 * Boş/harf/negatif girişte 1'e düşer. Sunucu da aynı kırpmayı yapıyor;
 * buradaki kontrol garsona anında doğru sayıyı göstermek için.
 */
export function clampCount(v, max) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(n, Math.max(1, max)));
}

/**
 * "8 kahve alana 9. kahve bedava" gibi insan okunur özet üretir.
 *
 * Ödül 1'den büyükse sıralı ifade ("9. kahve") anlamsızlaşır — o yüzden
 * çoğul biçime geçiyoruz ("sonraki 2 kahve bedava").
 */
export function loyaltySummary(stampsPerCard, freePerCard = 1) {
  if (freePerCard > 1) {
    return `${stampsPerCard} kahve alana sonraki ${freePerCard} kahve bedava`;
  }
  return `${stampsPerCard} kahve alana ${stampsPerCard + 1}. kahve bedava`;
}
