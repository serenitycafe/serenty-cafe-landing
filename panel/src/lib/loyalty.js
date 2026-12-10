// =============================================================================
// Huzur Kartı (sadakat) ayarları — kasa paneli tarafı (Serenity)
// =============================================================================
// Kaynak: app_settings (key → value jsonb). Ayarlar → Sadakat & Kampanya:
//
//   loyalty.stamp_goal        → kart kaç yaprakla dolar (1…50, varsayılan 8)
//   loyalty.welcome_stamps    → yeni üyeye hoş geldin yaprağı (0…10)
//   loyalty.max_stamps_per_qr → tek QR okutmada en fazla yaprak (1…10)
//   loyalty.max_qr_per_day    → müşteri başı günlük en fazla okutma (1…100)
//   loyalty.qr_ttl_seconds    → kasa QR geçerlilik süresi (30…900 sn)
//   referral.reward_stamps    → davet ödülü, iki tarafa (0…10; 0 = kapalı)
//   referral.window_days      → davet kodu girme süresi (1…90 gün)
//   gift.enabled              → ücretsiz kahveyi arkadaşa hediye etme
//   loyalty.free_per_card     → kart dolunca verilecek ücretsiz kahve (1…10)
//   referral.max_stamps       → bir kişinin davetlerden kazanabileceği toplam yaprak (0 = sınırsız)
//   birthday.enabled / birthday.min_account_age_days / birthday.min_total_coffees
//
// Eşik + ücretsiz kahve adedi set_loyalty_config RPC'siyle yazılır: eşik değişince
// mevcut yapraklar dönüştürülür ve önce sürüm kaydı alınır (sunucu:
// migrations/20261212100400_settings_parity.sql → _add_stamps, set_loyalty_config).
// Sunucu varsayılanları: serentycafe-app/supabase/migrations (setting_int …).
// -----------------------------------------------------------------------------

import { STAMP_GOAL } from "./supabase";
import { getLoyaltyItem } from "./loyaltyItem";

/** Ayar hiç okunamadığında kullanılacak değerler (sunucu varsayılanlarıyla AYNI). */
export const LEGACY = {
  stampsPerCard: STAMP_GOAL,
  freePerCard: 1,
  maxCoffeesPerScan: 10,
  welcomeStamps: 0,
  maxQrPerDay: 10,
  qrTtlSeconds: 120,
  referralStamps: 1,
  referralWindowDays: 14,
  giftEnabled: true,
  birthdayNotification: true,
  referralMaxStamps: 10,
};

/** Panelde girilebilecek sınırlar — sunucudaki kontrolle AYNI. */
export const LIMITS = {
  stampsPerCard: { min: 1, max: 50 },
  welcomeStamps: { min: 0, max: 10 },
  maxStampsPerQr: { min: 1, max: 10 },
  maxQrPerDay: { min: 1, max: 100 },
  qrTtlSeconds: { min: 30, max: 900 },
  // 0 = davet ödülü kapalı (kod yine bağlanır).
  referralStamps: { min: 0, max: 10 },
  referralWindowDays: { min: 1, max: 90 },
  freePerCard: { min: 1, max: 10 },
  // 0 = davet tavanı yok.
  referralMaxStamps: { min: 0, max: 100 },
};

/** Tek okutmada basılabilecek en fazla yaprak (sunucu: least(10, max_stamps_per_qr)). */
export const MAX_BULK_SCAN = 10;

/** Sayıyı güvenli aralığa çeker. Geçersiz/boş girdi → fallback. */
export function clampSetting(v, { min, max }, fallback) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const bool = (v, fallback) => (v === true || v === false ? v : fallback);

/**
 * Ayar haritasından sadakat yapılandırmasını çıkarır.
 *
 * @param map `{ "loyalty.stamp_goal": 8, … }` (app_settings key → value).
 *   Geriye dönük: `{ loyalty_v2: { stamps_per_card, … } }` biçimi de okunur.
 */
export function loyaltyConfig(map) {
  const m = map || {};
  const v2 = m.loyalty_v2 && typeof m.loyalty_v2 === "object" ? m.loyalty_v2 : {};
  const pick = (key, alt) => (m[key] !== undefined ? m[key] : alt);

  const stampsPerCard = clampSetting(pick("loyalty.stamp_goal", v2.stamps_per_card), LIMITS.stampsPerCard, LEGACY.stampsPerCard);
  const maxCoffeesPerScan = clampSetting(
    pick("loyalty.max_stamps_per_qr", v2.max_stamps_per_qr),
    LIMITS.maxStampsPerQr,
    LEGACY.maxCoffeesPerScan,
  );

  return {
    /** Çoklu okutma açık mı (tek okutmada 1'den fazla yaprak)? */
    enabled: maxCoffeesPerScan > 1,
    bulkEnabled: maxCoffeesPerScan > 1,
    stampsPerCard,
    freePerCard: clampSetting(m["loyalty.free_per_card"], LIMITS.freePerCard, LEGACY.freePerCard),
    maxCoffeesPerScan,
    welcomeStamps: clampSetting(m["loyalty.welcome_stamps"], LIMITS.welcomeStamps, LEGACY.welcomeStamps),
    maxQrPerDay: clampSetting(m["loyalty.max_qr_per_day"], LIMITS.maxQrPerDay, LEGACY.maxQrPerDay),
    qrTtlSeconds: clampSetting(m["loyalty.qr_ttl_seconds"], LIMITS.qrTtlSeconds, LEGACY.qrTtlSeconds),
    referralStamps: clampSetting(pick("referral.reward_stamps", v2.referral_stamps), LIMITS.referralStamps, LEGACY.referralStamps),
    referralWindowDays: clampSetting(m["referral.window_days"], LIMITS.referralWindowDays, LEGACY.referralWindowDays),
    referralMaxStamps: clampSetting(m["referral.max_stamps"], LIMITS.referralMaxStamps, LEGACY.referralMaxStamps),
    giftEnabled: bool(m["gift.enabled"], LEGACY.giftEnabled),
    birthdayNotification: bool(m["loyalty.birthday_notification"], LEGACY.birthdayNotification),
  };
}

/** Adedi geçerli aralığa çeker: 1 … max. */
export function clampCount(v, max) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(n, Math.max(1, max)));
}

/** "8 kahve alana 9. kahve bedava" gibi insan okunur özet (ürün: loyalty.item). */
export function loyaltySummary(stampsPerCard, freePerCard = 1, item = getLoyaltyItem()) {
  const u = item.name;
  if (freePerCard > 1) {
    return `${stampsPerCard} ${u} alana sonraki ${freePerCard} ${u} bedava`;
  }
  return `${stampsPerCard} ${u} alana ${stampsPerCard + 1}. ${u} bedava`;
}
