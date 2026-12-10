// Sayfa listesi ve her sayfanın <title>/description bilgisi.
// Yasal sayfalar o anki veriden (panel → legal_documents) üretilir: metin panelde pasife
// alınırsa sayfası kalkar, yeni metin eklenirse sayfası açılır.
import { legalDocs } from "./site";

export type PageKey = "home" | "menu" | "contact" | "app" | "legal";

export type RouteDef = {
  key: PageKey;
  path: string;
  /** <title> (marka eki dahil) */
  title: string;
  /** Sayfadaki kısa ad (breadcrumb, menü) */
  name: string;
  description: string;
  /** OG görseli (1200×630) */
  image?: string;
  /** yalnızca yasal sayfalar */
  legalSlug?: string;
};

const BRAND = "Serenity Cafe";

const LEGAL_DESCRIPTIONS: Record<string, string> = {
  "kullanim-kosullari":
    "Serenity Cafe mobil uygulaması ve web sitesi kullanım koşulları: üyelik, Huzur Kartı sadakat programı, kuponlar, oyunlar ve liderlik tablosu kuralları.",
  "gizlilik-politikasi":
    "Serenity Cafe uygulamasında hangi kişisel verilerin, neden işlendiği, kimlerle paylaşıldığı, ne kadar saklandığı ve haklarınız. Reklam ve takip yok.",
  "kvkk-aydinlatma-metni":
    "6698 sayılı KVKK md. 10 uyarınca Serenity Cafe uygulaması ve web sitesi kişisel veri aydınlatma metni: amaçlar, hukuki sebepler, aktarım ve başvuru yolları.",
  "acik-riza-metni":
    "Serenity Cafe ticari elektronik ileti onayı ve pazarlama açık rıza metni: kanallar, İYS kaydı ve onayı Profil → Bildirimler bölümünden geri alma.",
  "cerez-politikasi":
    "Serenity Cafe web sitesi çerez kullanmaz, analitik veya reklam izleyicisi içermez. Mobil uygulamanın cihaz depolamasını nasıl kullandığını öğrenin.",
  "topluluk-kurallari":
    "Serenity Cafe uygulaması topluluk kuralları: liderlik tablosu adları, hediye notları, davetler ve oyunlarda adil oyun; ihlal bildirimi ve yaptırımlar.",
  "hesap-silme":
    "Serenity Cafe uygulamasındaki hesabınızı silme: uygulama içinden adım adım veya e-postayla talep; silinen ve saklanan veriler, süreler.",
};

const STATIC_ROUTES: RouteDef[] = [
  {
    key: "home",
    path: "/",
    name: "Ana sayfa",
    title: "Serenity Cafe | Harbiye, Defne / Hatay · Keyfin en huzurlu hali",
    description:
      "Harbiye'de defnelerin gölgesinde bir kahve evi. Serenity Cafe'nin menüsü, Huzur Kartı sadakat uygulaması, çalışma saatleri ve yol tarifi.",
  },
  {
    key: "menu",
    path: "/menu/",
    name: "Menü",
    title: `Menü | ${BRAND} Harbiye`,
    description:
      "Serenity Latte, Fıstıklı Latte, Türk kahvesi, Hatay usulü künefe ve kahvaltı tabağı: Serenity Cafe menüsü ve bilgi amaçlı fiyatlar.",
    image: "/og.jpg",
  },
  {
    key: "app",
    path: "/uygulama/",
    name: "Uygulama",
    title: `Serenity Cafe Uygulaması: Huzur Kartı, Günün Çarkı, Arcade | ${BRAND}`,
    description:
      "Her kahveye 1 yaprak, 8 yaprağa 1 kahve hediye. Günün Çarkı kuponları, aylık ödüllü mini oyunlar ve arkadaşına kahve hediye etme.",
  },
  {
    key: "contact",
    path: "/iletisim/",
    name: "İletişim",
    title: `İletişim ve Yol Tarifi | ${BRAND}`,
    description:
      "Serenity Cafe adres, telefon, çalışma saatleri ve yol tarifi (Harbiye, Defne / Hatay). KVKK başvurusu ve hesap silme talepleri için bilgiler.",
  },
];

/** Tüm sayfalar (yasal sayfalar o anki veriden). */
export const routes = (): RouteDef[] => [
  ...STATIC_ROUTES,
  ...legalDocs.map(
    (d): RouteDef => ({
      key: "legal",
      path: `/${d.slug}/`,
      name: d.title,
      title: `${d.title} | ${BRAND}`,
      description: LEGAL_DESCRIPTIONS[d.slug] ?? `${BRAND} ${d.title}.`,
      legalSlug: d.slug,
    }),
  ),
];

export const NOT_FOUND: RouteDef = {
  key: "home",
  path: "/404/",
  name: "Sayfa bulunamadı",
  title: `Sayfa bulunamadı | ${BRAND}`,
  description: "Aradığınız sayfa bulunamadı.",
};

export const normalizePath = (p: string) => {
  const s = p.split(/[?#]/)[0].replace(/\/index\.html$/, "/");
  return s.endsWith("/") ? s : `${s}/`;
};

export const findRoute = (pathname: string) => routes().find((r) => r.path === normalizePath(pathname)) ?? null;

export const legalRoutes = () => routes().filter((r) => r.key === "legal");

export const pathOf = (key: Exclude<PageKey, "legal">) => STATIC_ROUTES.find((r) => r.key === key)!.path;
