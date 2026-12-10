import { createContext, Suspense, useContext, useLayoutEffect } from "react";
import { Navigate, NavLink } from "react-router-dom";
import { setWriteAllowed } from "../lib/supabase";
import { can, firstAllowedPath, isAdmin, moduleOf, usePanelAccess } from "../lib/panelAccess";
import { Loading } from "./ui.jsx";

// =============================================================================
// Sekmeli sayfa (Koordinat panelindeki gibi): üstte sayfa başlığı, altında
// hap sekmeler; her sekme ayrı bir rota ve ayrı bir yetki modülüdür.
//
// tabs: [{ key, path, label, module?, adminOnly?, anyOf?, writeIf?, el }]
//   module    görme yetkisi bu modülde aranır (yoksa sekme herkese açık)
//   anyOf     modüllerden herhangi birinde görme yetkisi yeter
//   writeIf   (access) => bool — yazma iznini özel hesaplar (varsayılan: module edit)
// Yazma koruması (lib/supabase.js → setWriteAllowed) etkin sekmenin modülüne göre açılır.
// =============================================================================

export const EmbeddedCtx = createContext(false);
export const useEmbedded = () => useContext(EmbeddedCtx);

export function tabVisible(access, t) {
  if (t.adminOnly) return isAdmin(access);
  if (t.anyOf) return t.anyOf.some((m) => can(access, m));
  if (!t.module) return true;
  return can(access, t.module);
}

function tabWritable(access, t) {
  if (t.writeIf) return t.writeIf(access);
  if (t.adminOnly) return isAdmin(access);
  if (!t.module) return true;
  return can(access, t.module, true) || moduleOf(t.module)?.editable === false;
}

/** Tek modüllü sayfa koruması (sekmesiz sayfalar için). */
export function Guard({ module, adminOnly, children }) {
  const access = usePanelAccess();
  const t = { module, adminOnly };
  const allowed = tabVisible(access, t);
  const editable = tabWritable(access, t);
  useLayoutEffect(() => {
    setWriteAllowed(editable);
  }, [editable]);
  if (!allowed) return <Navigate to={firstAllowedPath(access)} replace />;
  return (
    <>
      <ReadOnlyBanner show={!editable} module={module} />
      {children}
    </>
  );
}

function ReadOnlyBanner({ show, module }) {
  if (!show) return null;
  return (
    <div className="readonly-banner" role="status">
      {moduleOf(module)?.viewNote || (
        <>
          Bu sayfada yalnız <b>görüntüleme</b> yetkin var — değişiklikler kaydedilmez.
        </>
      )}
    </div>
  );
}

export default function Hub({ title, sub, tabs, active, actions }) {
  const access = usePanelAccess();
  const visible = tabs.filter((t) => tabVisible(access, t));
  const current = visible.find((t) => t.key === active);
  const editable = current ? tabWritable(access, current) : true;

  useLayoutEffect(() => {
    setWriteAllowed(editable);
  }, [editable]);

  if (!current) {
    return <Navigate to={visible[0]?.path || firstAllowedPath(access)} replace />;
  }

  return (
    <div className="wrap wide hub">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {visible.length > 1 && (
        <nav className="rv-tabs st-tabs" aria-label={`${title} sekmeleri`}>
          {visible.map((t) => (
            <NavLink key={t.key} to={t.path} end className={({ isActive }) => "rv-tab" + (isActive ? " active" : "")}>
              {t.icon && <t.icon size={16} aria-hidden="true" />}
              {t.label}
            </NavLink>
          ))}
        </nav>
      )}
      <ReadOnlyBanner show={!editable} module={current.module} />
      <EmbeddedCtx.Provider value={true}>
        <div className="hub-body">
          <Suspense fallback={<Loading />}>{current.el}</Suspense>
        </div>
      </EmbeddedCtx.Provider>
    </div>
  );
}
