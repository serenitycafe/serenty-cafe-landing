import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { setWriteAllowed, supabase, supabaseConfigured } from "./lib/supabase";
import { can, fetchPanelAccess, firstAllowedPath, isAdmin, moduleOf, PanelAccessContext } from "./lib/panelAccess";
import Sidebar from "./components/Sidebar.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import { ConfirmProvider } from "./components/ui.jsx";

// Route bazlı kod bölme: her sayfa ayrı chunk olur, yalnız açılınca indirilir.
const Login = lazy(() => import("./pages/Login.jsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const QRScreen = lazy(() => import("./pages/QRScreen.jsx"));
const Activity = lazy(() => import("./pages/ActivityPanel.jsx"));
const Customers = lazy(() => import("./pages/Customers.jsx"));
const Loyalty = lazy(() => import("./pages/LoyaltyPanel.jsx"));
const Analytics = lazy(() => import("./pages/AnalyticsPanel.jsx"));
const MenuPanel = lazy(() => import("./pages/MenuPanel.jsx"));
const Campaigns = lazy(() => import("./pages/CampaignsPanel.jsx"));
const Content = lazy(() => import("./pages/ContentPanel.jsx"));
const Wheel = lazy(() => import("./pages/WheelPanel.jsx"));
const Games = lazy(() => import("./pages/GamesPanel.jsx"));
const Notifications = lazy(() => import("./pages/NotificationsPanel.jsx"));
const Feedback = lazy(() => import("./pages/FeedbackPanel.jsx"));
const Legal = lazy(() => import("./pages/LegalPanel.jsx"));
const Settings = lazy(() => import("./pages/SettingsPanel.jsx"));
const PanelUsers = lazy(() => import("./pages/PanelUsersPanel.jsx"));
const Audit = lazy(() => import("./pages/AuditPanel.jsx"));

function PageFallback() {
  return (
    <div className="loading" role="status" aria-label="Yükleniyor">
      <div className="spinner" />
    </div>
  );
}

// Rota koruması: modülü görme yetkisi yoksa açabildiği ilk sayfaya gönderir; yalnız
// görüntüleme yetkisi varsa üstte uyarı gösterir ve tablolara yazmayı istemcide de
// kapatır (lib/supabase.js → setWriteAllowed). Asıl kontrol sunucuda (RLS + RPC).
function Guard({ access, module, adminOnly, children }) {
  const allowed = adminOnly ? isAdmin(access) : can(access, module);
  const meta = moduleOf(module);
  const editableModule = adminOnly ? true : meta?.editable !== false;
  const editable = adminOnly ? isAdmin(access) : can(access, module, true) || !editableModule;
  useLayoutEffect(() => {
    setWriteAllowed(editable);
  }, [editable]);
  if (!allowed) return <Navigate to={firstAllowedPath(access)} replace />;
  return (
    <>
      {editableModule && !editable && (
        <div className="readonly-banner" role="status">
          {meta?.viewNote || (
            <>
              Bu sayfada yalnız <b>görüntüleme</b> yetkin var — değişiklikler kaydedilmez.
            </>
          )}
        </div>
      )}
      {children}
    </>
  );
}

function MissingConfig() {
  return (
    <div className="login-wrap">
      <div className="login">
        <img className="login-logo" src={`${import.meta.env.BASE_URL}logo-sm.png`} alt="Serenity Cafe" />
        <h1>Kurulum eksik</h1>
        <p className="sub">
          <code>VITE_SUPABASE_URL</code> ve <code>VITE_SUPABASE_ANON_KEY</code> ortam değişkenleri tanımlı değil.
          <br />
          Yerelde <code>.env.example</code> dosyasını <code>.env</code> olarak kopyalayıp doldurun; Cloudflare'de
          Workers &amp; Pages → proje → Settings → Build → Variables and secrets bölümüne ekleyip yeniden dağıtın.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState("loading");
  const [access, setAccess] = useState(null);

  // Oturum + panel yetkisi kontrolü. Bitene kadar "loading" → titreme yok.
  const check = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const next = data?.session ? await fetchPanelAccess() : null;
    setAccess((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    if (!next) setWriteAllowed(true);
    setAuth(next ? "in" : "out");
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) return undefined;
    check();
    // Oturum değişince ve sekmeye dönünce yetkiyi tazele (yönetici yetkiyi değiştirmiş olabilir).
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") check();
    });
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      sub?.subscription?.unsubscribe?.();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  if (!supabaseConfigured) return <MissingConfig />;

  if (auth === "loading") return <PageFallback />;

  if (auth === "out") {
    return (
      <ToastProvider>
        <Suspense fallback={<PageFallback />}>
          <Login onSuccess={check} />
        </Suspense>
      </ToastProvider>
    );
  }

  const guard = (module, el, adminOnly = false) => (
    <Guard access={access} module={module} adminOnly={adminOnly}>
      {el}
    </Guard>
  );

  return (
    <PanelAccessContext.Provider value={access}>
      <ToastProvider>
        <ConfirmProvider>
          <div className="app-shell">
            <a className="skip-link" href="#main">
              İçeriğe geç
            </a>
            <Sidebar onLogout={() => setAuth("out")} />
            <main className="app-main" id="main">
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  <Route path="/" element={guard("dashboard", <Dashboard />)} />
                  <Route path="/kasa" element={guard("qr", <QRScreen />)} />
                  <Route path="/hareketler" element={guard("activity", <Activity />)} />
                  <Route path="/musteriler" element={guard("customers", <Customers />)} />
                  <Route path="/sadakat" element={guard("loyalty", <Loyalty />)} />
                  <Route path="/analiz" element={guard("analytics", <Analytics />)} />
                  <Route path="/menu" element={guard("menu", <MenuPanel />)} />
                  <Route path="/kampanyalar" element={guard("campaigns", <Campaigns />)} />
                  <Route path="/icerik" element={guard("content", <Content />)} />
                  <Route path="/cark" element={guard("wheel", <Wheel />)} />
                  <Route path="/oyunlar" element={guard("games", <Games />)} />
                  <Route path="/bildirimler" element={guard("notifications", <Notifications />)} />
                  <Route path="/gorus" element={guard("feedback", <Feedback />)} />
                  <Route path="/yasal" element={guard("legal", <Legal />)} />
                  <Route path="/ayarlar" element={guard("settings", <Settings />)} />
                  <Route path="/panel-kullanicilari" element={guard(null, <PanelUsers />, true)} />
                  <Route path="/denetim" element={guard("audit", <Audit />)} />
                  <Route path="*" element={<Navigate to={firstAllowedPath(access)} replace />} />
                </Routes>
              </Suspense>
            </main>
          </div>
        </ConfirmProvider>
      </ToastProvider>
    </PanelAccessContext.Provider>
  );
}
