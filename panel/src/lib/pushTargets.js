// =============================================================================
// pushTargets — bildirim "Dokununca açılacak ekran" seçicisinin kataloğu (Serenity)
// =============================================================================
// Bildirime dokununca açılacak uygulama ekranı (notifications.href). Üretilen
// yol iki kurala uymak ZORUNDA:
//   • public.valid_href (sunucu, CHECK kısıtı): ^/[A-Za-z0-9/_?=&\-\[\]]*$
//   • uygulama src/app/_layout.js safeHref: push verisindeki href'te '?' YOK
//     → sorgu parametreli hedef eklenmez, yalnız düz yol.
// Rotalar uygulamanın Expo Router dosyalarıdır (src/app/*). Yeni ekran
// eklenirse burayı da güncelle.
//
// "Bildirim detayı" (boş yol) varsayılan: href null kalır, send-notification
// '/notifications' gönderir — bildirim, Bildirimler ekranında görsel + tam
// metinle açılır.
//
// "Web sayfası (https://)": Koordinat'taki gibi bağlantı bildirime dokununca
// DEĞİL, uygulamadaki bildirim detayından açılır (notifications.link_url;
// push verisindeki href yine /notifications). Seçici durumunda https adresi
// launchUrl alanında tutulur; NotificationsPanel gönderirken linkUrl'e ayırır.
// -----------------------------------------------------------------------------

// param: ek bilgi isteyen hedefler → { kind: "record", table, labelField, label }
// (kampanya / ürün / oyun / yazı kaydı seçilir; yol = prefix + kayıt id'si).
import { itemText } from "./loyaltyItem";

export const PUSH_TARGETS = [
  { key: "detail", label: "Bildirim detayı (varsayılan · Bildirimler ekranı)", path: "" },
  { key: "home", label: "Ana sayfa", path: "/" },
  { key: "card", label: "Dijital müdavim kartı (Huzur Kartı)", path: "/card" },
  { key: "qr", label: "QR kodum (kasada okutulacak)", path: "/qr" },
  { key: "scan", get label() { return itemText("QR okut (yaprak / ücretsiz {urun})"); }, path: "/scan" },
  { key: "rewards", get label() { return itemText("Ödüllerim (ücretsiz {urun.plural}, kuponlar)"); }, path: "/rewards" },
  { key: "history", get label() { return itemText("{Urun} geçmişi"); }, path: "/history" },
  { key: "gift", get label() { return itemText("{Urun} hediye et"); }, path: "/gift" },
  { key: "menu", label: "Menü", path: "/menu" },
  {
    key: "product",
    label: "Belirli ürün",
    prefix: "/product/",
    param: { kind: "record", table: "products", labelField: "name", label: "Ürün" },
  },
  {
    key: "campaign",
    label: "Belirli kampanya",
    prefix: "/campaign/",
    param: { kind: "record", table: "campaigns", labelField: "title", label: "Kampanya" },
  },
  { key: "achievements", label: "Rozetler & seviyeler", path: "/achievements" },
  { key: "wheel", label: "Günün Çarkı", path: "/wheel" },
  { key: "games", label: "Oyunlar", path: "/games" },
  {
    key: "game",
    label: "Belirli oyun",
    prefix: "/game/",
    param: { kind: "record", table: "games", labelField: "name", label: "Oyun" },
  },
  { key: "leaderboard", label: "Liderlik tablosu", path: "/leaderboard" },
  {
    key: "blog_post",
    label: "Journal yazısı",
    prefix: "/blog/",
    param: { kind: "record", table: "posts", labelField: "title", label: "Yazı" },
  },
  { key: "fal", label: "Fal merkezi", path: "/fal" },
  { key: "fal_coffee", label: "Kahve falı", path: "/fal/coffee" },
  { key: "fal_tarot", label: "Tarot falı", path: "/fal/tarot" },
  { key: "student", label: "Öğrenci doğrulama", path: "/student" },
  { key: "invite", label: "Arkadaşını davet et", path: "/invite" },
  { key: "feedback", label: "Görüş & öneri", path: "/feedback" },
  { key: "notifications", label: "Bildirimler", path: "/notifications" },
  { key: "url", label: "Web sayfası (https://)", param: { kind: "url", label: "Bağlantı" } },
];

// Kayıt kimlikleri (campaigns/products/posts/games.id) ^[a-z0-9-]{2,60}$
const ID_RE = /^[a-z0-9-]{2,60}$/;

/** Seçim → href (notifications.href). Geçersizse { error }. */
export function buildLaunchUrl(key, param) {
  const t = PUSH_TARGETS.find((x) => x.key === key) || PUSH_TARGETS[0];
  const v = String(param || "").trim();
  if (t.param?.kind === "record") {
    return ID_RE.test(v) ? { url: t.prefix + v } : { error: `${t.param.label} seç` };
  }
  if (t.param?.kind === "url") {
    return /^https:\/\/[^\s<>"]+$/i.test(v) && v.length <= 500 ? { url: v } : { error: "https:// ile başlayan bir bağlantı yaz" };
  }
  return { url: t.path };
}

/** Kayıtlı href → seçici durumu (taslak / plan / geçmişten kopyala). */
export function parseLaunchUrl(url) {
  const u = String(url || "").trim();
  if (!u) return { key: "detail", param: "" };
  if (/^https:\/\//i.test(u)) return { key: "url", param: u };
  const rec = PUSH_TARGETS.find((x) => x.prefix && u.startsWith(x.prefix));
  if (rec) return { key: rec.key, param: u.slice(rec.prefix.length) };
  const t = PUSH_TARGETS.find((x) => x.path && x.path === u);
  if (t) return { key: t.key, param: "" };
  // Eski/özel yol (ör. /rewards?tab=…): katalogda yok → ana ekran seçili kalmasın,
  // varsayılana düşülür ve kullanıcı yeniden seçer.
  return { key: "detail", param: "" };
}
