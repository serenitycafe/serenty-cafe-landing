// /app-download/ — QR kodlar, afişler ve Instagram biyografisi için tek bağlantı.
// Telefonlar bu sayfadaki küçük betikle (public/app-download.js) mağaza uygulamasına yönlenir;
// masaüstünde iki mağaza düğmesi görünür. Mağaza bağlantıları yokken /uygulama/ sayfasına geçer.
import { storeLinks } from "../scripts/store-links.mjs";
import { app, business } from "./site";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function appDownloadHtml() {
  const l = storeLinks() as { ios: string | null; iosApp: string | null; android: string | null; androidApp: string | null };
  const none = !l.ios && !l.android;
  const button = (href: string | null, label: string) =>
    href
      ? `<a class="store" href="${esc(href)}" rel="noopener">${label}</a>`
      : `<span class="store soon" aria-label="${label}: yakında">${label} · Yakında</span>`;
  return `<!doctype html>
<html lang="tr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(app.name)} uygulamasını indir</title>
    <meta name="description" content="${esc(app.name)} uygulaması: App Store ve Google Play." />
    <meta name="robots" content="noindex, follow" />
    <meta name="theme-color" content="#193B24" />
    ${none ? '<meta http-equiv="refresh" content="0; url=/uygulama/" />\n    <link rel="canonical" href="/uygulama/" />' : ""}
    <link rel="icon" href="/favicon.png" type="image/png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <script src="/app-download.js" defer></script>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 32px 16px; background: #193b24; color: #f7f3ea;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; text-align: center; }
      main { width: 100%; max-width: 400px; }
      img { width: 112px; height: 112px; border-radius: 50%; }
      h1 { margin: 24px 0 8px; font: 500 2.2rem/1.1 Georgia, "Times New Roman", serif; }
      p { margin: 0; color: #b7c4b0; line-height: 1.6; }
      .stores { display: grid; gap: 12px; margin-top: 28px; }
      .store { display: flex; align-items: center; justify-content: center; min-height: 54px; border-radius: 14px; background: #f7f3ea;
        color: #193b24; font-weight: 700; text-decoration: none; }
      .soon { background: transparent; color: #f7f3ea; border: 1px dashed rgba(247,243,234,.4); }
      a:focus-visible { outline: 2px solid #e3cb9a; outline-offset: 3px; }
      .back { display: inline-block; margin-top: 24px; color: #e3cb9a; }
    </style>
  </head>
  <body>
    <main>
      <img src="/img/logo.webp" alt="Serenity Cafe logosu" width="112" height="112" />
      <h1>Uygulamayı indir</h1>
      <p>Huzur Kartı, Günün Çarkı ve Serenity Arcade. ${esc(business.slogan)}</p>
      <div class="stores" id="stores" data-ios="${esc(l.ios ?? "")}" data-ios-app="${esc(l.iosApp ?? "")}" data-android="${esc(l.android ?? "")}" data-android-app="${esc(l.androidApp ?? "")}">
        ${button(l.ios, "App Store")}
        ${button(l.android, "Google Play")}
      </div>
      <a class="back" href="/uygulama/">Uygulama hakkında</a>
    </main>
  </body>
</html>
`;
}
