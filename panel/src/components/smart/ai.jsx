// =============================================================================
// Akıllı Modüller — AI yardımcıları (smart-ai Edge Function)
// =============================================================================
// AiBox: "ne istiyorsun?" kutusu + adet + Üret düğmesi. Sonuçlar çağırana
// döner; kaydetmez.
// =============================================================================
import { useState } from "react";
import { callFn } from "./useModuleSetting.js";

export const aiCall = (action, body = {}) => callFn("smart-ai", { action, ...body });

/**
 * AI üretim kutusu.
 *  - examples: tıklanınca kutuya yazılan örnek istekler
 *  - onGenerate(brief, count) → Promise (çağıran sonuçları kendi gösterir)
 */
export function AiBox({ title = "✨ AI ile oluştur", hint, placeholder, examples = [], count, onGenerate, busyLabel = "AI düşünüyor…" }) {
  const [brief, setBrief] = useState("");
  const [n, setN] = useState(count ?? 3);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onGenerate(brief.trim(), n);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sm-ai-box">
      <h3>{title}</h3>
      {hint ? <p className="field-hint" style={{ marginTop: 0 }}>{hint}</p> : null}
      <div className="sm-ai-row">
        <textarea
          rows={2}
          value={brief}
          placeholder={placeholder || "Ne istediğini kısaca yaz (boş bırakırsan AI kendisi önerir)"}
          onChange={(e) => setBrief(e.target.value)}
          onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && run()}
          style={{ padding: "10px 12px", borderRadius: 11, border: "1px solid var(--line)", background: "var(--inset)", color: "var(--ink)", font: "inherit", resize: "vertical" }}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {count != null ? (
            <select className="filter-select" value={n} onChange={(e) => setN(Number(e.target.value))} aria-label="Adet">
              {[1, 2, 3, 4, 5, 6].map((k) => (
                <option key={k} value={k}>{k} öneri</option>
              ))}
            </select>
          ) : null}
          <button type="button" className="btn-primary" onClick={run} disabled={busy}>
            {busy ? busyLabel : "Üret"}
          </button>
        </div>
      </div>
      {examples.length ? (
        <div className="sm-chips" style={{ marginTop: 8 }}>
          {examples.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => setBrief(x)}>{x}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
