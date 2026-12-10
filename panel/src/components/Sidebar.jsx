import { NavLink, useLocation } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { NAV_BADGES_REFRESH } from "../lib/navBadges";
import { can, isAdmin, usePanelAccess } from "../lib/panelAccess";
import { getStoredTheme, setTheme } from "../lib/theme";
import Wordmark from "./Wordmark.jsx";
import {
  BellRing, BookOpenCheck, ChartColumn, ChevronLeft, Coffee, FerrisWheel, Gamepad2, History, LayoutDashboard,
  LogOut, Megaphone, Menu, MessageSquare, Moon, Newspaper, QrCode, Scale, ScrollText, Settings, ShieldCheck, Sprout,
  Sun, Users, X,
} from "lucide-react";

// Masaüstünde sidebar daraltılabilir (yalnız ikonlar); tercih tarayıcıda hatırlanır.
const COLLAPSE_KEY = "serenity.sidebarCollapsed";
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}
if (readCollapsed()) document.documentElement.dataset.sidebar = "collapsed";

// module: lib/panelAccess.js → PANEL_MODULES anahtarı; adminOnly: yalnız yönetici.
// badge: bekleyen iş sayacı anahtarı.
const NAV_GROUPS = [
  {
    title: "Operasyon",
    items: [
      { to: "/", module: "dashboard", label: "Gösterge Paneli", icon: LayoutDashboard, end: true },
      { to: "/kasa", module: "qr", label: "Kasa QR", icon: QrCode },
      { to: "/hareketler", module: "activity", label: "Kasa Hareketleri", icon: History },
    ],
  },
  {
    title: "Müşteriler",
    items: [
      { to: "/musteriler", module: "customers", label: "Müşteriler", icon: Users },
      { to: "/sadakat", module: "loyalty", label: "Sadakat", icon: Sprout },
      { to: "/analiz", module: "analytics", label: "Analiz", icon: ChartColumn },
    ],
  },
  {
    title: "İçerik",
    items: [
      { to: "/menu", module: "menu", label: "Menü", icon: Coffee },
      { to: "/kampanyalar", module: "campaigns", label: "Kampanyalar", icon: Megaphone },
      { to: "/icerik", module: "content", label: "İçerik", icon: Newspaper },
      { to: "/cark", module: "wheel", label: "Günün Çarkı", icon: FerrisWheel },
      { to: "/oyunlar", module: "games", label: "Oyunlar", icon: Gamepad2 },
    ],
  },
  {
    title: "İletişim",
    items: [
      { to: "/bildirimler", module: "notifications", label: "Bildirimler", icon: BellRing },
      { to: "/gorus", module: "feedback", label: "Görüş & Öneri", icon: MessageSquare, badge: "feedback" },
      { to: "/yasal", module: "legal", label: "Yasal Metinler", icon: Scale },
    ],
  },
  {
    title: "Sistem",
    items: [
      { to: "/ayarlar", module: "settings", label: "Ayarlar", icon: Settings },
      { to: "/panel-kullanicilari", adminOnly: true, label: "Panel Kullanıcıları", icon: ShieldCheck },
      { to: "/denetim", module: "audit", label: "Denetim Kaydı", icon: ScrollText },
    ],
  },
];

const BADGE_SOURCES = {
  feedback: { module: "feedback", query: () =>
    supabase.from("feedback_threads").select("id", { count: "exact", head: true }).eq("unread_staff", true) },
};

function useNavBadges(access) {
  const [counts, setCounts] = useState({});
  const location = useLocation();
  const allowedKey = Object.keys(BADGE_SOURCES).filter((k) => can(access, BADGE_SOURCES[k].module)).join(",");

  const refresh = useCallback(async () => {
    const keys = allowedKey ? allowedKey.split(",") : [];
    const results = await Promise.all(keys.map((k) => BADGE_SOURCES[k].query()));
    const next = {};
    keys.forEach((k, i) => {
      next[k] = results[i].error ? 0 : results[i].count || 0;
    });
    setCounts(next);
  }, [allowedKey]);

  useEffect(() => {
    refresh();
  }, [refresh, location.pathname]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NAV_BADGES_REFRESH, refresh);
    const timer = setInterval(refresh, 60_000);
    // Görüş & öneri realtime yayınında → anında güncellenir (RLS: yalnız feedback yetkisi olan görür).
    const ch = supabase
      .channel("sidebar-nav-badges")
      .on("postgres_changes", { event: "*", schema: "public", table: "feedback_threads" }, refresh)
      .subscribe();
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NAV_BADGES_REFRESH, refresh);
      clearInterval(timer);
      supabase.removeChannel(ch);
    };
  }, [refresh]);

  return counts;
}

