import { useEffect, useLayoutEffect, useState, useCallback, lazy, Suspense } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { supabase, setWriteAllowed, supabaseConfigured } from "./lib/supabase";
import {
  PANEL_MODULES, PanelAccessContext, can, fetchPanelAccess, firstAllowedPath,
} from "./lib/panelAccess";
import { loadLoyaltyItem, useLoyaltyItem } from "./lib/loyaltyItem";
import Sidebar from "./components/Sidebar.jsx";
import { ToastProvider } from "./components/Toast.jsx";

// Route bazlı kod bölme (code-splitting): her sayfa ayrı bir chunk olur ve
// yalnızca o sayfaya gidilince indirilir.
const Login = lazy(() => import("./pages/Login.jsx"));
const QRScreen = lazy(() => import("./pages/QRScreen.jsx"));
const ActivityPanel = lazy(() => import("./pages/ActivityPanel.jsx"));
const AdminPanel = lazy(() => import("./pages/AdminPanel.jsx"));
const UsersPanel = lazy(() => import("./pages/UsersPanel.jsx"));
const LevelsPanel = lazy(() => import("./pages/LevelsPanel.jsx"));
const ContentPanel = lazy(() => import("./pages/ContentPanel.jsx"));
const SettingsPanel = lazy(() => import("./pages/SettingsPanel.jsx"));
const LegalPanel = lazy(() => import("./pages/LegalPanel.jsx"));
const FeedbackPanel = lazy(() => import("./pages/FeedbackPanel.jsx"));
const NotificationsPanel = lazy(() => import("./pages/NotificationsPanel.jsx"));
const AnalyticsPanel = lazy(() => import("./pages/AnalyticsPanel.jsx"));
const CustomerScreen = lazy(() => import("./pages/CustomerScreen.jsx"));
const StudentVerificationPanel = lazy(() => import("./pages/StudentVerificationPanel.jsx"));
const LevelDiscountsPanel = lazy(() => import("./pages/LevelDiscountsPanel.jsx"));
const SmartModulesPanel = lazy(() => import("./pages/SmartModulesPanel.jsx"));
const AppHealthPanel = lazy(() => import("./pages/AppHealthPanel.jsx"));
const AppHealthIssue = lazy(() => import("./pages/AppHealthIssue.jsx"));

// Birden çok modülün sekmesini taşıyan sayfalar: herhangi birine yetki yeter;
// sekmeler kendi modülüne bakar (sayfanın içinde).
export const CONTENT_MODULES = ["campaigns", "content", "menu"];
export const ANALYTICS_MODULES = ["analytics", "dashboard"];
export const SETTINGS_MODULES = ["settings", "loyalty", "games", "wheel", "audit", "content", "qr"];

// Chunk indirilirken gösterilen kısa yükleniyor durumu.
function PageFallback() {
  return (
    <div className="loading">
      <div className="spinner" />
    </div>
  );
}

function MissingConfig() {
  return (
    <div className="login-wrap">
      <div className="login">
        <h1>Kurulum eksik</h1>
        <p className="sub">
          <code>VITE_SUPABASE_URL</code> ve <code>VITE_SUPABASE_ANON_KEY</code> ortam değişkenleri tanımlı değil.
          Yerelde <code>.env.example</code> dosyasını <code>.env.local</code> olarak kopyalayıp doldurun; Cloudflare'de
          Workers &amp; Pages → proje → Settings → Build → Variables and secrets bölümüne ekleyip yeniden dağıtın.
        </p>
      </div>
    </div>
  );
}

// Rota koruması: modülü görme yetkisi yoksa açabildiği ilk sayfaya gönderir;
// yalnız görüntüleme yetkisi varsa üstte uyarı gösterir ve tablolara yazmayı
// istemcide de kapatır (bkz. lib/supabase.js → setWriteAllowed). Asıl yetki
// kontrolü sunucuda (RLS + has_panel_perm).
// module dizi olabilir: herhangi birine yetki sayfayı açar.
function Guard({ access, module, children }) {
  const mods = Array.isArray(module) ? module : [module];
  const allowed = can(access, mods);
  // Düzenlenecek bir şeyi olmayan sayfa "salt görüntüleme" uyarısı göstermez.
  const editableModule = mods.some((k) => PANEL_MODULES.find((m) => m.key === k)?.editable !== false);
  const editable = can(access, mods, true) || !editableModule;
  useLayoutEffect(() => {
    setWriteAllowed(editable);
  }, [editable]);
  if (!allowed) return <Navigate to={firstAllowedPath(access)} replace />;
  return (
    <>
      {editableModule && !can(access, mods, true) && (
        <div className="readonly-banner" role="status">
          Bu sayfada yalnız <b>görüntüleme</b> yetkin var — değişiklikler kaydedilmez.
        </div>
      )}
      {children}
    </>
  );
}

