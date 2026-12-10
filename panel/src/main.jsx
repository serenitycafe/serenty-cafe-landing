import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { initTheme } from "./lib/theme";
import "./styles.css";

// Tema, React render'ından ÖNCE uygulanır — aksi halde koyu tema seçili olsa
// bile bir kare boyunca açık tema görünüp göz alıyor ("flash of wrong theme").
initTheme();

// Panel /serenity-p/ altında yayınlanır (vite.panel.config.ts → base).
const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, "");

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter basename={BASENAME}>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
