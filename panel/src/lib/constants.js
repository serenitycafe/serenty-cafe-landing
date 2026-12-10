// Etiketler ve sabit listeler (veritabanı CHECK kısıtlarıyla uyumlu).
// Sadakat ödül ürününden ("kahve") söz eden etiketler getter + itemText ile yazılır:
// ürün Ayarlar › Sadakat › Ödül ürünü'nden değişir (lib/loyaltyItem.js).
import { getLoyaltyItem, itemText } from "./loyaltyItem";

// loyalty_events.kind
export const EVENT_KINDS = {
  purchase: { label: "Yaprak (alışveriş)", icon: "🍃" },
  reward_earned: { label: "Kart doldu", icon: "🎉" },
  reward_redeemed: { get label() { return itemText("Ücretsiz {urun} kullandı"); }, get icon() { return getLoyaltyItem().emoji; } },
  reward_refund: { get label() { return itemText("Ücretsiz {urun} iadesi"); }, icon: "↩️" },
  gift_sent: { get label() { return itemText("{Urun} hediye etti"); }, icon: "🎁" },
  gift_received: { get label() { return itemText("{Urun} hediyesi aldı"); }, icon: "🎁" },
  referral: { label: "Davet ödülü", icon: "🤝" },
  game_prize: { label: "Oyun ödülü", icon: "🏆" },
  wheel_won: { label: "Çarktan kupon", icon: "🎡" },
  coupon_used: { label: "Kupon kullandı", icon: "🏷️" },
  admin_adjust: { label: "Panel düzeltmesi", icon: "🛠️" },
  welcome: { label: "Hoş geldin", icon: "👋" },
  birthday: { label: "Doğum günü pastası", icon: "🎂" },
};
export const eventKind = (k) => EVENT_KINDS[k] || { label: k || "—", icon: "•" };

// activity_feed(p_kind)
export const ACTIVITY_FILTERS = [
  { key: "all", label: "Tümü" },
  { key: "purchase", label: "Yaprak" },
  { key: "reward_redeemed", get label() { return itemText("Ücretsiz {urun}"); } },
  { key: "coupon_used", label: "Kupon kullanımı" },
  { key: "gift", label: "Hediye" },
  { key: "reward_earned", label: "Kart doldu" },
  { key: "admin_adjust", label: "Panel düzeltmesi" },
  { key: "game_prize", label: "Oyun ödülü" },
  { key: "wheel_won", label: "Çark kazancı" },
  { key: "referral", label: "Davet" },
];

// admin_customers(p_filter, p_sort)
export const CUSTOMER_FILTERS = [
  { key: "all", label: "Tümü" },
  { key: "active", label: "Son 30 günde gelen" },
  { key: "inactive_14", label: "14+ gündür gelmeyen" },
  { key: "reward", get label() { return itemText("Ücretsiz {urun.poss3} olan"); } },
  { key: "new_7", label: "Son 7 günde katılan" },
  { key: "birthday", label: "Bu ay doğum günü" },
  { key: "marketing", label: "Pazarlama izni veren" },
  { key: "disabled", label: "Pasif hesaplar" },
  { key: "staff", label: "Panel kullanıcıları" },
];
export const CUSTOMER_SORTS = [
  { key: "recent", label: "En yeni" },
  { key: "coffee", get label() { return itemText("En çok {urun}"); } },
  { key: "stamps", label: "En çok yaprak" },
  { key: "last_purchase", label: "Son alışveriş" },
  { key: "name", label: "İsim (A–Z)" },
];

// achievements.metric
export const ACHIEVEMENT_METRICS = {
  get total_coffee() { return itemText("Toplam {urun}"); },
  get rewards_redeemed() { return itemText("Kullanılan ücretsiz {urun}"); },
  get gifts_sent() { return itemText("Hediye edilen {urun}"); },
  invites: "Ödüllenen davet",
  get morning_coffee() { return itemText("09:00 öncesi {urun}"); },
  get night_coffee() { return itemText("23:00 sonrası {urun}"); },
  game_top3: "Oyunda ilk 3",
  game_days: "Oyun oynanan gün",
  wheel_spins: "Çark çevirme",
  coupons_used: "Kullanılan kupon",
  feedback_sent: "Gönderilen görüş",
};

// feedback_threads.status
export const FEEDBACK_STATUS = {
  open: { label: "Açık", cls: "warn" },
  answered: { label: "Yanıtlandı", cls: "info" },
  closed: { label: "Kapalı", cls: "neutral" },
};

// notifications.type
export const NOTIF_TYPES = {
  campaign: { label: "Kampanya", hint: "Ticari ileti — push yalnız pazarlama izni verenlere gider." },
  loyalty: { label: "Sadakat", get hint() { return itemText("Yaprak, ücretsiz {urun}, kupon gibi hizmet bildirimi."); } },
  game: { label: "Oyun", hint: "Oyun ve liderlik tablosu duyurusu." },
  system: { label: "Sistem", hint: "Hizmet / bilgilendirme (güncelleme, çalışma saati…)." },
};
export const NOTIF_STATUS = {
  draft: { label: "Taslak", cls: "neutral" },
  scheduled: { label: "Zamanlandı", cls: "info" },
  sending: { label: "Gönderiliyor", cls: "warn" },
  sent: { label: "Gönderildi", cls: "ok" },
  cancelled: { label: "İptal", cls: "neutral" },
  failed: { label: "Başarısız", cls: "danger" },
};

// Uygulamadaki rotalar (Expo Router) — bildirim bağlantıları için. public.valid_href ile uyumlu.
export const DEEP_LINKS = [
  { href: "", label: "Bağlantı yok (bildirim kutusu)" },
  { href: "/wheel", label: "Günün Çarkı" },
  { href: "/rewards", label: "Ödüllerim / Huzur Kartı" },
  { href: "/history", get label() { return itemText("{Urun} geçmişi"); } },
  { href: "/games", label: "Oyunlar" },
  { href: "/menu", label: "Menü" },
  { href: "/notifications", label: "Bildirimler" },
  { href: "/feedback", label: "Görüş & öneri" },
  { href: "/invite", label: "Arkadaşını davet et" },
];
// Kayda bağlı rotalar: /campaign/<id>, /product/<id>, /blog/<id>
export const DEEP_LINK_KINDS = [
  { key: "campaign", prefix: "/campaign/", label: "Kampanya", table: "campaigns", labelField: "title" },
  { key: "product", prefix: "/product/", label: "Ürün", table: "products", labelField: "name" },
  { key: "blog", prefix: "/blog/", label: "Journal yazısı", table: "posts", labelField: "title" },
];

// wheel_prizes.tone
export const WHEEL_TONES = {
  cream: { label: "Krem", color: "#F7F3EA" },
  green: { label: "Yeşil", color: "#2D5925" },
  gold: { label: "Altın", color: "#C5A46D" },
  forest: { label: "Orman", color: "#193B24" },
};

// products.art
export const PRODUCT_ARTS = {
  latte: "Latte",
  espresso: "Espresso",
  turkish: "Türk kahvesi",
  iced: "Soğuk içecek",
  lemonade: "Limonata",
  tea: "Çay",
  herbal: "Bitki çayı",
  kunefe: "Künefe",
  cake: "Pasta",
  croissant: "Kruvasan",
  plate: "Tabak",
};
