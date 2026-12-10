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
  { key: "qr", label: "QR Ekranı · Kasa QR", path: "/kasa", group: "Operasyon", editable: true,
    does: "QR üretme, üye numarasıyla yaprak ekleme, ücretsiz kahve ve kupon kullandırma",
    viewNote: "Bu sayfada yalnız görüntüleme yetkin var: üye özetini ve son işlemleri görebilirsin; QR üretmek ve kasada işlem yapmak için düzenleme yetkisi gerekir." },
  { key: "activity", label: "QR Ekranı · Kasa hareketleri", path: "/kasa/hareketler", group: "Operasyon", editable: false,
    does: "Yaprak, ücretsiz kahve, kupon ve hediye hareketleri; CSV dışa aktarma" },
  { key: "campaigns", label: "Anasayfa İçeriği · Fırsatlar & Kampanyalar", path: "/icerik", group: "İçerik", editable: true,
    does: "kampanya ve ana sayfa fırsatları" },
  { key: "content", label: "Anasayfa İçeriği · Journal & Hikâyeler", path: "/icerik/journal", group: "İçerik", editable: true,
    does: "Serenity Journal yazıları, hikâyeler; Ayarlar → Şirket & Site (web sitesi bilgileri)" },
  { key: "menu", label: "Anasayfa İçeriği · Ürünler / Menü", path: "/icerik/menu", group: "İçerik", editable: true,
    does: "kategori, ürün ve “Denediniz mi?” önerileri" },
  { key: "feedback", label: "Öneri & Şikayet", path: "/gorus", group: "İçerik", editable: true,
    does: "yanıtlama ve kapatma" },
  { key: "notifications", label: "Bildirim Gönder", path: "/bildirimler", group: "İçerik", editable: true,
    does: "bildirim taslağı, zamanlama ve gönderim" },
  { key: "customers", label: "Kahve Dostları & Kullanıcılar", path: "/kahve-dostlari", group: "Müşteriler", editable: true,
    does: "yaprak / ücretsiz kahve düzeltme, kupon tanımlama, hesabı pasifleştirme" },
  { key: "loyalty", label: "Seviyeler & Rozetler · Sadakat ayarları", path: "/seviyeler", group: "Müşteriler", editable: true,
    does: "seviye ve rozet yönetimi, Ayarlar → Sadakat & Kampanya (Huzur Kartı / davet / hediye)" },
  { key: "dashboard", label: "Analiz · Gösterge", path: "/analiz", group: "Müşteriler", editable: false,
    does: "Günün özeti, bekleyen işler ve son hareketler" },
  { key: "analytics", label: "Analiz · Raporlar", path: "/analiz/raporlar", group: "Müşteriler", editable: false,
    does: "Raporlar ve CSV dışa aktarma" },
  { key: "wheel", label: "Günün Çarkı", path: "/cark", group: "Özel", editable: true,
    does: "çark dilimleri, olasılıklar ve çark ayarları" },
  { key: "games", label: "Oyunlar", path: "/oyunlar", group: "Özel", editable: true,
    does: "oyun metinleri, görünürlük, ay sonu ödüllendirme" },
  { key: "settings", label: "Ayarlar · Sürüm & Gelişmiş", path: "/ayarlar/surum", group: "Sistem", editable: true,
    does: "tüm uygulama ayarları (diğer modüllerin ayarları dahil), anahtar ekleme/silme" },
  { key: "audit", label: "Ayarlar · Denetim Kaydı", path: "/ayarlar/denetim", group: "Sistem", editable: false,
    does: "Paneldeki işlemlerin kaydı" },
  { key: "legal", label: "Yasal", path: "/yasal", group: "Sistem", editable: true,
    does: "yasal metinleri, değişkenlerini ve sözleşme sürümünü düzenleme" },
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
