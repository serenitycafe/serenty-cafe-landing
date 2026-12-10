import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { setWriteAllowed, supabase, supabaseConfigured } from "./lib/supabase";
import { fetchPanelAccess, firstAllowedPath, PanelAccessContext } from "./lib/panelAccess";
import Sidebar from "./components/Sidebar.jsx";
import Hub, { Guard } from "./components/Hub.jsx";
import { HUBS } from "./components/nav.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import { ConfirmProvider } from "./components/ui.jsx";

// Route bazlı kod bölme: her sayfa ayrı chunk olur, yalnız açılınca indirilir.
// Sekmeli sayfalar (QR Ekranı, Anasayfa İçeriği, Analiz, Ayarlar) components/nav.jsx'te.
const Login = lazy(() => import("./pages/Login.jsx"));
const Customers = lazy(() => import("./pages/Customers.jsx"));
const Loyalty = lazy(() => import("./pages/LoyaltyPanel.jsx"));
const Wheel = lazy(() => import("./pages/WheelPanel.jsx"));
const Games = lazy(() => import("./pages/GamesPanel.jsx"));
const Notifications = lazy(() => import("./pages/NotificationsPanel.jsx"));
const Feedback = lazy(() => import("./pages/FeedbackPanel.jsx"));
const Legal = lazy(() => import("./pages/LegalPanel.jsx"));

function PageFallback() {
  return (
    <div className="loading" role="status" aria-label="Yükleniyor">
      <div className="spinner" />
    </div>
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

  const page = (module, el) => <Guard module={module}>{el}</Guard>;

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
                  <Route path="/" element={<Navigate to={firstAllowedPath(access)} replace />} />
                  {Object.entries(HUBS).flatMap(([id, h]) => [
                    ...h.tabs.map((t) => <Route key={t.path} path={t.path} element={<Hub {...h} active={t.key} />} />),
                    h.tabs.some((t) => t.path === h.base) ? null : <Route key={h.base} path={h.base} element={<Hub {...h} active={null} />} />,
                  ]).filter(Boolean)}
                  <Route path="/gorus" element={page("feedback", <Feedback />)} />
                  <Route path="/bildirimler" element={page("notifications", <Notifications />)} />
                  <Route path="/kahve-dostlari" element={page("customers", <Customers key="friends" mode="friends" />)} />
                  <Route path="/kullanicilar" element={page("customers", <Customers key="users" mode="users" />)} />
                  <Route path="/seviyeler" element={page("loyalty", <Loyalty />)} />
                  <Route path="/cark" element={page("wheel", <Wheel />)} />
                  <Route path="/oyunlar" element={page("games", <Games />)} />
                  <Route path="/yasal" element={page("legal", <Legal />)} />
                  {/* Eski adresler (yer imleri) */}
                  <Route path="/hareketler" element={<Navigate to="/kasa/hareketler" replace />} />
                  <Route path="/musteriler" element={<Navigate to="/kahve-dostlari" replace />} />
                  <Route path="/sadakat" element={<Navigate to="/seviyeler" replace />} />
                  <Route path="/menu" element={<Navigate to="/icerik/menu" replace />} />
                  <Route path="/kampanyalar" element={<Navigate to="/icerik" replace />} />
                  <Route path="/panel-kullanicilari" element={<Navigate to="/ayarlar/panel-kullanicilari" replace />} />
                  <Route path="/denetim" element={<Navigate to="/ayarlar/denetim" replace />} />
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
