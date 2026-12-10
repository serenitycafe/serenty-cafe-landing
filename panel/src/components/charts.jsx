import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fmt, isNum } from "../lib/format";

// =============================================================================
// Bağımlılıksız küçük SVG grafikler — Analiz ve gösterge paneli
// =============================================================================
// Panelde grafik kütüphanesi yok; bunlar yalnız ihtiyaç kadar. Renkler CSS
// token'larından (koyu temada kendiliğinden değişir). Seriler hem renk hem
// çizgi stili + lejant metniyle ayrılır — kimlik yalnız renkle anlatılmaz.

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// Yuvarlak eksen tavanı: 0, 1, 2, 5, 10, 20, 50…
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Çok serili çizgi grafik + artı imleç ipucu.
 *   labels: ["12 Eki", …]   (x ekseni)
 *   series: [{ key, label, color, dash?, values: [n|null…] }]
 *   format: değer biçimi (ipucu ve eksen)
 */
export function LineChart({ labels, series, height = 200, format = fmt, ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 40, r: 12, t: 12, b: 26 };
  const n = labels.length;
  const max = useMemo(
    () => niceMax(Math.max(0, ...series.flatMap((s) => s.values.filter(isNum).map(Number)))),
    [series],
  );
  const iw = Math.max(0, width - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - (Number(v) / max) * ih;
  const ticks = [0, max / 2, max];
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 64))));

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = n <= 1 ? 0 : Math.round(((px - pad.l) / Math.max(1, iw)) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <div className="ah-chart">
      <div className="ah-legend">
        {series.map((s) => (
          <span key={s.key} className="ah-legend-item">
            <svg width="18" height="8" aria-hidden="true">
              <line x1="1" y1="4" x2="17" y2="4" style={{ stroke: s.color }} strokeWidth="2" strokeDasharray={s.dash} strokeLinecap="round" />
            </svg>
            {s.label}
          </span>
        ))}
      </div>
      <div className="ah-chart-plot" ref={ref} style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={ariaLabel}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} className="ah-grid" />
                <text x={pad.l - 6} y={y(t)} className="ah-axis" textAnchor="end" dominantBaseline="middle">
                  {format(Math.round(t * 100) / 100)}
                </text>
              </g>
            ))}
            {labels.map((l, i) =>
              i % step === 0 || i === n - 1 ? (
                <text key={i} x={x(i)} y={height - 8} className="ah-axis" textAnchor={n > 1 && i === n - 1 ? "end" : n > 1 && i === 0 ? "start" : "middle"}>
                  {l}
                </text>
              ) : null,
            )}
            {series.map((s) => {
              // null değerde çizgi kopar (ölçüm yok ≠ 0)
              const segs = [];
              let cur = [];
              s.values.forEach((v, i) => {
                if (isNum(v)) cur.push(`${x(i)},${y(v)}`);
                else if (cur.length) {
                  segs.push(cur);
                  cur = [];
                }
              });
              if (cur.length) segs.push(cur);
              return (
                <g key={s.key}>
                  {segs.map((pts, j) =>
                    pts.length === 1 ? (
                      <circle key={j} cx={pts[0].split(",")[0]} cy={pts[0].split(",")[1]} r="3" style={{ fill: s.color }} />
                    ) : (
                      <polyline
                        key={j}
                        points={pts.join(" ")}
                        fill="none"
                        style={{ stroke: s.color }}
                        strokeWidth="2"
                        strokeDasharray={s.dash}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ),
                  )}
                </g>
              );
            })}
            {hover != null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="ah-crosshair" />
                {series.map((s) =>
                  isNum(s.values[hover]) ? (
                    <circle key={s.key} cx={x(hover)} cy={y(s.values[hover])} r="4" style={{ fill: s.color }} className="ah-dot" />
                  ) : null,
                )}
              </g>
            )}
          </svg>
        )}
        {hover != null && width > 0 && (
          <div
            className="ah-tip"
            style={{
              left: Math.min(Math.max(x(hover), 70), width - 70),
              top: 0,
            }}
          >
            <b>{labels[hover]}</b>
            {series.map((s) => (
              <span key={s.key}>
                <i style={{ background: s.color }} aria-hidden="true" />
                {s.label}: <b>{isNum(s.values[hover]) ? format(s.values[hover]) : "—"}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Yatay çubuk listesi.
 *   rows: [{ key, label, sub?, value, valueText?, to? }]
 */
export function BarList({ rows, format = fmt, empty = "Bu aralıkta kayıt yok", max: maxProp }) {
  if (!rows?.length) return <div className="ah-empty-sm">{empty}</div>;
  const max = maxProp || Math.max(1, ...rows.map((r) => Number(r.value) || 0));
  return (
    <div className="ah-barlist">
      {rows.map((r) => {
        const label = (
          <span className="ah-bl-label" title={typeof r.label === "string" ? r.label : undefined}>
            {r.label}
            {r.sub && <small>{r.sub}</small>}
          </span>
        );
        return (
          <div className="ah-bl-row" key={r.key}>
            <div className="ah-bl-top">
              {r.to ? <Link to={r.to} className="ah-link">{label}</Link> : label}
              <b className="ah-bl-val">{r.valueText ?? format(r.value)}</b>
            </div>
            <div className="ah-bl-track" aria-hidden="true">
              <div className="ah-bl-fill" style={{ width: `${((Number(r.value) || 0) / max) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Parçalı yatay çubuk (ör. Android / iOS). Her parça lejantta adı + değeriyle.
 *   parts: [{ key, label, value, color, detail? }]
 */
export function SplitBar({ parts, format = fmt }) {
  const total = parts.reduce((t, p) => t + (Number(p.value) || 0), 0);
  if (!total) return <div className="ah-empty-sm">Bu aralıkta kayıt yok</div>;
  return (
    <div className="ah-split">
      <div className="ah-split-bar" role="img" aria-label={parts.map((p) => `${p.label} ${format(p.value)}`).join(", ")}>
        {parts.map((p) =>
          Number(p.value) > 0 ? (
            <div
              key={p.key}
              className="ah-split-seg"
              style={{ width: `${(Number(p.value) / total) * 100}%`, background: p.color }}
              title={`${p.label}: ${format(p.value)}`}
            />
          ) : null,
        )}
      </div>
      <div className="ah-split-legend">
        {parts.map((p) => (
          <div key={p.key} className="ah-split-item">
            <i style={{ background: p.color }} aria-hidden="true" />
            <span>
              <b>{p.label}</b> {format(p.value)} · %{Math.round(((Number(p.value) || 0) / total) * 100)}
              {p.detail && <small>{p.detail}</small>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Küçük dikey çubuk grafik (günlük sayılar). data: [{ key, label, title, value }] */
export function MiniBars({ data, height = 90, unit = "" }) {
  const max = Math.max(1, ...data.map((d) => Number(d.value) || 0));
  if (!data.length) return <div className="ah-empty-sm">Bu aralıkta kayıt yok</div>;
  const every = Math.ceil(data.length / 10);
  return (
    <div className="ah-minibars" style={{ height }}>
      {data.map((d, i) => (
        <div className="ah-mb-col" key={d.key} title={`${d.title}: ${fmt(d.value)}${unit}`}>
          <div className="ah-mb-stack">
            <div className="ah-mb-bar" style={{ height: `${((Number(d.value) || 0) / max) * 100}%` }} />
          </div>
          <span className="ah-mb-x">{i % every === 0 ? d.label : ""}</span>
        </div>
      ))}
    </div>
  );
}

const DOW = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/**
 * Haftanın günü × saat ısı haritası.
 *   cells: [{ dow: 1..7 (ISO, Pzt=1), hour: 0..23, value }]
 * Renk yoğunluğu değere göre; her hücre başlık (title) ile sayıyı da söyler.
 */
export function Heatmap({ cells, unit = "yaprak", hours = [0, 24] }) {
  const map = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, Number(c.value) || 0]));
  const max = Math.max(1, ...cells.map((c) => Number(c.value) || 0));
  const hs = [];
  for (let h = hours[0]; h < hours[1]; h++) hs.push(h);
  if (!cells.length) return <div className="ah-empty-sm">Bu aralıkta kayıt yok</div>;
  return (
    <div className="heatmap" role="table" aria-label="Gün ve saate göre yoğunluk" style={{ "--hm-cols": hs.length }}>
      <div className="hm-row hm-head" role="row">
        <span className="hm-lbl" />
        {hs.map((h) => (
          <span key={h} className="hm-h" role="columnheader">
            {h % 2 === 0 ? String(h).padStart(2, "0") : ""}
          </span>
        ))}
      </div>
      {DOW.map((d, i) => (
        <div className="hm-row" role="row" key={d}>
          <span className="hm-lbl" role="rowheader">{d}</span>
          {hs.map((h) => {
            const v = map.get(`${i + 1}-${h}`) || 0;
            return (
              <span
                key={h}
                role="cell"
                className="hm-cell"
                title={`${d} ${String(h).padStart(2, "0")}:00 — ${fmt(v)} ${unit}`}
                style={{ "--a": v ? 0.12 + (v / max) * 0.88 : 0 }}
              />
            );
          })}
        </div>
      ))}
      <div className="hm-legend">
        <span>Az</span>
        <i style={{ "--a": 0.15 }} />
        <i style={{ "--a": 0.4 }} />
        <i style={{ "--a": 0.7 }} />
        <i style={{ "--a": 1 }} />
        <span>Çok</span>
      </div>
    </div>
  );
}
