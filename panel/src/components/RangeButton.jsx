import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { dayEndIso, dayStartIso, fmtDayKey, todayYmd, ymdAdd } from "../lib/format";
import DateRangePicker from "./DateRangePicker.jsx";

/**
 * Tarih aralığı durumu (TR günleri). from/to: "YYYY-MM-DD"; fromIso/toIso: RPC'ye giden ISO uçları.
 * days: başlangıç aralığı (bugün dahil gün sayısı).
 */
export function useDateRange(days = 30) {
  const today = todayYmd();
  const [range, setRange] = useState({ from: ymdAdd(today, -(days - 1)), to: today });
  return {
    range,
    setRange,
    today,
    fromIso: dayStartIso(range.from),
    toIso: dayEndIso(range.to),
    label:
      range.from === range.to
        ? fmtDayKey(range.from, { year: "numeric" })
        : `${fmtDayKey(range.from)} – ${fmtDayKey(range.to, { year: "numeric" })}`,
  };
}

/** Açılır takvimli tarih aralığı düğmesi. */
export default function RangeButton({ dr }) {
  const [open, setOpen] = useState(false);
  const { today } = dr;
  const apply = (r) => {
    dr.setRange(r);
    setOpen(false);
  };
  const shortcuts = [
    { label: "Bugün", onPick: () => apply({ from: today, to: today }) },
    { label: "Dün", onPick: () => apply({ from: ymdAdd(today, -1), to: ymdAdd(today, -1) }) },
    { label: "Son 7 gün", onPick: () => apply({ from: ymdAdd(today, -6), to: today }) },
    { label: "Son 30 gün", onPick: () => apply({ from: ymdAdd(today, -29), to: today }) },
    { label: "Bu ay", onPick: () => apply({ from: today.slice(0, 8) + "01", to: today }) },
    { label: "Son 90 gün", onPick: () => apply({ from: ymdAdd(today, -89), to: today }) },
    { label: "Son 1 yıl", onPick: () => apply({ from: ymdAdd(today, -364), to: today }) },
  ];
  return (
    <div className="an-nav">
      <button type="button" className="btn-secondary an-nav-trigger" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog">
        <CalendarRange size={15} aria-hidden="true" /> {dr.label}
      </button>
      {open && <DateRangePicker value={dr.range} max={today} shortcuts={shortcuts} onApply={apply} onClose={() => setOpen(false)} />}
    </div>
  );
}
