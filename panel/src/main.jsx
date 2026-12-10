import React from "react";
import ReactDOM from "react-dom/client";
import { initTheme } from "./lib/theme";
import "./styles.css";

// Tema, React render'ından ÖNCE uygulanır (yanlış tema bir kare bile görünmesin).
initTheme();

const root = ReactDOM.createRoot(document.getElementById("root"));

// Müşteri ekranı (2. monitör) panelden tamamen ayrı yüklenir: Supabase istemcisi, oturum ve
// yetki kodu bu pencereye hiç girmez. QR yükü yalnız kasa penceresinden postMessage /
// Presentation API ile gelir.
// Panel /serenity-p/ altında yayınlanır (vite.panel.config.ts → base).
const BASE = import.meta.env.BASE_URL;
const PATH = window.location.pathname.replace(/\/+$/, "");

if (PATH === `${BASE}qr-ekran`) {
  import("./pages/CustomerScreen.jsx").then(({ default: CustomerScreen }) => {
    document.documentElement.setAttribute("data-theme", "light");
    root.render(
      <React.StrictMode>
        <CustomerScreen />
      </React.StrictMode>,
    );
  });
} else {
  Promise.all([import("react-router-dom"), import("./App.jsx")]).then(([{ BrowserRouter }, { default: App }]) => {
    root.render(
      <React.StrictMode>
        <BrowserRouter basename={BASE.replace(/\/$/, "")}>
          <App />
        </BrowserRouter>
      </React.StrictMode>,
    );
  });
}
