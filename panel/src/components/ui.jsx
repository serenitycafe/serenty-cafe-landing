import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ImagePlus, Loader2, Trash2, X } from "lucide-react";
import { APP_IMAGES, IMAGE_GROUPS } from "../lib/images";
import { uploadImage } from "../lib/upload";
import { errText } from "../lib/api";
import { useToast } from "./Toast.jsx";
import { useEmbedded } from "./Hub.jsx";

// =============================================================================
// Ortak arayüz parçaları
// =============================================================================

// Koordinat düzeni: başlıkta ikon yok, kalın sans-serif başlık + soluk alt satır.
// Sekmeli bir sayfanın (Hub) içinde başlık zaten üstte olduğundan yalnız açıklama
// ve eylemler gösterilir.
export function PageHead({ title, sub, actions }) {
  const embedded = useEmbedded();
  if (embedded) {
    if (!sub && !actions) return null;
    return (
      <div className="sec-head">
        {sub ? <p className="page-sub">{sub}</p> : <span />}
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    );
  }
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Pill({ cls = "neutral", children, title }) {
  return (
    <span className={"pill pill-" + cls} title={title}>
      {children}
    </span>
  );
}

export function Loading({ text = "Yükleniyor…" }) {
  return (
    <div className="state-box" role="status">
      <Loader2 size={20} className="spin" aria-hidden="true" /> {text}
    </div>
  );
}

export function Empty({ children = "Kayıt yok.", icon = "☕" }) {
  return (
    <div className="state-box empty-state">
      <span className="state-ic" aria-hidden="true">{icon}</span>
      <span>{children}</span>
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="error-box" role="alert">
      <AlertTriangle size={18} aria-hidden="true" />
      <span>{error}</span>
      {onRetry && (
        <button type="button" className="mini-btn" onClick={() => onRetry()}>
          Tekrar dene
        </button>
      )}
    </div>
  );
}

export function Section({ title, sub, actions, children, className = "" }) {
  return (
    <section className={"card " + className}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <p className="card-sub">{sub}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, icon, tone, sub, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={"stat-card" + (tone ? " tone-" + tone : "") + (onClick ? " clickable" : "")} onClick={onClick} type={onClick ? "button" : undefined}>
      {icon && <span className="stat-card-ic" aria-hidden="true">{icon}</span>}
      <span className="stat-card-val">{value}</span>
      <span className="stat-card-lbl">{label}</span>
      {sub && <span className="stat-card-sub">{sub}</span>}
    </Tag>
  );
}

/** Form alanı: etiket + içerik + ipucu. */
export function Field({ label, hint, children, className = "", id, required }) {
  return (
    <div className={"field " + className}>
      {label && (
        <label htmlFor={id}>
          {label}
          {required && <span className="req" aria-hidden="true"> *</span>}
        </label>
      )}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/** Aç/kapa anahtarı (erişilebilir checkbox). */
export function Switch({ checked, onChange, label, desc, disabled }) {
  const id = useId();
  return (
    <label className={"switch-row" + (disabled ? " disabled" : "")} htmlFor={id}>
      <span className="switch-txt">
        <span className="switch-label">{label}</span>
        {desc && <span className="switch-desc">{desc}</span>}
      </span>
      <span className="switch">
        <input id={id} type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" aria-hidden="true" />
      </span>
    </label>
  );
}

/** Etiket listesi girişi (text[] sütunları). Enter / virgül ile ekler. */
export function TagInput({ value = [], onChange, placeholder = "Yaz ve Enter'a bas", id, disabled, suggestions }) {
  const [draft, setDraft] = useState("");
  const listId = useId();
  const add = (raw) => {
    const t = raw.trim();
    if (!t || value.includes(t)) return setDraft("");
    onChange([...value, t]);
    setDraft("");
  };
  return (
    <div className={"tag-input" + (disabled ? " disabled" : "")}>
      {value.map((t, i) => (
        <span key={t + i} className="tag">
          {t}
          {!disabled && (
            <button type="button" aria-label={`${t} etiketini kaldır`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <input
          id={id}
          value={draft}
          list={suggestions ? listId : undefined}
          placeholder={value.length ? "" : placeholder}
          onChange={(e) => {
            const v = e.target.value;
            if (v.endsWith(",")) add(v.slice(0, -1));
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft && add(draft)}
        />
      )}
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
}

/** Çoklu seçim (çipler). options: [{ value, label }] */
export function MultiChips({ options, value = [], onChange, disabled, ordered }) {
  const toggle = (v) => {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else onChange([...value, v]);
  };
  return (
    <div className="chips" role="group">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            className={"chip" + (on ? " on" : "")}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => toggle(o.value)}
          >
            {ordered && on && <b className="chip-order">{value.indexOf(o.value) + 1}</b>}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Yukarı / aşağı sıralama düğmeleri. */
export function SortButtons({ onUp, onDown, disabledUp, disabledDown, disabled }) {
  return (
    <span className="sort-btns">
      <button type="button" className="icon-btn" aria-label="Yukarı taşı" title="Yukarı" disabled={disabled || disabledUp} onClick={onUp}>
        <ArrowUp size={14} />
      </button>
      <button type="button" className="icon-btn" aria-label="Aşağı taşı" title="Aşağı" disabled={disabled || disabledDown} onClick={onDown}>
        <ArrowDown size={14} />
      </button>
    </span>
  );
}

/** Modal pencere (Esc ile kapanır, odağı içeride tutar). */
export function Modal({ title, sub, onClose, children, footer, size = "md", busy, labelledBy }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose?.();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = ref.current?.querySelector("input, textarea, select, button:not(.modal-x)");
    first?.focus?.();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose?.()}>
      <div
        className={"modal modal-" + size}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy || titleId}
        ref={ref}
      >
        <div className="modal-head">
          <div>
            <h3 id={titleId}>{title}</h3>
            {sub && <p className="modal-sub">{sub}</p>}
          </div>
          {onClose && (
            <button type="button" className="modal-x" onClick={onClose} aria-label="Kapat" disabled={busy}>
              <X size={18} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Sağdan açılan çekmece (müşteri detayı vb.). */
export function Drawer({ title, sub, onClose, children, footer }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="drawer-head">
          <div>
            <h3 id={titleId}>{title}</h3>
            {sub && <p className="modal-sub">{sub}</p>}
          </div>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Kapat">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onay penceresi — const confirm = useConfirm(); if (await confirm({...})) …
// ---------------------------------------------------------------------------
const ConfirmCtx = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const [text, setText] = useState("");
  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setText("");
        setState({ ...opts, resolve });
      }),
    [],
  );
  const close = (result) => {
    state?.resolve(result);
    setState(null);
  };
  const needsText = state?.requireText;
  const inputOk = !needsText || text.trim().toLocaleLowerCase("tr-TR") === String(needsText).toLocaleLowerCase("tr-TR");
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && (
        <Modal
          title={state.title || "Emin misin?"}
          onClose={() => close(false)}
          size="sm"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => close(false)}>
                Vazgeç
              </button>
              <button
                type="button"
                className={state.danger ? "btn-danger" : "btn-primary"}
                disabled={!inputOk || (state.input && state.inputRequired && !text.trim())}
                onClick={() => close(state.input ? { value: text } : true)}
              >
                {state.confirmLabel || "Onayla"}
              </button>
            </>
          }
        >
          {state.danger && (
            <div className="confirm-ic danger" aria-hidden="true">
              <Trash2 size={20} />
            </div>
          )}
          <div className="confirm-body">{state.body}</div>
          {(needsText || state.input) && (
            <Field label={needsText ? `Onaylamak için “${needsText}” yaz` : state.inputLabel}>
              {state.input === "textarea" ? (
                <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={state.placeholder} />
              ) : (
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder={state.placeholder} />
              )}
            </Field>
          )}
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmCtx);
  if (!ctx) throw new Error("useConfirm, ConfirmProvider içinde kullanılmalı");
  return ctx;
}

// ---------------------------------------------------------------------------
// Görsel alanı: yükleme (Cloudflare R2) + uygulama içi görsel anahtarı (image_key)
// ---------------------------------------------------------------------------
export function ImageField({ url, imageKey, onUrl, onKey, module, recordId, disabled, label = "Görsel", allowKey = true }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const inputId = useId();
  const preview = url || (imageKey && APP_IMAGES[imageKey]) || null;

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const u = await uploadImage(file, module, recordId);
      onUrl(u);
      toast.success("Görsel yüklendi — kaydetmeyi unutma.");
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="image-field">
      <span className="image-field-label">{label}</span>
      <div className="image-field-row">
        <div className="image-thumb">
          {preview ? <img src={preview} alt="" /> : <span className="image-none">Görsel yok</span>}
          {busy && (
            <span className="image-busy">
              <Loader2 size={18} className="spin" />
            </span>
          )}
        </div>
        <div className="image-field-ctrls">
          <label htmlFor={inputId} className={"btn-secondary upload-btn" + (disabled || busy ? " disabled" : "")}>
            <ImagePlus size={15} aria-hidden="true" /> {url ? "Değiştir" : "Yükle"}
            <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} disabled={disabled || busy} />
          </label>
          {url && !disabled && (
            <button type="button" className="mini-btn danger" onClick={() => onUrl(null)}>
              Yüklenen görseli kaldır
            </button>
          )}
          {allowKey && onKey && (
            <button type="button" className="mini-btn" onClick={() => setPicking((v) => !v)} disabled={disabled} aria-expanded={picking}>
              {imageKey ? `Uygulama görseli: ${imageKey}` : "Uygulama görseli seç"}
            </button>
          )}
          <span className="field-hint">
            {url ? "Yüklenen görsel kullanılıyor." : imageKey ? "Uygulamaya gömülü görsel kullanılıyor." : "≤1280px’e küçültülür, sıkıştırılıp WebP olarak saklanır."}
          </span>
        </div>
      </div>
      {picking && allowKey && onKey && (
        <div className="key-picker" role="group" aria-label="Uygulamaya gömülü görseller">
          <button type="button" className={"key-opt none" + (!imageKey ? " on" : "")} onClick={() => { onKey(null); setPicking(false); }}>
            Yok
          </button>
          {IMAGE_GROUPS.map((g) => (
            <div key={g.label} className="key-group">
              <span className="key-group-title">{g.label}</span>
              <div className="key-grid">
                {g.keys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={"key-opt" + (imageKey === k ? " on" : "")}
                    aria-pressed={imageKey === k}
                    title={k}
                    onClick={() => {
                      onKey(k);
                      setPicking(false);
                    }}
                  >
                    <img src={APP_IMAGES[k]} alt="" loading="lazy" />
                    <span>{k}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Alt sekmeler (Koordinat'taki bölmeli seçici). tabs: [{ key, label, badge? }] */
export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="st-subtabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          className={"st-subtab" + (value === t.key ? " active" : "")}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.badge > 0 && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

/** Yalnız görüntüleme yetkisinde form alanlarını kilitler. */
export function ReadOnlyFieldset({ readOnly, children }) {
  return (
    <fieldset className="plain-fieldset" disabled={readOnly}>
      {children}
    </fieldset>
  );
}

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
export const isHex = (v) => HEX_RE.test(v || "");

/** #RRGGBB renk girişi (renk seçici + metin). */
export function ColorInput({ id, value, onChange, fallback = "#2D5925", label = "Renk seç", disabled }) {
  return (
    <div className="color-input">
      <input type="color" aria-label={label} disabled={disabled} value={isHex(value) ? value : fallback} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      <input id={id} value={value || ""} maxLength={7} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** İki renkli degrade (colors text[2]) düzenleyici + önizleme. */
export function GradientField({ value, onChange, idPrefix = "grad", disabled }) {
  const v = Array.isArray(value) && value.length === 2 ? value : ["#2D5925", "#193B24"];
  return (
    <div className="gradient-field">
      <div className="gradient-swatch" style={{ background: `linear-gradient(135deg, ${isHex(v[0]) ? v[0] : "#2D5925"}, ${isHex(v[1]) ? v[1] : "#193B24"})` }} aria-hidden="true" />
      <ColorInput id={`${idPrefix}-0`} label="Başlangıç rengi" value={v[0]} disabled={disabled} onChange={(c) => onChange([c, v[1]])} />
      <ColorInput id={`${idPrefix}-1`} label="Bitiş rengi" value={v[1]} disabled={disabled} fallback="#193B24" onChange={(c) => onChange([v[0], c])} />
    </div>
  );
}
