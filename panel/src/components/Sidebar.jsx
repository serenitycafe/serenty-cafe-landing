import { NavLink, useLocation } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { NAV_BADGES_REFRESH } from "../lib/navBadges";
import { can, isAdmin, usePanelAccess } from "../lib/panelAccess";
import { getStoredTheme, resolveTheme, setTheme } from "../lib/theme";
import { tabVisible } from "./Hub.jsx";
import { HUBS, NAV_GROUPS } from "./nav.jsx";
import { ChevronLeft, LogOut, Menu, Moon, Sun, X } from "lucide-react";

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
    items: g.items.filter((n) => (n.hub ? HUBS[n.hub].tabs.some((t) => tabVisible(access, t)) : n.adminOnly ? isAdmin(access) : can(access, n.module))),
  })).filter((g) => g.items.length);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const on = (e) => setThemeState(e.detail);
    window.addEventListener("serenity-theme-change", on);
    return () => window.removeEventListener("serenity-theme-change", on);
  }, []);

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

  const nextTheme = resolveTheme(theme) === "dark" ? "light" : "dark";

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
          <img className="topbar-logo" src={`${import.meta.env.BASE_URL}logo-sm.png`} alt="Serenity Cafe" />
        </span>
        <span className="topbar-spacer" />
      </header>

      {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />}

      <aside className={"sidebar" + (open ? " open" : "")} aria-label="Ana menü">
        <div className="sidebar-brand">
          <img className="sidebar-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="Serenity Cafe" />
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
        <div className="sidebar-caption">Kasa · Yönetim Paneli</div>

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
              {isAdmin(access) ? "Yönetici" : "Personel"}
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
