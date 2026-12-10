import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { LEGAL_DIR, loadLegalDocs, missingConfigFields } from "./scripts/legal.mjs";
import { renderMarkdown } from "./scripts/markdown.mjs";
import { vercelInSync } from "./scripts/vercel-redirects.mjs";
import config from "./site.config.mjs";

const VIRTUAL = "virtual:legal-docs";
const RESOLVED = "\0" + VIRTUAL;

/** Yüksek sesli uyarı kutusu (build çıktısında gözden kaçmasın). */
function loudWarning(lines: string[]) {
  const width = Math.max(...lines.map((l) => l.length)) + 4;
  const bar = "!".repeat(width);
  console.warn(`\n\x1b[33m${bar}\n${lines.map((l) => `! ${l.padEnd(width - 4)} !`).join("\n")}\n${bar}\x1b[0m\n`);
}

/**
 * Yasal metinler: src/content/legal/*.md → (scripts/legal.mjs ile yer tutucular doldurulur)
 * → HTML (scripts/markdown.mjs). Sayfalar `virtual:legal-docs` modülünden okur.
 * Ayrıca build başında eksik config alanlarını ve vercel.json eşitliğini denetler.
 */
function legal(): Plugin {
  let ssr = false;
  return {
    name: "serenity-legal",
    configResolved(c) {
      ssr = Boolean(c.build.ssr);
    },
    buildStart() {
      for (const f of loadLegalDocs().map((d) => `${LEGAL_DIR}/${d.slug}.md`)) this.addWatchFile(f);
      if (ssr) return;
      const missing = missingConfigFields();
      if (missing.length) {
        loudWarning([
          "UYARI: site.config.mjs içinde doldurulmamış alanlar var:",
          ...missing.map((k) => `  - ${k}`),
          "Bu alanlar sitede ve yasal metinlerde \"[… girilecek]\" olarak görünür.",
          "Mağaza incelemesine göndermeden ÖNCE doldurun.",
        ]);
      }
      if (!config.app.appStoreUrl || !config.app.googlePlayUrl) {
        loudWarning([
          "BİLGİ: Mağaza bağlantıları eksik (app.appStoreUrl / app.googlePlayUrl).",
          "Düğmeler \"Yakında\" gösterir; /app-download → /uygulama/ yönlenir.",
        ]);
      }
      if (!vercelInSync()) {
        loudWarning([
          "UYARI: vercel.json /app-download kuralları site.config.mjs ile aynı değil.",
          "Düzeltmek için: npm run sync:vercel",
        ]);
      }
    },
    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : null;
    },
    load(id) {
      if (id !== RESOLVED) return null;
      const docs = loadLegalDocs().map((d) => {
        const { html, headings } = renderMarkdown(d.markdown);
        return { slug: d.slug, title: d.title, version: d.version, updated: d.updated, html, headings };
      });
      return `export default ${JSON.stringify(docs)};`;
    },
    // dev: sayfayı tarayıcıda çiz (üretimde JavaScript yok; HTML önceden üretilir)
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return html;
      return html
        .replace("<!--head-->", "<title>Serenity Cafe (geliştirme)</title>")
        .replace("</body>", '<script type="module" src="/src/dev.tsx"></script></body>');
    },
    handleHotUpdate(ctx) {
      if (ctx.file.endsWith(".md") || ctx.file.endsWith("site.config.mjs")) {
        const mod = ctx.server.moduleGraph.getModuleById(RESOLVED);
        if (mod) ctx.server.moduleGraph.invalidateModule(mod);
        ctx.server.ws.send({ type: "full-reload" });
        return [];
      }
    },
  };
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), legal()],
  // 5173 yönetim paneline (npm run dev:panel) ayrıldı: edge function CORS varsayılanı o portu tanır.
  server: { port: 5174 },
  build: {
    outDir: "dist",
    assetsDir: "_app",
    copyPublicDir: !isSsrBuild,
  },
}));
