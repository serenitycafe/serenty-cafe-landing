import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { releaseReplaced, uploadImage as uploadMedia } from "../lib/media";
import { useToast } from "../components/Toast.jsx";
import GameAwards from "../components/GameAwards.jsx";
import ClashReview from "../components/ClashReview.jsx";
import BlastSettings from "../components/BlastSettings.jsx";
import PanelUsers from "../components/PanelUsers.jsx";
import PresenceWindowSetting from "../components/PresenceWindowSetting.jsx";
import { usePanelAccess } from "../lib/panelAccess";
import { getStoredTheme, setTheme } from "../lib/theme";
import {
  LIMITS,
  MAX_BULK_SCAN,
  loyaltyConfig,
  loyaltySummary,
} from "../lib/loyalty";

// Tema seçenekleri — "Görünüm" sekmesi. Tercih cihaza (localStorage) yazılır,
// app_settings'e DEĞİL: bu panelin görünümüdür, mobil uygulamayı etkilemez.
const THEME_OPTIONS = [
  { key: "light", emoji: "☀️", label: "Açık", desc: "Aydınlık ortam / gündüz" },
  { key: "dark", emoji: "🌙", label: "Koyu", desc: "Loş ortam / akşam vardiyası" },
  { key: "system", emoji: "🖥", label: "Sistem", desc: "Cihaz ayarını izler" },
];

// Uygulama modülleri — app_settings.modules içindeki anahtarlar.
// Kapatılınca ilgili modül mobil uygulamada gizlenir.
const MODULE_ITEMS = [
  {
    key: "fal",
    label: "Falcı Papağan",
    desc: "Anasayfadaki kahve falı, tarot, burç modülü",
  },
];

const DEFAULT_MODULES = {
  fal: true,
};

// Fal türleri — app_settings.fal_settings.types anahtarları (mobil FAL_TYPES ile aynı).
const FAL_TYPE_ITEMS = [
  { key: "coffee", label: "Kahve Falı ☕", desc: "Fincan fotoğrafıyla telve yorumu" },
  { key: "tarot", label: "Tarot 🃏", desc: "3 kart açılımı (Geçmiş/Şimdi/Gelecek)" },
];
// ⚠️ "palm" (El Falı) KALDIRILDI — mobil taraftaki FAL_TYPES'tan da çıkarıldı
// (koordinat-app/config/falTheme.js). Panelde anahtar bırakmak, açıldığında
// hiçbir şey yapmayan ölü bir ayar olurdu.
// ⚠️ app_settings.fal_settings.types.palm KAYDI SİLİNMEDİ: eski satırlarda
// duruyor ama artık kimse okumuyor, zararsız.

// Oyunlar — app_settings.game_settings anahtarları.
//
// ⚠️ MOBİL KATALOGLA AYNI OLMALI: koordinat-app/config/gamesTheme.js GAMES
// dizisi tek kaynak. Buradaki liste ondan sapıyorsa panel ya var olmayan bir
// oyunu kapatmayı önerir ya da gerçek bir oyunu gizleyecek düğmeyi hiç
// göstermez.
//
// NOT: "memory" ve "stack" uygulamadan kaldırıldı; eski anahtarlar
// app_settings içinde kalabilir ama artık okunmaz.
//
// "coffee-io" da KALDIRILDI (bkz. supabase/game_scores_coffee_io_revert.sql):
// oyun katalogdan çıktı, o yüzden panelden de çıkarıldı — aksi hâlde
// yönetici var olmayan bir oyunu aç/kapa ediyordu.
//
// "merge" (Kahve Birleştir) ve "barista" da KALDIRILDI (bkz.
// supabase/game_remove_merge_barista.sql); sunucuda `false` tutuluyor ki
// mağazadaki eski sürümlerde de görünmesinler.
//
// "zigzag" da KALDIRILDI (bkz. supabase/game_zigzag_revert.sql): oyun
// katalogdan çıktı, o yüzden panelden de çıkarıldı.
//
// Sıra mobil lobideki kart sırasıyla aynı tutuldu (parrot → …,
// bkz. app/games/index.js orderedGames).
const GAME_ITEMS = [
  {
    key: "parrot",
    label: "Papağan Uçuşu 🦜",
    desc: "Sonsuz uçuş — yüksek skor",
  },
  // ⚠️ piano EKSİKTİ: oyun lobide vardı ama panelden kapatılamıyordu.
  { key: "piano", label: "Piyano Karoları 🎹", desc: "Siyah karolara bas, melodiyi çal" },
  {
    key: "jungle",
    label: "Çekirdek Peşinde 🌴",
    desc: "Temple Run tarzı sonsuz orman koşusu",
  },
  {
    key: "blast",
    label: "Çekirdek Patlaması 💥",
    desc: "Ball Blast tarzı — espresso makinesiyle çekirdek patlat",
  },
  {
    key: "ninja",
    label: "Barista Ninja 🥷",
    desc: "Stick Hero tarzı — çubukla köprü kur, kahve çekirdeği topla",
  },
  {
    key: "hit",
    label: "Kahve Hit 🎯",
    desc: "Knife Hit tarzı — dönen hedefe kahve ekipmanı fırlat, boss'ları yen",
  },
  {
    key: "blok",
    label: "Blok Fırtınası 🧱",
    desc: "BBTAN tarzı — topları sektir, numaralı blokları kır; skor sunucuda tekrar oynatılarak doğrulanır",
  },
  {
    key: "savas",
    label: "Kahve Savaşları ☕",
    desc: "Çok oyunculu topçu savaşı (1v1 / 2v2 / özel oda / dereceli) — Cloudflare sunucusu; yalnız yeni uygulama sürümünde görünür",
  },
];

// Oyun lobisi görselleri — app_settings.game_art anahtarları
// ({ reward, parrot, piano, jungle } → R2 adresi). Mobil: app/games/index.js
// (artUrl). Görseller uygulama paketinde DEĞİL: buradan yüklenip değiştirilir,
// uygulama boyutu büyümez ve görsel değişikliği için sürüm gerekmez.
// Yüklerken tarayıcıda WebP'ye çevrilip 4 boyutta (128…1080) R2'ye yazılır;
// kaydedince değişen/kaldırılan eski görsel R2'den silinir (releaseReplaced).
// ⚠️ Oyun anahtarları GAME_ITEMS ile aynı olmalı.
const GAME_ART_ITEMS = [
  {
    key: "reward",
    label: "Ödül kartı",
    desc: "“Her oyunda 1. olan kahve kazanır” kartının zemini",
    ratio: 3.6,
    hint: "Geniş yatay (ör. 1500×420). Görsel SAĞA yaslanır; sol yarı yazının altında kalır — orayı sade/açık tutun.",
  },
  ...GAME_ITEMS.map((g) => ({
    key: g.key,
    label: g.label,
    desc: "Oyun kartının zemini",
    ratio: 2.35,
    hint: "Geniş yatay (ör. 1500×640). Görsel SAĞA yaslanır; sol taraf koyu perde + yazının altında kalır — karakteri sağa koyun.",
  })),
];

const DEFAULT_FAL_SETTINGS = {
  daily_free: 1,
  types: { coffee: true, tarot: true },
  referral_credit: 1,
};
const DEFAULT_QUEST_SETTINGS = { enabled: true, reward_credits: 1 };

/**
 * SADAKAT KURALI — eşik ve ödül PANELDEN serbestçe ayarlanır.
 *
 *   stamps_per_card → kart dolması için kaç kahve alınacak (1…50)
 *   free_per_card   → kart dolunca kaç bedava kahve verilecek (1…10)
 *   enabled         → ÇOKLU OKUTMA (kasada adet girişi). Eşikle ilgisi YOK.
 *
 * ⚠️ `enabled` ARTIK EŞİĞİ BELİRLEMİYOR. Eskiden bu bayrak "5 mi 10 mu"
 * demekti; artık eşik ayrı bir sayı. Bayrak yalnızca kasanın tek okutmada
 * birden fazla damga basabilmesini açıp kapatıyor — böylece "8 kahve ama
 * tek tek okut" gibi bir yapılandırma da mümkün.
 *
 * Sunucu tarafı aynı ayarı okuyor:
 * supabase/loyalty_custom_threshold.sql → stamps_per_card() / free_per_card()
 */
const DEFAULT_LOYALTY_SETTINGS = {
  enabled: false,
  stamps_per_card: 5,
  free_per_card: 1,
  // Davet kodu ödülü: kodu paylaşan kişiye kaç papağan damgası verilecek.
  // 0 = ödül kapalı (kod yine bağlanır, damga yazılmaz).
  // Sunucu: supabase/referral_stamp_reward.sql → referral_stamps()
  referral_stamps: 1,
  // Bir kişinin davetlerden kazanabileceği TOPLAM damga tavanı (0 = sınırsız).
  // İstismar koruması — supabase/referral_antifraud.sql
  referral_max_stamps: 10,
};

/**
 * DOĞUM GÜNÜ PASTASI İKRAMI — varsayılan KAPALI.
 *
 * Açık = doğum günü olan kullanıcıya sabah push gider, uygulamada kutlama
 *        (konfeti + kart) çıkar ve kasada QR ile pasta teslim alınabilir.
 *
 * ⚠️ VARSAYILAN KAPALI OLMASI KRİTİK: bu bir MALİYET taahhüdüdür. Açıldığı
 * andan itibaren o gün doğum günü olan HERKES ertesi sabah bildirim alır ve
 * kasaya pasta için gelir. Ne zaman başlayacağı — pasta stoğu, personel
 * bilgilendirmesi, duyuru — işletmenin kararıdır.
 *
 * Sunucu tarafı aynı ayarı okuyor: supabase/birthday.sql → birthday_enabled()
 * Mobil taraf da aynı: config/supabase.js → getAppSettings.birthdayEnabled
 */
/**
 * Doğum günü pastası ikramı (app_settings.birthday).
 *
 *   enabled              → özellik açık mı
 *   min_account_age_days → doğum günü, hesap açıldıktan en az kaç gün sonra
 *                          gelmeli (0 = şart kapalı)
 *   min_total_coffees    → pasta için en az kaç kahve alınmış olmalı
 *                          (0 = şart kapalı)
 *
 * Son iki alan SUİSTİMAL KORUMASIDIR: kullanıcı hesabını silip yeniden
 * kaydolarak yarının tarihini girebiliyor ve her gün pasta alabilirdi.
 * Sunucu tarafı: supabase/birthday_antifraud.sql →
 * birthday_min_account_age_days() / birthday_min_total_coffees()
 */
const DEFAULT_BIRTHDAY_SETTINGS = {
  enabled: false,
  min_account_age_days: 30,
  min_total_coffees: 3,
};
const BIRTHDAY_LIMITS = {
  minAccountAgeDays: { min: 0, max: 365 },
  minTotalCoffees: { min: 0, max: 100 },
};
// Varsayılan: hepsi AÇIK. Sunucuda anahtar yoksa mobil taraf da oyunu açık
// sayıyor (`gameSettings[key] !== false`), yani iki taraf aynı varsayımda.
//
// ⚠️ KALDIRILAN OYUNLARIN ANAHTARI BURADA YOK ama sunucuda DURUYOR ve
// durmalı: 'zigzag' sunucuda `false` olarak tutuluyor (bkz.
// supabase/game_zigzag_revert.sql ADIM 4). Sebebi, mağazadaki ESKİ uygulama
// sürümlerinin oyunu hâlâ içermesi — anahtar silinirse `!== false` testinden
// geçer ve oyun o sürümlerde geri gelir.
//
// Bu liste yalnızca "sunucuda hiç kayıt yoksa" devreye giren varsayılan; yükleme
// sırasında sunucudan gelen değerlerin ÜSTÜNE yayılıyor (aşağıda setGameSettings)
// ve kaydederken hepsi geri yazılıyor. Yani zigzag: false okunur, korunur ve
// panel tarafından EZİLMEZ.
const DEFAULT_GAME_SETTINGS = {
  parrot: true,
  piano: true,
  jungle: true,
  blast: true,
  ninja: true,
  hit: true,
  blok: true,
  savas: true,
};

// Sayısal ayarları güvenli aralığa sabitle (panelden saçma değer girilmesin).
const clampInt = (v, min, max, fallback) => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

// Zorunlu güncelleme ayarı — app_settings.app_version.
// min_ios / min_android: bu sürümün ALTINDAKİLER güncellemeye zorlanır.
const DEFAULT_APP_VERSION = {
  min_ios: "",
  min_android: "",
  store_url_ios:
    "https://apps.apple.com/us/app/koordinat-coffee-factory/id6788413238",
  store_url_android:
    "https://play.google.com/store/apps/details?id=com.koordinat.coffeeapp",
};

