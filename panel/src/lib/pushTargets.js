// =============================================================================
// pushTargets — bildirim "Hedef ekran" seçicisinin kataloğu
// =============================================================================
// Bildirime dokununca açılacak uygulama ekranı. Üretilen yol uygulamanın
// allowlist'ine uymak ZORUNDA: config/pushRoutes.js (uygulama) ve
// supabase/functions/_shared/push.ts (sunucu, uymayanı reddeder). Yeni hedef
// eklerken üçünü birlikte güncelle.
//
// "Bildirim detayı" (boş yol) varsayılan: bildirim, uygulamadaki Bildirimler
// ekranında görsel + tam metinle açılır — kampanya detayı için en uygunu.
// -----------------------------------------------------------------------------

export const GAME_OPTIONS = [
  ["parrot", "Papağan", "/games/parrot"],
  ["piano", "Piyano", "/games/piano"],
  ["jungle", "Orman Koşusu", "/games/jungle-run"],
  ["blast", "Çekirdek Patlaması", "/games/bean-blast"],
  ["ninja", "Barista Ninja", "/games/barista-ninja"],
  ["hit", "Kahve Hit", "/games/kahve-hit"],
  ["blok", "Blok Fırtınası", "/games/blok-firtinasi"],
  ["savas", "Kahve Savaşları", "/games/kahve-savaslari"],
];

// param: ek bilgi isteyen hedefler → { kind: "slug" | "game", label, optional? }
export const PUSH_TARGETS = [
  { key: "detail", label: "Bildirim detayı (varsayılan · kampanya detayı)", path: "" },
  { key: "home", label: "Ana sayfa", path: "/(tabs)" },
  { key: "card", label: "Dijital müdavim kartı", path: "/(modals)/settings" },
  { key: "gifts", label: "Hediyelerim (ücretsiz kahveler)", path: "/(modals)/free-coffees" },
  { key: "campaigns", label: "Kampanyalar (ana sayfa)", path: "/(tabs)" },
  { key: "qr", label: "QR okut", path: "/(tabs)/qr" },
  { key: "history", label: "Kahve geçmişi", path: "/(modals)/coffee-history" },
  { key: "products", label: "Ürünler / menü", path: "/(modals)/products" },
  { key: "achievements", label: "Başarımlar", path: "/(modals)/achievements" },
  { key: "invite", label: "Arkadaşını davet et", path: "/(modals)/invite" },
  { key: "games", label: "Oyunlar", path: "/games" },
  { key: "game", label: "Belirli oyun", param: { kind: "game", label: "Oyun" } },
  { key: "championship", label: "Şampiyona (Blok Fırtınası)", path: "/games/blok-firtinasi" },
  {
    key: "leaderboard",
    label: "Liderlik tablosu",
    path: "/games/leaderboard",
    param: { kind: "game", label: "Oyun (opsiyonel)", optional: true },
  },
  { key: "fal", label: "Fal", path: "/fal" },
  { key: "coffee_fal", label: "Kahve falı", path: "/fal/coffee/welcome" },
  { key: "tarot", label: "Tarot", path: "/fal/tarot/welcome" },
  { key: "blog", label: "Blog", path: "/blog" },
  { key: "blog_post", label: "Blog yazısı", param: { kind: "slug", label: "Yazının adresi (slug)" } },
  { key: "url", label: "Web sayfası (https://)", param: { kind: "url", label: "Bağlantı" } },
];

const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

/** Seçim → launchUrl (sunucuya giden). Geçersizse { error }. */
export function buildLaunchUrl(key, param) {
  const t = PUSH_TARGETS.find((x) => x.key === key) || PUSH_TARGETS[0];
  const v = String(param || "").trim();
  switch (t.key) {
    case "game": {
      const g = GAME_OPTIONS.find((x) => x[0] === v);
      return g ? { url: g[2] } : { error: "Oyun seç" };
    }
    case "leaderboard":
      return { url: v && GAME_OPTIONS.some((x) => x[0] === v) ? `${t.path}?game=${v}` : t.path };
    case "blog_post":
      return SLUG_RE.test(v) ? { url: `/blog/${v}` } : { error: "Geçerli bir blog adresi (slug) yaz" };
    case "url":
      return /^https:\/\/[^\s]+$/i.test(v) ? { url: v } : { error: "https:// ile başlayan bir bağlantı yaz" };
    default:
      return { url: t.path };
  }
}

/** Kayıtlı launchUrl → seçici durumu (taslak / plan / geçmişten kopyala). */
export function parseLaunchUrl(url) {
  const u = String(url || "").trim();
  if (!u) return { key: "detail", param: "" };
  if (/^https:\/\//i.test(u)) return { key: "url", param: u };
  const blog = u.match(/^\/blog\/([^/?]+)$/);
  if (blog) return { key: "blog_post", param: blog[1] };
  const lb = u.match(/^\/games\/leaderboard(?:\?game=([a-z]+))?$/);
  if (lb) return { key: "leaderboard", param: lb[1] || "" };
  const game = GAME_OPTIONS.find((g) => g[2] === u);
  if (game && game[0] !== "blok") return { key: "game", param: game[0] };
  const t = PUSH_TARGETS.find((x) => x.path && x.path === u && !x.param);
  return t ? { key: t.key, param: "" } : { key: "url", param: u };
}
