import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

// =============================================================================
// Kayıtlar — Analiz sayfasının üye kaydı bölümü
// =============================================================================
// Veri: analytics_acquisition RPC (serentycafe-app/supabase/migrations/
// 20261212100700_content_analytics_parity_2.sql) — bileşen seçili dönem için
// kendisi yükler. YALNIZ KAYITLAR (Koordinat kararıyla aynı).
//   • Kayıt     profiles.created_at (müşteriler)
//   • Platform  hesabın ilk bağlı cihazı — uygulamanın kurulum kaydından
//               (track_app_install; installs-sync saatlik eşleştirir), yoksa
//               push token'ı / uygulama olayları. Cihazı bilinmeyen az sayıda
//               üye "bilinmiyor".
//
// Bölümler: ana sayılar · seçili dönem grafiği · tüm zamanlar (günlük /
// haftalık / aylık / yıllık).
//
// Renk: iOS = --dl-ios, Android = --dl-android, bilinmiyor = --dl-all (nötr).
// Açık turuncu beyaz zeminde 3:1 altı → lejant, değer etiketi ve tablo
// görünümü her zaman var; renk tek başına bilgi taşımaz.
// =============================================================================

const TR_OFFSET_MS = 3 * 60 * 60 * 1000;
const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");
const pctOf = (a, b) => (Number(b) > 0 ? Math.round((Number(a) / Number(b)) * 100) : null);
const pctTxt = (v) => (v == null ? "—" : `%${v}`);
const N = (v) => Number(v) || 0;

const trIso = (ms) => new Date(ms + TR_OFFSET_MS).toISOString();
const keyOf = (iso, bucket) =>
  bucket === "hour" ? iso.slice(0, 13) : bucket === "month" ? iso.slice(0, 7) : iso.slice(0, 10);
const keyDate = (key) =>
  new Date(key.length === 4 ? `${key}-01-01T00:00:00Z` : key.length === 7 ? `${key}-01T00:00:00Z` : key.length === 13 ? `${key}:00:00Z` : `${key}T00:00:00Z`);
const fmtDate = (d, opts) => d.toLocaleDateString("tr-TR", { timeZone: "UTC", ...opts });

function Trend({ cur, prev }) {
  if (prev == null) return null;
  const c = Number(cur) || 0;
  const p = Number(prev) || 0;
  if (p === 0 && c === 0) return <span className="trend flat">—</span>;
  if (p === 0) return <span className="trend up">yeni</span>;
  const pct = Math.round(((c - p) / p) * 100);
  if (pct === 0) return <span className="trend flat">±0%</span>;
  return (
    <span className={"trend " + (pct > 0 ? "up" : "down")}>
      {pct > 0 ? "▲" : "▼"} {Math.abs(pct)}%
    </span>
  );
}

const SERIES = [
  { key: "ios", label: "iOS", cls: "dl-ios" },
  { key: "android", label: "Android", cls: "dl-android" },
  { key: "unknown", label: "Bilinmiyor", cls: "dl-all" },
];
const row = (key, r = {}) => ({ key, ios: N(r.ios), android: N(r.android), unknown: N(r.unknown) });
const total = (c) => c.ios + c.android + c.unknown;

