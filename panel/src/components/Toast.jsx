import { createContext, useContext, useCallback, useMemo, useRef, useState } from "react";

// Toast bildirimi — position: fixed ile ekrana sabitlenir, sayfa ne kadar
// kaydırılmış olursa olsun her zaman görünür. useToast() ile çağrılır:
//   const toast = useToast();
//   toast.success("Kaydedildi"); toast.error("Hata"); toast.info("…");

const ToastCtx = createContext(null);

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast, ToastProvider içinde kullanılmalı");
  return ctx;
}

const ICONS = { success: "✓", error: "✕", info: "ℹ", warn: "⚠" };

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind, text, opts = {}) => {
      const id = ++idRef.current;
      const duration = opts.duration ?? (kind === "error" ? 6000 : 3500);
      setToasts((prev) => [...prev, { id, kind, text }]);
      if (duration > 0) setTimeout(() => remove(id), duration);
      return id;
    },
    [remove]
  );

  // ⚠️ SABİT REFERANS (useMemo): eskiden her render'da yeni nesneydi; bir
  // toast belirip kaybolunca `toast`a bağlı effect'ler (ör. Öneri & Şikayet
  // realtime aboneliği) yeniden kuruluyor ve abonelik kopuyordu.
  const api = useMemo(
    () => ({
      push,
      remove,
      success: (t, o) => push("success", t, o),
      error: (t, o) => push("error", t, o),
      info: (t, o) => push("info", t, o),
      warn: (t, o) => push("warn", t, o),
    }),
    [push, remove],
  );

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toast-viewport" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={"toast toast-" + t.kind}>
            <span className="toast-ic">{ICONS[t.kind] || "•"}</span>
            <span className="toast-text">{t.text}</span>
            <button
              className="toast-close"
              aria-label="Kapat"
              onClick={() => remove(t.id)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
