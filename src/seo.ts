// Her sayfanın <head> etiketleri (title, description, canonical, Open Graph, JSON-LD),
// sitemap.xml ve robots.txt. Build sırasında (prerender) ve yayında (worker) çalışır; o anki veriyi kullanır.
import { faq } from "./content/faq";
import { GAMES } from "./content/app";
import { routes, NOT_FOUND, type RouteDef } from "./routes";
import { app, business, company, legalDocs, menu, SITE_URL, telHref } from "./site";

const url = (path: string) => `${SITE_URL}${path}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const ID = {
  site: `${SITE_URL}/#website`,
  cafe: `${SITE_URL}/#cafe`,
  app: `${SITE_URL}/uygulama/#app`,
};

const DEFAULT_IMAGE = "/og.jpg";
const IMAGE_ALT = "Serenity Cafe — Harbiye, Defne / Hatay'da bir kahve evi";

/** "00:00" kapanışını Google "ertesi gün" olarak okur (kapanış < açılış). Tanınmayan satırlar atlanır. */
function openingHours() {
  return business.hours.filter((h) => h.days.length && h.open && h.close).map((h) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: h.days.map((d) => `https://schema.org/${d}`),
    opens: h.open,
    closes: h.close,
  }));
}

function cafe() {
  const prices = menu.flatMap((c) => c.items.map((i) => i.price));
  return {
    "@type": "CafeOrCoffeeShop",
    "@id": ID.cafe,
    name: business.name,
    alternateName: ["Serenity Cafe Harbiye", "Serenity Kafe", "Serenity Cafe Hatay"],
    ...(company.legalName ? { legalName: company.legalName } : {}),
    slogan: business.slogan,
    description: "Harbiye, Defne / Hatay'da kahve, Hatay'ın yöresel tatları ve hafta sonu kahvaltısı sunan bir kahve evi.",
    url: url("/"),
    image: [url(DEFAULT_IMAGE), url("/img/home/s3.webp"), url("/img/home/o2.webp")],
    logo: url("/icon-512.png"),
    telephone: telHref(business.phone).replace(/^tel:/, ""),
    ...(company.email ? { email: company.email } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress: business.neighborhood,
      addressLocality: business.district,
      addressRegion: business.city,
      addressCountry: "TR",
    },
    hasMap: business.mapsUrl,
    openingHoursSpecification: openingHours(),
    servesCuisine: ["Kahve", "Tatlı", "Kahvaltı", "Hatay mutfağı"],
    priceRange: `₺${Math.min(...prices)}–₺${Math.max(...prices)}`,
    currenciesAccepted: "TRY",
    hasMenu: url("/menu/"),
    sameAs: [business.instagramUrl],
  };
}

function website() {
  return {
    "@type": "WebSite",
    "@id": ID.site,
    url: url("/"),
    name: business.name,
    inLanguage: "tr-TR",
    publisher: { "@id": ID.cafe },
  };
}

function mobileApp() {
  const installUrl = [app.appStoreUrl, app.googlePlayUrl].filter(Boolean);
  return {
    "@type": "MobileApplication",
    "@id": ID.app,
    name: app.name,
    operatingSystem: "iOS, Android",
    applicationCategory: "LifestyleApplication",
    description: "Serenity Cafe sadakat uygulaması: Huzur Kartı, Günün Çarkı kuponları, aylık ödüllü mini oyunlar ve arkadaşa kahve hediye etme.",
    offers: { "@type": "Offer", price: 0, priceCurrency: "TRY" },
    ...(installUrl.length ? { installUrl } : {}),
    publisher: { "@id": ID.cafe },
    hasPart: GAMES.map((g) => ({ "@type": "VideoGame", name: g.name, genre: g.genre })),
  };
}

function menuNode(pageUrl: string) {
  return {
    "@type": "Menu",
    "@id": `${pageUrl}#menu`,
    name: "Serenity Cafe Menü",
    inLanguage: "tr-TR",
    hasMenuSection: menu.map((c) => ({
      "@type": "MenuSection",
      name: c.title,
      hasMenuItem: c.items.map((i) => ({
        "@type": "MenuItem",
        name: i.name,
        description: i.desc,
        offers: { "@type": "Offer", price: i.price, priceCurrency: "TRY" },
      })),
    })),
  };
}

function faqNode(pageUrl: string) {
  return {
    "@type": "FAQPage",
    "@id": `${pageUrl}#faq`,
    inLanguage: "tr-TR",
    mainEntity: faq().map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

function graph(route: RouteDef) {
  const pageUrl = url(route.path);
  const home = route.key === "home";
  const doc = route.legalSlug ? legalDocs.find((d) => d.slug === route.legalSlug) : undefined;
  const page: Record<string, unknown> = {
    "@type": route.key === "contact" ? "ContactPage" : "WebPage",
    "@id": `${pageUrl}#webpage`,
    url: pageUrl,
    name: route.title,
    description: route.description,
    inLanguage: "tr-TR",
    isPartOf: { "@id": ID.site },
    about: { "@id": route.key === "app" ? ID.app : ID.cafe },
    ...(doc ? { dateModified: doc.updated, version: doc.version } : {}),
    ...(home ? {} : { breadcrumb: { "@id": `${pageUrl}#breadcrumb` } }),
  };
  const nodes: object[] = [website(), cafe(), page];
  if (!home) {
    nodes.push({
      "@type": "BreadcrumbList",
      "@id": `${pageUrl}#breadcrumb`,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Ana sayfa", item: url("/") },
        { "@type": "ListItem", position: 2, name: route.name, item: pageUrl },
      ],
    });
  }
  if (home) nodes.push(faqNode(pageUrl), mobileApp());
  if (route.key === "app") nodes.push(mobileApp());
  if (route.key === "menu") nodes.push(menuNode(pageUrl));
  return JSON.stringify({ "@context": "https://schema.org", "@graph": nodes }).replace(/</g, "\\u003c");
}

/** Sayfanın <head> etiketleri. `route` null → 404. */
export function headTags(route: RouteDef | null) {
  const meta = route ?? NOT_FOUND;
  const pageUrl = url(route ? route.path : "/");
  const image = url(route?.image ?? DEFAULT_IMAGE);
  const tags = [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    route ? `<meta name="robots" content="index, follow, max-image-preview:large" />` : `<meta name="robots" content="noindex" />`,
  ];
  if (route) tags.push(`<link rel="canonical" href="${pageUrl}" />`);
  tags.push(
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Serenity Cafe" />`,
    `<meta property="og:locale" content="tr_TR" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${pageUrl}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(IMAGE_ALT)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<meta name="geo.region" content="TR-31" />`,
    `<meta name="geo.placename" content="Harbiye, Defne, Hatay" />`,
  );
  if (route?.key === "home") tags.push(`<link rel="preload" as="image" href="/img/home/s3.webp" fetchpriority="high" />`);
  if (route) tags.push(`<script type="application/ld+json">${graph(route)}</script>`);
  return tags.map((t) => `    ${t}`).join("\n").trimStart();
}

export function sitemapXml(buildDate: string) {
  const entries = routes().map((r) => {
    const doc = r.legalSlug ? legalDocs.find((d) => d.slug === r.legalSlug) : undefined;
    const lastmod = doc?.updated ?? buildDate;
    const priority = r.key === "home" ? "1.0" : r.key === "legal" ? "0.5" : "0.8";
    return `  <url>\n    <loc>${url(r.path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <priority>${priority}</priority>\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`;
}

export const robotsTxt = () => `User-agent: *\nAllow: /\nDisallow: /app-download/\n\nSitemap: ${url("/sitemap.xml")}\n`;
