import { createContext, useContext } from "react";
import { supabase } from "./supabase";

// Panel modülleri — yetki verilebilen her sayfa bir modüldür.
// Anahtarlar supabase/migrations/…_core.sql (public.panel_modules()) ve
// supabase/functions/panel-users ile AYNI olmalıdır. Sunucu tablo ve RPC erişimini bu
// anahtarlarla kontrol eder; buradaki liste yalnız arayüzü (menü, rota, yetki formu) çizer.
//
// editable: sayfada yazma işlemi var mı. false ise yetki formunda "Düzenle" seçeneği çıkmaz.
// does: "Düzenle" yetkisinin açtığı işlemler (yetki formunda gösterilir).
// viewNote: yalnız görüntüleme yetkisi olan personele sayfa üstünde gösterilecek not.
export const PANEL_MODULES = [
  { key: "dashboard", label: "Gösterge Paneli", path: "/", group: "Operasyon", editable: false,
    does: "Günün özeti, bekleyen işler ve son hareketler" },
  { key: "qr", label: "Kasa QR", path: "/kasa", group: "Operasyon", editable: true,
    does: "QR üretme, üye numarasıyla yaprak ekleme, ücretsiz kahve ve kupon kullandırma",
    viewNote: "Bu sayfada yalnız görüntüleme yetkin var: üye özetini ve son işlemleri görebilirsin; QR üretmek ve kasada işlem yapmak için düzenleme yetkisi gerekir." },
  { key: "activity", label: "Kasa Hareketleri", path: "/hareketler", group: "Operasyon", editable: false,
    does: "Yaprak, ücretsiz kahve, kupon ve hediye hareketleri; CSV dışa aktarma" },
  { key: "customers", label: "Müşteriler", path: "/musteriler", group: "Müşteriler", editable: true,
    does: "yaprak / ücretsiz kahve düzeltme, kupon tanımlama, hesabı pasifleştirme" },
  { key: "loyalty", label: "Sadakat", path: "/sadakat", group: "Müşteriler", editable: true,
    does: "seviye ve rozet yönetimi, Huzur Kartı / davet / hediye ayarları" },
  { key: "analytics", label: "Analiz", path: "/analiz", group: "Müşteriler", editable: false,
    does: "Raporlar ve CSV dışa aktarma" },
  { key: "menu", label: "Menü", path: "/menu", group: "İçerik", editable: true,
    does: "kategori, ürün ve “Denediniz mi?” önerileri" },
  { key: "campaigns", label: "Kampanyalar", path: "/kampanyalar", group: "İçerik", editable: true,
    does: "kampanya ve ana sayfa fırsatları" },
  { key: "content", label: "İçerik", path: "/icerik", group: "İçerik", editable: true,
    does: "Serenity Journal yazıları, hikâyeler, işletme bilgileri" },
  { key: "wheel", label: "Günün Çarkı", path: "/cark", group: "İçerik", editable: true,
    does: "çark dilimleri, olasılıklar ve çark ayarları" },
  { key: "games", label: "Oyunlar", path: "/oyunlar", group: "İçerik", editable: true,
    does: "oyun metinleri, görünürlük, ay sonu ödüllendirme" },
  { key: "notifications", label: "Bildirimler", path: "/bildirimler", group: "İletişim", editable: true,
    does: "bildirim taslağı, zamanlama ve gönderim" },
  { key: "feedback", label: "Görüş & Öneri", path: "/gorus", group: "İletişim", editable: true,
    does: "yanıtlama ve kapatma" },
  { key: "legal", label: "Yasal Metinler", path: "/yasal", group: "İletişim", editable: true,
    does: "yasal metinleri ve sözleşme sürümünü düzenleme" },
  { key: "settings", label: "Ayarlar", path: "/ayarlar", group: "Sistem", editable: true,
    does: "tüm uygulama ayarları (diğer modüllerin ayarları dahil), anahtar ekleme/silme" },
  { key: "audit", label: "Denetim Kaydı", path: "/denetim", group: "Sistem", editable: false,
    does: "Paneldeki işlemlerin kaydı" },
];

export const MODULE_KEYS = PANEL_MODULES.map((m) => m.key);
export const moduleOf = (key) => PANEL_MODULES.find((m) => m.key === key);

/**
 * Oturumdaki kullanıcının panel yetkisi (my_panel_access RPC).
 *   { role: "admin", perms: {}, name, email } → her şey
 *   { role: "staff", perms: { qr: "edit", … }, … } → yalnız listelenenler
 *   null → panele erişim yok
 */
export async function fetchPanelAccess() {
  const { data, error } = await supabase.rpc("my_panel_access");
  if (error || !data?.role) return null;
  const known = new Set(MODULE_KEYS);
  const perms = Object.fromEntries(Object.entries(data.perms || {}).filter(([k]) => known.has(k)));
  if (data.role === "staff" && !Object.keys(perms).length) return null;
  return {
    id: data.id || null,
    role: data.role,
    perms,
    name: data.name || "",
    email: data.email || "",
  };
}

/** access üzerinde yetki sorgusu. edit=false → görüntüleme yeterli. */
export function can(access, module, edit = false) {
  if (!access) return false;
  if (access.role === "admin") return true;
  const lvl = access.perms?.[module];
  return edit ? lvl === "edit" : lvl === "view" || lvl === "edit";
}

export const isAdmin = (access) => access?.role === "admin";

/** Personelin açabildiği ilk sayfa. */
export function firstAllowedPath(access) {
  return PANEL_MODULES.find((m) => can(access, m.key))?.path || "/";
}

export const PanelAccessContext = createContext(null);

export function usePanelAccess() {
  return useContext(PanelAccessContext);
}

/** Sayfa içinde kısayol: bu modülde (düzenleme) yetkisi var mı? */
export function useCan(module, edit = false) {
  return can(useContext(PanelAccessContext), module, edit);
}

/**
 * app_settings anahtarının bağlı olduğu modül (supabase: public.setting_module ile AYNI).
 * Var olan anahtar bu modülün düzenleme yetkisiyle güncellenebilir; anahtar ekleme/silme
 * ve eşleşmeyen anahtarlar "settings" yetkisi ister.
 */
export function settingModule(key) {
  if (/^(loyalty|referral|gift)\./.test(key)) return "loyalty";
  if (key.startsWith("wheel.")) return "wheel";
  if (key.startsWith("games.")) return "games";
  if (/^(home|business|company)\./.test(key)) return "content";
  if (key.startsWith("legal.")) return "legal";
  return "settings";
}

/** Ayar güncellenebilir mi? exists=false ise (yeni anahtar) yalnız settings-edit yeter. */
export function canEditSetting(access, key, exists = true) {
  if (can(access, "settings", true)) return true;
  return exists && can(access, settingModule(key), true);
}
