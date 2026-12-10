// /app-download yönlendirmeleri — site.config.mjs → app.appStoreUrl / app.googlePlayUrl'den üretilir.
//
//   npm run sync:vercel   → vercel.json içindeki /app-download kurallarını günceller
//
// Mağaza bağlantıları null iken /app-download → /uygulama/ (geçici yönlendirme).
// Bağlantılar girildiğinde telefonlar doğrudan mağaza uygulamasına gider:
//   Android (tüm tarayıcılar, Instagram/Facebook dahil) → intent:// → Play Store uygulaması (web yedekli)
//   iPhone/iPad uygulama içi tarayıcılar + Chrome/Firefox/Edge → itms-apps:// → App Store uygulaması
//   iPhone/iPad Safari → https App Store bağlantısı (Safari uygulamayı açar)
// Masaüstü ve diğerleri dist/app-download/index.html sayfasını görür (her iki düğme).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import siteConfig from "../site.config.mjs";

const VERCEL_JSON = resolve(dirname(fileURLToPath(import.meta.url)), "../vercel.json");

export const IOS_NON_SAFARI = "CriOS|FxiOS|EdgiOS|OPT/|Instagram|FBAN|FBAV|FBIOS|musical_ly|TikTok|Snapchat|LinkedInApp|Twitter|Pinterest";
export const ANDROID_IN_APP = "Instagram|FBAN|FBAV|FB_IAB|FB4A|musical_ly|TikTok|trill|Snapchat|LinkedInApp|Twitter|Pinterest";
export const FALLBACK_PATH = "/uygulama/";

/** Mağaza bağlantıları (yoksa null). */
export function storeLinks(config = siteConfig) {
  const { appStoreUrl, googlePlayUrl, androidPackage } = config.app;
  const ios = appStoreUrl || null;
  const android = googlePlayUrl || null;
  const pkg = android ? (new URL(android).searchParams.get("id") ?? androidPackage) : androidPackage;
  return {
    ios,
    iosApp: ios ? ios.replace(/^https:\/\//, "itms-apps://") : null,
    android,
    androidApp: android
      ? `intent://details?id=${pkg}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(android)};end`
      : null,
  };
}

const ua = (value) => [{ type: "header", key: "user-agent", value }];

/** vercel.json → redirects içine girecek /app-download kuralları. */
export function appDownloadRedirects(config = siteConfig) {
  const l = storeLinks(config);
  const rules = [];
  if (!l.ios && !l.android) {
    for (const source of ["/app-download", "/app-download/"]) rules.push({ source, destination: FALLBACK_PATH, permanent: false });
    return rules;
  }
  for (const source of ["/app-download/", "/app-download"]) {
    if (l.android) {
      rules.push(
        { source, has: ua(`.*Android.*(${ANDROID_IN_APP}).*`), destination: l.androidApp, permanent: false },
        { source, has: ua(".*Android.*; wv\\).*"), destination: l.android, permanent: false },
        { source, has: ua(".*Android.*"), destination: l.androidApp, permanent: false },
      );
    }
    if (l.ios) {
      rules.push(
        { source, has: ua(`.*(iPhone|iPad|iPod).*(${IOS_NON_SAFARI}).*`), destination: l.iosApp, permanent: false },
        { source, has: ua(".*(iPhone|iPad|iPod).*"), destination: l.ios, permanent: false },
      );
    }
  }
  return rules;
}

const isAppDownload = (r) => /^\/app-download\/?$/.test(r.source);

/** vercel.json'daki /app-download kuralları config ile aynı mı? */
export function vercelInSync(config = siteConfig) {
  const current = JSON.parse(readFileSync(VERCEL_JSON, "utf8")).redirects ?? [];
  return JSON.stringify(current.filter(isAppDownload)) === JSON.stringify(appDownloadRedirects(config));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const json = JSON.parse(readFileSync(VERCEL_JSON, "utf8"));
  const others = (json.redirects ?? []).filter((r) => !isAppDownload(r));
  json.redirects = [...appDownloadRedirects(), ...others];
  if (process.argv.includes("--write")) {
    writeFileSync(VERCEL_JSON, JSON.stringify(json, null, 2) + "\n");
    console.log("vercel.json güncellendi: /app-download kuralları site.config.mjs ile eşitlendi.");
  } else {
    console.log(JSON.stringify(json.redirects, null, 2));
  }
}
