// /app-download/ yedek sayfası: telefonu tanıyıp mağazaya yönlendirir (vercel.json kurallarının yedeği).
(function () {
  var el = document.getElementById("stores");
  if (!el) return;
  var ios = el.getAttribute("data-ios");
  var iosApp = el.getAttribute("data-ios-app");
  var android = el.getAttribute("data-android");
  var androidApp = el.getAttribute("data-android-app");
  var ua = navigator.userAgent;
  var isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var iosNonSafari = /CriOS|FxiOS|EdgiOS|OPT\/|Instagram|FBAN|FBAV|FBIOS|musical_ly|TikTok|Snapchat|LinkedInApp|Twitter|Pinterest/;
  var androidInApp = /Instagram|FBAN|FBAV|FB_IAB|FB4A|musical_ly|TikTok|trill|Snapchat|LinkedInApp|Twitter|Pinterest/;
  if (isIos && ios) location.replace(iosNonSafari.test(ua) ? iosApp : ios);
  else if (isAndroid && android) location.replace(androidInApp.test(ua) || !/; wv\)/.test(ua) ? androidApp : android);
  else if (!ios && !android) location.replace("/uygulama/");
})();
