import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import DateRangePicker from "../DateRangePicker.jsx";
import { arr, catLabel, fmtDayKey, platLabel, todayYmd, useRpc, ymdAdd, SEVERITY } from "./util";

// =============================================================================
// Ortak filtre çubuğu — tüm sekmelerin RPC'lerine aynı `p` gider.
// =============================================================================
// Tarih: TR günleri (iki uç dahil). Ham olaylar 7 gün saklandığı için hazır
// seçenekler kısa; daha uzun aralıkta yalnız günlük özetler dolu gelir.

const PRESETS = [
  { label: "Bugün", days: 1 },
  { label: "Dün", days: 1, back: 1 },
  { label: "Son 3 gün", days: 3 },
  { label: "Son 7 gün", days: 7 },
];
const presetSel = (x) => {
  const to = ymdAdd(todayYmd(), -(x.back || 0));
  return { from: ymdAdd(to, -(x.days - 1)), to };
};

// Seçimi okunur etikete çevir
export function rangeLabel(from, to) {
  const today = todayYmd();
  if (from === to) return from === today ? "Bugün" : from === ymdAdd(today, -1) ? "Dün" : fmtDayKey(from, { weekday: "short" });
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (to === today) return `Son ${days} gün`;
  return `${fmtDayKey(from)} – ${fmtDayKey(to)}`;
}

// Seçim kutuları: anahtar → seçenek listesi (app_health_filter_options)
const MAIN = [
  { key: "platform", opt: "platforms", label: "Tüm platformlar", fmt: platLabel },
  { key: "version", opt: "versions", label: "Tüm sürümler" },
  { key: "severity", opt: null, label: "Kritik + hata (varsayılan)", fmt: (s) => SEVERITY[s]?.label || s },
  { key: "category", opt: "categories", label: "Tüm kategoriler", fmt: catLabel },
];
const MORE = [
  { key: "model", opt: "models", label: "Tüm modeller" },
  { key: "brand", opt: "brands", label: "Tüm markalar" },
  { key: "os", opt: "os", label: "Tüm OS sürümleri" },
  { key: "build", opt: "builds", label: "Tüm build'ler" },
  { key: "update_id", opt: "updates", label: "Tüm OTA güncellemeleri", fmt: (u) => String(u).slice(0, 8) },
  { key: "module", opt: "modules", label: "Tüm modüller" },
];
export const FILTER_KEYS = [...MAIN, ...MORE].map((x) => x.key);

export default function FilterBar({ range, filters, onRange, onFilter, onClear }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [more, setMore] = useState(() => MORE.some((m) => filters[m.key]));
  const opts = useRpc("app_health_filter_options", {}, "Filtre seçenekleri", { quietMissing: true });
  const o = opts.data || {};
  const options = (def) =>
    def.opt === null ? Object.keys(SEVERITY) : arr(o[def.opt]).filter(Boolean).map(String).sort((a, b) => b.localeCompare(a, "tr", { numeric: true }));
  const active = FILTER_KEYS.filter((k) => filters[k]).length;

  const renderSelect = (def) => {
    const list = options(def);
    const cur = filters[def.key] || "";
    // Seçili değer listede yoksa (ör. URL'den geldi) yine de görünsün
    if (cur && !list.includes(cur)) list.unshift(cur);
    return (
      <select
        key={def.key}
        className="filter-select ah-select"
        value={cur}
        onChange={(e) => onFilter(def.key, e.target.value)}
        aria-label={def.label}
      >
        <option value="">{def.label}</option>
        {list.map((v) => (
          <option key={v} value={v}>
            {def.fmt ? def.fmt(v) : v}
          </option>
        ))}
      </select>
    );
  };

  return (
    <div className="ah-filters">
      <div className="an-toolbar ah-toolbar">
        <div className="an-presets" role="group" aria-label="Hazır dönemler">
          {PRESETS.map((x) => {
            const s = presetSel(x);
            return (
              <button
                key={x.label}
                className={"chip" + (s.from === range.from && s.to === range.to ? " on" : "")}
                onClick={() => onRange(s)}
              >
                {x.label}
              </button>
            );
          })}
        </div>
        <div className="an-nav-wrap">
          <div className="an-nav">
            <button
              className={"an-nav-trigger" + (pickerOpen ? " open" : "")}
              onClick={() => setPickerOpen((v) => !v)}
              aria-haspopup="dialog"
              aria-expanded={pickerOpen}
              title="Tarih ya da aralık seç"
            >
              <span className="an-nav-ico" aria-hidden>📅</span>
              <span className="an-nav-txt">
                <b>{rangeLabel(range.from, range.to)}</b>
                <small>
                  {fmtDayKey(range.from)} – {fmtDayKey(range.to)}
                </small>
              </span>
              <span className="an-nav-caret" aria-hidden>▾</span>
            </button>
          </div>
          {pickerOpen && (
            <DateRangePicker
              value={range}
              max={todayYmd()}
              shortcuts={[...PRESETS, { label: "Son 14 gün", days: 14 }, { label: "Son 30 gün", days: 30 }].map((x) => ({
                label: x.label,
                onPick: () => {
                  onRange(presetSel(x));
                  setPickerOpen(false);
                },
              }))}
              onApply={(v) => {
                onRange(v);
                setPickerOpen(false);
              }}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
      </div>

      <div className="filter-bar ah-filter-row">
        {MAIN.map(renderSelect)}
        <button
          type="button"
          className={"chip" + (more ? " on" : "")}
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
        >
          <SlidersHorizontal size={14} aria-hidden="true" /> Diğer filtreler
        </button>
        {active > 0 && (
          <button type="button" className="chip clear" onClick={onClear}>
            Filtreleri temizle ({active})
          </button>
        )}
      </div>
      {more && <div className="filter-bar ah-filter-row">{MORE.map(renderSelect)}</div>}
      <p className="ah-retention">
        Ham hata ve olay kayıtları <b>7 gün</b> saklanır; daha eski günlerde yalnız günlük özetler (aktif cihaz,
        sürüm crash-free) görünür. Saatler Türkiye saatidir.
      </p>
    </div>
  );
}
