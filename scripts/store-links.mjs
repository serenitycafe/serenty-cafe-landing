// Mağaza bağlantıları — site.config.mjs → app.appStoreUrl / app.googlePlayUrl.
//
// /app-download/ sayfası (dist/app-download/index.html + public/app-download.js) telefonu tanıyıp
// doğrudan mağaza uygulamasına yönlendirir:
//   Android (Instagram/Facebook dahil) → intent:// → Play Store uygulaması (web yedekli)
//   iPhone/iPad uygulama içi tarayıcılar + Chrome/Firefox/Edge → itms-apps:// → App Store uygulaması
//   iPhone/iPad Safari → https App Store bağlantısı
// Mağaza bağlantıları null iken sayfa /uygulama/ adresine geçer; masaüstünde iki düğme görünür.
import siteConfig from "../site.config.mjs";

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