export default function App() {
  const [auth, setAuth] = useState("loading");
  // { role: "admin" | "staff", perms } — bkz. lib/panelAccess.js
  const [access, setAccess] = useState(null);
  const location = useLocation();
  // Sadakat ödül ürünü (loyalty.item): tüm ağaç bunu okur; değişince sabit
  // listelerdeki (getter'lı) etiketler de yeniden çizilsin diye en üstte dinlenir.
  useLoyaltyItem();

  // Müşteri ekranı (2. monitör) — oturum/sidebar gerektirmez. Yalnızca ana
  // pencereden postMessage ile gelen token'ı QR olarak gösterir.
  const isCustomerScreen = location.pathname === "/qr-ekran";

  // Oturum + panel yetkisi kontrolü. Bitene kadar "loading" → flicker YOK.
  const check = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const next = data?.session ? await fetchPanelAccess() : null;
    if (next) loadLoyaltyItem();
    // Aynı yetki tekrar gelince tüm ağaç boşuna yeniden çizilmesin.
    setAccess((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    if (!next) setWriteAllowed(true);
    setAuth(next ? "in" : "out");
  }, []);

  useEffect(() => {
    if (isCustomerScreen || !supabaseConfigured) return undefined;
    check();
    // Oturum değişince (login/logout, saatlik token yenileme) ve sekmeye
    // dönünce yetkiyi tazele — yönetici yetkiyi değiştirdiyse panel uyar.
    const { data: sub } = supabase.auth.onAuthStateChange(() => check());
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      sub?.subscription?.unsubscribe?.();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check, isCustomerScreen]);

  if (isCustomerScreen) {
    return (
      <Suspense fallback={<PageFallback />}>
        <CustomerScreen />
      </Suspense>
    );
  }

  if (!supabaseConfigured) return <MissingConfig />;

  if (auth === "loading") {
    return (
      <div className="loading">
        <div className="spinner" />
      </div>
    );
  }

  if (auth === "out") {
    return (
      <ToastProvider>
        <Suspense fallback={<PageFallback />}>
          <Login onSuccess={check} />
        </Suspense>
      </ToastProvider>
    );
  }

  // Giriş yapılmış — sidebar + içerik
  const guard = (module, el) => (
    <Guard access={access} module={module}>
      {el}
    </Guard>
  );
  return (
    <PanelAccessContext.Provider value={access}>
      <ToastProvider>
        <div className="app-shell">
          <Sidebar onLogout={() => setAuth("out")} />
          <main className="app-main">
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={guard("qr", <QRScreen />)} />
                <Route path="/kasa-hareketleri" element={guard("activity", <ActivityPanel />)} />
                <Route path="/mudavim" element={guard("customers", <AdminPanel />)} />
                <Route path="/kullanicilar" element={guard("customers", <UsersPanel />)} />
                <Route path="/ogrenci-dogrulama" element={guard("students", <StudentVerificationPanel />)} />
                <Route path="/seviyeler" element={guard("loyalty", <LevelsPanel />)} />
                <Route path="/seviye-indirimleri" element={guard("discounts", <LevelDiscountsPanel />)} />
                <Route path="/analiz" element={guard(ANALYTICS_MODULES, <AnalyticsPanel />)} />
                <Route path="/icerik" element={guard(CONTENT_MODULES, <ContentPanel />)} />
                <Route path="/ayarlar" element={guard(SETTINGS_MODULES, <SettingsPanel />)} />
                {/* Akıllı Modüller — Ayarlar yetkisiyle (Koordinat ile aynı) */}
                <Route path="/akilli-moduller" element={guard("settings", <SmartModulesPanel />)} />
                <Route path="/uygulama-sagligi" element={guard("app_health", <AppHealthPanel />)} />
                <Route path="/uygulama-sagligi/sorun/:id" element={guard("app_health", <AppHealthIssue />)} />
                <Route path="/geri-bildirimler" element={guard("feedback", <FeedbackPanel />)} />
                <Route path="/bildirim-gonder" element={guard("notifications", <NotificationsPanel />)} />
                <Route path="/yasal" element={guard("legal", <LegalPanel />)} />
                {/* Eski Serenity adresleri (yer imleri) */}
                <Route path="/kasa" element={<Navigate to="/" replace />} />
                <Route path="/kasa/hareketler" element={<Navigate to="/kasa-hareketleri" replace />} />
                <Route path="/hareketler" element={<Navigate to="/kasa-hareketleri" replace />} />
                <Route path="/kahve-dostlari" element={<Navigate to="/mudavim" replace />} />
                <Route path="/musteriler" element={<Navigate to="/mudavim" replace />} />
                <Route path="/sadakat" element={<Navigate to="/seviyeler" replace />} />
                <Route path="/gorus" element={<Navigate to="/geri-bildirimler" replace />} />
                <Route path="/bildirimler" element={<Navigate to="/bildirim-gonder" replace />} />
                <Route path="/cark" element={<Navigate to="/ayarlar?sekme=wheel" replace />} />
                <Route path="/oyunlar" element={<Navigate to="/ayarlar?sekme=games" replace />} />
                <Route path="/menu" element={<Navigate to="/icerik?tab=menu" replace />} />
                <Route path="/kampanyalar" element={<Navigate to="/icerik" replace />} />
                <Route path="/panel-kullanicilari" element={<Navigate to="/ayarlar?sekme=panel_users" replace />} />
                <Route path="/denetim" element={<Navigate to="/ayarlar?sekme=audit" replace />} />
                <Route path="*" element={<Navigate to={firstAllowedPath(access)} replace />} />
              </Routes>
            </Suspense>
          </main>
        </div>
      </ToastProvider>
    </PanelAccessContext.Provider>
  );
}
