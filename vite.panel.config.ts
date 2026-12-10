import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Yönetim paneli: panel/ klasöründeki ayrı bir SPA. Sitenin içinde /serenity-p/ altında yayınlanır.
 * `npm run build` önce tanıtım sitesini dist/'e, ardından paneli dist/serenity-p/'ye derler.
 * .env / .env.local proje kökünden okunur (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY).
 */
export const PANEL_BASE = "/serenity-p/";
const ROOT = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: resolve(ROOT, "panel"),
  base: PANEL_BASE,
  envDir: ROOT,
  plugins: [react()],
  // Edge function CORS (PANEL_ORIGINS) varsayılan olarak 5173 (dev) ve 4173 (preview) portlarına izin verir.
  // Görsel yükleme/okuma worker'da (R2) çalışır: `npm run dev:panel` sırasında `npm run cf:dev`
  // (wrangler dev, :8787) açıksa bu istekler ona aktarılır.
  server: {
    port: 5173,
    proxy: {
      "/serenity-p/api": "http://localhost:8787",
      "/media": "http://localhost:8787",
    },
  },
  preview: { port: 4173 },
  build: {
    outDir: resolve(ROOT, "dist/serenity-p"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Vendor kütüphaneleri ayrı chunk: uygulama kodu değişince tarayıcı bunları yeniden indirmez.
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return "vendor-react";
          if (id.includes("@supabase")) return "vendor-supabase";
          if (/[\\/](qrcode|dijkstrajs|pngjs)[\\/]/.test(id)) return "vendor-qr";
          return undefined;
        },
      },
    },
  },
});
