// Sunucu tarafı giriş noktası (vite build --ssr). İki yerde kullanılır:
//   - scripts/prerender.mjs: build sırasında her sayfayı statik HTML'e çevirir (yedek kopya),
//   - worker/index.js: yayında her sayfayı panelin güncel verisiyle yeniden çizer.
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "./App";
import { findRoute, NOT_FOUND, routes } from "./routes";
import { headTags } from "./seo";

export { routes, NOT_FOUND };
export { headTags, sitemapXml, robotsTxt } from "./seo";
export { appDownloadHtml } from "./app-download";
export { applySiteData, defaultSiteData, missingCompanyFields } from "./site";
export { fetchRemote, liveConfigured, siteDataFrom, supabaseConfig } from "./live";

export const render = (pathname: string) => renderToStaticMarkup(<App pathname={pathname} />);

/**
 * Tam HTML belgesi. `shell`: dist/index.html şablonu (<!--head--> ve boş #root içerir).
 * Önce applySiteData() ile veri kurulmalıdır.
 */
export function renderDocument(shell: string, pathname: string): { status: 200 | 404; html: string } {
  const route = findRoute(pathname);
  const html = shell
    .replace("<!--head-->", () => headTags(route))
    .replace('<div id="root"></div>', () => `<div id="root">${render(route ? route.path : "/404/")}</div>`);
  return { status: route ? 200 : 404, html };
}
