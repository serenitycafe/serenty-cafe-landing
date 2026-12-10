import { createContext, useContext } from "react";
import { supabase } from "./supabase";
import { itemText } from "./loyaltyItem";

// Panel modülleri — yetki verilebilen her alan bir modüldür.
// ⚠️ Anahtarlar serentycafe-app/supabase → public.panel_modules() ve
// functions/panel-users ile AYNI olmalı. Sunucu tablo ve RPC erişimini bu
// anahtarlarla kontrol eder; buradaki liste yalnız arayüzü (menü, rota, yetki
// formu) çizer.
//
// editable: sayfada ekleme / güncelleme / silme / gönderme gibi bir işlem var
// mı. false ise yetki formunda "Düzenle" seçeneği çıkmaz.
// does: "Düzenle" yetkisinin açtığı işlemler (yetki formunda gösterilir).
export const PANEL_MODULES = [
  { key: "qr", label: "QR Ekranı", path: "/", group: "Operasyon", editable: true,
    get does() { return itemText("QR gösterip yaprak / ücretsiz {urun} / kupon okutur, üye numarasıyla işlem"); } },
  { key: "activity", label: "Kasa Hareketleri", path: "/kasa-hareketleri", group: "Operasyon", editable: false,
    get does() { return itemText("Yaprak, ücretsiz {urun}, kupon ve hediye hareketleri — yalnız görüntülenir"); } },
  { key: "campaigns", label: "Anasayfa İçeriği · Fırsatlar & Kampanyalar", path: "/icerik", group: "İçerik", editable: true,
    does: "Kampanya ve “Sana Özel” fırsat ekleme, düzenleme, silme" },
  { key: "content", label: "Anasayfa İçeriği · Journal & Hikâyeler", path: "/icerik?tab=journal", group: "İçerik", editable: true,
    does: "Serenity Journal yazıları, hikâyeler; Ayarlar → Şirket & Site" },
  { key: "menu", label: "Anasayfa İçeriği · Ürünler", path: "/icerik?tab=menu", group: "İçerik", editable: true,
    does: "Kategori, ürün ve “Denediniz mi?” önerileri" },
  { key: "feedback", label: "Öneri & Şikayet", path: "/geri-bildirimler", group: "İçerik", editable: true,
    does: "Yanıtlama, kapatma" },
  { key: "notifications", label: "Bildirim Gönder", path: "/bildirim-gonder", group: "İçerik", editable: true,
    does: "Bildirim gönderme ve zamanlama" },
  { key: "customers", get label() { return itemText("{Urun} Dostları & Kullanıcılar"); }, path: "/mudavim", group: "Müşteriler", editable: true,
    get does() { return itemText("Yaprak / ücretsiz {urun} düzeltme, kupon tanımlama, pasifleştirme"); } },
  { key: "students", label: "Öğrenci Doğrulama", path: "/ogrenci-dogrulama", group: "Müşteriler", editable: true,
    does: "Başvuruları onaylama / reddetme" },
  { key: "loyalty", label: "Seviyeler & Rozetler", path: "/seviyeler", group: "Müşteriler", editable: true,
    does: "Seviye ve rozetler; Ayarlar → Sadakat & Kampanya" },
  { key: "discounts", label: "Seviye İndirimleri & Roller", path: "/seviye-indirimleri", group: "Müşteriler", editable: true,
    does: "Seviye indirim oranları, müşteri rolleri ve rol atama" },
  { key: "dashboard", label: "Analiz · Günün özeti", path: "/analiz", group: "Müşteriler", editable: false,
    does: "Günün özeti ve bekleyen işler — yalnız görüntülenir" },
  { key: "analytics", label: "Analiz · Raporlar", path: "/analiz", group: "Müşteriler", editable: false,
    does: "Dönemsel raporlar ve CSV — yalnız görüntülenir" },
  { key: "settings", label: "Ayarlar", path: "/ayarlar", group: "Sistem", editable: true,
    does: "Uygulama ayarları, sürüm, gelişmiş ayarlar (diğer modüllerin ayarları dahil)" },
  { key: "games", label: "Ayarlar · Oyunlar", path: "/ayarlar?sekme=games", group: "Sistem", editable: true,
    does: "Oyun metinleri, görünürlük, ay sonu ödüllendirme" },
  { key: "wheel", label: "Ayarlar · Günün Çarkı", path: "/ayarlar?sekme=wheel", group: "Sistem", editable: true,
    does: "Çark dilimleri, olasılıklar ve çark ayarları" },
  { key: "audit", label: "Ayarlar · Denetim Kaydı", path: "/ayarlar?sekme=audit", group: "Sistem", editable: false,
    does: "Paneldeki işlemlerin kaydı — yalnız görüntülenir" },
  { key: "app_health", label: "Uygulama Sağlığı", path: "/uygulama-sagligi", group: "Sistem", editable: true,
    does: "Mobil uygulama hata, çökme ve performans izleme; sorun durumu, uyarı kuralları" },
  { key: "legal", label: "Yasal", path: "/yasal", group: "Sistem", editable: true,
    does: "Yasal metinleri, değişkenlerini ve sözleşme sürümünü düzenleme" },
];

