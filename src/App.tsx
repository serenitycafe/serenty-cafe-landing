import AppPage from "./pages/AppPage";
import ContactPage from "./pages/ContactPage";
import HomePage from "./pages/HomePage";
import LegalPage from "./pages/LegalPage";
import MenuPage from "./pages/MenuPage";
import NotFoundPage from "./pages/NotFoundPage";
import { findRoute } from "./routes";

/** Yol → sayfa. Hem önceden üretimde (entry-server) hem geliştirmede (dev.tsx) kullanılır. */
export function App({ pathname }: { pathname: string }) {
  const route = findRoute(pathname);
  if (!route) return <NotFoundPage />;
  switch (route.key) {
    case "home":
      return <HomePage />;
    case "menu":
      return <MenuPage />;
    case "contact":
      return <ContactPage />;
    case "app":
      return <AppPage />;
    case "legal":
      return <LegalPage slug={route.legalSlug!} />;
  }
}
