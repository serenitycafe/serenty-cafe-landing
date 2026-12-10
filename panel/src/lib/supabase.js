import { createClient } from "@supabase/supabase-js";

// Bağlantı bilgileri .env'den okunur (VITE_ önekli → build'e gömülür).
// Yalnız herkese açık (publishable/anon) anahtar kullanılır; yetki RLS + panel
// yetkileriyle sunucuda kontrol edilir. service_role anahtarı ASLA buraya girmez.
const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anon);

if (!supabaseConfigured) {
  console.error("VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY eksik. .env dosyasını doldurun (bkz. .env.example).");
}

// Salt görüntüleme koruması: açık sayfanın modülünde düzenleme yetkisi yoksa
// tablolara yazma isteği (insert/update/upsert/delete) hiç gönderilmez.
// Asıl kontrol sunucuda (RLS); ama RLS'e takılan bir UPDATE hata vermeden 0 satır
// güncelleyebilir. Bu katman o sessiz başarısızlığı açık bir hataya çevirir.
// RPC ve Edge Function çağrıları kendi yetki hatalarını döndürür.
let writeAllowed = true;
export function setWriteAllowed(v) {
  writeAllowed = !!v;
}

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function guardedFetch(input, init) {
  const reqUrl = typeof input === "string" ? input : input?.url || "";
  const method = (init?.method || input?.method || "GET").toUpperCase();
  if (
    !writeAllowed &&
    WRITE_METHODS.has(method) &&
    reqUrl.includes("/rest/v1/") &&
    !reqUrl.includes("/rest/v1/rpc/")
  ) {
    return Promise.resolve(
      new Response(
        JSON.stringify({ code: "42501", message: "Bu sayfada yalnız görüntüleme yetkin var", details: null, hint: null }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
  }
  return fetch(input, init);
}

export const supabase = createClient(url || "https://invalid.supabase.co", anon || "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "serenity-panel-auth" },
  global: { fetch: guardedFetch },
});

/**
 * Yedek yaprak hedefi — yalnız loyalty.stamp_goal ayarı OKUNAMADIĞINDA kullanılır.
 * Ekranlar hedefi `useStampGoal()` ile okur (lib/useStampGoal.js).
 */
export const STAMP_GOAL = 8;
