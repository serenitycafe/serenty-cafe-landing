import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { can, usePanelAccess } from "../lib/panelAccess";
import { downloadCsv } from "../lib/format";
import { eventKind } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import DateRangePicker from "../components/DateRangePicker.jsx";
import StaffInsights, { useStaffAnalytics } from "../components/StaffInsights.jsx";
import AiCampaigns from "../components/AiCampaigns.jsx";
import GameInsights from "../components/GameInsights.jsx";
import AcquisitionInsights from "../components/AcquisitionInsights.jsx";
import BlogInsights from "../components/BlogInsights.jsx";
import { useFalStats } from "../lib/useFalStats";
import "../styles/AnalyticsPanel.css";
import { useLoyaltyItem } from "../lib/loyaltyItem";

// =============================================================================
// Analiz — işletmenin nabzı, tek bakışta (Koordinat Analiz sayfasının birebiri)
// =============================================================================
// Dönem: hazır seçenekler (bugün, dün, bu/geçen hafta, son 7/30 gün, bu/geçen ay,
// bu yıl) + serbest tarih aralığı. Kıyas ("düne göre ▲ %12") önceki dönemin AYNI
// SÜRESİYLE yapılır.
//
// Serenity verisi (serentycafe-app/supabase/migrations/20261210100600_admin.sql):
//   analytics_summary / analytics_series / analytics_hourly / analytics_top_customers /
//   analytics_tiers           → "analytics" modülü
//   dashboard_overview        → "dashboard" modülü (günün özeti, bekleyen işler)
//   admin_game_overview       → "games" ya da "analytics"
//   admin_wheel_overview      → "wheel" ya da "analytics"
//   app_events (session_start) → "analytics" (uygulamaya giren kişi)
// Yalnız "dashboard" yetkisi olan personel yalnız günün özetini görür.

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
// Serenity: analytics_series günlük satır döndürür ({ day, stamps … }); ay
// görünümünde günler aya toplanır. hourly = saat başına toplanmış [{ hour, stamps }].
function buildBars(range, series, hourly) {
  const { bucket } = range;
  const byKey = new Map();
  if (bucket === "hour") hourly.forEach((r) => byKey.set(Number(r.hour), Number(r.stamps) || 0));
  else
    series.forEach((r) => {
      const k = bucket === "month" ? String(r.day).slice(0, 7) : String(r.day).slice(0, 10);
      byKey.set(k, (byKey.get(k) || 0) + (Number(r.stamps) || 0));
    });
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

const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

// Oyun kimliği → panelde gösterilen emoji (uygulamadaki ikonların karşılığı).
const GAME_EMOJI = { "spoon-hit": "🥄", parrot: "🦜", stack: "☕", "jet-barista": "🚀" };
// Seviye ikonu (uygulama ikon adı) → emoji
const TIER_EMOJI = {
  sprout: "🌱", leaf: "🍃", tree: "🌳", "pine-tree": "🌲", coffee: "☕", star: "⭐", gem: "💎",
  crown: "👑", trophy: "🏆", medal: "🏅", sparkles: "✨", flame: "🔥",
};
const WEEKDAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];

// Uygulamaya giren tekil kişi: app_events "session_start" (uygulama, oturum açıkken
// her açılışta yazar). Satır sınırına takılmamak için sayfa sayfa okunur.
const OPEN_PAGE = 1000;
const OPEN_MAX_PAGES = 20;
async function fetchOpens(fromIso, toIso) {
  const users = new Map();
  let truncated = false;
  for (let i = 0; i < OPEN_MAX_PAGES; i++) {
    const { data, error } = await supabase
      .from("app_events")
      .select("user_id, platform")
      .eq("name", "session_start")
      .gte("created_at", fromIso)
      .lt("created_at", toIso)
      .order("id", { ascending: true })
      .range(i * OPEN_PAGE, (i + 1) * OPEN_PAGE - 1);
    if (error) return null;
    (data || []).forEach((r) => r.user_id && !users.has(r.user_id) && users.set(r.user_id, r.platform));
    if (!data || data.length < OPEN_PAGE) break;
    if (i === OPEN_MAX_PAGES - 1) truncated = true;
  }
  let ios = 0;
  let android = 0;
  users.forEach((pf) => (pf === "ios" ? ios++ : pf === "android" ? android++ : 0));
  return { users: users.size, ios, android, truncated };
}