/**
 * Sekme listesi.
 *
 * ⚠️ "Modüller" sekmesi GİZLİ (kaldırılmadı): panel kalabalıktı ve kurulumdan
 * sonra neredeyse hiç değişmiyor. app_settings.modules kaydı duruyor, mobil
 * uygulama okumaya devam ediyor; geri getirmek için listeye satır eklemek yeter.
 *
 * ⚠️ "Menü Görünürlüğü" ve "Metinler" (profile_menu / profile_texts) 2026-10
 * itibarıyla TAMAMEN KALDIRILDI: panel kaydediyordu ama mobil uygulama bu
 * kayıtları hiç okumuyordu — yönetici menüyü değiştirdiğini sanıyor, hiçbir
 * şey değişmiyordu. app_settings'teki eski satırlar zararsız, silinmedi.
 *
 * TAB_GROUPS aşağıdaki render bloklarının hepsini kapsar; bir sekmeyi listeden
 * çıkarmak onun içeriğini de gizler (section'lar `tab === key` ile çiziliyor).
 */
// Benzer ayarlar tek ana sekmede toplanır (sekme satırı tek satıra sığsın);
// birden çok bölümü olan grupta altta küçük bir alt sekme satırı çıkar.
// `tab` state'i ALT sekme anahtarını tutar → section'lar ve ?sekme=games
// gibi bağlantılar eskisi gibi çalışır.
const TAB_GROUPS = [
  {
    key: "look",
    label: "Görünüm",
    subs: [
      { key: "appearance", label: "Panel Teması" },
      // Kayıtlar ayrı: app_settings.splash / .onboarding.
      { key: "splash", label: "Açılış & Karşılama" },
    ],
  },
  {
    key: "fun",
    label: "Oyun & Fal",
    subs: [
      { key: "games", label: "Oyunlar" },
      { key: "fal", label: "Fal & Görev" },
    ],
  },
  {
    key: "loyalty",
    label: "Sadakat & Kampanya",
    subs: [
      { key: "loyalty", label: "Sadakat" },
      { key: "birthday", label: "Doğum Günü" },
      { key: "campaign", label: "Kampanya" },
    ],
  },
  // Kayıt: app_settings.staff_note → { text }.
  { key: "kasa", label: "Hatırlatma", subs: [{ key: "staff_note", label: "Hatırlatma Notu" }] },
  { key: "version", label: "Sürüm", subs: [{ key: "version", label: "Sürüm" }] },
  // Panel hesapları + modül yetkileri — yalnız yöneticiye görünür
  // (personel kendine/başkasına yetki veremez; sunucu da reddeder).
  {
    key: "panel_users",
    label: "Panel Kullanıcıları",
    adminOnly: true,
    subs: [{ key: "panel_users", label: "Panel Kullanıcıları" }],
  },
];

// ⚠️ THEME_FIELDS / DEFAULT_THEME / HEX_RE KALDIRILDI: "Uygulama Renkleri"
// sekmesi panelden çıkarıldı (mobil uygulama sabit tek renkli palete geçti —
// bkz. koordinat-app/config/brand.js). Renk alanı kalmayınca bu üç sabit de
// okuyansız kaldı.
// Karşılama (onboarding) — uygulamayı ilk kez açan, oturumu olmayan
// kullanıcıya bir kez gösterilen tanıtım sayfaları + giriş ekranı başlığı.
// Mobil taraf: koordinat-app/config/onboarding.js (aynı varsayılan metinler).
// ⚠️ YALNIZ TÜRKÇE. Başlık boş bırakılırsa uygulama varsayılana düşer.
// Başlıkta **çift yıldız** arası kalın yazılır, Enter satır kırar.
// focus: görselin kırpılırken kadrajda tutulacak noktası (0–100 %).
const DEFAULT_ONBOARDING = {
  enabled: true,
  show_skip: false,
  auth_title: "Hoş Geldin",
  labels: {
    swipe: "Kaydır ve Başla",
    continue: "Devam Et",
    finish: "Başla",
    skip: "Atla",
  },
  slides: [
    {
      title: "**Koordinat Coffee Factory**'ye\nHoş Geldin",
      text: "Özenle kavrulan kahveleri keşfet; her an için taze hazırlanır.",
      alt: "Koordinat Coffee Factory binasının dış cephesi",
    },
    {
      title: "Kahve **Topluluğunla**\nTanış",
      text: "Sevdiğin mahalle kahvecini bul, taze hazırlanmış bir fincanın tadını çıkar.",
      alt: "Sokaktan Koordinat Coffee Factory girişi",
    },
    {
      title: "Her Fincanda\n**Özen**",
      text: "Her Koordinat kahvesinin ardındaki zanaatı, kaliteyi ve sıcak atmosferi yaşa.",
      alt: "Kahve makineleri ve öğütücülerle Koordinat iç mekânı",
    },
    {
      title: "**Hızlı & Taze**\nKahve Teslimatı",
      text: "Sevdiğin Koordinat kahvesi, tazeliğini kaybetmeden kapına gelsin.",
      alt: "Koordinat teslimat çantasıyla kurye",
    },
    {
      title: "Her Günün\n**Keyfini Paylaş**",
      text: "Güzel kahve, anlamlı anlar ve onları özel kılan insanlar.",
      alt: "Koordinat bardaklarıyla kahve paylaşan arkadaşlar",
    },
  ].map((s) => ({ ...s, image_url: "", focus: { x: 50, y: 50 } })),
};

const ONBOARDING_LABEL_FIELDS = [
  { key: "swipe", label: "1. sayfa kaydırma metni", max: 24 },
  { key: "continue", label: "Ara sayfa butonu", max: 20 },
  { key: "finish", label: "Son sayfa butonu", max: 20 },
  { key: "skip", label: "Atla bağlantısı", max: 12 },
];

// Uygulama (config/onboarding.js normalize) en fazla 8 sayfa çizer. 1. sayfa
// her zaman logolu karşılama; en az bir fotoğraflı sayfa daha olmalı.
const OB_MIN = 2;
const OB_MAX = 8;
const EMPTY_SLIDE = {
  image_url: "",
  video_url: "",
  title: "",
  text: "",
  alt: "",
  focus: { x: 50, y: 50 },
};
// Uygulamadaki ilk sayfa marka adının rengi (logodaki yeşil).
const OB_BRAND_GREEN = "#006E63";

const clampPct = (v) =>
  Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : 50;

function normalizeOnboarding(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const slides = Array.isArray(r.slides) ? r.slides : [];
  const l = r.labels && typeof r.labels === "object" ? r.labels : {};
  return {
    enabled: r.enabled !== false,
    show_skip: r.show_skip === true,
    auth_title: r.auth_title || DEFAULT_ONBOARDING.auth_title,
    labels: Object.fromEntries(
      Object.entries(DEFAULT_ONBOARDING.labels).map(([k, d]) => [k, l[k] || d]),
    ),
    // Sayfa sayısı panelden değişir (OB_MIN–OB_MAX); kayıt yoksa 5 varsayılan.
    slides: Array.from(
      {
        length: Math.max(
          OB_MIN,
          Math.min(OB_MAX, slides.length || DEFAULT_ONBOARDING.slides.length),
        ),
      },
      (_, i) => {
        const d = DEFAULT_ONBOARDING.slides[i] || EMPTY_SLIDE;
        return {
          image_url: slides[i]?.image_url || "",
          video_url: slides[i]?.video_url || "",
          title: slides[i]?.title || d.title,
          text: slides[i]?.text ?? d.text,
          alt: slides[i]?.alt || d.alt,
          focus: {
            x: clampPct(slides[i]?.focus?.x ?? 50),
            y: clampPct(slides[i]?.focus?.y ?? 50),
          },
        };
      },
    ),
  };
}

// Uygulamadaki parseEmphasis ile aynı: "**kalın**" → <b>, \n → <br>.
// innerHTML YOK — panel metni React düğümü olarak çizilir.
function renderEmphasis(input) {
  const parts = String(input || "").split("**");
  if (parts.length % 2 === 0) {
    const tail = parts.pop();
    parts[parts.length - 1] += `**${tail}`;
  }
  return parts.map((t, i) => {
    const lines = t.split("\n").flatMap((ln, j) => (j ? [<br key={`b${j}`} />, ln] : [ln]));
    return i % 2 ? <b key={i}>{lines}</b> : <span key={i}>{lines}</span>;
  });
}

// Saatli kampanya — anasayfadaki dinamik kart bunu okur (DynamicHomeHero).
// Saat aralığı dışındayken kart kendiliğinden kaybolur; kimsenin panele girip
// kapatması gerekmez.
const DEFAULT_CAMPAIGN = {
  active: false,
  title: "",
  text: "",
  emoji: "☕",
  startHour: 8,
  endHour: 12,
  days: [], // boş = her gün. 1=Pzt ... 7=Paz
};

// QR ekranı başlığındaki hatırlatma notu — başlık satırına sığmalı.
const STAFF_NOTE_MAX = 160;

const WEEKDAYS = [
  { v: 1, label: "Pzt" },
  { v: 2, label: "Sal" },
  { v: 3, label: "Çar" },
  { v: 4, label: "Per" },
  { v: 5, label: "Cum" },
  { v: 6, label: "Cmt" },
  { v: 7, label: "Paz" },
];