export const MODULE_KEYS = PANEL_MODULES.map((m) => m.key);
export const moduleOf = (key) => PANEL_MODULES.find((m) => m.key === key);

/**
 * Oturumdaki kullanıcının panel yetkisi (my_panel_access RPC).
 *   { role: "admin", perms: {}, name, email }           → her şey
 *   { role: "staff", perms: { qr: "edit", … }, … }      → yalnız listelenenler
 *   null                                                → panele erişim yok
 */
export async function fetchPanelAccess({ throwOnError = false } = {}) {
  const { data, error } = await supabase.rpc("my_panel_access");
  // throwOnError: girişte sunucu/yetki hatası "panel yetkisi yok" diye gizlenmesin (ör. EXECUTE izni düşmüşse).
  if (error && throwOnError) throw Object.assign(new Error(error.message || "Yetki kontrol edilemedi"), { code: error.code });
  if (error || !data?.role) return null;
  const known = new Set(MODULE_KEYS);
  const perms = Object.fromEntries(Object.entries(data.perms || {}).filter(([k]) => known.has(k)));
  if (data.role === "staff" && !Object.keys(perms).length) return null;
  return { id: data.id || null, role: data.role, perms, name: data.name || "", email: data.email || "" };
}

/** access üzerinde yetki sorgusu. module dizi olabilir (herhangi biri yeter). edit=false → görüntüleme yeterli. */
export function can(access, module, edit = false) {
  if (!access) return false;
  if (access.role === "admin") return true;
  if (Array.isArray(module)) return module.some((m) => can(access, m, edit));
  const lvl = access.perms?.[module];
  return edit ? lvl === "edit" : lvl === "view" || lvl === "edit";
}

export const isAdmin = (access) => access?.role === "admin";

/** Personelin açabildiği ilk sayfa (QR'a yetkisi yoksa "/" yerine). */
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
  if (/^(loyalty|referral|gift|birthday|campaign)\./.test(key)) return "loyalty";
  if (key.startsWith("wheel.")) return "wheel";
  if (/^(games|fal|quests)\./.test(key)) return "games";
  if (key.startsWith("students.")) return "students";
  if (/^(discounts|roles)\./.test(key)) return "discounts";
  if (key.startsWith("app_health.")) return "app_health";
  if (/^(home|business|company)\./.test(key)) return "content";
  if (key.startsWith("legal.")) return "legal";
  return "settings";
}

/** Ayar güncellenebilir mi? exists=false ise (yeni anahtar) yalnız settings-edit yeter. */
export function canEditSetting(access, key, exists = true) {
  if (can(access, "settings", true)) return true;
  return exists && can(access, settingModule(key), true);
}