const ok = (r) => (!r || r.error ? null : r.data);

export default function AnalyticsPanel() {
  const item = useLoyaltyItem();
  const toast = useToast();
  const access = usePanelAccess();
  const canAnalytics = can(access, "analytics");
  const canDashboard = can(access, "dashboard");
  const [sel, setSel] = useState({ unit: "week", offset: 0 });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [dash, setDash] = useState(null);

  // Grafik / etiketler yüklenen verinin aralığıyla çizilir (yükleme sürerken
  // eski veri yeni aralığın sütunlarına dökülmesin); seçici anında güncellenir.
  const selected = resolveRange(sel);
  const period = data?.range || selected;
  // Personel başına işlem (analytics_staff) — yüklenen dönemle aynı aralık.
  const staffStats = useStaffAnalytics(canAnalytics ? data?.range || null : null);
  const selKey = JSON.stringify(sel);

  // Dönemler arasında hızlı geçişte geç dönen eski istek yenisini ezmesin.
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    const range = resolveRange(sel);
    // Serenity RPC'leri aralığı iki uç dahil (between) sayar → [from, to) için 1 ms geri.
    const cur = { from: iso(range.from), to: iso(range.to - 1) };
    const prev = { from: iso(range.prev.from), to: iso(Math.max(range.prev.from, range.prev.to - 1)) };
    const none = Promise.resolve(null);
    const [dashRes, sum, prevSum, ser, hours, top, tiers, tierNames, games, wheel, op, prevOp] = await Promise.all([
      canDashboard ? supabase.rpc("dashboard_overview") : none,
      canAnalytics ? supabase.rpc("analytics_summary", { p_from: cur.from, p_to: cur.to }) : none,
      canAnalytics ? supabase.rpc("analytics_summary", { p_from: prev.from, p_to: prev.to }) : none,
      canAnalytics && range.bucket !== "hour"
        ? supabase.rpc("analytics_series", { p_from: cur.from, p_to: cur.to })
        : Promise.resolve({ data: [] }),
      canAnalytics ? supabase.rpc("analytics_hourly", { p_from: cur.from, p_to: cur.to }) : none,
      canAnalytics ? supabase.rpc("analytics_top_customers", { p_from: cur.from, p_to: cur.to, p_limit: 5 }) : none,
      canAnalytics ? supabase.rpc("analytics_tiers") : none,
      canAnalytics ? supabase.from("tiers").select("id, name, icon, min_coffee").order("min_coffee") : none,
      // Oyun raporu aylıktır: seçili dönemin son ayı.
      canAnalytics
        ? supabase.rpc("admin_game_overview", { p_month: trKey(Math.max(range.from, range.to - 1), "month") + "-01" })
        : none,
      canAnalytics ? supabase.rpc("admin_wheel_overview", { p_from: cur.from, p_to: cur.to }) : none,
      canAnalytics ? fetchOpens(cur.from, iso(range.to)) : none,
      canAnalytics ? fetchOpens(prev.from, iso(range.prev.to)) : none,
    ]);
    if (id !== reqId.current) return;
    setLoading(false);

    setDash(ok(dashRes));
    if (dashRes?.error && !canAnalytics) toast.error("Günün özeti yüklenemedi: " + dashRes.error.message);
    if (!canAnalytics) {
      setData(null);
      return;
    }
    const err = sum?.error || ser?.error || hours?.error || top?.error;
    if (err) {
      toast.error(err.code === "42501" ? "Bu sayfa için analiz yetkisi gerekli." : "Analiz yüklenemedi: " + err.message);
      setData(null);
      return;
    }
    // Saatlik veri gün × saat gelir → günün saatine ve haftanın gününe topla.
    const byHour = new Map();
    const byDow = new Map();
    (hours.data || []).forEach((r) => {
      byHour.set(Number(r.hour), (byHour.get(Number(r.hour)) || 0) + (Number(r.stamps) || 0));
      byDow.set(Number(r.dow), (byDow.get(Number(r.dow)) || 0) + (Number(r.stamps) || 0));
    });
    setData({
      range,
      s: sum.data || {},
      p: ok(prevSum),
      series: ser.data || [],
      hourly: [...byHour].map(([hour, stamps]) => ({ hour, stamps })),
      dow: [...byDow].map(([dow, stamps]) => ({ dow, stamps })),
      top: top.data || [],
      tiers: ok(tiers),
      tierNames: ok(tierNames) || [],
      games: ok(games),
      wheel: ok(wheel),
      opens: op,
      prevOpens: prevOp,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, canAnalytics, canDashboard]);

  useEffect(() => {
    load();
  }, [load]);

  // ← / → dönemi kaydırır (yazı alanında ya da takvim açıkken değil)
  useEffect(() => {
    if (!canAnalytics) return undefined;
    const onKey = (e) => {
      if (pickerOpen || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") setSel((v) => shiftSel(v, -1));
      if (e.key === "ArrowRight") setSel((v) => (canShiftNext(v) ? shiftSel(v, 1) : v));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickerOpen, canAnalytics]);

  const bars = useMemo(() => (data ? buildBars(data.range, data.series, data.hourly) : []), [data]);
  const maxBar = bars.reduce((m, b) => Math.max(m, b.value), 0);

  // En yoğun saat — personel planı için tek cümle.
  const peakHour = useMemo(() => {
    if (!data?.hourly?.length) return null;
    const best = data.hourly.reduce((a, b) => (Number(b.stamps) > Number(a.stamps) ? b : a));
    if (!Number(best.stamps)) return null;
    const h = Number(best.hour);
    return `${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00`;
  }, [data]);

  // Yoğun saatler: 24 sütun (günün saati) + en yoğun gün
  const hourBars = useMemo(() => {
    const m = new Map((data?.hourly || []).map((r) => [Number(r.hour), Number(r.stamps) || 0]));
    return Array.from({ length: 24 }, (_, h) => ({
      key: h,
      label: h % 3 === 0 ? String(h).padStart(2, "0") : "",
      title: `${String(h).padStart(2, "0")}:00`,
      value: m.get(h) || 0,
    }));
  }, [data]);
  const maxHour = hourBars.reduce((m, b) => Math.max(m, b.value), 0);
  const peakDay = useMemo(() => {
    if (!data?.dow?.length) return null;
    const best = data.dow.reduce((a, b) => (b.stamps > a.stamps ? b : a));
    return best.stamps ? WEEKDAYS[best.dow - 1] : null;
  }, [data]);

  const s = data?.s || {};
  const fal = useFalStats(data?.range, canAnalytics);
  const p = data?.p;
  const today = dash?.today || {};
  const totals = dash?.totals || {};

  // Dört ana sayı. Yalnız günün özeti yetkisinde değerler dashboard_overview'dan gelir.
  const kpis = canAnalytics
    ? [
        { key: "stamps", label: `Satılan ${item.name}`, hint: "verilen yaprak" },
        { key: "buyers", label: "Gelen müşteri", hint: "farklı kişi" },
        { key: "new_users", label: "Yeni üye", hint: "uygulamaya kaydolan" },
        { key: "rewards_redeemed", label: `Ücretsiz ${item.name}`, hint: "kullanılan ikram" },
      ].map((k) => ({ ...k, value: s[k.key], prev: p ? p[k.key] ?? 0 : null }))
    : [
        { key: "stamps", label: `Satılan ${item.name}`, hint: "bugün verilen yaprak", value: today.stamps },
        { key: "customers", label: "Gelen müşteri", hint: "bugün, farklı kişi", value: today.customers },
        { key: "new_users", label: "Yeni üye", hint: "bugün kaydolan", value: today.new_users },
        { key: "redemptions", label: `Ücretsiz ${item.name}`, hint: "bugün kullanılan", value: today.redemptions },
      ].map((k) => ({ ...k, prev: null }));

  const usage = [
    { icon: "🎮", label: "Oyun oynayan", value: s.game_players, prev: p?.game_players, unit: "kişi" },
    { icon: "🔮", label: "Fal baktıran", value: fal.cur?.fal_readers, prev: fal.prev?.fal_readers, unit: "kişi" },
    { icon: "🎡", label: "Çark çevirme", value: s.spins, prev: p?.spins, unit: "kez" },
    { icon: "🎟️", label: "Kullanılan kupon", value: s.coupons_used, prev: p?.coupons_used, unit: "kupon" },
    { icon: "🎁", label: `${item.Name} hediyesi`, value: s.gifts, prev: p?.gifts, unit: item.name },
    { icon: "🤝", label: "Ödüllenen davet", value: s.referrals, prev: p?.referrals, unit: "kişi" },
    {
      icon: "💬",
      label: s.avg_rating ? `Görüş · ort. ${String(s.avg_rating).replace(".", ",")} / 5` : "Görüş",
      value: s.feedback,
      prev: p?.feedback,
      unit: "görüş",
    },
  ];

  // Seviye dağılımı — bugün itibarıyla aktif üyeler (seviye sırasıyla)
  const tierRows = useMemo(() => {
    if (!data?.tiers) return [];
    const names = data.tierNames || [];
    const rows = data.tiers.map((t) => {
      const i = names.findIndex((n) => n.id === t.tier);
      const meta = names[i];
      return {
        key: t.tier,
        order: i < 0 ? (t.tier === "none" ? -1 : 99) : i,
        name: t.tier === "none" ? "Seviyesiz" : meta?.name || t.tier,
        emoji: t.tier === "none" ? "·" : TIER_EMOJI[meta?.icon] || "🍃",
        hint: meta ? `${meta.min_coffee}+ ${item.name}` : "",
        users: Number(t.users) || 0,
      };
    });
    const total = rows.reduce((a, r) => a + r.users, 0);
    return rows
      .map((r) => ({ ...r, share: total ? Math.round((r.users / total) * 100) : 0 }))
      .sort((a, b) => a.order - b.order);
  }, [data, item]);
  const maxTier = tierRows.reduce((m, r) => Math.max(m, r.users), 0);

  // Oyun başına tur + oyuncu (seçili dönemin ayı). Oynanmamış oyunlar da 0 ile listelenir.
  const gameRows = useMemo(() => {
    const rows = (data?.games?.games || []).map((g) => ({
      key: g.id,
      name: g.name,
      emoji: GAME_EMOJI[g.id] || "🎮",
      plays: Number(g.plays) || 0,
      players: Number(g.players) || 0,
    }));
    const total = rows.reduce((t, r) => t + r.plays, 0);
    return rows
      .map((r) => ({ ...r, share: total ? Math.round((r.plays / total) * 100) : 0 }))
      .sort((a, b) => b.plays - a.plays || b.players - a.players);
  }, [data]);
  const maxPlays = gameRows[0]?.plays || 0;
  const gameMonth = data?.games?.month
    ? new Date(`${data.games.month}T12:00:00Z`).toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" })
    : "";

  // Çark: dilim başına kazanılan / kullanılan kupon (seçili dönem)
  const wheelRows = useMemo(
    () =>
      (data?.wheel?.by_prize || [])
        .map((w) => ({ key: w.prize_id, title: w.title, won: Number(w.won) || 0, used: Number(w.used) || 0 }))
        .sort((a, b) => b.won - a.won),
    [data]
  );
  const maxWon = wheelRows.reduce((m, r) => Math.max(m, r.won), 0);

  function exportCsv() {
    if (!data) return;
    const rows = data.series.filter((r) => String(r.day) >= trKey(data.range.from, "day") && String(r.day) <= trKey(data.range.to - 1, "day"));
    downloadCsv(`serenity-analiz-${trKey(data.range.from, "day")}_${trKey(data.range.to - 1, "day")}.csv`, rows, [
      { label: "Gün", key: "day" },
      { label: `Satılan ${item.name} (yaprak)`, key: "stamps" },
      { label: "Gelen müşteri", key: "buyers" },
      { label: "Yeni üye", key: "new_users" },
      { label: `Ücretsiz ${item.name}`, key: "redemptions" },
      { label: "Çark çevirme", key: "spins" },
      { label: "Kupon kullanımı", key: "coupons_used" },
    ]);
  }

  const busy = loading || (canAnalytics ? !data : !dash);
  const go = (module) => can(access, module);

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Analiz</h1>
          <p className="page-sub">
            {canAnalytics
              ? "Seçtiğin dönemde kafede ve uygulamada neler oldu."
              : `${new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} · günün özeti ve bekleyen işler.`}
          </p>
        </div>
        {!canAnalytics && (
          <button className="an-nav-step an-refresh" onClick={load} disabled={loading} title="Yenile" aria-label="Yenile">
            {loading ? "…" : "↻"}
          </button>
        )}
      </div>

      {/* Dönem: hazır çipler + ◀ seçili aralık ▶ (takvim açar) */}
      {canAnalytics && (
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
            <button
              className="an-nav-step an-refresh"
              onClick={exportCsv}
              disabled={loading || !data?.series?.length}
              title={data?.range?.bucket === "hour" ? "CSV günlük kırılım için 2+ günlük dönem seç" : "Günlük kırılımı CSV indir"}
              aria-label="CSV indir"
            >
              ⤓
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
      )}

      {/* 0) Uygulamaya giren — seçili dönemde farklı kişi (kişi başı bir kez) */}
      {canAnalytics && (
        <div className="stat-card an-today">
          <div className="an-today-main">
            <div className="stat-card-lbl">📱 {period.label} uygulamaya giren</div>
            <div className="stat-card-val">
              {busy ? "…" : !data.opens ? "—" : `${fmt(data.opens.users)}${data.opens.truncated ? "+" : ""} kişi`}
            </div>
            <div className="an-kpi-foot">
              {!busy && data.opens && (
                <Trend cur={data.opens.users} prev={data.prevOpens ? data.prevOpens.users : null} />
              )}
              <span>
                {!busy && data.opens
                  ? `${data.prevOpens ? `${period.vs} (aynı süreyle) · ` : ""}dönem içinde her kişi bir kez sayılır`
                  : !busy
                    ? "veri yok"
                    : "farklı kişi"}
              </span>
            </div>
          </div>
          {!busy && data.opens && (
            <div className="an-today-split">
              <span className="an-pill">iOS {fmt(data.opens.ios)}</span>
              <span className="an-pill">Android {fmt(data.opens.android)}</span>
            </div>
          )}
        </div>
      )}

      {/* 1) Dört ana sayı */}
      <div className="stat-cards an-kpis">
        {kpis.map((k) => (
          <div className="stat-card" key={k.key}>
            <div className="stat-card-lbl">{k.label}</div>
            <div className="stat-card-val">{busy ? "…" : fmt(k.value)}</div>
            <div className="an-kpi-foot">
              {!busy && canAnalytics && <Trend cur={k.value} prev={k.prev} />}
              <span>{canAnalytics && p ? period.vs : k.hint}</span>
            </div>
          </div>
        ))}
      </div>

      {canAnalytics && (
        <>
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
                      <div className="chart-stack" title={`${b.title}: ${fmt(b.value)} ${item.name}`}>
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
            data={staffStats.data}
            prev={staffStats.prev}
            loading={loading || staffStats.loading}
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
                    <div className="an-li" key={u.id}>
                      <span className="an-li-rank">{["🥇", "🥈", "🥉"][i] || i + 1}</span>
                      <span className="an-li-name" title={u.member_code ? `#${u.member_code}` : undefined}>
                        {u.name || "İsimsiz"}
                      </span>
                      <b className="an-li-val">{fmt(u.stamps)} {item.name}</b>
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
                    <div className="an-li" key={u.icon}>
                      <span className="an-li-rank">{u.icon}</span>
                      <span className="an-li-name">{u.label}</span>
                      <b className="an-li-val">
                        {fmt(u.value)} {u.unit} <Trend cur={u.value} prev={p ? u.prev ?? 0 : null} />
                      </b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Kayıtlar — iOS / Android, dönem + tüm zamanlar (components/AcquisitionInsights.jsx) */}
          <AcquisitionInsights period={data?.range} loading={loading} minCols={bars.length || 1} />

          {/* 4) Yoğun saatler + seviye dağılımı */}
          <div className="an-two an-gap">
            <div className="analytics-block">
              <div className="an-block-head">
                <div className="block-title" style={{ margin: 0 }}>Yoğun saatler</div>
                {peakDay && <span className="an-pill">En yoğun gün: {peakDay}</span>}
              </div>
              {loading ? (
                <div className="chart-empty">Yükleniyor…</div>
              ) : !maxHour ? (
                <div className="chart-empty">Bu dönemde satış yok.</div>
              ) : (
                <div className="chart an-chart an-chart-sm">
                  <div className="chart-bars">
                    {hourBars.map((b) => (
                      <div className="chart-col" key={b.key}>
                        <div className="chart-stack" title={`${b.title}: ${fmt(b.value)} ${item.name}`}>
                          <div className="chart-bar scans an-bar" style={{ height: `${(b.value / maxHour) * 100}%` }} />
                        </div>
                        <div className="chart-xlabel">{b.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="analytics-block">
              <div className="an-block-head">
                <div className="block-title" style={{ margin: 0 }}>Seviye dağılımı</div>
                {go("loyalty") && (
                  <Link className="an-note-link" to="/seviyeler">
                    Seviyeler →
                  </Link>
                )}
              </div>
              {loading ? (
                <div className="chart-empty">Yükleniyor…</div>
              ) : !tierRows.length ? (
                <div className="chart-empty">Henüz aktif üye yok.</div>
              ) : (
                <div className="an-list">
                  <div className="an-game an-game-head">
                    <span />
                    <span>Seviye · bugün</span>
                    <span>Üye</span>
                    <span>Pay</span>
                  </div>
                  {tierRows.map((t) => (
                    <div className="an-game" key={t.key}>
                      <span className="an-li-rank">{t.emoji}</span>
                      <div className="an-game-main">
                        <div className="an-game-name">
                          {t.name}
                          {t.hint && <span className="an-sub">{t.hint}</span>}
                        </div>
                        <div className="an-game-bar">
                          <div className="an-game-fill" style={{ width: `${maxTier ? (t.users / maxTier) * 100 : 0}%` }} />
                        </div>
                      </div>
                      <div className="an-game-num">
                        <b>{fmt(t.users)}</b>
                        <span>kişi</span>
                      </div>
                      <div className="an-game-num">
                        <b>%{t.share}</b>
                        <span>üye</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 5) Oyunlar — tur payı + oyuncu sayısı (ay bazında) */}
          <div className="analytics-block an-games-block">
            <div className="an-block-head">
              <div className="block-title" style={{ margin: 0 }}>
                Oyunlar{gameMonth ? ` · ${gameMonth}` : ""}
              </div>
              {go("games") && (
                <Link className="an-note-link" to="/ayarlar?sekme=games">
                  Kazananlar ve ödüller →
                </Link>
              )}
            </div>
            {loading ? (
              <div className="chart-empty">Yükleniyor…</div>
            ) : !gameRows.length ? (
              <div className="chart-empty">Oyun verisi yok.</div>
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
                        <div className="an-game-fill" style={{ width: `${maxPlays ? (g.plays / maxPlays) * 100 : 0}%` }} />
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
            <GameInsights range={data?.range} loading={loading} />
          </div>

          {/* 6) Günün Çarkı — dilim başına kazanılan / kullanılan kupon */}
          <div className="analytics-block an-games-block">
            <div className="an-block-head">
              <div className="block-title" style={{ margin: 0 }}>Günün Çarkı</div>
              <span className="an-head-end">
              {data?.wheel && (
                <span className="an-pill">
                  {fmt(data.wheel.spins)} çevirme · {fmt(data.wheel.spinners)} kişi
                </span>
              )}
              {go("wheel") && (
                <Link className="an-note-link" to="/ayarlar?sekme=wheel">
                  Çark ayarları →
                </Link>
              )}
              </span>
            </div>
            {loading ? (
              <div className="chart-empty">Yükleniyor…</div>
            ) : !wheelRows.length ? (
              <div className="chart-empty">Çark verisi yok.</div>
            ) : (
              <div className="an-list">
                <div className="an-game an-game-head">
                  <span />
                  <span>Dilim</span>
                  <span>Kazanılan</span>
                  <span>Kullanılan</span>
                </div>
                {wheelRows.map((w, i) => (
                  <div className="an-game" key={w.key}>
                    <span className="an-li-rank">🎟️</span>
                    <div className="an-game-main">
                      <div className="an-game-name">
                        {w.title}
                        {i === 0 && w.won > 0 && <span className="an-badge">en çok çıkan</span>}
                      </div>
                      <div className="an-game-bar">
                        <div className="an-game-fill" style={{ width: `${maxWon ? (w.won / maxWon) * 100 : 0}%` }} />
                      </div>
                    </div>
                    <div className="an-game-num">
                      <b>{fmt(w.won)}</b>
                      <span>kupon</span>
                    </div>
                    <div className="an-game-num">
                      <b>{fmt(w.used)}</b>
                      <span>%{w.won ? Math.round((w.used / w.won) * 100) : 0}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Journal — giriş, okunma oranı, süre, derinlik (components/BlogInsights.jsx) */}
          <BlogInsights range={data?.range} loading={loading} />

          {/* AI analiz + yönetici onaylı kampanyalar (components/AiCampaigns.jsx) */}
          <AiCampaigns />
        </>
      )}

      {/* Günün özeti ("dashboard" modülü): bugün + bekleyen işler + genel */}
      {canDashboard && (
        <div className="an-two an-gap">
          <div className="analytics-block">
            <div className="block-title">Bekleyen işler</div>
            {busy && !dash ? (
              <div className="chart-empty">Yükleniyor…</div>
            ) : !dash ? (
              <div className="chart-empty">Veri yok.</div>
            ) : (
              <div className="an-list">
                <div className="an-li">
                  <span className="an-li-rank">💬</span>
                  <span className="an-li-name">
                    {go("feedback") ? <Link to="/geri-bildirimler">Açık görüş &amp; öneri</Link> : "Açık görüş & öneri"}
                  </span>
                  <b className={"an-li-val" + (totals.open_feedback > 0 ? " an-warn" : "")}>{fmt(totals.open_feedback)}</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">{item.emoji}</span>
                  <span className="an-li-name">Kullanılmamış ücretsiz {item.name}</span>
                  <b className="an-li-val">{fmt(totals.open_rewards)}</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">🎟️</span>
                  <span className="an-li-name">
                    {go("wheel") ? <Link to="/ayarlar?sekme=wheel">Geçerli çark kuponu</Link> : "Geçerli çark kuponu"}
                  </span>
                  <b className="an-li-val">{fmt(totals.active_coupons)}</b>
                </div>
              </div>
            )}
          </div>

          <div className="analytics-block">
            <div className="block-title">{canAnalytics ? "Genel" : "Bugün uygulamada"}</div>
            {busy && !dash ? (
              <div className="chart-empty">Yükleniyor…</div>
            ) : !dash ? (
              <div className="chart-empty">Veri yok.</div>
            ) : canAnalytics ? (
              <div className="an-list">
                <div className="an-li">
                  <span className="an-li-rank">👥</span>
                  <span className="an-li-name">
                    {go("customers") ? <Link to="/mudavim">Aktif üye</Link> : "Aktif üye"}
                  </span>
                  <b className="an-li-val">{fmt(totals.customers)} kişi</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">📣</span>
                  <span className="an-li-name">Pazarlama izni veren</span>
                  <b className="an-li-val">{fmt(totals.marketing_consents)} kişi</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">📱</span>
                  <span className="an-li-name">
                    {go("notifications") ? <Link to="/bildirim-gonder">Push alabilen cihaz</Link> : "Push alabilen cihaz"}
                  </span>
                  <b className="an-li-val">{fmt(totals.push_devices)}</b>
                </div>
              </div>
            ) : (
              <div className="an-list">
                <div className="an-li">
                  <span className="an-li-rank">🎮</span>
                  <span className="an-li-name">Oyun oynayan</span>
                  <b className="an-li-val">{fmt(today.game_players)} kişi</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">🎡</span>
                  <span className="an-li-name">Çark çevirme</span>
                  <b className="an-li-val">{fmt(today.spins)} kez</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">🏷️</span>
                  <span className="an-li-name">Kullanılan kupon</span>
                  <b className="an-li-val">{fmt(today.coupons_used)}</b>
                </div>
                <div className="an-li">
                  <span className="an-li-rank">👥</span>
                  <span className="an-li-name">Aktif üye</span>
                  <b className="an-li-val">{fmt(totals.customers)} kişi</b>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Yalnız günün özeti yetkisinde: son hareketler */}
      {canDashboard && !canAnalytics && dash?.recent && (
        <div className="analytics-block an-games-block">
          <div className="an-block-head">
            <div className="block-title" style={{ margin: 0 }}>Son hareketler</div>
            {go("activity") && (
              <Link className="an-note-link" to="/kasa-hareketleri">
                Tümünü gör →
              </Link>
            )}
          </div>
          {!dash.recent.length ? (
            <div className="chart-empty">Henüz hareket yok.</div>
          ) : (
            <div className="an-list">
              {dash.recent.slice(0, 10).map((e) => (
                <div className="an-li" key={e.id}>
                  <span className="an-li-rank">{eventKind(e.kind).icon}</span>
                  <span className="an-li-name">
                    <b>{e.customer || "Müşteri"}</b> · {e.title}
                  </span>
                  <b className="an-li-val">
                    {new Date(e.created_at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })}
                  </b>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
