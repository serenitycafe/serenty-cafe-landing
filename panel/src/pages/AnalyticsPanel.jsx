import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/Toast.jsx";
import AiCampaigns from "../components/AiCampaigns.jsx";
import GameInsights, { GAMES } from "../components/GameInsights.jsx";
import BlogInsights from "../components/BlogInsights.jsx";
import StaffInsights from "../components/StaffInsights.jsx";
import AcquisitionInsights from "../components/AcquisitionInsights.jsx";
import DateRangePicker from "../components/DateRangePicker.jsx";

// =============================================================================
// Analiz — işletmenin nabzı, tek bakışta
// =============================================================================
// Bilinçli olarak SADE: dört ana sayı, tek grafik, iki liste. Dönem: hazır
// seçenekler (bugün, dün, bu/geçen hafta, son 7/30 gün, bu/geçen ay, bu yıl)
// + serbest tarih aralığı (2026-10-11'de geri geldi). 11 kart, fal türleri ve
// davetler kaldırıldı. Oyunlar bölümü dönemin ilk 3'ünü, kalma süresini ve saat
// dağılımını gösterir (components/GameInsights.jsx); aylık kazananlar /
// şüpheli skor silme Ayarlar → Oyunlar'da (ödül dağıtımıyla aynı yerde).
//
// Kıyas ("düne göre ▲ %12") önceki dönemin AYNI SÜRESİYLE yapılır: salı
// öğlen "bu hafta", geçen haftanın pazartesi–salı öğlenine kıyaslanır. Eskiden
// yarım hafta tam haftayla kıyaslanıyor ve trend hep ▼ görünüyordu.

// Türkiye saati sabit UTC+3 (2016'dan beri yaz saati yok).
const TR_OFFSET_MS = 3 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

// Seçim iki biçimde tutulur:
//   { unit: "week" | "month" | "year", offset }   takvim birimi (0 = bu, -1 = geçen…)
//   { from: "YYYY-MM-DD", to: "YYYY-MM-DD" }      TR günleri, iki uç dahil
// ◀ ▶ seçimi kendi uzunluğu kadar kaydırır: tek gün → bir gün, 4 gün → 4 gün,
// hafta → hafta. "3 gün önce" = Dün + ◀◀.

// Verilen anın (TR) takvim birimi başlangıcı — gerçek UTC Date olarak.
function startOfUnitTR(ms, unit) {
  const t = new Date(ms + TR_OFFSET_MS);
  if (unit === "year") t.setUTCMonth(0, 1);
  if (unit === "month") t.setUTCDate(1);
  if (unit === "week") t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  t.setUTCHours(0, 0, 0, 0);
  return new Date(t.getTime() - TR_OFFSET_MS);
}

// TR birim başlangıcını n birim kaydırır (ay/yıl uzunlukları takvimden).
function addUnit(ms, unit, n) {
  const t = new Date(ms + TR_OFFSET_MS);
  if (unit === "year") t.setUTCFullYear(t.getUTCFullYear() + n);
  else if (unit === "month") t.setUTCMonth(t.getUTCMonth() + n);
  else t.setUTCDate(t.getUTCDate() + (unit === "week" ? 7 : 1) * n);
  return t.getTime() - TR_OFFSET_MS;
}

// TR takvim anahtarı: saat → "YYYY-MM-DDTHH", gün → "YYYY-MM-DD", ay → "YYYY-MM".
function trKey(ms, bucket) {
  const iso = new Date(ms + TR_OFFSET_MS).toISOString();
  return bucket === "hour" ? iso.slice(0, 13) : bucket === "month" ? iso.slice(0, 7) : iso.slice(0, 10);
}

// "YYYY-MM-DD" (TR günü) → o günün TR gece yarısı (UTC ms).
const dayStartMs = (ymd) => Date.parse(`${ymd}T00:00:00Z`) - TR_OFFSET_MS;
const fmtDay = (ms, opts) =>
  new Date(ms + TR_OFFSET_MS).toLocaleDateString("tr-TR", { timeZone: "UTC", day: "numeric", month: "short", ...opts });