// Seçili dönemin sütunları (boşlar 0): gün → 24 saat, hafta → 7 gün (gelecek
// günler soluk), ay → bugüne kadar günler, yıl → bugüne kadar aylar.
function periodCols(range, bucket, minCols, series) {
  const byKey = new Map((series || []).map((r) => [r.bucket, r]));
  const cols = [];
  const cursor = keyDate(keyOf(trIso(new Date(range.from).getTime()), bucket));
  const endKey = keyOf(trIso(new Date(range.to).getTime() - 1), bucket);
  for (let i = 0; i < 400; i++) {
    const key = keyOf(cursor.toISOString(), bucket);
    const future = key > endKey;
    if (future && cols.length >= minCols) break;
    cols.push({ ...row(key, byKey.get(key)), future });
    if (bucket === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else if (bucket === "hour") cursor.setUTCHours(cursor.getUTCHours() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return cols;
}

// Tüm zamanlar: günlük satırları seçilen birime toplar, aradaki boşları 0 doldurur.
// Hafta = pazartesi başlangıçlı (anahtar = haftanın pazartesisi).
function historyCols(history, unit) {
  if (!history?.length) return [];
  const bucketKey = (day) => {
    if (unit === "year") return day.slice(0, 4);
    if (unit === "month") return day.slice(0, 7);
    if (unit === "week") {
      const d = keyDate(day);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    }
    return day;
  };
  const sums = new Map();
  for (const h of history) {
    const k = bucketKey(h.day);
    const r = sums.get(k) || row(k);
    r.ios += N(h.ios);
    r.android += N(h.android);
    r.unknown += N(h.unknown);
    sums.set(k, r);
  }
  const last = bucketKey(trIso(Date.now()).slice(0, 10));
  const cols = [];
  const cur = keyDate(bucketKey(history[0].day));
  for (let i = 0; i < 2000; i++) {
    const k = bucketKey(cur.toISOString().slice(0, 10));
    if (k > last) break;
    if (!cols.length || cols[cols.length - 1].key !== k) cols.push(sums.get(k) || row(k));
    if (unit === "year") cur.setUTCFullYear(cur.getUTCFullYear() + 1);
    else if (unit === "month") cur.setUTCMonth(cur.getUTCMonth() + 1);
    else cur.setUTCDate(cur.getUTCDate() + (unit === "week" ? 7 : 1));
  }
  return cols;
}

function labelFor(unit, cols) {
  return (c, long) => {
    const d = keyDate(c.key);
    if (unit === "hour") {
      const h = d.getUTCHours();
      const hh = (x) => String(x).padStart(2, "0");
      return long ? `${hh(h)}:00–${hh((h + 1) % 24)}:00` : h % 3 === 0 ? hh(h) : "";
    }
    if (unit === "year") return c.key;
    if (unit === "month") return fmtDate(d, { month: long ? "long" : "short", year: long || cols.length > 12 ? "numeric" : undefined });
    if (unit === "week") {
      if (!long) return fmtDate(d, { day: "numeric", month: "short" });
      const end = new Date(d.getTime() + 6 * 864e5);
      return `${fmtDate(d, { day: "numeric", month: "short" })} – ${fmtDate(end, { day: "numeric", month: "short", year: "numeric" })}`;
    }
    if (long) return fmtDate(d, { day: "numeric", month: "long", year: "numeric", weekday: "short" });
    return cols.length <= 7 ? fmtDate(d, { weekday: "short" }) : fmtDate(d, { day: "numeric", month: cols.length > 40 ? "short" : undefined });
  };
}

// Yığılmış sütun grafiği + üstüne gelince ayrıntı. extra(c, i) tooltip'e satır ekler.
function StackChart({ cols, label, extra }) {
  const [hover, setHover] = useState(null);
  const maxCol = cols.reduce((m, c) => Math.max(m, total(c)), 0);
  if (!maxCol) return <div className="chart-empty">Bu aralıkta kayıt yok.</div>;
  const step = Math.ceil(cols.length / 12);
  return (
    <div className="chart an-chart dl-chart" onMouseLeave={() => setHover(null)}>
      <div className={"chart-bars" + (cols.length > 40 ? " dl-dense" : "")}>
        {cols.map((c, i) => {
          const t = total(c);
          const xl = label(c);
          return (
            <div
              className={"chart-col" + (c.future ? " an-future" : "") + (hover === i ? " dl-hover" : "")}
              key={c.key}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              tabIndex={0}
              aria-label={`${label(c, true)}: ${SERIES.map((s) => `${s.label} ${c[s.key]}`).join(", ")}`}
            >
              <div className="chart-stack">
                <div className="dl-stack" style={{ height: `${(t / maxCol) * 100}%` }}>
                  {t > 0 && cols.length <= 14 && <span className="an-bar-val">{fmt(t)}</span>}
                  {/* üstten alta: bilinmiyor → Android → iOS (iOS tabana oturur) */}
                  {[...SERIES].reverse().map((s) =>
                    c[s.key] > 0 ? <div key={s.key} className={"dl-seg " + s.cls} style={{ flexGrow: c[s.key] }} /> : null,
                  )}
                </div>
              </div>
              <div className="chart-xlabel">{xl && (step === 1 || i % step === 0) ? xl : ""}</div>
              {hover === i && (
                <div className={"dl-tip" + (i > cols.length * 0.6 ? " left" : "")} role="tooltip">
                  <b>{label(c, true)}</b>
                  {SERIES.map((s) =>
                    s.key === "unknown" && !c.unknown ? null : (
                      <span key={s.key}><i className={"dl-dot " + s.cls} />{s.label}<em>{fmt(c[s.key])}</em></span>
                    ),
                  )}
                  <span className="dl-tip-sum">Yeni üye<em>{fmt(t)}</em></span>
                  {extra?.(c, i)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const HIST_UNITS = [
  { key: "day", label: "Günlük" },
  { key: "week", label: "Haftalık" },
  { key: "month", label: "Aylık" },
  { key: "year", label: "Yıllık" },
];

const changeTxt = (ch) => (ch == null ? "—" : `${ch > 0 ? "▲" : ch < 0 ? "▼" : "±"} %${Math.abs(ch)}`);

// Analiz sayfası: period = yüklü dönem (resolveRange: from/to/prev ms, bucket, vs).
export default function AcquisitionInsights({ period, loading: parentLoading, minCols = 1 }) {
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(true);
  const req = useRef(0);
  const iso = (ms) => new Date(ms).toISOString();
  const range = useMemo(
    () => (period ? { from: iso(period.from), to: iso(period.to) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period?.from, period?.to],
  );
  const bucket = period?.bucket || "day";
  const periodVs = period?.vs || "";
  useEffect(() => {
    if (!period) return;
    const id = ++req.current;
    setBusy(true);
    supabase
      .rpc("analytics_acquisition", {
        p_from: iso(period.from),
        p_to: iso(period.to),
        p_prev_from: iso(period.prev.from),
        p_prev_to: iso(period.prev.to),
        p_bucket: bucket,
      })
      .then(({ data, error }) => {
        if (id !== req.current) return;
        setDetail(error ? null : data);
        setBusy(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period?.from, period?.to, period?.prev?.from, period?.prev?.to, bucket]);
  const loading = parentLoading || busy;
  const [asTable, setAsTable] = useState(false);
  const [histUnit, setHistUnit] = useState("week");
  const [histTable, setHistTable] = useState(false);

  const cur = detail?.cur || {};
  const prev = detail?.prev || null;
  const all = detail?.all_time || {};
  const first = all.first ? new Date(all.first) : null;

  const cols = useMemo(
    () => (detail && range ? periodCols(range, bucket, minCols, detail.series) : []),
    [detail, range, bucket, minCols],
  );
  const hcols = useMemo(() => historyCols(detail?.history, histUnit), [detail, histUnit]);
  const periodLabel = useMemo(() => labelFor(bucket, cols), [bucket, cols]);
  const histLabel = useMemo(() => labelFor(histUnit, hcols), [histUnit, hcols]);

  const signups = N(cur.signups);
  const known = N(cur.ios) + N(cur.android);
  const peak = cols.reduce((b, c) => (total(c) > (b ? total(b) : 0) ? c : b), null);

  // Tüm zamanlar: önceki birime göre değişim. Süren birim (bu hafta/ay/yıl)
  // yarım olduğu için tam bir öncekiyle kıyaslanmaz.
  const histChange = (i) => {
    if (histUnit !== "day" && i === hcols.length - 1) return "ongoing";
    const p = hcols[i - 1];
    return p && total(p) ? Math.round(((total(hcols[i]) - total(p)) / total(p)) * 100) : null;
  };

  return (
    <div className="analytics-block dl">
      <div className="an-block-head">
        <div className="block-title" style={{ margin: 0 }}>Kayıtlar</div>
        {N(all.members) > 0 && (
          <span className="an-pill">
            Toplam {fmt(all.members)} üye · iOS {fmt(all.ios)} · Android {fmt(all.android)}
          </span>
        )}
      </div>

      {loading ? (
        <div className="chart-empty">Yükleniyor…</div>
      ) : !detail ? (
        <div className="chart-empty">Kayıt verisi okunamadı (20261212100700_content_analytics_parity_2 migration’ı kurulu mu?).</div>
      ) : (
        <>
          {/* 1) Seçili dönemin ana sayıları */}
          <div className="dl-stats dl-stats-4">
            <div className="gi-stat dl-stat-main">
              <b>{fmt(signups)}</b>
              <span className="dl-stat-foot">
                <Trend cur={signups} prev={prev ? prev.signups : null} />
                yeni üye{prev ? ` · ${periodVs}` : ""}
              </span>
            </div>
            <div className="gi-stat">
              <b><i className="dl-dot dl-ios" />{fmt(cur.ios)}</b>
              <span className="dl-stat-foot">
                <Trend cur={cur.ios} prev={prev ? prev.ios : null} />
                iOS · {pctTxt(pctOf(cur.ios, known))}
              </span>
            </div>
            <div className="gi-stat">
              <b><i className="dl-dot dl-android" />{fmt(cur.android)}</b>
              <span className="dl-stat-foot">
                <Trend cur={cur.android} prev={prev ? prev.android : null} />
                Android · {pctTxt(pctOf(cur.android, known))}
              </span>
            </div>
            <div className="gi-stat">
              <b>{peak && total(peak) ? fmt(total(peak)) : "—"}</b>
              <span>{peak && total(peak) ? `en yoğun: ${periodLabel(peak, true)}` : "en yoğun"}</span>
            </div>
          </div>

          {/* 2) Seçili dönem grafiği — kayıt tarihine göre */}
          <div className="analytics-block dl-block">
            <div className="an-block-head">
              <div className="dl-legend">
                {SERIES.map((s) => (
                  <span key={s.key}><i className={"dl-dot " + s.cls} />{s.label}</span>
                ))}
              </div>
              <div className="filter-bar dl-view">
                <button className={"chip" + (!asTable ? " on" : "")} onClick={() => setAsTable(false)}>Grafik</button>
                <button className={"chip" + (asTable ? " on" : "")} onClick={() => setAsTable(true)}>Tablo</button>
              </div>
            </div>
            {asTable ? (
              <div className="bi-table dl-table dl-table-5" role="table">
                <div className="bi-tr bi-th" role="row">
                  <span>{bucket === "hour" ? "Saat" : bucket === "month" ? "Ay" : "Gün"}</span>
                  <span>iOS</span>
                  <span>Android</span>
                  <span>Bilinmiyor</span>
                  <span>Toplam</span>
                </div>
                {cols.filter((c) => !c.future).map((c) => (
                  <div className="bi-tr" role="row" key={c.key}>
                    <span>{periodLabel(c, true)}</span>
                    <span>{fmt(c.ios)}</span>
                    <span>{fmt(c.android)}</span>
                    <span>{fmt(c.unknown)}</span>
                    <span><b>{fmt(total(c))}</b></span>
                  </div>
                ))}
              </div>
            ) : (
              <StackChart cols={cols} label={periodLabel} />
            )}
          </div>

          {/* 3) Tüm zamanlar — günlük / haftalık / aylık / yıllık */}
          <div className="analytics-block dl-block">
            <div className="an-block-head">
              <div className="block-title" style={{ margin: 0 }}>
                Tüm zamanlar
                {first && (
                  <span className="dl-sub">{` · ${fmtDate(first, { day: "numeric", month: "long", year: "numeric" })}'ten beri`}</span>
                )}
              </div>
              <div className="filter-bar dl-view">
                {HIST_UNITS.map((u) => (
                  <button key={u.key} className={"chip" + (histUnit === u.key ? " on" : "")} onClick={() => setHistUnit(u.key)}>
                    {u.label}
                  </button>
                ))}
                <span className="dl-view-sep" />
                <button className={"chip" + (histTable ? " on" : "")} onClick={() => setHistTable((v) => !v)}>Tablo</button>
              </div>
            </div>
            {histTable ? (
              <div className="bi-table dl-table" role="table">
                <div className="bi-tr bi-th" role="row">
                  <span>Dönem</span>
                  <span>iOS</span>
                  <span>Android</span>
                  <span>Bilinmiyor</span>
                  <span>Toplam</span>
                  <span>Değişim</span>
                </div>
                {[...hcols].reverse().map((c, ri) => {
                  const ch = histChange(hcols.length - 1 - ri);
                  return (
                    <div className="bi-tr" role="row" key={c.key}>
                      <span>{histLabel(c, true)}</span>
                      <span>{fmt(c.ios)}</span>
                      <span>{fmt(c.android)}</span>
                      <span>{fmt(c.unknown)}</span>
                      <span><b>{fmt(total(c))}</b></span>
                      <span className={ch === "ongoing" ? "" : ch > 0 ? "bi-good" : ch < 0 ? "bi-bad" : ""}>
                        {ch === "ongoing" ? "devam ediyor" : changeTxt(ch)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <StackChart
                cols={hcols}
                label={histLabel}
                extra={(c, i) => {
                  const ch = histChange(i);
                  return ch === "ongoing" ? (
                    <span>Devam ediyor<em>—</em></span>
                  ) : ch != null ? (
                    <span>Öncekine göre<em>{changeTxt(ch)}</em></span>
                  ) : null;
                }}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
