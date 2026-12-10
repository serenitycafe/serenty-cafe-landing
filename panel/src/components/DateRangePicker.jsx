import { useEffect, useMemo, useRef, useState } from "react";

// =============================================================================
// Tarih seçici — Analiz sayfasının açılır takvimi
// =============================================================================
// Tek tık = o gün (anında "Göster"e hazır). İkinci tık = aralığın diğer ucu
// (sıra fark etmez). Çift tık = o günü hemen göster. Üçüncü tık yeniden başlar.
// Gelecek günler seçilemez. Soldaki kısayollar tek tıkla uygular.
// Tarihler "YYYY-MM-DD" (TR günü) dizgisi; hesaplar UTC üzerinde yapılır ki
// tarayıcının saat dilimi takvimi kaydırmasın.
// =============================================================================

const WEEKDAYS = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"];
const DAY_MS = 24 * 60 * 60 * 1000;

const ymdMs = (ymd) => Date.parse(`${ymd}T00:00:00Z`);
const msYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
const fmt = (ymd, opts) =>
  new Date(ymdMs(ymd)).toLocaleDateString("tr-TR", { timeZone: "UTC", ...opts });
const daysBetween = (a, b) => Math.round((ymdMs(b) - ymdMs(a)) / DAY_MS) + 1;

function monthCells(ym) {
  const first = ymdMs(`${ym}-01`);
  const lead = (new Date(first).getUTCDay() + 6) % 7; // pazartesi = 0
  const d = new Date(first);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  const count = d.getUTCDate();
  const cells = Array.from({ length: lead }, () => null);
  for (let i = 0; i < count; i++) cells.push(msYmd(first + i * DAY_MS));
  return cells;
}

const shiftMonth = (ym, n) => {
  const d = new Date(ymdMs(`${ym}-01`));
  d.setUTCMonth(d.getUTCMonth() + n);
  return msYmd(d.getTime()).slice(0, 7);
};

export default function DateRangePicker({ value, max, shortcuts = [], onApply, onClose }) {
  const [view, setView] = useState(() => value.to.slice(0, 7));
  const [draft, setDraft] = useState(value);
  const [anchor, setAnchor] = useState(null); // ilk tık, ikinci uç bekleniyor
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  // Dışarı tık / Esc → kapat; Enter → göster
  useEffect(() => {
    const down = (e) => ref.current && !ref.current.contains(e.target) && !e.target.closest?.(".an-nav-trigger") && onClose();
    const key = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Enter" && e.target.tagName !== "BUTTON") onApply(draft);
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [draft, onApply, onClose]);

  // İkinci uç seçilirken fareyle önizleme
  const shown = useMemo(() => {
    if (anchor && hover) return hover < anchor ? { from: hover, to: anchor } : { from: anchor, to: hover };
    return draft;
  }, [anchor, hover, draft]);

  const pick = (d) => {
    if (!anchor) {
      setDraft({ from: d, to: d });
      setAnchor(d);
    } else {
      setDraft(d < anchor ? { from: d, to: anchor } : { from: anchor, to: d });
      setAnchor(null);
    }
  };

  const cells = monthCells(view);
  const canNext = view < max.slice(0, 7);
  const days = daysBetween(draft.from, draft.to);
  const summary =
    days === 1
      ? fmt(draft.from, { day: "numeric", month: "long", weekday: "long" })
      : `${fmt(draft.from, { day: "numeric", month: "short" })} – ${fmt(draft.to, { day: "numeric", month: "short" })}`;

  return (
    <div className="drp" ref={ref} role="dialog" aria-label="Tarih seç">
      {shortcuts.length > 0 && (
        <div className="drp-shortcuts">
          {shortcuts.map((s) => (
            <button key={s.label} type="button" className="drp-sc" onClick={s.onPick}>
              {s.label}
            </button>
          ))}
        </div>
      )}

      <div className="drp-main">
        <div className="drp-head">
          <button type="button" className="drp-mnav" onClick={() => setView((v) => shiftMonth(v, -1))} aria-label="Önceki ay">
            ‹
          </button>
          <b>{fmt(`${view}-01`, { month: "long", year: "numeric" })}</b>
          <button
            type="button"
            className="drp-mnav"
            onClick={() => setView((v) => shiftMonth(v, 1))}
            disabled={!canNext}
            aria-label="Sonraki ay"
          >
            ›
          </button>
        </div>

        <div className="drp-grid" onMouseLeave={() => setHover(null)}>
          {WEEKDAYS.map((w) => (
            <span key={w} className="drp-wd">{w}</span>
          ))}
          {cells.map((d, i) => {
            if (!d) return <span key={"e" + i} />;
            const dis = d > max;
            const edge = d === shown.from || d === shown.to;
            const inRange = d > shown.from && d < shown.to;
            return (
              <button
                key={d}
                type="button"
                disabled={dis}
                className={
                  "drp-day" +
                  (edge ? " edge" : "") +
                  (inRange ? " in" : "") +
                  (d === max ? " today" : "") +
                  (shown.from !== shown.to && d === shown.from ? " rs" : "") +
                  (shown.from !== shown.to && d === shown.to ? " re" : "")
                }
                aria-pressed={edge || inRange}
                aria-label={fmt(d, { day: "numeric", month: "long", year: "numeric", weekday: "long" })}
                onClick={() => pick(d)}
                onDoubleClick={() => onApply({ from: d, to: d })}
                onMouseEnter={() => setHover(d)}
              >
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>

        <div className="drp-foot">
          <div className="drp-sum">
            <b>{summary}</b>
            <span>
              {anchor
                ? "Aralık için bitiş gününe tıkla — ya da bu günü göster"
                : days === 1
                  ? "Tek gün · saat saat"
                  : `${days} gün`}
            </span>
          </div>
          <button type="button" className="btn-primary drp-apply" onClick={() => onApply(draft)}>
            Göster
          </button>
        </div>
      </div>
    </div>
  );
}
