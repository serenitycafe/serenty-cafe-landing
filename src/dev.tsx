// Yalnızca `npm run dev` için: sayfayı tarayıcıda çizer. Üretim çıktısı JavaScript içermez
// (tüm sayfalar scripts/prerender.mjs ile statik HTML olarak üretilir).
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { findRoute, NOT_FOUND } from "./routes";

document.title = (findRoute(location.pathname) ?? NOT_FOUND).title;
createRoot(document.getElementById("root")!).render(<App pathname={location.pathname} />);