export default function SettingsPanel() {
  const [modules, setModules] = useState(DEFAULT_MODULES);
  const [falSettings, setFalSettings] = useState(DEFAULT_FAL_SETTINGS);
  const [questSettings, setQuestSettings] = useState(DEFAULT_QUEST_SETTINGS);
  const [gameSettings, setGameSettings] = useState(DEFAULT_GAME_SETTINGS);
  // Oyun lobisi görselleri (app_settings.game_art) + o an yüklenen anahtar.
  const [gameArt, setGameArt] = useState({});
  const [artUploading, setArtUploading] = useState(null);
  // Otomatik kayıtta EN GÜNCEL değer — art arda iki yükleme birbirini ezmesin.
  const gameArtRef = useRef({});
  gameArtRef.current = gameArt;
  const [loyaltySettings, setLoyaltySettings] = useState(
    DEFAULT_LOYALTY_SETTINGS,
  );
  // ⚠️ SUNUCUDAKİ KAYITLI eşik — kutulara yazılan değerden AYRI tutulur.
  // Dönüşüm önizlemesi "şu andaki kuraldan yeni kurala" geçişi anlatıyor;
  // kıyas noktası olarak düzenlenmekte olan kutu kullanılsaydı tablo
  // kullanıcı yazdıkça kendi kendine kıyaslanıp anlamsızlaşırdı.
  // load() her kaydetme sonrası çağrıldığı için bu değer güncel kalır.
  const [savedLoyalty, setSavedLoyalty] = useState({
    stampsPerCard: DEFAULT_LOYALTY_SETTINGS.stamps_per_card,
    freePerCard: DEFAULT_LOYALTY_SETTINGS.free_per_card,
  });
  // Sadakat sürüm geçmişi (supabase/loyalty_versioning.sql).
  // Her eşik değişiminde sunucu tüm kullanıcıların damga/bedava durumunu
  // saklıyor; buradan istenen sürüme GERİ DÖNÜLEBİLİR.
  const [loyaltyVersions, setLoyaltyVersions] = useState([]);
  const [restoring, setRestoring] = useState(null); // geri alınan sürüm id'si
  const [birthdaySettings, setBirthdaySettings] = useState(
    DEFAULT_BIRTHDAY_SETTINGS,
  );
  const [appVersion, setAppVersion] = useState(DEFAULT_APP_VERSION);
  // Kritik OTA — app_settings.ota.critical_after (bkz. mobil
  // hooks/useOtaUpdates.js). Paketi bu andan eski cihazlar güncellemeyi
  // indirir indirmez yeniden başlar.
  const [ota, setOta] = useState({ critical_after: null });
  const [campaign, setCampaign] = useState(DEFAULT_CAMPAIGN);
  // Tüm personelin QR ekranında görünen tek ortak not (app_settings.staff_note).
  const [staffNote, setStaffNote] = useState("");
  // Açılış ekranı görseli (app_settings.splash → { image_url }).
  const [splash, setSplash] = useState({
    image_url: "",
    duration_ms: 5000,
    background_color: "#FFFFFF",
  });
  const [splashUploading, setSplashUploading] = useState(false);
  const [onboarding, setOnboarding] = useState(DEFAULT_ONBOARDING);
  // Hangi karşılama sayfasının görseli yükleniyor (index) — null = hiçbiri.
  const [obUploading, setObUploading] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null); // kaydedilen app_settings bölümü (ör. 'modules') | null
  // ⚠️ İlk grubun ilk alt sekmesi — sabit bir anahtar YAZILMAZ. Eski varsayılan "modules" idi ve
  // o sekme gizlenince panel hiçbir içerik göstermeden açılıyordu (section'lar
  // `tab === key` ile çiziliyor, eşleşen yoksa ekran boş kalır).
  // ?sekme=games gibi bir bağlantı doğrudan o sekmeyi açar (Analiz sayfası
  // "Ayarlar → Oyunlar"a buradan yönlendiriyor).
  const isPanelAdmin = usePanelAccess()?.role === "admin";
  const groups = TAB_GROUPS.filter((g) => !g.adminOnly || isPanelAdmin);
  const [tab, setTab] = useState(() => {
    let q = new URLSearchParams(window.location.search).get("sekme");
    if (q === "onboarding") q = "splash"; // eski ayrı sekmenin bağlantısı
    return groups.some((g) => g.subs.some((t) => t.key === q)) ? q : groups[0].subs[0].key;
  });
  const activeGroup = groups.find((g) => g.subs.some((t) => t.key === tab)) || groups[0];
  // Gruba geri dönünce en son bakılan alt sekme açılır.
  const lastSub = useRef({});
  lastSub.current[activeGroup.key] = tab;
  // Tema tercihi — anında uygulanır, "Kaydet" gerektirmez (yerel tercih).
  const [theme, setThemePref] = useState(getStoredTheme);
  const toast = useToast();

  function pickTheme(key) {
    setThemePref(setTheme(key));
  }

  // Son KAYDEDİLMİŞ değerler: kaydedince değişen görselleri R2'den bırakmak için.
  const savedRef = useRef({});

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("app_settings")
      .select("section, value");
    if (!error && data) {
      const map = {};
      data.forEach((r) => (map[r.section] = r.value || {}));
      savedRef.current = map;
      setModules({ ...DEFAULT_MODULES, ...(map.modules || {}) });
      setFalSettings({
        ...DEFAULT_FAL_SETTINGS,
        ...(map.fal_settings || {}),
        types: {
          ...DEFAULT_FAL_SETTINGS.types,
          ...(map.fal_settings?.types || {}),
        },
      });
      setQuestSettings({ ...DEFAULT_QUEST_SETTINGS, ...(map.quest_settings || {}) });
      setGameSettings({ ...DEFAULT_GAME_SETTINGS, ...(map.game_settings || {}) });
      setGameArt({ ...(map.game_art || {}) });
      // ⚠️ DÜZ YAYMA (spread) YETMEZ: bu özellikten ÖNCE kaydedilmiş satırlarda
      // `stamps_per_card` alanı YOK, yalnızca `enabled` var. Düz yaymada eşik
      // varsayılan 5'te kalır ve yeni sistemi açmış bir işletme panelde 5
      // görürken sunucu 10 uygulardı. loyaltyConfig() eksik alanı eski kuralla
      // (enabled ? 10 : 5) türetiyor — sunucudaki yedekle birebir aynı.
      const lc = loyaltyConfig(map);
      setLoyaltySettings({
        enabled: lc.enabled,
        stamps_per_card: lc.stampsPerCard,
        free_per_card: lc.freePerCard,
        referral_stamps: lc.referralStamps,
        referral_max_stamps: lc.referralMaxStamps,
      });
      // Dönüşüm önizlemesinin kıyas noktası — kaydedilmiş gerçek değer.
      setSavedLoyalty({
        stampsPerCard: lc.stampsPerCard,
        freePerCard: lc.freePerCard,
      });
      setBirthdaySettings({
        ...DEFAULT_BIRTHDAY_SETTINGS,
        ...(map.birthday || {}),
      });
      setAppVersion({ ...DEFAULT_APP_VERSION, ...(map.app_version || {}) });
      setOta({ critical_after: map.ota?.critical_after || null });
      setCampaign({ ...DEFAULT_CAMPAIGN, ...(map.campaign || {}) });
      setStaffNote(map.staff_note?.text || "");
      setSplash({
        image_url: map.splash?.image_url || "",
        duration_ms: map.splash?.duration_ms ?? 5000,
        background_color: map.splash?.background_color || "#FFFFFF",
      });
      setOnboarding(normalizeOnboarding(map.onboarding));
    } else if (error) {
      console.error(error);
      toast.error("Ayarlar yüklenemedi: " + error.message);
    }

    // Sürüm geçmişi AYRI RPC ile gelir (app_settings sorgusuyla ilgisi yok).
    // ⚠️ Hatası ayar yüklemesini BOZMAZ: versiyonlama SQL'i henüz
    // çalıştırılmamış bir kurulumda fonksiyon yoktur ve panel yine açılmalı.
    const { data: lv } = await supabase.rpc("list_loyalty_versions", {
      p_limit: 20,
    });
    if (lv?.success) setLoyaltyVersions(lv.versions || []);

    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Bir sürüme geri dön — damgalar ve bedava kahveler o günkü hâline yazılır.
   *
   * ⚠️ TERS ÖLÇEKLEME DEĞİL. Eşiği elle eski değere çevirmek damgaları GERİ
   * GETİRMEZ; ikinci bir kayıplı dönüşüm yapar (20 Eylül 2026 kazası tam
   * olarak buydu: 5→8→5 dönüşü bazı kullanıcılara hak etmedikleri bedava
   * kahve yazdı). Sunucu kaydedilmiş gerçek değerleri kopyalıyor.
   */
  async function restoreVersion(v) {
    // Önce PROVA: kaç kullanıcının etkileneceğini onaydan ÖNCE göster.
    const { data: dry, error: dryErr } = await supabase.rpc(
      "restore_loyalty_version",
      { p_version_id: v.id, p_dry_run: true },
    );
    if (dryErr || dry?.success === false) {
      toast.error(
        "Geri alma denenemedi: " +
          (dryErr?.message || dry?.message || "bilinmeyen hata"),
      );
      return;
    }

    const ok = window.confirm(
      `${v.stamps_per_card} kahvelik sürüme dönülecek.\n\n` +
        `${dry.users_to_restore} kullanıcının damga ve bedava kahve sayısı ` +
        `bu sürümdeki hâline yazılacak.\n` +
        (dry.users_gone > 0
          ? `${dry.users_gone} kullanıcı artık yok (atlanacak).\n`
          : "") +
        `\nBu işlem de sürümlenir — geri alınabilir.`,
    );
    if (!ok) return;

    setRestoring(v.id);
    const { data, error: rErr } = await supabase.rpc(
      "restore_loyalty_version",
      { p_version_id: v.id },
    );
    setRestoring(null);

    if (rErr || data?.success === false) {
      console.error(rErr || data);
      toast.error(
        "Geri alınamadı: " +
          (rErr?.message || data?.message || "bilinmeyen hata"),
      );
      return;
    }
    toast.success(data.message);
    load();
  }

  // Açılış ve karşılama görselleri Cloudflare R2'ye yüklenir (lib/media.js →
  // uploadMedia): tarayıcıda 4 boyut üretilir, media-upload admin doğrular.

  // Dosya doğrulaması — iki yükleyicide ortak. Geçersizse toast + false.
  function validImage(file) {
    if (!file) return false;
    if (!file.type.startsWith("image/")) {
      toast.error("Lütfen bir resim dosyası seç.");
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Görsel 10 MB'den küçük olmalı.");
      return false;
    }
    return true;
  }

  async function uploadOnboarding(i, file) {
    if (!validImage(file)) return;
    setObUploading(i);
    try {
      const url = await uploadMedia(file, "onboarding");
      setOnboarding((o) => ({
        ...o,
        // Yeni görselde eski odak noktası anlamsız — ortaya döner.
        slides: o.slides.map((sl, j) =>
          j === i ? { ...sl, image_url: url, focus: { x: 50, y: 50 } } : sl,
        ),
      }));
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setObUploading(null);
    }
  }

  // Oyun lobisi görseli: WebP'ye çevrilip R2'ye yüklenir; kaydedilene kadar
  // uygulamada görünmez (kaydedilmeyen yükleme gece temizliğinde silinir).
  async function uploadGameArt(key, file) {
    if (!validImage(file)) return;
    setArtUploading(key);
    try {
      const url = await uploadMedia(file, "misc", { format: "webp" });
      // ⚠️ YÜKLENİR YÜKLENMEZ KAYDEDİLİR. Eskiden ayrıca "Kaydet"e basmak
      // gerekiyordu; atlanınca yeni görsel sunucuda duruyor ama uygulama
      // ESKİSİNİ göstermeye devam ediyordu (yükleme bozuk sanıldı). Kayıt
      // eski görseli R2'den de bırakır (save → releaseReplaced).
      const next = { ...gameArtRef.current, [key]: url };
      setGameArt(next);
      await save("game_art", next);
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setArtUploading(null);
    }
  }

  async function uploadSplash(file) {
    if (!validImage(file)) return;
    setSplashUploading(true);
    try {
      const url = await uploadMedia(file, "splash");
      setSplash((v) => ({ ...v, image_url: url }));
      toast.success("Görsel yüklendi — kaydetmeyi unutma");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setSplashUploading(false);
    }
  }

  async function save(section, value) {
    setSaving(section);

    // ⚠️ SADAKAT BAYRAĞI DÜZ UPSERT İLE YAZILMAZ — RPC İLE.
    // Eşik 5 ↔ 10 değiştiğinde MEVCUT kullanıcıların damgaları da
    // ölçeklenmeli (×2 / ÷2), yoksa 3/5 (%60) olan biri bir anda 3/10 (%30)
    // olur — yani kartının yarısını kaybeder. Bayrak yazımı ve ölçekleme AYNI
    // İŞLEMDE olmalı: ayrı yapılsa aradaki anda okutulan bir QR yanlış eşikle
    // işlenirdi. set_loyalty_v2 ikisini atomik yapar ve idempotenttir
    // (aynı değeri tekrar kaydetmek damgaları ikinci kez çarpmaz).
    // Kaynak: supabase/loyalty_v2_texts_and_migrate.sql
    if (section === "loyalty_v2") {
      const { data, error } = await supabase.rpc("set_loyalty_config", {
        p_stamps_per_card: Number(value?.stamps_per_card),
        p_free_per_card: Number(value?.free_per_card),
        p_bulk_enabled: value?.enabled === true,
      });
      if (error || data?.success === false) {
        setSaving(null);
        console.error(error || data);
        toast.error(
          "Kaydedilemedi: " + (error?.message || data?.message || "bilinmeyen hata")
        );
        return;
      }

      // Davet damgası AYRI RPC ile yazılır (set_loyalty_config'in imzasını
      // değiştirmemek için — bkz. supabase/referral_stamp_reward.sql 5c).
      // ⚠️ SIRA ÖNEMLİ: set_loyalty_config ÖNCE çalışmalı. O fonksiyon ayarın
      // üzerine yazıyor (`||`) ve referral_stamps'i koruyor; ters sırada
      // olsaydı da sorun çıkmazdı ama ölçekleme hatası durumunda davet ödülü
      // boşuna değişmiş olurdu.
      const { data: rs, error: rsErr } = await supabase.rpc(
        "set_referral_stamps",
        {
          p_stamps: Number(value?.referral_stamps),
          p_max: Number(value?.referral_max_stamps),
        }
      );
      setSaving(null);
      if (rsErr || rs?.success === false) {
        console.error(rsErr || rs);
        // Eşik KAYDEDİLDİ ama davet ödülü yazılamadı — yöneticiye tam durumu
        // söyle, yoksa "kaydedildi" sanıp yanlış ödülle devam eder.
        toast.error(
          "Sadakat kuralı kaydedildi ama davet ödülü yazılamadı: " +
            (rsErr?.message || rs?.message || "bilinmeyen hata")
        );
        load();
        return;
      }

      // Sonucu AÇIKÇA bildir: yönetici kaç kullanıcının damgasının
      // dönüştüğünü görsün (sessiz toplu veri değişikliği bırakmayız).
      if (data?.changed) {
        toast.success(
          `${data.message} — ${data.users_updated} kullanıcı güncellendi` +
            (data.free_coffees_granted
              ? `, ${data.free_coffees_granted} bedava kahve tanımlandı`
              : "")
        );
      } else {
        toast.success("Sadakat ayarı kaydedildi (damgalar değişmedi)");
      }
      // Ekranı sunucudaki gerçek duruma göre tazele.
      load();
      return;
    }

    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("app_settings").upsert(
      { section, value, updated_by: u?.user?.id || null },
      { onConflict: "section" }
    );
    setSaving(null);
    if (error) {
      console.error(error);
      toast.error("Kaydedilemedi: " + error.message);
    } else {
      // Değiştirilen/kaldırılan görseller (onboarding, açılış…) R2'den bırakılır;
      // sunucu hâlâ kullanılan bir görsele dokunmaz.
      releaseReplaced(savedRef.current[section], value);
      savedRef.current = { ...savedRef.current, [section]: value };
      const label =
        {
          modules: "Modül ayarları",
          fal_settings: "Fal ayarları",
          quest_settings: "Görev ayarları",
          game_settings: "Oyun ayarları",
          game_art: "Oyun görselleri",
          loyalty_v2: "Sadakat sistemi",
          birthday: "Doğum günü ikramı",
          campaign: "Kampanya",
          staff_note: "Hatırlatma notu",
          app_version: "Sürüm ayarları",
          ota: "Kritik güncelleme ayarı",
          splash: "Açılış ekranı",
          onboarding: "Karşılama ekranları",
        }[section] || "Ayarlar";
      toast.success(label + " kaydedildi");
    }
  }

  if (loading) {
    return (
      <div className="wrap content-panel">
        <div className="page-head">
          <div>
            <h1>Uygulama Ayarları</h1>
            <p className="page-sub">
              Profil sayfasındaki menü öğelerini ve başlık metinlerini yönet.
            </p>
          </div>
        </div>
        <div className="skeleton-block" style={{ height: 260 }} />
      </div>
    );
  }

  return (
    <div className="wrap content-panel">
      <div className="page-head">
        <div>
          <h1>Uygulama Ayarları</h1>
          <p className="page-sub">
            Profil sayfasındaki menü öğelerini ve başlık metinlerini yönet.
          </p>
        </div>
      </div>

      {/* Sekmeler */}
      <div className="rv-tabs st-tabs" role="tablist">
        {groups.map((g) => (
          <button
            key={g.key}
            role="tab"
            aria-selected={activeGroup.key === g.key}
            className={"rv-tab" + (activeGroup.key === g.key ? " active" : "")}
            onClick={() => setTab(lastSub.current[g.key] || g.subs[0].key)}
          >
            {g.label}
          </button>
        ))}
      </div>
      {activeGroup.subs.length > 1 && (
        <div className="st-subtabs" role="tablist" aria-label={activeGroup.label}>
          {activeGroup.subs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              className={"st-subtab" + (tab === t.key ? " active" : "")}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* ============ GÖRÜNÜM (TEMA) ============ */}
      <section
        className="content-section"
        style={{ display: tab === "appearance" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Panel Teması</h2>
        </div>
        <p className="hint">
          Bu tercih yalnızca <b>bu cihazdaki yönetim panelini</b> etkiler; mobil
          uygulamaya ve diğer bilgisayarlara yansımaz. Seçim anında uygulanır,
          kaydetmeye gerek yoktur.
        </p>

        <div className="theme-grid">
          {THEME_OPTIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              className={"theme-card" + (theme === o.key ? " on" : "")}
              aria-pressed={theme === o.key}
              onClick={() => pickTheme(o.key)}
            >
              <span className="theme-card-emoji">{o.emoji}</span>
              <b>{o.label}</b>
              <span className="theme-card-desc">{o.desc}</span>
              {/* Minyatür önizleme: seçenek uygulanmadan önce nasıl görüneceği */}
              <span className={"theme-swatch theme-swatch-" + o.key}>
                <i className="tsw-side" />
                <span className="tsw-body">
                  <i className="tsw-line" />
                  <i className="tsw-line short" />
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      {/* ⚠️ "UYGULAMA RENKLERİ" SEKMESİ KALDIRILDI.
          Mobil uygulama artık TEK RENKLİ sabit bir palete geçti (turuncu +
          beyaz — bkz. koordinat-app/config/brand.js). Palet, kullanılma
          ORANLARIYLA birlikte tasarlandı; panelden serbest hex girilmesi o
          dengeyi sessizce bozuyordu (ör. vurgu rengini geniş bir yüzeye
          yaymak butonların vurgu gücünü yok ediyordu).
          Ayrıca kayıtlı ESKİ tema (yeşil) uygulamayı açılışta yeniden yeşile
          döndürüyordu: applyTheme() sunucudaki değeri fabrika paletinin
          üzerine yazıyor (koordinat-app/config/brand.js).
          ⚠️ app_settings.theme KAYDI SİLİNMEDİ — yalnızca bu panelden
          düzenlenmiyor. Mobil taraf onu okumaya devam ettiği için, eski bir
          kayıt varsa temizlenmeli (aksi hâlde yeni palet ezilir).
          Bu sekmeyle karıştırılmamalı: yukarıdaki "Panel Teması" PANELİN
          kendi açık/koyu görünümü ve duruyor. */}


      {/* ============ AÇILIŞ EKRANI ============
          Uygulama açılırken gösterilen 9:16 görsel. Yüklenmezse uygulamanın
          paketindeki tanıtım videosu oynar. */}
      <section
        className="content-section"
        style={{ display: tab === "splash" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Açılış Ekranı</h2>
          <div className="content-actions">
            {!!splash.image_url && (
              <button
                className="btn-secondary"
                onClick={() => {
                  if (window.confirm("Görsel kaldırılsın mı? Açılışta yalnızca logo görünür.")) {
                    setSplash((v) => ({ ...v, image_url: "" }));
                  }
                }}
              >
                Görseli Kaldır
              </button>
            )}
            <button
              className="btn-primary"
              disabled={saving === "splash"}
              onClick={() => save("splash", splash)}
            >
              {saving === "splash" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        </div>

        {/* ⚠️ DÜZEN: ÖNİZLEME SOLDA SABİT, AYARLAR SAĞDA.
            Eskiden her şey tek sütunda alt alta diziliydi ve telefon
            önizlemesi EN ALTTA kalıyordu — yönetici renk ya da görsel
            değiştirirken sonucu görmek için aşağı kaydırmak zorundaydı.
            Şimdi önizleme yapışkan (sticky): sağdaki alanlar değiştikçe
            gözün önünde güncelleniyor. */}
        <div className="splash-layout">
          {/* ---------- SOL: CANLI TELEFON ÖNİZLEMESİ ---------- */}
          <div className="splash-preview-col">
            <div
              className="splash-phone"
              style={{
                // Zemin rengi görselin ARKASINDA: görsel yoksa ya da şeffaf
                // kenarları varsa gerçekte ne görüneceğini gösterir.
                background: /^#[0-9a-f]{6}$/i.test(splash.background_color || "")
                  ? splash.background_color
                  : "#FFFFFF",
              }}
            >
              {splash.image_url ? (
                <img src={splash.image_url} alt="Açılış görseli önizleme" />
              ) : (
                <div className="splash-phone-empty">
                  <span className="splash-phone-logo">☕</span>
                  <span>Yalnızca logo</span>
                </div>
              )}
            </div>
            <span className="splash-phone-cap">
              Telefonda böyle görünür · {((Number(splash.duration_ms) || 5000) / 1000)}s
            </span>
          </div>

          {/* ---------- SAĞ: AYARLAR ---------- */}
          <div className="splash-fields">
            {/* ⚠️ URL ALANI YOK — yalnızca dosya yükleme.
                Elle URL yapıştırmak, uygulamada sessizce boş ekrana yol açan
                bir giriş noktasıydı: yanlış/erişilemez bir adres girildiğinde
                açılış görseli hiç yüklenmiyor ve hata da görünmüyordu. */}
            <div className="splash-field">
              <span className="lnum-label">Görsel</span>
              <div className="splash-upload-row">
                <label className="btn-secondary upload-btn">
                  {splashUploading
                    ? "Yükleniyor…"
                    : splash.image_url
                    ? "📤 Değiştir"
                    : "📤 Görsel Yükle"}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={splashUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      uploadSplash(f);
                    }}
                  />
                </label>
              </div>
              <span className="lnum-hint">
                <b>9:16 dikey</b> (ör. 1080×1920). Ekranı tam kaplar, kenarlardan
                birkaç piksel kırpılabilir — önemli öğeleri ortada tutun.
              </span>
            </div>

            {/* Açılış ekranının EN AZ ne kadar görüneceği. Oturum kontrolü
                daha erken biterse uygulama yine bu süre kadar bekler. */}
            <div className="splash-field">
              <span className="lnum-label">Gösterim süresi</span>
              <div className="splash-inline">
                <input
                  type="number"
                  min={1}
                  max={10}
                  step={0.5}
                  value={(Number(splash.duration_ms) || 5000) / 1000}
                  onChange={(e) =>
                    setSplash((v) => ({
                      ...v,
                      duration_ms: Math.round(Number(e.target.value) * 1000),
                    }))
                  }
                  onBlur={(e) => {
                    // Kırpma onBlur'da: onChange'de anında kırpmak, kutuyu
                    // silip yeni değer yazmayı imkânsızlaştırıyordu.
                    const sec = Number(e.target.value);
                    const safe = Number.isFinite(sec)
                      ? Math.max(1, Math.min(10, sec))
                      : 5;
                    setSplash((v) => ({
                      ...v,
                      duration_ms: Math.round(safe * 1000),
                    }));
                  }}
                />
                <span className="splash-unit">saniye</span>
              </div>
              <span className="lnum-hint">1–10 arası (varsayılan 5)</span>
            </div>

            {/* Görsel yüklenene kadar (ve görsel hiç yoksa) logonun
                arkasındaki renk. */}
            <div className="splash-field">
              <span className="lnum-label">Zemin rengi</span>
              <div className="splash-inline">
                <input
                  type="color"
                  className="splash-swatch"
                  value={
                    /^#[0-9a-f]{6}$/i.test(splash.background_color || "")
                      ? splash.background_color
                      : "#FFFFFF"
                  }
                  onChange={(e) =>
                    setSplash((v) => ({ ...v, background_color: e.target.value }))
                  }
                  aria-label="Açılış zemin rengi"
                />
                <input
                  className="splash-hex"
                  value={splash.background_color || ""}
                  spellCheck={false}
                  placeholder="#FFFFFF"
                  onChange={(e) =>
                    setSplash((v) => ({ ...v, background_color: e.target.value }))
                  }
                />
                {splash.background_color !== "#FFFFFF" && (
                  <button
                    className="btn-secondary"
                    onClick={() =>
                      setSplash((v) => ({ ...v, background_color: "#FFFFFF" }))
                    }
                    title="Varsayılan: #FFFFFF"
                  >
                    ↺
                  </button>
                )}
              </div>
              {/* ⚠️ GERÇEK BİR SINIR — yöneticiye söylenmeli.
                  Uygulamanın İLK karesini işletim sistemi çiziyor ve o zemin
                  derleme sırasında beyaza sabitleniyor. */}
              {splash.background_color !== "#FFFFFF" && (
                <span className="lnum-hint splash-warn">
                  ⚠️ Beyaz dışı renkte açılışın ilk anında kısa bir renk geçişi
                  görünür — ilk kareyi işletim sistemi beyaz çiziyor.
                </span>
              )}
            </div>

            <p className="hint">
              Değişiklik kullanıcıya <b>bir sonraki açılışta</b> yansır: açılış
              ekranı ağı bekleyemediği için görsel cihazda önbellekten okunur.
            </p>
          </div>
        </div>
      </section>

      {/* ============ KARŞILAMA (ONBOARDING) ============
          Uygulamayı ilk kez açan (oturumu olmayan) kullanıcıya BİR KEZ
          gösterilir: tam ekran görsel + alta beyaz gradyan + başlık + siyah
          "Devam Et". Son sayfadan sonra giriş ekranı açılır. */}
      <section
        className="content-section"
        style={{ display: tab === "splash" ? "block" : "none" }}
      >
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Karşılama Ekranları</h3>
              <p className="settings-card-sub">
                İlk açılışta gösterilen tanıtım sayfaları (her biri dikey görselli) ve giriş ekranı başlığı.
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "onboarding" || obUploading !== null}
              onClick={() =>
                save("onboarding", {
                  enabled: onboarding.enabled !== false,
                  show_skip: onboarding.show_skip === true,
                  auth_title: (onboarding.auth_title || "").trim(),
                  labels: Object.fromEntries(
                    Object.entries(onboarding.labels).map(([k, v]) => [
                      k,
                      (v || "").trim(),
                    ]),
                  ),
                  slides: onboarding.slides.map((sl) => ({
                    image_url: sl.image_url || "",
                    video_url: (sl.video_url || "").trim(),
                    title: (sl.title || "").trim(),
                    text: (sl.text || "").trim(),
                    alt: (sl.alt || "").trim(),
                    focus: { x: clampPct(sl.focus?.x), y: clampPct(sl.focus?.y) },
                  })),
                })
              }
            >
              {saving === "onboarding" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <label className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-label">Karşılama ekranlarını göster</span>
              <span className="toggle-desc">
                Kapalıyken yeni kullanıcı doğrudan giriş ekranına gider.
              </span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={onboarding.enabled !== false}
                onChange={(e) =>
                  setOnboarding((o) => ({ ...o, enabled: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>

          <div className="field">
            <label>Giriş ekranı başlığı</label>
            <input
              type="text"
              maxLength={60}
              value={onboarding.auth_title}
              onChange={(e) =>
                setOnboarding((o) => ({ ...o, auth_title: e.target.value }))
              }
            />
            <span className="field-hint">
              Apple / Google / E-posta ile devam butonlarının üstünde görünür.
            </span>
          </div>

          <label className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-label">&ldquo;Atla&rdquo; bağlantısını göster</span>
              <span className="toggle-desc">
                Sağ üstte durur; kapalıyken kullanıcı sayfaları sırayla geçer.
              </span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={onboarding.show_skip === true}
                onChange={(e) =>
                  setOnboarding((o) => ({ ...o, show_skip: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>

          <div className="ob-labels">
            {ONBOARDING_LABEL_FIELDS.map((f) => (
              <div key={f.key} className="field">
                <label>{f.label}</label>
                <input
                  type="text"
                  maxLength={f.max}
                  value={onboarding.labels[f.key]}
                  onChange={(e) =>
                    setOnboarding((o) => ({
                      ...o,
                      labels: { ...o.labels, [f.key]: e.target.value },
                    }))
                  }
                />
              </div>
            ))}
          </div>

          {onboarding.slides.map((sl, i) => {
            // Her sayfa dikey fotoğraf alır. 1. sayfada görsel yoksa uygulama
            // koordinat logosunu çizer; **kalın** marka adı logo yeşilinde
            // (app/onboarding.js). 1. sayfa silinemez (kaydırarak başla).
            const isFirst = i === 0;
            const patch = (p) =>
              setOnboarding((o) => ({
                ...o,
                slides: o.slides.map((x, j) => (j === i ? { ...x, ...p } : x)),
              }));
            return (
            <div key={i} className="splash-layout" style={{ marginTop: 24 }}>
              <div className="splash-preview-col">
                {/* Uygulamadaki düzenin küçültülmüşü: üstte fotoğraf (%70),
                    beyaza açılan alt kısım, ortalı başlık + açıklama.
                    Fotoğrafa TIKLAMAK odak noktasını seçer. */}
                <div className="ob-phone">
                  <div
                    className="ob-phone-img"
                    title={sl.image_url ? "Odak noktası için tıklayın" : undefined}
                    onClick={(e) => {
                      if (!sl.image_url) return;
                      const r = e.currentTarget.getBoundingClientRect();
                      patch({
                        focus: {
                          x: clampPct(((e.clientX - r.left) / r.width) * 100),
                          y: clampPct(((e.clientY - r.top) / r.height) * 100),
                        },
                      });
                    }}
                  >
                    {sl.image_url ? (
                      <>
                        <img
                          src={sl.image_url}
                          alt={sl.alt || `Sayfa ${i + 1} önizleme`}
                          style={{ objectPosition: `${sl.focus.x}% ${sl.focus.y}%` }}
                        />
                        <span
                          className="ob-focus-dot"
                          style={{ left: `${sl.focus.x}%`, top: `${sl.focus.y}%` }}
                        />
                      </>
                    ) : isFirst ? (
                      <img
                        className="ob-phone-logo"
                        src="/koordinat-only-logo.png"
                        alt="Koordinat logosu"
                      />
                    ) : (
                      <div className="splash-phone-empty">
                        <span className="splash-phone-logo">☕</span>
                        <span>Görsel yok — logo görünür</span>
                      </div>
                    )}
                    <span className="ob-phone-fade" />
                  </div>
                  <div className="ob-phone-text">
                    <p
                      className="ob-phone-title"
                      style={isFirst ? { "--ob-bold": OB_BRAND_GREEN } : undefined}
                    >
                      {renderEmphasis(sl.title)}
                    </p>
                    {!!sl.text && <p className="ob-phone-body">{sl.text}</p>}
                  </div>
                  <div className="ob-phone-dots">
                    {onboarding.slides.map((_, j) => (
                      <span key={j} className={j === i ? "on" : ""} />
                    ))}
                  </div>
                  {/* Uygulamadaki SwipeToStart / PrimaryButton'ın küçüğü:
                      1. sayfada beyaz hap tutamaç + koordinat bardağı, ortada metin,
                      sağda üçlü ok. */}
                  {i === 0 ? (
                    <div className="ob-phone-btn ob-phone-swipe">
                      <span className="ob-knob" aria-hidden>
                        <img src="/cup-swipe.webp" alt="" />
                      </span>
                      <span className="ob-swipe-label">{onboarding.labels.swipe}</span>
                      <span className="ob-arrows" aria-hidden>
                        <i style={{ opacity: 0.35 }}>›</i>
                        <i style={{ opacity: 0.6 }}>›</i>
                        <i>›</i>
                      </span>
                    </div>
                  ) : (
                    <div className="ob-phone-btn">
                      {i === onboarding.slides.length - 1
                        ? onboarding.labels.finish
                        : onboarding.labels.continue}
                    </div>
                  )}
                </div>
                <span className="splash-phone-cap">
                  Sayfa {i + 1}
                  {isFirst ? " · karşılama" : ""}
                </span>
              </div>
              <div className="splash-fields">
                <div className="splash-field">
                  <span className="lnum-label">Görsel</span>
                  <div className="splash-upload-row">
                    <label className="btn-secondary upload-btn">
                      {obUploading === i
                        ? "Yükleniyor…"
                        : sl.image_url
                        ? "📤 Değiştir"
                        : "📤 Görsel Yükle"}
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        disabled={obUploading !== null}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          uploadOnboarding(i, f);
                        }}
                      />
                    </label>
                    {!!sl.image_url && (
                      <button
                        className="btn-secondary"
                        onClick={() => patch({ image_url: "", focus: { x: 50, y: 50 } })}
                      >
                        Kaldır
                      </button>
                    )}
                    {!isFirst && onboarding.slides.length > OB_MIN && (
                      <button
                        className="btn-secondary"
                        disabled={obUploading !== null}
                        onClick={() => {
                          if (!window.confirm(`Sayfa ${i + 1} silinsin mi?`)) return;
                          setOnboarding((o) => ({
                            ...o,
                            slides: o.slides.filter((_, j) => j !== i),
                          }));
                        }}
                      >
                        Sayfayı Sil
                      </button>
                    )}
                  </div>
                  <span className="lnum-hint">
                    <b>Dikey 9:16</b> (ör. 1080×1920). Ekranın üst ~%70&apos;ini
                    kaplar, alt kısmı yukarıdan aşağı beyaza açılır — konuyu
                    görselin <b>üst üçte ikisinde</b> tutun. Önizlemede
                    fotoğrafa <b>tıklayarak</b> kadrajda kalacak noktayı
                    (tabela, eller, bardak) seçin — şu an %{sl.focus.x} / %
                    {sl.focus.y}.
                    {isFirst && (
                      <>
                        {" "}Görsel yoksa <b>koordinat logosu</b> görünür.
                        Başlıkta <code>**…**</code> içindeki kısım logodaki{" "}
                        <b style={{ color: OB_BRAND_GREEN }}>yeşil</b> renkte
                        yazılır.
                      </>
                    )}
                  </span>
                </div>
                <div className="field">
                  <label>Başlık</label>
                  <textarea
                    rows={2}
                    maxLength={70}
                    value={sl.title}
                    onChange={(e) => patch({ title: e.target.value })}
                  />
                  <span className="field-hint">
                    <code>**kelime**</code> kalın yazılır, Enter satırı kırar.
                  </span>
                </div>
                <div className="field">
                  <label>Arka plan videosu (isteğe bağlı)</label>
                  <input
                    type="url"
                    placeholder="https://…/karsilama.mp4"
                    value={sl.video_url || ""}
                    onChange={(e) => patch({ video_url: e.target.value })}
                  />
                  <span className="field-hint">
                    Sessiz ve döngülü oynar; fotoğraf poster olarak kalır.
                    <b> MP4 (H.264), dikey, ≤ 3 MB</b> önerilir. Yalnız{" "}
                    <code>https://</code> bağlantıları kabul edilir.
                  </span>
                </div>
                <div className="field">
                  <label>Görsel açıklaması (ekran okuyucu)</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={sl.alt}
                    onChange={(e) => patch({ alt: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Açıklama (isteğe bağlı)</label>
                  <input
                    type="text"
                    maxLength={110}
                    value={sl.text}
                    onChange={(e) => patch({ text: e.target.value })}
                  />
                </div>
              </div>
            </div>
            );
          })}

          {onboarding.slides.length < OB_MAX && (
            <button
              className="btn-secondary"
              style={{ marginTop: 24 }}
              disabled={obUploading !== null}
              onClick={() =>
                setOnboarding((o) => ({
                  ...o,
                  slides: [...o.slides, { ...EMPTY_SLIDE, title: "Yeni **Sayfa**" }],
                }))
              }
            >
              + Sayfa Ekle ({onboarding.slides.length}/{OB_MAX})
            </button>
          )}

          <p className="hint">
            Değişiklik <b>yeni kurulumlarda</b> ve henüz karşılamayı görmemiş
            kullanıcılarda görünür; görseller cihazda önbelleğe alınır.
          </p>
        </div>
      </section>

      {/* ============ MODÜLLER ============ */}
      <section
        className="content-section"
        style={{ display: tab === "modules" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Uygulama Modülleri (Aç/Kapa)</h2>
          <div className="content-actions">
            <button
              className="btn-primary"
              disabled={saving === "modules"}
              onClick={() => save("modules", modules)}
            >
              {saving === "modules" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        </div>
        <p className="hint">
          Kapatılan modül mobil uygulamada gizlenir. Değişiklik, kullanıcılar
          uygulamayı yeniden açtığında geçerli olur.
        </p>

        {MODULE_ITEMS.map((it) => (
          <label className="toggle-row" key={it.key}>
            <div className="toggle-info">
              <span className="toggle-label">{it.label}</span>
              <span className="toggle-desc">{it.desc}</span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={modules[it.key] !== false}
                onChange={(e) =>
                  setModules((m) => ({ ...m, [it.key]: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>
        ))}
      </section>

      {/* ============ FAL & GÖREV ============ */}
      <section
        className="content-section"
        style={{ display: tab === "fal" ? "block" : "none" }}
      >
        {/* ⚠️ TEK KART, TEK KAYDET — eskiden ÜÇ kart ve İKİ Kaydet butonu vardı.
            "Fal Türleri" kartının kendi butonu yoktu ve alt yazısında
            "Fal Hakkı kartındaki Kaydet ile kaydedilir" yazıyordu; yönetici
            hangi butonun neyi kaydettiğini takip etmek zorunda kalıyordu.
            Artık fal ayarları tek blokta ve tek butonla kaydediliyor. */}
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Fal</h3>
              <p className="settings-card-sub">
                Günlük ücretsiz hak, davet kredisi ve açık fal türleri.
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "fal_settings"}
              onClick={() =>
                save("fal_settings", {
                  ...falSettings,
                  daily_free: clampInt(falSettings.daily_free, 0, 10, 1),
                  referral_credit: clampInt(falSettings.referral_credit, 0, 10, 1),
                })
              }
            >
              {saving === "fal_settings" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label>Günlük ücretsiz fal</label>
              <input
                type="number"
                min={0}
                max={10}
                value={falSettings.daily_free}
                onChange={(e) =>
                  setFalSettings((s) => ({ ...s, daily_free: e.target.value }))
                }
              />
              <span className="field-hint">0–10</span>
            </div>
            <div className="field">
              <label>Davet başına kredi</label>
              <input
                type="number"
                min={0}
                max={10}
                value={falSettings.referral_credit}
                onChange={(e) =>
                  setFalSettings((s) => ({ ...s, referral_credit: e.target.value }))
                }
              />
              <span className="field-hint">
                0–10 · davet eden ve edilen ikisi de kazanır
              </span>
            </div>
          </div>

          {/* Fal türleri aynı kartın içinde: aynı Kaydet'e bağlılar. */}
          <div className="settings-subhead">Açık fal türleri</div>
          <div className="toggle-list">
            {FAL_TYPE_ITEMS.map((it) => (
              <label className="toggle-row" key={it.key}>
                <div className="toggle-info">
                  <span className="toggle-label">{it.label}</span>
                  <span className="toggle-desc">{it.desc}</span>
                </div>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={falSettings.types?.[it.key] !== false}
                    onChange={(e) =>
                      setFalSettings((s) => ({
                        ...s,
                        types: { ...s.types, [it.key]: e.target.checked },
                      }))
                    }
                  />
                  <span className="slider" />
                </span>
              </label>
            ))}
          </div>
        </div>

        {/* Günlük görev — ayrı app_settings bölümü olduğu için kendi kartı
            ve kendi Kaydet'i var (fal ayarlarıyla aynı kayda yazılamaz). */}
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Günlük Görev</h3>
              <p className="settings-card-sub">
                Aynı gün 1 fal + 1 damga + 1 oyun → fal kredisi.
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "quest_settings"}
              onClick={() =>
                save("quest_settings", {
                  ...questSettings,
                  reward_credits: clampInt(questSettings.reward_credits, 0, 10, 1),
                })
              }
            >
              {saving === "quest_settings" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <label className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-label">Görev aktif</span>
              <span className="toggle-desc">
                Kapalıyken ana sayfadaki görev kartı gizlenir
              </span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={questSettings.enabled !== false}
                onChange={(e) =>
                  setQuestSettings((s) => ({ ...s, enabled: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>

          <div className="field" style={{ maxWidth: 200 }}>
            <label>Ödül — fal kredisi</label>
            <input
              type="number"
              min={0}
              max={10}
              value={questSettings.reward_credits}
              onChange={(e) =>
                setQuestSettings((s) => ({ ...s, reward_credits: e.target.value }))
              }
            />
            <span className="field-hint">0–10</span>
          </div>
        </div>
      </section>

      {/* ============ OYUNLAR ============ */}
      <section
        className="content-section"
        style={{ display: tab === "games" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Oyunlar (Aç/Kapa)</h2>
          <div className="content-actions">
            <button
              className="btn-primary"
              disabled={saving === "game_settings"}
              onClick={() => save("game_settings", gameSettings)}
            >
              {saving === "game_settings" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        </div>
        <p className="hint">
          Kapatılan oyun, uygulamadaki oyun lobisinde listelenmez. Değişiklik
          kullanıcı lobiye tekrar girdiğinde geçerli olur.
        </p>

        {GAME_ITEMS.map((it) => (
          <label className="toggle-row" key={it.key}>
            <div className="toggle-info">
              <span className="toggle-label">{it.label}</span>
              <span className="toggle-desc">{it.desc}</span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={gameSettings[it.key] !== false}
                onChange={(e) =>
                  setGameSettings((s) => ({ ...s, [it.key]: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>
        ))}

        {/* ---- Lobi görselleri: ödül kartı + oyun kartları ---- */}
        <div className="content-head" style={{ marginTop: 28 }}>
          <h2>Lobi Görselleri</h2>
          {/* Ayrı "Kaydet" YOK: yükleme/kaldırma anında kaydedilir. */}
          <div className="content-actions">
            {(saving === "game_art" || !!artUploading) && (
              <span className="hint" style={{ margin: 0 }}>
                {artUploading ? "Yükleniyor…" : "Kaydediliyor…"}
              </span>
            )}
          </div>
        </div>
        <p className="hint">
          Oyun lobisindeki kartların arka planları. Yüklenen görsel otomatik
          küçültülüp <b>WebP</b>&apos;ye çevrilir ve <b>anında kaydedilir</b>;
          değiştirilen ya da kaldırılan eski görsel sunucudan silinir. Görsel
          yoksa uygulama temalı renk geçişi gösterir.
        </p>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 16,
            marginTop: 12,
          }}
        >
          {GAME_ART_ITEMS.map((it) => {
            const url = gameArt[it.key] || "";
            const busy = artUploading === it.key;
            return (
              <div key={it.key} className="splash-field">
                <span className="lnum-label">{it.label}</span>
                <span className="lnum-hint">{it.desc}</span>
                {/* Önizleme — uygulamadaki gibi SAĞA yaslı, aynı oranda. */}
                <div
                  style={{
                    aspectRatio: String(it.ratio),
                    borderRadius: 18,
                    overflow: "hidden",
                    background: url
                      ? `url("${url.replace(/@1080\./, "@640.")}") right center / cover no-repeat`
                      : "linear-gradient(135deg, #FFF1DF, #FFB46D)",
                    border: "1px solid #F3E7DC",
                    margin: "8px 0",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#B5612A",
                    fontSize: 13,
                  }}
                >
                  {!url && "Görsel yok"}
                </div>
                <div className="splash-upload-row" style={{ gap: 8, display: "flex" }}>
                  <label className="btn-secondary upload-btn">
                    {busy ? "Yükleniyor…" : url ? "📤 Değiştir" : "📤 Görsel Yükle"}
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      disabled={!!artUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        uploadGameArt(it.key, f);
                      }}
                    />
                  </label>
                  {!!url && (
                    <button
                      className="btn-secondary"
                      disabled={!!artUploading}
                      onClick={() => {
                        if (window.confirm(`${it.label} görseli kaldırılsın mı?`)) {
                          // Kaldırma da anında kaydedilir (eski görsel R2'den silinir).
                          const next = { ...gameArtRef.current, [it.key]: "" };
                          setGameArt(next);
                          save("game_art", next);
                        }
                      }}
                    >
                      Kaldır
                    </button>
                  )}
                </div>
                <span className="lnum-hint">{it.hint}</span>
              </div>
            );
          })}
        </div>

        {/* ---- Çekirdek Patlaması: denge, günlük damga, düşman tipleri ---- */}
        <BlastSettings />

        {/* ---- Oyun şampiyonu ödülleri: kazananlar, plan, geçmiş ---- */}
        <GameAwards />

        {/* ---- Kahve Savaşları: dereceli inceleme + şikâyetler ---- */}
        <ClashReview />
      </section>

      {/* ============ SADAKAT SİSTEMİ ============ */}
      {/* Eşik ve ödül adedi PANELDEN serbestçe girilir; çoklu okutma ayrı
          anahtar. Mobil uygulama ve bu panel AYNI ayarı okuyor, yani ikisi
          asla ayrışamaz. */}
      <section
        className="content-card"
        style={{ display: tab === "loyalty" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Sadakat Sistemi</h2>
          <div className="content-actions">
            <button
              className="btn-primary"
              disabled={saving === "loyalty_v2"}
              onClick={() => save("loyalty_v2", loyaltySettings)}
            >
              {saving === "loyalty_v2" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        </div>

        <p className="hint">
          Değişiklik <b>anında</b> geçerli olur; uygulamanın güncellenmesi
          gerekmez.
        </p>

        <div className="settings-subhead">Kart kuralı</div>

        {/* ---- İKİ SAYI: EŞİK + ÖDÜL ------------------------------------- */}
        {/* type="number" yerine metin kutusu KULLANMIYORUZ ama serbest yazıma
            izin veriyoruz: kullanıcı "8" yazmak için önce kutuyu silmek
            zorunda. onChange'de anında kırpsaydık, silinen kutu 1'e sıçrar ve
            üzerine yazmak imkânsızlaşırdı. Kırpma onBlur'da (alandan çıkınca)
            yapılıyor; sunucu da aynı aralığı ayrıca doğruluyor. */}
        <div className="loyalty-nums">
          <label className="lnum">
            <span className="lnum-label">Kaç kahve alınsın?</span>
            <input
              type="number"
              min={LIMITS.stampsPerCard.min}
              max={LIMITS.stampsPerCard.max}
              value={loyaltySettings.stamps_per_card}
              onChange={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  stamps_per_card: e.target.value,
                }))
              }
              onBlur={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  stamps_per_card: clampInt(
                    e.target.value,
                    LIMITS.stampsPerCard.min,
                    LIMITS.stampsPerCard.max,
                    DEFAULT_LOYALTY_SETTINGS.stamps_per_card
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Kartın dolması için gereken kahve ({LIMITS.stampsPerCard.min}–
              {LIMITS.stampsPerCard.max})
            </span>
          </label>

          <label className="lnum">
            <span className="lnum-label">Kaç kahve bedava?</span>
            <input
              type="number"
              min={LIMITS.freePerCard.min}
              max={LIMITS.freePerCard.max}
              value={loyaltySettings.free_per_card}
              onChange={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  free_per_card: e.target.value,
                }))
              }
              onBlur={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  free_per_card: clampInt(
                    e.target.value,
                    LIMITS.freePerCard.min,
                    LIMITS.freePerCard.max,
                    DEFAULT_LOYALTY_SETTINGS.free_per_card
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Kart dolunca verilecek ikram ({LIMITS.freePerCard.min}–
              {LIMITS.freePerCard.max})
            </span>
          </label>

        </div>

        {/* ⚠️ DAVET AYARLARI AYRI GRUPTA. Eskiden dördü de aynı ızgarada
            yan yanaydı; "Kaç kahve bedava?" ile "Davet üst sınırı" görsel
            olarak eşit ağırlıktaydı. Oysa ilk ikisi HER MÜŞTERİYİ etkileyen
            kart kuralı, son ikisi yalnızca davet akışının istismar sınırı. */}
        <div className="settings-subhead">Davet ödülü</div>
        <div className="loyalty-nums">
          {/* DAVET ÖDÜLÜ — kodu paylaşan kişiye verilecek damga.
              ⚠️ Diğer iki alanın aksine 0 GEÇERLİ: ödülü tamamen kapatır
              (kod bağlanmaya devam eder, damga yazılmaz). Bu yüzden
              clampInt'in alt sınırı 0. */}
          <label className="lnum">
            <span className="lnum-label">Davet ödülü (damga)</span>
            <input
              type="number"
              min={LIMITS.referralStamps.min}
              max={LIMITS.referralStamps.max}
              value={loyaltySettings.referral_stamps}
              onChange={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  referral_stamps: e.target.value,
                }))
              }
              onBlur={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  referral_stamps: clampInt(
                    e.target.value,
                    LIMITS.referralStamps.min,
                    LIMITS.referralStamps.max,
                    DEFAULT_LOYALTY_SETTINGS.referral_stamps
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Davet edilen kişi İLK KAHVESİNİ aldığında verilir
              ({LIMITS.referralStamps.min} = kapalı)
            </span>
          </label>

          {/* DAVET TAVANI — istismar koruması.
              Bir kişinin davetlerden kazanabileceği TOPLAM damga. Meşru
              kullanıcıyı engellemez (10 davet çoğu müşteri için ulaşılmaz),
              organize istismarın tavanını belirler. 0 = sınırsız. */}
          <label className="lnum">
            <span className="lnum-label">Davet üst sınırı</span>
            <input
              type="number"
              min={LIMITS.referralMaxStamps.min}
              max={LIMITS.referralMaxStamps.max}
              value={loyaltySettings.referral_max_stamps}
              onChange={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  referral_max_stamps: e.target.value,
                }))
              }
              onBlur={(e) =>
                setLoyaltySettings((s) => ({
                  ...s,
                  referral_max_stamps: clampInt(
                    e.target.value,
                    LIMITS.referralMaxStamps.min,
                    LIMITS.referralMaxStamps.max,
                    DEFAULT_LOYALTY_SETTINGS.referral_max_stamps
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Bir kişinin davetlerden kazanabileceği toplam damga
              ({LIMITS.referralMaxStamps.min} = sınırsız)
            </span>
          </label>
        </div>

        {/* CANLI ÖZET — yönetici "Kaydet"e basmadan önce kuralın müşteriye
            nasıl görüneceğini okusun. Tek doğru kaynak loyaltySummary(). */}
        <div className="loyalty-preview">
          <span className="lp-badge">Kural</span>
          <b>
            {loyaltySummary(
              clampInt(
                loyaltySettings.stamps_per_card,
                LIMITS.stampsPerCard.min,
                LIMITS.stampsPerCard.max,
                DEFAULT_LOYALTY_SETTINGS.stamps_per_card
              ),
              clampInt(
                loyaltySettings.free_per_card,
                LIMITS.freePerCard.min,
                LIMITS.freePerCard.max,
                DEFAULT_LOYALTY_SETTINGS.free_per_card
              )
            )}
          </b>
        </div>

        {/* ---- ÇOKLU OKUTMA — ARTIK AYRI ANAHTAR ------------------------- */}
        {/* Eskiden eşikle aynı anahtardaydı; ayrıldı çünkü "8 kahve ama kasa
            tek tek okutsun" tamamen geçerli bir tercih. */}
        <label className="toggle-row">
          <div className="toggle-info">
            <span className="toggle-label">Çoklu kahve okutma</span>
            <span className="toggle-desc">
              Kasada “kahve adedi” alanı — tek okutmada {MAX_BULK_SCAN}&apos;ye
              kadar damga
            </span>
          </div>
          <span className="switch">
            <input
              type="checkbox"
              checked={loyaltySettings.enabled === true}
              onChange={(e) =>
                setLoyaltySettings((s) => ({ ...s, enabled: e.target.checked }))
              }
            />
            <span className="slider" />
          </span>
        </label>

        {/* ⚠️ TOPLU VERİ DEĞİŞİKLİĞİ UYARISI — kaydetmeden önce görünür olmalı.
            Bu yalnızca bir ayar değil: eşik değişince TÜM kullanıcıların
            damgaları yeniden hesaplanıyor. Yöneticinin bunu bilmeden
            kaydetmesi, sonradan "müşterilerin damgası neden değişti"
            sorusuna yol açardı. */}
        {/* ⚠️ METİN 20 EYLÜL 2026 KAZASINDAN SONRA DÜZELTİLDİ.
            Eski hâli "Kimse hak kaybetmez" diyordu ve eşiği geri almanın
            damgaları da geri alacağını ima ediyordu. İKİSİ DE DOĞRU DEĞİLDİ:
            dönüşüm kayıplıdır (ceil bilgi siler) ve geri dönüş ikinci bir
            kayıplı dönüşüm yapar. Yönetici bunu bilmeden "test için" eşiği
            değiştirip geri aldı; bazı kullanıcılar damgasını kaybedip hak
            etmedikleri bedava kahveyi kazandı. */}
        <p className="hint" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 10 }}>
          <b>Damgalar otomatik dönüştürülür — bu işlem kayıplıdır.</b> Kahve
          sayısını değiştirirseniz mevcut damgalar oranı korunarak yeniden
          hesaplanır, küsurat müşteri lehine yukarı yuvarlanır ve dolan kartlar
          bedava kahveye çevrilir. <b>Eşiği eski değerine döndürmek damgaları
          geri getirmez</b> — ikinci bir dönüşüm yapar. Geri almak için
          aşağıdaki <b>sürüm geçmişini</b> kullanın.
        </p>

        {/* SOMUT ÖRNEK — mevcut eşikten hedef eşiğe gerçek dönüşüm tablosu.
            Soyut "oran korunur" cümlesi yöneticiye bir şey ifade etmiyor;
            kendi sayısıyla hesaplanmış satırları görmek ediyor. */}
        {(() => {
          const target = clampInt(
            loyaltySettings.stamps_per_card,
            LIMITS.stampsPerCard.min,
            LIMITS.stampsPerCard.max,
            DEFAULT_LOYALTY_SETTINGS.stamps_per_card
          );
          // Sunucudaki gerçek eşik (kaydedilmiş hâli) — kutuya yazılan
          // değil. Kıyas bunun üzerinden yapılmalı.
          const current = savedLoyalty.stampsPerCard;
          if (target === current) return null;
          // Sunucudaki formülün AYNISI: ceil(n × yeni / eski)
          const rows = [1, Math.ceil(current / 2), current - 1].filter(
            (n, i, a) => n >= 1 && n < current && a.indexOf(n) === i
          );
          return (
            <div className="loyalty-warn">
              <b>
                Kahve sayısı {current} → {target} değişecek.
              </b>{" "}
              Mevcut damgalar şöyle dönüşür:
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {rows.map((n) => {
                  const raw = Math.ceil((n * target) / current);
                  const cards = Math.floor(raw / target);
                  const rest = raw % target;
                  return (
                    <li key={n}>
                      {n}/{current} → {rest}/{target}
                      {cards > 0 && (
                        <>
                          {" "}
                          + {cards * (Number(loyaltySettings.free_per_card) || 1)}{" "}
                          bedava kahve
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })()}

        {/* ============ SÜRÜM GEÇMİŞİ ============ */}
        {/* Her eşik değişiminde sunucu TÜM kullanıcıların damga/bedava
            durumunu saklıyor (supabase/loyalty_versioning.sql). Geri alma
            ters matematik değil, kaydedilmiş gerçek değerlerin kopyalanması —
            kayıplı bir dönüşümü geri almanın tek doğru yolu.
            Liste boşsa versiyonlama SQL'i henüz çalıştırılmamıştır. */}
        {loyaltyVersions.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 15, margin: "0 0 4px" }}>Sürüm geçmişi</h3>
            <p className="hint" style={{ marginTop: 0 }}>
              Her kahve sayısı değişikliğinden <b>önceki</b> durum saklanır.
              Bir sürüme dönmek, o andaki damga ve bedava kahve sayılarını
              aynen geri yazar.
            </p>
            <ul className="loyalty-versions">
              {loyaltyVersions.map((v) => (
                <li key={v.id} className="loyalty-version-row">
                  <div className="loyalty-version-info">
                    <b>
                      {v.stamps_per_card} kahve = {v.free_per_card} bedava
                      {v.next_stamps_per_card != null && (
                        <> → {v.next_stamps_per_card} kahve</>
                      )}
                    </b>
                    <span className="hint">
                      {new Date(v.created_at).toLocaleString("tr-TR")} ·{" "}
                      {v.snapshot_rows} kullanıcı
                      {v.created_by_name && v.created_by_name !== "—" && (
                        <> · {v.created_by_name}</>
                      )}
                      {v.restored_at && <> · geri alındı</>}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={restoring != null}
                    onClick={() => restoreVersion(v)}
                  >
                    {restoring === v.id ? "Dönülüyor…" : "Bu sürüme dön"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Eski "Mekânda Kimler Var" sayfasından taşındı. */}
        <PresenceWindowSetting />
      </section>

      {/* ============ DOĞUM GÜNÜ PASTASI ============ */}
      {/* Tek anahtar; mobil uygulama, kasa QR akışı ve gece çalışan cron
          AYNI ayarı okuyor (app_settings.birthday.enabled), yani üçü asla
          ayrışamaz. Kapalıyken cron hiçbir şey yapmadan çıkar. */}
      <section
        className="content-card"
        style={{ display: tab === "birthday" ? "block" : "none" }}
      >
        <div className="content-head">
          <h2>Doğum Günü Pastası</h2>
          <div className="content-actions">
            <button
              className="btn-primary"
              disabled={saving === "birthday"}
              onClick={() =>
                // ⚠️ SAYILAR KIRPILARAK GÖNDERİLİR. Kutu boş bırakılırsa ya da
                // "abc" yazılırsa NaN gider ve sunucudaki coalesce devreye
                // girmez (alan VAR ama null) — şart sessizce kapanırdı.
                save("birthday", {
                  ...birthdaySettings,
                  min_account_age_days: clampInt(
                    birthdaySettings.min_account_age_days,
                    BIRTHDAY_LIMITS.minAccountAgeDays.min,
                    BIRTHDAY_LIMITS.minAccountAgeDays.max,
                    DEFAULT_BIRTHDAY_SETTINGS.min_account_age_days
                  ),
                  min_total_coffees: clampInt(
                    birthdaySettings.min_total_coffees,
                    BIRTHDAY_LIMITS.minTotalCoffees.min,
                    BIRTHDAY_LIMITS.minTotalCoffees.max,
                    DEFAULT_BIRTHDAY_SETTINGS.min_total_coffees
                  ),
                })
              }
            >
              {saving === "birthday" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        </div>

        <p className="hint">
          <b>Kapalıyken</b> hiçbir şey olmaz: bildirim gitmez, uygulamada
          kutlama çıkmaz, kasada pasta teslim edilemez. <b>Açıldığında</b> o
          gün doğum günü olan müşterilere sabah <b>09:00</b>&apos;da bildirim
          gider ve gün boyunca kasadan bir pasta ikram edilir.
        </p>

        <label className="toggle-row">
          <div className="toggle-info">
            <span className="toggle-label">Doğum günü ikramı</span>
            <span className="toggle-desc">
              Doğum gününde bildirim + bir pasta ikramı
            </span>
          </div>
          <span className="switch">
            <input
              type="checkbox"
              checked={birthdaySettings.enabled === true}
              onChange={(e) =>
                setBirthdaySettings((s) => ({
                  ...s,
                  enabled: e.target.checked,
                }))
              }
            />
            <span className="slider" />
          </span>
        </label>

        {/* Yönetici "kaydet"e basmadan önce sonucu bilsin. */}
        <div className="loyalty-compare">
          <div
            className={
              "loyalty-card" + (birthdaySettings.enabled ? "" : " active")
            }
          >
            <div className="lc-head">
              Kapalı {birthdaySettings.enabled ? "" : "· ŞU AN AKTİF"}
            </div>
            <ul>
              <li>Bildirim gönderilmez</li>
              <li>Uygulamada kutlama çıkmaz</li>
              <li>Kasada pasta teslimi yok</li>
            </ul>
          </div>
          <div
            className={
              "loyalty-card" + (birthdaySettings.enabled ? " active" : "")
            }
          >
            <div className="lc-head">
              Açık {birthdaySettings.enabled ? "· ŞU AN AKTİF" : ""}
            </div>
            <ul>
              <li>Sabah 09:00&apos;da doğum günü bildirimi</li>
              <li>Uygulamada kutlama + hatırlatma kartı</li>
              <li>Kasada QR ile bir pasta ikramı</li>
            </ul>
          </div>
        </div>

        {/* ============ SUİSTİMAL KORUMASI ============ */}
        {/* Sunucu: supabase/birthday_antifraud.sql
            Hesabını silip yeniden kaydolan biri yarının tarihini doğum günü
            olarak girip her gün pasta alabiliyordu. Google/Apple ile kayıt
            ücretsiz olduğu için saldırının maliyeti sıfırdı. Bu iki şart
            saldırıyı ekonomik olarak anlamsız kılıyor. */}
        <h3 style={{ fontSize: 15, margin: "18px 0 4px" }}>
          Suistimal koruması
        </h3>
        <p className="hint" style={{ marginTop: 0 }}>
          Hesabını silip yeniden kaydolan biri, yarının tarihini doğum günü
          yazarak sürekli pasta alabilir. Bu iki şart bunu engeller.{" "}
          <b>0 yazmak o şartı kapatır.</b>
        </p>

        <div className="loyalty-nums">
          <label className="lnum">
            <span className="lnum-label">Hesap en az kaç günlük olmalı?</span>
            <input
              type="number"
              min={BIRTHDAY_LIMITS.minAccountAgeDays.min}
              max={BIRTHDAY_LIMITS.minAccountAgeDays.max}
              value={birthdaySettings.min_account_age_days}
              onChange={(e) =>
                setBirthdaySettings((s) => ({
                  ...s,
                  min_account_age_days: e.target.value,
                }))
              }
              onBlur={(e) =>
                setBirthdaySettings((s) => ({
                  ...s,
                  min_account_age_days: clampInt(
                    e.target.value,
                    BIRTHDAY_LIMITS.minAccountAgeDays.min,
                    BIRTHDAY_LIMITS.minAccountAgeDays.max,
                    DEFAULT_BIRTHDAY_SETTINGS.min_account_age_days
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Doğum günü, kayıttan bu kadar gün sonra gelmeli (0–
              {BIRTHDAY_LIMITS.minAccountAgeDays.max})
            </span>
          </label>

          <label className="lnum">
            <span className="lnum-label">En az kaç kahve alınmış olmalı?</span>
            <input
              type="number"
              min={BIRTHDAY_LIMITS.minTotalCoffees.min}
              max={BIRTHDAY_LIMITS.minTotalCoffees.max}
              value={birthdaySettings.min_total_coffees}
              onChange={(e) =>
                setBirthdaySettings((s) => ({
                  ...s,
                  min_total_coffees: e.target.value,
                }))
              }
              onBlur={(e) =>
                setBirthdaySettings((s) => ({
                  ...s,
                  min_total_coffees: clampInt(
                    e.target.value,
                    BIRTHDAY_LIMITS.minTotalCoffees.min,
                    BIRTHDAY_LIMITS.minTotalCoffees.max,
                    DEFAULT_BIRTHDAY_SETTINGS.min_total_coffees
                  ),
                }))
              }
            />
            <span className="lnum-hint">
              Pastayı hak etmek için müşteri olmak gerekir (0–
              {BIRTHDAY_LIMITS.minTotalCoffees.max})
            </span>
          </label>
        </div>

        {/* ⚠️ UYGULAMANIN YAŞI BİR SINIRDIR — yöneticinin bilmesi gerekir.
            Uygulama 7 Temmuz 2026'da yayına girdi. Hesap yaşı şartını
            uygulamanın yaşından büyük yapmak, HERKESİ engeller. */}
        <p className="hint" style={{ borderLeft: "3px solid var(--accent)", paddingLeft: 10 }}>
          <b>Not:</b> Uygulama Temmuz 2026&apos;da yayına girdi. Hesap yaşı
          şartını uygulamanın yaşından yüksek tutarsanız <b>hiçbir müşteri</b>{" "}
          pasta alamaz. Uygulama olgunlaştıkça bu sayıyı artırabilirsiniz.
        </p>

        {/* ⚠️ MALİYET UYARISI — anahtar bir harcama taahhüdü başlatıyor. */}
        <div className="loyalty-warn">
          <b>Dikkat:</b> Bu bir <b>ikram taahhüdüdür</b>. Açtığınız andan
          itibaren doğum günü olan her müşteriye bildirim gider ve o gün
          kasaya pasta için gelebilir. Açmadan önce <b>pasta stoğunun</b> ve{" "}
          <b>personelin</b> hazır olduğundan emin olun.
          <br />
          <br />
          Kurallar: Hak <b>yılda bir kez</b> ve <b>yalnızca doğum gününde</b>{" "}
          geçerlidir — ertesi güne devretmez. Doğum tarihi girmemiş müşteriler
          bu özelliği hiç görmez. Kasada müşterinin ekranında{" "}
          <b>&ldquo;🎂 DOĞUM GÜNÜ PASTASI&rdquo;</b> yazısı görünür.
          <br />
          <br />
          Değişiklik <b>anında</b> geçerli olur; uygulamanın güncellenmesi
          gerekmez.
        </div>
      </section>

      {/* ============ SAATLİ KAMPANYA ============ */}
      {/* Anasayfadaki dinamik kart bunu okur. Saat aralığı dışındayken kart
          otomatik gizlenir → kampanyayı elle kapatmak gerekmez. */}
      <section
        className="content-section"
        style={{ display: tab === "campaign" ? "block" : "none" }}
      >
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Saatli Kampanya</h3>
              <p className="settings-card-sub">
                Anasayfada belirli saatlerde otomatik görünen kampanya kartı
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "campaign"}
              onClick={() => save("campaign", campaign)}
            >
              {saving === "campaign" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <label className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-label">Kampanya aktif</span>
              <span className="toggle-desc">
                Kapalıyken kart hiç gösterilmez
              </span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={campaign.active === true}
                onChange={(e) =>
                  setCampaign((c) => ({ ...c, active: e.target.checked }))
                }
              />
              <span className="slider" />
            </span>
          </label>

          <div className="field">
            <label>Başlık</label>
            <input
              type="text"
              value={campaign.title || ""}
              placeholder="Sabah Kahvesi Fırsatı"
              onChange={(e) =>
                setCampaign((c) => ({ ...c, title: e.target.value }))
              }
            />
          </div>

          <div className="field">
            <label>Metin</label>
            <input
              type="text"
              value={campaign.text || ""}
              placeholder="08.00–12.00 arası 2 al 1 öde"
              onChange={(e) =>
                setCampaign((c) => ({ ...c, text: e.target.value }))
              }
            />
          </div>

          <div className="field">
            <label>Emoji</label>
            <input
              type="text"
              value={campaign.emoji || ""}
              placeholder="☕"
              maxLength={4}
              onChange={(e) =>
                setCampaign((c) => ({ ...c, emoji: e.target.value }))
              }
            />
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label>Başlangıç saati</label>
              <input
                type="number"
                min={0}
                max={24}
                value={campaign.startHour}
                onChange={(e) =>
                  setCampaign((c) => ({
                    ...c,
                    startHour: clampInt(e.target.value, 0, 24, 8),
                  }))
                }
              />
              <span className="field-hint">0–24 arası (yerel saat)</span>
            </div>
            <div className="field">
              <label>Bitiş saati</label>
              <input
                type="number"
                min={0}
                max={24}
                value={campaign.endHour}
                onChange={(e) =>
                  setCampaign((c) => ({
                    ...c,
                    endHour: clampInt(e.target.value, 0, 24, 12),
                  }))
                }
              />
              <span className="field-hint">Başlangıçtan büyük olmalı</span>
            </div>
          </div>

          {Number(campaign.endHour) <= Number(campaign.startHour) && (
            <p className="hint" style={{ color: "var(--danger)" }}>
              ⚠️ Bitiş saati başlangıçtan büyük olmalı — aksi hâlde kampanya
              hiç görünmez.
            </p>
          )}

          <div className="field">
            <label>Günler (hiçbiri seçili değilse her gün)</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {WEEKDAYS.map((d) => {
                const days = Array.isArray(campaign.days) ? campaign.days : [];
                const on = days.includes(d.v);
                return (
                  <button
                    key={d.v}
                    type="button"
                    className="btn-primary"
                    // Seçili olmayan günler soluk: ayrı bir class yok, aynı
                    // butonu opaklıkla ayırmak paneldeki diğer desenlerle uyumlu.
                    style={{
                      padding: "6px 12px",
                      opacity: on ? 1 : 0.35,
                    }}
                    onClick={() =>
                      setCampaign((c) => {
                        const cur = Array.isArray(c.days) ? c.days : [];
                        return {
                          ...c,
                          days: on
                            ? cur.filter((x) => x !== d.v)
                            : [...cur, d.v].sort(),
                        };
                      })
                    }
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="hint">
            Kampanya yalnızca seçilen gün ve saat aralığında görünür; dışında
            kalan zamanlarda anasayfada hiç çizilmez.
          </p>
        </div>
      </section>

      {/* ============ KASA — HATIRLATMA NOTU ============
          Tek ortak metin; QR ekranındaki her personel aynı notu görür.
          ⚠️ app_settings herkese açık okunur (mobil uygulama da) — gizli
          bilgi yazılmamalı. */}
      <section
        className="content-section"
        style={{ display: tab === "staff_note" ? "block" : "none" }}
      >
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Hatırlatma Notu</h3>
              <p className="settings-card-sub">
                QR ekranının başlığında, selamlamanın sağında <b>kırmızı ve büyük puntoyla</b>{" "}
                görünür. Tüm personel aynı notu görür; boş bırakırsan not çıkmaz.
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "staff_note"}
              onClick={() => {
                const text = staffNote.trim().slice(0, STAFF_NOTE_MAX);
                setStaffNote(text);
                save("staff_note", { text });
              }}
            >
              {saving === "staff_note" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          <div className="field">
            <label htmlFor="st-staff-note">
              Not ({staffNote.length}/{STAFF_NOTE_MAX})
            </label>
            <textarea
              id="st-staff-note"
              rows={2}
              maxLength={STAFF_NOTE_MAX}
              placeholder="ör. Bugün vitrin temizliği yapılacak 🧽"
              value={staffNote}
              onChange={(e) => setStaffNote(e.target.value)}
            />
          </div>
          <p className="hint">
            Kasa ekranları notu en geç 1 dakika içinde alır. Bu metin herkese açık
            ayarlarda durur — şifre gibi gizli bilgi yazma.
          </p>
        </div>
      </section>

      {/* ============ SÜRÜM (zorunlu güncelleme) ============ */}
      <section
        className="content-section"
        style={{ display: tab === "version" ? "block" : "none" }}
      >
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Zorunlu Güncelleme</h3>
              <p className="settings-card-sub">
                Belirlenen minimum sürümün <b>altındaki</b> uygulamalar açılışta
                kapatılamayan bir &quot;Güncelleme Gerekli&quot; ekranı görür ve
                mağazaya yönlendirilir. Yeni sürümü zorunlu kılmak için minimum
                sürümü yeni sürüme yükselt (ör. <b>10.1.0</b>).
              </p>
            </div>
            <button
              className="btn-primary"
              disabled={saving === "app_version"}
              onClick={() => save("app_version", appVersion)}
            >
              {saving === "app_version" ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>

          {/* Uyarı: yanlış sürüm girmenin sonucu net olsun */}
          <div className="info-box" style={{ marginBottom: 4 }}>
            <span className="info-box-ic">⚠️</span>
            <span>
              Buraya, mağazadaki (App Store / Play Store) yeni sürümden{" "}
              <b>daha yüksek</b> bir değer yazma — kimse güncelleyemez ve herkes
              kilitlenir. Değeri, mağazada <b>yayında olan</b> sürümle aynı yap.
            </span>
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label>Minimum iOS sürümü</label>
              <input
                type="text"
                placeholder="ör. 10.1.0"
                value={appVersion.min_ios}
                onChange={(e) =>
                  setAppVersion((v) => ({ ...v, min_ios: e.target.value }))
                }
              />
              <span className="field-hint">Boş = iOS için zorunlu yok</span>
            </div>
            <div className="field">
              <label>Minimum Android sürümü</label>
              <input
                type="text"
                placeholder="ör. 10.1.0"
                value={appVersion.min_android}
                onChange={(e) =>
                  setAppVersion((v) => ({ ...v, min_android: e.target.value }))
                }
              />
              <span className="field-hint">Boş = Android için zorunlu yok</span>
            </div>
          </div>
        </div>

        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Kritik OTA Güncellemesi</h3>
              <p className="settings-card-sub">
                Mağazaya gitmeden yayınlanan (EAS Update) bir düzeltmeyi{" "}
                <b>hemen</b> dağıtır. Açıkken, bu andan önceki pakette kalan
                uygulamalar yeni güncellemeyi indirir indirmez kendini yeniden
                başlatır (normalde 10 dk arka planda kalmayı bekler). Önce
                düzeltmeyi <b>eas update</b> ile yayınla, sonra bu butona bas.
              </p>
            </div>
          </div>
          <div className="info-box" style={{ marginBottom: 12 }}>
            <span className="info-box-ic">{ota.critical_after ? "🔴" : "⚪"}</span>
            <span>
              {ota.critical_after ? (
                <>
                  Açık — <b>{new Date(ota.critical_after).toLocaleString("tr-TR")}</b>{" "}
                  öncesindeki paketler zorla güncelleniyor. Düzeltme yayıldıktan
                  sonra (genelde 1 gün) kapat.
                </>
              ) : (
                "Kapalı — güncellemeler sessizce, kullanıcıyı bölmeden uygulanır."
              )}
            </span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="btn-primary"
              disabled={saving === "ota"}
              onClick={() => {
                if (
                  !window.confirm(
                    "Eski paketteki tüm uygulamalar güncellemeyi alınca yeniden başlayacak. Devam edilsin mi?",
                  )
                )
                  return;
                const next = { critical_after: new Date().toISOString() };
                setOta(next);
                save("ota", next);
              }}
            >
              {ota.critical_after ? "Şimdiye taşı" : "Kritik güncellemeyi zorla"}
            </button>
            {ota.critical_after && (
              <button
                className="btn-secondary"
                disabled={saving === "ota"}
                onClick={() => {
                  const next = { critical_after: null };
                  setOta(next);
                  save("ota", next);
                }}
              >
                Kapat
              </button>
            )}
          </div>
        </div>

        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>Mağaza Bağlantıları</h3>
              <p className="settings-card-sub">
                &quot;Güncelle&quot; butonunun yönlendireceği mağaza adresleri.
                Genelde değiştirmene gerek yok.
              </p>
            </div>
          </div>
          <div className="field">
            <label>App Store bağlantısı (iOS)</label>
            <input
              type="text"
              value={appVersion.store_url_ios}
              onChange={(e) =>
                setAppVersion((v) => ({ ...v, store_url_ios: e.target.value }))
              }
            />
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label>Play Store bağlantısı (Android)</label>
            <input
              type="text"
              value={appVersion.store_url_android}
              onChange={(e) =>
                setAppVersion((v) => ({ ...v, store_url_android: e.target.value }))
              }
            />
          </div>
        </div>
      </section>

      {/* ============ PANEL KULLANICILARI (yalnız yönetici) ============ */}
      {isPanelAdmin && tab === "panel_users" && <PanelUsers />}
    </div>
  );
}