const todayYmd = () => trKey(Date.now(), "day");
// [a, b] gün aralığı (b dahil): aynı ayda "5 – 11 Eki", değilse "28 Eyl – 4 Eki".
const fmtSpan = (a, b, opts) =>
  `${trKey(a, "month") === trKey(b, "month") ? fmtDay(a, { month: undefined }) : fmtDay(a)} – ${fmtDay(b, opts)}`;
const ymdAdd = (ymd, n) => trKey(dayStartMs(ymd) + n * DAY_MS, "day");
const daysOf = (sel) => Math.round((dayStartMs(sel.to) - dayStartMs(sel.from)) / DAY_MS) + 1;

// Hazır seçenekler (çip). Geçen hafta/ay ◀ ile ya da takvim kısayoluyla.
const lastDays = (n) => () => ({ from: ymdAdd(todayYmd(), -(n - 1)), to: todayYmd() });
const PRESETS = [
  { label: "Bugün", sel: lastDays(1) },
  { label: "Dün", sel: () => ({ from: ymdAdd(todayYmd(), -1), to: ymdAdd(todayYmd(), -1) }) },
  { label: "Son 7 gün", sel: lastDays(7) },
  { label: "Bu hafta", sel: () => ({ unit: "week", offset: 0 }) },
  { label: "Bu ay", sel: () => ({ unit: "month", offset: 0 }) },
  { label: "Son 30 gün", sel: lastDays(30) },
  { label: "Bu yıl", sel: () => ({ unit: "year", offset: 0 }) },
];
// Takvimdeki ek kısayollar
const SHORTCUTS = [
  ...PRESETS.slice(0, 3),
  { label: "Son 14 gün", sel: lastDays(14) },
  { label: "Geçen hafta", sel: () => ({ unit: "week", offset: -1 }) },
  { label: "Geçen ay", sel: () => ({ unit: "month", offset: -1 }) },
  { label: "Son 90 gün", sel: lastDays(90) },
  { label: "Geçen yıl", sel: () => ({ unit: "year", offset: -1 }) },
];

const sameSel = (a, b) =>
  a.unit ? a.unit === b.unit && a.offset === b.offset : !b.unit && a.from === b.from && a.to === b.to;

// ◀ (-1) / ▶ (+1): seçimi kendi uzunluğu kadar kaydırır; bugünü aşamaz.
function shiftSel(sel, dir) {
  if (sel.unit) return { ...sel, offset: Math.min(0, sel.offset + dir) };
  const n = daysOf(sel) * dir;
  let to = ymdAdd(sel.to, n);
  if (to > todayYmd()) to = todayYmd();
  return { from: ymdAdd(to, -(daysOf(sel) - 1)), to };
}
const canShiftNext = (sel) => (sel.unit ? sel.offset < 0 : sel.to < todayYmd());

const UNIT_TXT = {
  week: { cur: "Bu hafta", last: "Geçen hafta", vsCur: "geçen haftaya göre", vs: "önceki haftaya göre" },
  month: { cur: "Bu ay", last: "Geçen ay", vsCur: "geçen aya göre", vs: "önceki aya göre" },
  year: { cur: "Bu yıl", last: "Geçen yıl", vsCur: "geçen yıla göre", vs: "önceki yıla göre" },
};