export default function Sidebar({ onLogout }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [theme, setThemeState] = useState(getStoredTheme);
  const location = useLocation();
  const access = usePanelAccess();
  const badges = useNavBadges(access);
  const badgeTotal = Object.values(badges).reduce((a, b) => a + b, 0);
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((n) => (n.adminOnly ? isAdmin(access) : can(access, n.module))),
  })).filter((g) => g.items.length);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    const root = document.documentElement;
    if (collapsed) root.dataset.sidebar = "collapsed";
    else delete root.dataset.sidebar;
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
    } catch {
      /* yalnız bu oturumda kalır */
    }
  }, [collapsed]);

  async function logout() {
    // "local": yalnız bu tarayıcının oturumu kapanır (diğer kasa/sekme etkilenmez).
    await supabase.auth.signOut({ scope: "local" });
    onLogout?.();
  }

  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <>
      <header className="topbar">
        <button
          className="hamburger"
          aria-label={open ? "Menüyü kapat" : "Menüyü aç"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
          {!open && badgeTotal > 0 && <span className="hamburger-dot" aria-hidden="true" />}
        </button>
        <span className="topbar-brand">
          <img className="topbar-logo" src={`${import.meta.env.BASE_URL}logo-sm.png`} alt="" />
          <Wordmark small />
        </span>
        <span className="topbar-spacer" />
      </header>

      {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />}

      <aside className={"sidebar" + (open ? " open" : "")} aria-label="Ana menü">
        <div className="sidebar-brand">
          <img className="sidebar-logo" src={`${import.meta.env.BASE_URL}logo-sm.png`} alt="" />
          <div className="sidebar-brand-txt">
            <Wordmark />
            <span>Yönetim Paneli</span>
          </div>
        </div>
        <button
          type="button"
          className="sidebar-toggle"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
          title={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
          aria-pressed={collapsed}
        >
          <ChevronLeft size={16} strokeWidth={2.5} />
        </button>

        <nav className="sidebar-nav">
          {groups.map((g) => (
            <div className="nav-group" key={g.title}>
              <div className="nav-group-title">{g.title}</div>
              {g.items.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  className={({ isActive }) => "nav-item" + (isActive ? " active" : "")}
                  title={collapsed ? n.label : undefined}
                >
                  <n.icon className="nav-icon" size={18} strokeWidth={2} aria-hidden="true" />
                  <span className="nav-label">{n.label}</span>
                  {n.badge && badges[n.badge] > 0 && (
                    <span className="nav-badge" aria-label={`${badges[n.badge]} bekleyen`}>
                      {badges[n.badge] > 99 ? "99+" : badges[n.badge]}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-user" title={access?.email || ""}>
            <span className="sidebar-user-name">{access?.name || access?.email || "Panel kullanıcısı"}</span>
            <small>
              <BookOpenCheck size={11} aria-hidden="true" /> {isAdmin(access) ? "Yönetici" : "Personel"}
            </small>
          </div>
          <div className="sidebar-foot-row">
            <button
              type="button"
              className="logout-btn"
              onClick={() => setThemeState(setTheme(nextTheme))}
              title={nextTheme === "dark" ? "Koyu tema" : "Açık tema"}
              aria-label={nextTheme === "dark" ? "Koyu temaya geç" : "Açık temaya geç"}
            >
              {nextTheme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
              <span>{nextTheme === "dark" ? "Koyu tema" : "Açık tema"}</span>
            </button>
            <button type="button" className="logout-btn" onClick={logout} title="Çıkış yap">
              <LogOut size={16} />
              <span>Çıkış</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
