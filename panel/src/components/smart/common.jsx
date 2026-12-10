// =============================================================================
// Akıllı Modüller — ortak parçalar (kaydet çubuğu, modal, alanlar)
// =============================================================================
import { useEffect } from "react";

export const DAYS = [
  { v: 1, s: "Pzt" }, { v: 2, s: "Sal" }, { v: 3, s: "Çar" }, { v: 4, s: "Per" },
  { v: 5, s: "Cum" }, { v: 6, s: "Cmt" }, { v: 7, s: "Paz" },
];

export function SaveBar({ setting, onSave, label = "Kaydet", extra }) {
  return (
    <div className="sm-savebar">
      {setting.dirty ? <span className="sm-dirty">● Kaydedilmemiş değişiklik var</span> : null}
      {extra}
      {setting.dirty ? (
        <button type="button" className="btn-secondary" onClick={setting.reset} disabled={setting.saving}>
          Vazgeç
        </button>
      ) : null}
      <button type="button" className="btn-primary" onClick={onSave} disabled={setting.saving || !setting.dirty}>
        {setting.saving ? "Kaydediliyor…" : label}
      </button>
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide = true }) {
  useEffect(() => {
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: wide ? "min(96vw, 760px)" : undefined, maxHeight: "92vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="sm-modal-body" style={{ marginTop: 14 }}>
          {children}
        </div>
        {footer ? <div className="modal-actions">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Toggle({ label, desc, checked, onChange, disabled }) {
  return (
    <label className="toggle-row">
      <div className="toggle-info">
        <span className="toggle-label">{label}</span>
        {desc ? <span className="toggle-desc">{desc}</span> : null}
      </div>
      <span className="switch">
        <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </span>
    </label>
  );
}

export function NumberField({ label, hint, value, min, max, step = 1, onChange, suffix }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="number"
          value={value ?? ""}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") return onChange(null);
            const n = Number(raw);
            if (Number.isFinite(n)) onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n)));
          }}
        />
        {suffix ? <span className="field-hint" style={{ margin: 0, whiteSpace: "nowrap" }}>{suffix}</span> : null}
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export const fmtNum = (n) => (n == null ? "–" : Number(n).toLocaleString("tr-TR"));
export const fmtWhen = (d) =>
  d ? new Date(d).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–";