// Seçimi somut aralığa çevirir:
//   from / to   sorgu aralığı [from, to) — to hiçbir zaman şimdiden ileri değil
//   end         grafiğin takvim sonu (bugün → 24 saat, bu hafta → pazar; gelecek
//               sütunlar soluk gösterilir)
//   prev        kıyas dönemi. Süren dönemler (bugün, bu hafta…) önceki dönemin
//               AYNI SÜRESİYLE kıyaslanır; biten dönemler bir öncekinin tamamıyla.
//   label/hint  seçicide görünen ad ("Dün", "8 Eki Per" + "3 gün önce")
//   bucket      grafik birimi: tek gün → saat, ≤ 92 gün → gün, üstü → ay
function resolveRange(sel) {
  const now = Date.now();
  let r;
  if (sel.unit) {
    const { unit, offset } = sel;
    const cur = startOfUnitTR(now, unit).getTime();
    const from = addUnit(cur, unit, offset);
    const next = addUnit(from, unit, 1);
    const prevFrom = addUnit(from, unit, -1);
    const T = UNIT_TXT[unit];
    const label =
      offset === 0 ? T.cur
      : offset === -1 ? T.last
      : unit === "year" ? String(new Date(from + TR_OFFSET_MS).getUTCFullYear())
      : unit === "month" ? fmtDay(from, { day: undefined, month: "long", year: "numeric" })
      : fmtSpan(from, next - 1, { year: "numeric" });
    const hint =
      unit === "year" ? (offset === -1 ? String(new Date(from + TR_OFFSET_MS).getUTCFullYear()) : "")
      : unit === "month" ? (offset >= -1 ? fmtDay(from, { day: undefined, month: "long", year: "numeric" }) : "")
      : offset >= -1 ? fmtSpan(from, next - 1) : "";
    r = offset === 0
      ? {
          from, to: now, end: unit === "week" ? next : now, label, hint, vs: T.vsCur,
          prev: { from: prevFrom, to: Math.min(prevFrom + (now - from), from) },
        }
      : { from, to: next, end: next, label, hint, vs: T.vs, prev: { from: prevFrom, to: from } };
    r.bucket = unit === "year" ? "month" : "day";
  } else {
    // Gün aralığı: iki uç dahil. Bugünü içeriyorsa şimdiye kadar sayılır ve
    // kıyas önceki dönemin aynı süresiyle yapılır.
    const today = todayYmd();
    const days = daysOf(sel);
    const from = dayStartMs(sel.from);
    const end = dayStartMs(sel.to) + DAY_MS;
    const span = end - from;
    const to = Math.min(end, now);
    const ago = Math.round((dayStartMs(today) - from) / DAY_MS);
    const endsToday = sel.to === today;
    let label, hint;
    if (days === 1) {
      label = ago === 0 ? "Bugün" : ago === 1 ? "Dün" : fmtDay(from, { weekday: "long" });
      hint = ago <= 1 ? fmtDay(from, { weekday: "long" }) : `${ago} gün önce`;
    } else if (endsToday) {
      label = `Son ${days} gün`;
      hint = `${fmtDay(from)} – bugün`;
    } else {
      label = fmtSpan(from, end - 1);
      hint = `${days} gün`;
    }
    r = {
      from, to, end, label, hint,
      vs: days === 1 ? (endsToday ? "düne göre" : "önceki güne göre") : `önceki ${days} güne göre`,
      prev: { from: from - span, to: from - span + (to - from) },
    };
    r.bucket = days <= 1 ? "hour" : days <= 92 ? "day" : "month";
  }
  r.days = Math.round((r.end - r.from) / DAY_MS);
  return r;
}

const iso = (ms) => new Date(ms).toISOString();

