// Build sırasında scripts/prerender.mjs tarafından çağrılır: her sayfayı statik HTML'e çevirir.
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "./App";
import { NOT_FOUND, ROUTES } from "./routes";

export { ROUTES, NOT_FOUND };
export { headTags, sitemapXml, robotsTxt } from "./seo";
export { appDownloadHtml } from "./app-download";

export const render = (pathname: string) => renderToStaticMarkup(<App pathname={pathname} />);