// Grafik sütunları — boş saat/gün/aylar 0 olarak doldurulur (eksik gün
// grafikte hiç görünmeyince "o gün hiç satış yok" okunamıyordu).
// Tek günlük aralıkta saatlik veri analytics_hourly'den (günün saati) gelir.
function buildBars(range, series, hourly) {
  const { bucket } = range;
  const byKey =
    bucket === "hour"
      ? new Map(hourly.map((r) => [Number(r.hour), Number(r.scans) || 0]))
      : new Map(series.map((r) => [trKey(new Date(r.bucket).getTime(), bucket), Number(r.scans) || 0]));
  const now = Date.now();
  const bars = [];
  // TR duvar saati imleci, birimin başına hizalı
  const cursor = new Date(range.from + TR_OFFSET_MS);
  if (bucket === "month") cursor.setUTCDate(1);
  for (let i = 0; i < 400; i++) {
    const startMs = cursor.getTime() - TR_OFFSET_MS;
    if (startMs >= range.end) break;
    const d = new Date(cursor.getTime());
    const h = d.getUTCHours();
    const hh = (x) => String(x).padStart(2, "0");
    let label, title;
    if (bucket === "hour") {
      label = h % 3 === 0 ? hh(h) : "";
      title = `${hh(h)}:00`;
    } else if (bucket === "month") {
      label = d.toLocaleDateString("tr-TR", { month: "short", timeZone: "UTC" });
      title = d.toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
    } else {
      label =
        range.days <= 7
          ? d.toLocaleDateString("tr-TR", { weekday: "short", timeZone: "UTC" })
          : i === 0 || d.getUTCDate() === 1
            ? d.toLocaleDateString("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" })
            : String(d.getUTCDate());
      title = d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short", timeZone: "UTC" });
    }
    bars.push({
      key: trKey(startMs, bucket),
      label,
      title,
      value: byKey.get(bucket === "hour" ? h : trKey(startMs, bucket)) || 0,
      future: startMs > now,
    });
    if (bucket === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else if (bucket === "hour") cursor.setUTCHours(cursor.getUTCHours() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return bars;
}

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

function fullName(u) {
  const n = `${u.first_name || ""} ${u.last_name || ""}`.trim();
  return n || u.email || "İsimsiz";
}

const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

export default function AnalyticsPanel() {
  const toast = useToast();
  const [sel, setSel] = useState({ unit: "week", offset: 0 });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  // Grafik / etiketler yüklenen verinin aralığıyla çizilir (yükleme sürerken
  // eski veri yeni aralığın sütunlarına dökülmesin); seçici anında güncellenir.
  const selected = resolveRange(sel);
  const period = data?.range || selected;
  const selKey = JSON.stringify(sel);

  // Dönemler arasında hızlı geçişte geç dönen eski istek yenisini ezmesin.
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    const range = resolveRange(sel);
    const cur = { from: iso(range.from), to: iso(range.to) };
    const prev = { from: iso(range.prev.from), to: iso(range.prev.to) };
    // Uygulamaya giren tekil kişi (supabase/analytics_app_opens.sql): seçili
    // dönem + önceki dönemin aynı dilimi (kişi başı bir kez).
    const opens = (r) => supabase.rpc("analytics_app_opens", { p_from: r.from, p_to: r.to });
    const [sum, prevSum, ser, hours, top, games, blog, staff, prevStaff, op, prevOp, acq] = await Promise.all([
      supabase.rpc("analytics_summary", { p_from: cur.from, p_to: cur.to }),
      supabase.rpc("analytics_summary", { p_from: prev.from, p_to: prev.to }),
      range.bucket === "hour"
        ? Promise.resolve({ data: [] })
        : supabase.rpc("analytics_series", {
            p_bucket: range.bucket,
            p_from: cur.from,
            p_to: cur.to,
          }),
      supabase.rpc("analytics_hourly", { p_from: cur.from, p_to: cur.to }),
      supabase.rpc("analytics_top_users", { p_from: cur.from, p_to: cur.to, p_limit: 5 }),
      supabase.rpc("analytics_games_detail", { p_from: cur.from, p_to: cur.to }),
      supabase.rpc("analytics_blog_detail", { p_from: cur.from, p_to: cur.to }),
      // Personel başına QR okutma (supabase/staff_scans.sql)
      supabase.rpc("analytics_staff", { p_from: cur.from, p_to: cur.to }),
      supabase.rpc("analytics_staff", { p_from: prev.from, p_to: prev.to }),
      opens(cur),
      opens(prev),
      // Kayıt / kurulum / cihaz (supabase/app_installs.sql)
      supabase.rpc("analytics_acquisition", {
        p_from: cur.from,
        p_to: cur.to,
        p_prev_from: prev.from,
        p_prev_to: prev.to,
        p_bucket: range.bucket,
      }),
    ]);
    // RPC yoksa (SQL çalıştırılmadıysa) / yetki yoksa → null, alan "—" gösterir
    if (id !== reqId.current) return;
    const okOpen = (r) => (!r || r.error || r.data?.error ? null : r.data);
    setLoading(false);

    const err = sum.error || ser.error || hours.error || top.error;
    if (err || sum.data?.error) {
      toast.error(
        sum.data?.error ? "Bu sayfa için yönetici yetkisi gerekli." : "Analiz yüklenemedi: " + err.message,
      );
      setData(null);
      return;
    }
    setData({
      range,
      s: sum.data || {},
      p: prevSum.error || prevSum.data?.error ? null : prevSum.data,
      series: ser.data || [],
      hourly: hours.data || [],
      top: top.data || [],
      // Oyun detayı ana sayıları bozmasın: hata/yetki yoksa bölüm boş kalır.
      games: games.error || games.data?.error ? null : games.data,
      // Blog da aynı kural: RPC yoksa (SQL çalıştırılmadıysa) bölüm uyarı gösterir.
      blog: blog.error || blog.data?.error ? null : blog.data,
      staff: staff.error || staff.data?.error ? null : staff.data,
      prevStaff: prevStaff.error || prevStaff.data?.error ? null : prevStaff.data,
      opens: okOpen(op),
      acquisition: okOpen(acq),
      acqRange: cur,
      // Sayım başlangıcından (counted_from) önceki dönemle kıyas yapılmaz
      prevOpens:
        okOpen(op)?.counted_from && new Date(prev.to) <= new Date(okOpen(op).counted_from)
          ? null
          : okOpen(prevOp),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);

  useEffect(() => {
    load();
  }, [load]);

  // ← / → dönemi kaydırır (yazı alanında ya da takvim açıkken değil)
  useEffect(() => {
    const onKey = (e) => {
      if (pickerOpen || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") setSel((v) => shiftSel(v, -1));
      if (e.key === "ArrowRight") setSel((v) => (canShiftNext(v) ? shiftSel(v, 1) : v));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen]);

  const bars = useMemo(() => (data ? buildBars(data.range, data.series, data.hourly) : []), [data]);
  const maxBar = bars.reduce((m, b) => Math.max(m, b.value), 0);

  // En yoğun saat — personel planı için tek cümle.
  const peakHour = useMemo(() => {
    if (!data?.hourly?.length) return null;
    const best = data.hourly.reduce((a, b) => (Number(b.scans) > Number(a.scans) ? b : a));
    if (!Number(best.scans)) return null;
    const h = Number(best.hour);
    return `${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00`;
  }, [data]);

  const s = data?.s || {};
  const p = data?.p;
  const kpis = [
    { key: "scans", label: "Satılan kahve", hint: "QR okutma" },
    { key: "unique_users", label: "Gelen müşteri", hint: "farklı kişi" },
    { key: "new_users", label: "Yeni üye", hint: "uygulamaya kaydolan" },
    { key: "free_given", label: "Ücretsiz kahve", hint: "kullanılan ikram" },
  ];

  const usage = [
    { icon: "🎮", label: "Oyun oynayan", value: s.game_players, prev: p?.game_players },
    { icon: "🔮", label: "Fal baktıran", value: s.fal_readers, prev: p?.fal_readers },
  ];

  // Oyun başına tur + oyuncu. Oynanmamış oyunlar da 0 ile listelenir
  // (hiç görünmemesi "veri yok" ile "kimse oynamadı"yı ayırt ettirmiyordu).
  const gameRows = useMemo(() => {
    const byKey = new Map((data?.games?.games || []).map((g) => [g.game, g]));
    const rows = Object.keys(GAMES).map((key) => ({
      key,
      ...GAMES[key],
      plays: Number(byKey.get(key)?.plays) || 0,
      players: Number(byKey.get(key)?.players) || 0,
    }));
    const total = rows.reduce((t, r) => t + r.plays, 0);
    return rows
      .map((r) => ({ ...r, share: total ? Math.round((r.plays / total) * 100) : 0 }))
      .sort((a, b) => b.plays - a.plays || b.players - a.players);
  }, [data]);
  const maxPlays = gameRows[0]?.plays || 0;

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Analiz</h1>
          <p className="page-sub">Seçtiğin dönemde kafede ve uygulamada neler oldu.</p>
        </div>
      </div>

      {/* Dönem: hazır çipler + ◀ seçili aralık ▶ (takvim açar) */}
      <div className="an-toolbar">
        <div className="an-presets" role="group" aria-label="Hazır dönemler">
          {PRESETS.map((x) => (
            <button
              key={x.label}
              className={"chip" + (sameSel(x.sel(), sel) ? " on" : "")}
              onClick={() => setSel(x.sel())}
            >
              {x.label}
            </button>
          ))}
        </div>

        <div className="an-nav-wrap">
          <div className="an-nav">
            <button
              className="an-nav-step"
              onClick={() => setSel((v) => shiftSel(v, -1))}
              title="Önceki dönem (←)"
              aria-label="Önceki dönem"
            >
              ‹
            </button>
            <button
              className={"an-nav-trigger" + (pickerOpen ? " open" : "")}
              onClick={() => setPickerOpen((o) => !o)}
              aria-haspopup="dialog"
              aria-expanded={pickerOpen}
              title="Tarih ya da aralık seç"
            >
              <span className="an-nav-ico" aria-hidden>📅</span>
              <span className="an-nav-txt">
                <b>{selected.label}</b>
                {selected.hint && <small>{selected.hint}</small>}
              </span>
              <span className="an-nav-caret" aria-hidden>▾</span>
            </button>
            <button
              className="an-nav-step"
              onClick={() => setSel((v) => shiftSel(v, 1))}
              disabled={!canShiftNext(sel)}
              title="Sonraki dönem (→)"
              aria-label="Sonraki dönem"
            >
              ›
            </button>
          </div>
          <button className="an-nav-step an-refresh" onClick={load} disabled={loading} title="Yenile" aria-label="Yenile">
            {loading ? "…" : "↻"}
          </button>

          {pickerOpen && (
            <DateRangePicker
              value={sel.unit ? { from: trKey(selected.from, "day"), to: trKey(Math.min(selected.end, Date.now()) - 1, "day") } : sel}
              max={todayYmd()}
              shortcuts={SHORTCUTS.map((x) => ({
                label: x.label,
                onPick: () => {
                  setSel(x.sel());
                  setPickerOpen(false);
                },
              }))}
              onApply={(v) => {
                setSel(v);
                setPickerOpen(false);
              }}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
      </div>

      {/* 0) Uygulamaya giren — seçili dönemde farklı kişi (kişi başı bir kez) */}
      <div className="stat-card an-today">
        <div className="an-today-main">
          <div className="stat-card-lbl">📱 {period.label} uygulamaya giren</div>
          <div className="stat-card-val">
            {loading || !data
              ? "…"
              : !data.opens || new Date(data.opens.counted_from) > new Date()
                ? "—"
                : `${fmt(data.opens.users)} kişi`}
          </div>
          <div className="an-kpi-foot">
            {!loading && data?.opens && (
              <Trend cur={data.opens.users} prev={data.prevOpens ? data.prevOpens.users : null} />
            )}
            <span>
              {data?.opens && new Date(data.opens.counted_from) > new Date()
                ? `Sayım ${new Date(data.opens.counted_from).toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}'de başlıyor`
                : data?.opens
                ? `${data.prevOpens ? `${period.vs} (aynı süreyle) · ` : ""}dönem içinde her kişi bir kez sayılır${
                    data.opens.counted_from
                      ? ` · ${new Date(data.opens.counted_from).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}'den beri`
                      : ""
                  }`
                : !loading && data ? "veri yok — supabase/analytics_app_opens.sql çalıştırılmalı" : "farklı kişi"}
            </span>
          </div>
        </div>
        {!loading && data?.opens && (
          <div className="an-today-split">
            <span className="an-pill">iOS {fmt(data.opens.ios)}</span>
            <span className="an-pill">Android {fmt(data.opens.android)}</span>
          </div>
        )}
      </div>

      {/* 1) Dört ana sayı */}
      <div className="stat-cards an-kpis">
        {kpis.map((k) => (
          <div className="stat-card" key={k.key}>
            <div className="stat-card-lbl">{k.label}</div>
            <div className="stat-card-val">{loading || !data ? "…" : fmt(s[k.key])}</div>
            <div className="an-kpi-foot">
              {!loading && data && <Trend cur={s[k.key]} prev={p ? p[k.key] ?? 0 : null} />}
              <span>{p ? period.vs : k.hint}</span>
            </div>
          </div>
        ))}
      </div>

      {/* 2) Tek grafik: satış */}
      <div className="analytics-block">
        <div className="an-block-head">
          <div className="block-title" style={{ margin: 0 }}>
            {period.bucket === "hour" ? "Saat saat satış" : period.bucket === "month" ? "Ay ay satış" : "Gün gün satış"}
          </div>
          {peakHour && <span className="an-pill">En yoğun saat: {peakHour}</span>}
        </div>
        {loading ? (
          <div className="chart-empty">Yükleniyor…</div>
        ) : !maxBar ? (
          <div className="chart-empty">Bu dönemde satış yok.</div>
        ) : (
          <div className="chart an-chart">
            <div className="chart-bars">
              {bars.map((b, i) => (
                <div className={"chart-col" + (b.future ? " an-future" : "")} key={b.key}>
                  <div className="chart-stack" title={`${b.title}: ${fmt(b.value)} kahve`}>
                    <div
                      className="chart-bar scans an-bar"
                      style={{ height: `${(b.value / maxBar) * 100}%` }}
                    >
                      {/* Az sütunda değer çubuğun üstünde; kalabalıkta yalnız tooltip. */}
                      {b.value > 0 && bars.length <= 14 && (
                        <span className="an-bar-val">{fmt(b.value)}</span>
                      )}
                    </div>
                  </div>
                  <div className="chart-xlabel">
                    {i % Math.ceil(bars.length / 12) === 0 ? b.label : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Personel — kim kaç QR okuttu, kaç yeni müşteri kazandırdı */}
      <StaffInsights
        data={data?.staff}
        prev={data?.prevStaff}
        loading={loading}
        periodVs={period.vs}
      />


      {/* 3) İki liste yan yana */}
      <div className="an-two">
        <div className="analytics-block">
          <div className="block-title">En sadık müşteriler</div>
          {loading ? (
            <div className="chart-empty">Yükleniyor…</div>
          ) : !data?.top.length ? (
            <div className="chart-empty">Bu dönemde okutma yok.</div>
          ) : (
            <div className="an-list">
              {data.top.map((u, i) => (
                <div className="an-li" key={u.user_id}>
                  <span className="an-li-rank">{["🥇", "🥈", "🥉"][i] || i + 1}</span>
                  <span className="an-li-name">{fullName(u)}</span>
                  <b className="an-li-val">{fmt(u.scans)} kahve</b>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="analytics-block">
          <div className="block-title">Uygulama kullanımı</div>
          {loading ? (
            <div className="chart-empty">Yükleniyor…</div>
          ) : (
            <div className="an-list">
              {usage.map((u) => (
                <div className="an-li" key={u.label}>
                  <span className="an-li-rank">{u.icon}</span>
                  <span className="an-li-name">{u.label}</span>
                  <b className="an-li-val">
                    {fmt(u.value)} kişi <Trend cur={u.value} prev={p ? u.prev ?? 0 : null} />
                  </b>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Kayıtlar — iOS / Android, dönem + tüm zamanlar (components/AcquisitionInsights.jsx) */}
      <AcquisitionInsights
        detail={data?.acquisition}
        loading={loading}
        range={data?.acqRange}
        bucket={period.bucket}
        minCols={bars.length || 1}
        periodVs={period.vs}
      />

      {/* 4) Oyunlar — oturum payı + oyuncu sayısı, altında seçili oyunun detayı */}
      <div className="analytics-block an-games-block">
        <div className="an-block-head">
          <div className="block-title" style={{ margin: 0 }}>Oyunlar</div>
          <Link className="an-note-link" to="/ayarlar?sekme=games">
            Kazananlar ve ödüller →
          </Link>
        </div>
        {loading ? (
          <div className="chart-empty">Yükleniyor…</div>
        ) : (
          <div className="an-list">
            <div className="an-game an-game-head">
              <span />
              <span>Oyun</span>
              <span>Tur</span>
              <span>Oyuncu</span>
            </div>
            {gameRows.map((g, i) => (
              <div className="an-game" key={g.key}>
                <span className="an-li-rank">{g.emoji}</span>
                <div className="an-game-main">
                  <div className="an-game-name">
                    {g.name}
                    {i === 0 && g.plays > 0 && <span className="an-badge">en çok oynanan</span>}
                  </div>
                  <div className="an-game-bar">
                    <div
                      className="an-game-fill"
                      style={{ width: `${maxPlays ? (g.plays / maxPlays) * 100 : 0}%` }}
                    />
                  </div>
                </div>
                <div className="an-game-num">
                  <b>{fmt(g.plays)}</b>
                  <span>%{g.share}</span>
                </div>
                <div className="an-game-num">
                  <b>{fmt(g.players)}</b>
                  <span>kişi</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <GameInsights detail={data?.games} loading={loading} />
      </div>

      {/* 5) Blog — giriş, okunma oranı, süre, derinlik, çıkış (components/BlogInsights.jsx) */}
      <BlogInsights detail={data?.blog} loading={loading} />

      {/* AI analiz + admin onaylı kampanyalar (components/AiCampaigns.jsx) */}
      <AiCampaigns />
    </div>
  );
}
