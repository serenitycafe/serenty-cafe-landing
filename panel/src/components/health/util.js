import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { itemText } from "../../lib/loyaltyItem";
import { useToast } from "../Toast.jsx";

// =============================================================================
// Uygulama Sağlığı — ortak yardımcılar (biçimlendirme, etiketler, RPC kancası)
// =============================================================================
// Tüm sayılar supabase/app_health_panel.sql RPC'lerinden gelir. Burada hiçbir
// değer uydurulmaz: null → "—", boş dizi → boş durum.

const TZ = "Europe/Istanbul";
const TR_OFFSET_MS = 3 * 60 * 60 * 1000; // Türkiye sabit UTC+3
const DAY_MS = 24 * 60 * 60 * 1000;

export const isNum = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
export const fmt = (n) => (isNum(n) ? Number(n).toLocaleString("tr-TR") : "—");
export const fmtMs = (n) => (isNum(n) ? `${Number(n).toLocaleString("tr-TR")} ms` : "—");
export const fmtPct = (n, digits = 2) =>
  isNum(n) ? "%" + Number(n).toLocaleString("tr-TR", { maximumFractionDigits: digits }) : "—";

export const fmtDateTime = (v, opts = {}) =>
  v
    ? new Date(v).toLocaleString("tr-TR", {
        timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...opts,
      })
    : "—";
export const fmtTime = (v) =>
  v == null
    ? "—"
    : new Date(v).toLocaleTimeString("tr-TR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" });
// "YYYY-MM-DD" gün anahtarı → "12 Eki Pzt"
export const fmtDayKey = (ymd, opts) =>
  ymd
    ? new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`).toLocaleDateString("tr-TR", {
        timeZone: "UTC", day: "numeric", month: "short", ...opts,
      })
    : "—";

// TR takvim günü "YYYY-MM-DD"
export const trYmd = (ms) => new Date(ms + TR_OFFSET_MS).toISOString().slice(0, 10);
export const todayYmd = () => trYmd(Date.now());
export const ymdAdd = (ymd, n) => trYmd(Date.parse(`${ymd}T00:00:00Z`) - TR_OFFSET_MS + n * DAY_MS);
export const dayStartMs = (ymd) => Date.parse(`${ymd}T00:00:00Z`) - TR_OFFSET_MS;

// "bugün 14:21", "dün 03:17", "12 Eki 03:17"
export function fmtRel(v) {
  if (!v) return "—";
  const ms = new Date(v).getTime();
  const d = trYmd(ms);
  const hm = new Date(ms).toLocaleTimeString("tr-TR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  if (d === todayYmd()) return `bugün ${hm}`;
  if (d === ymdAdd(todayYmd(), -1)) return `dün ${hm}`;
  return fmtDateTime(v);
}

// --- Etiketler -----------------------------------------------------------------
export const SEVERITY = {
  critical: { label: "Kritik", cls: "ah-crit" },
  error: { label: "Hata", cls: "ah-warn" },
  warning: { label: "Uyarı", cls: "ah-neutral" },
};
export const STATUS = {
  new: { label: "Yeni", cls: "ah-info" },
  investigating: { label: "İnceleniyor", cls: "ah-warn" },
  resolved: { label: "Çözüldü", cls: "ah-ok" },
  regressed: { label: "Tekrar ortaya çıktı", cls: "ah-crit" },
  ignored: { label: "Yok sayıldı", cls: "ah-neutral" },
};
export const STATUS_KEYS = ["new", "investigating", "resolved", "regressed", "ignored"];

const CATEGORY = {
  js: "JavaScript", native: "Native çökme", crash: "Çökme", api: "API", network: "Ağ",
  timeout: "Zaman aşımı", auth: "Oturum", edge: "Edge function", db: "Veritabanı",
  realtime: "Realtime", storage: "Depolama", game: "Oyun", render: "Arayüz", promise: "Promise",
  asset: "Varlık yükleme", audio: "Ses", push: "Bildirim", qr: "QR", ota: "OTA güncelleme",
  anr: "Donma (ANR)", memory: "Bellek", freeze: "Donma / takılma", perf: "Performans",
  loyalty: "Sadakat", oom: "Bellek yetersizliği", gift: "Hediye",
};
export const catLabel = (c) => (c ? CATEGORY[c] || c : "—");

// Olay türü → okunur ad (teknik kod yanında gösterilir).
const KIND = {
  js_fatal: "JS çökmesi", js_error: "JS hatası", render_error: "Arayüz (render) hatası",
  unhandled_promise: "Yakalanmamış promise", native_crash: "Native çökme", java_exception: "Java/Kotlin çökmesi",
  objc_exception: "Objective-C istisnası", anr: "Uygulama yanıt vermiyor (ANR)", hang: "iOS donması",
  watchdog: "iOS izleyici sonlandırdı", oom: "Bellek yetersizliği (ön planda)", unclean_exit: "Beklenmedik kapanma",
  js_hang: "JS thread donması", ui_freeze: "Oyun kare donması", cpu_exception: "Aşırı CPU", http_error: "Sunucu / şema hatası",
  issue: "Beklenmeyen durum", init_failure: "Başlatma hatası", exit_other: "Diğer çıkış",
  op_failure: "İşlem başarısız", op_uncertain: "İşlem sonucu belirsiz", asset_load: "Oyun yüklenemedi",
};
export const kindLabel = (k) => (k ? KIND[k] || k : "—");

export const PLATFORM = { android: "Android", ios: "iOS" };
export const platLabel = (p) => (p ? PLATFORM[p] || p : "—");

export const OPS = {
  qr_earn: "QR yaprak",
  get qr_redeem_free() { return itemText("Ücretsiz {urun} kullanımı"); },
  qr_coupon: "Çark kuponu kullanımı",
  gift_send: "Hediye gönderme",
  gift_lookup: "Hediye alıcı arama",
  score_submit: "Skor gönderimi",
  wheel_spin: "Günün Çarkı",
};
export const opLabel = (o) => OPS[o] || o || "—";

// Crash-free durumu — renk + METİN (yalnız renkle anlatılmaz).
export function crashFreeState(rate, sampleOk, n) {
  if (!isNum(rate)) return { label: "Veri yok", cls: "ah-neutral" };
  if (sampleOk === false) return { label: `Yetersiz veri (n=${fmt(n)})`, cls: "ah-neutral" };
  const r = Number(rate);
  if (r >= 99.5) return { label: "Sağlıklı", cls: "ah-ok" };
  if (r >= 98) return { label: "Uyarı", cls: "ah-warn" };
  return { label: "Kritik", cls: "ah-crit" };
}

// --- Hata metni -------------------------------------------------------------
const isMissingFn = (err) =>
  !!err &&
  (err.code === "PGRST202" || err.code === "42883" || /does not exist|could not find the function/i.test(err.message || ""));

export function errText(err) {
  const m = err?.message || String(err || "");
  if (/yetki yok/i.test(m) || err?.code === "42501") return "Bu modül için yetkiniz yok";
  return m;
}

/** Filtre nesnesinden RPC'nin `p` jsonb'si (boş anahtarlar atılır). */
export function buildP(f, extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries({ ...f, ...extra })) {
    if (v !== undefined && v !== null && v !== "") out[k] = v;
  }
  return out;
}

/**
 * RPC kancası — AnalyticsPanel'deki reqId kalıbı: hızlı filtre değişiminde geç
 * dönen eski yanıt yenisini ezmez.
 *   const { data, loading, missing, reload } = useRpc("app_health_perf", { p }, "Performans");
 * missing: fonksiyon henüz yok (SQL uygulanmadı) → toast yerine boş durum.
 */
export function useRpc(name, args, label, { enabled = true, quietMissing = false } = {}) {
  const toast = useToast();
  const [state, setState] = useState({ data: null, loading: enabled, missing: false, error: null });
  const reqId = useRef(0);
  const key = JSON.stringify(args);

  const load = useCallback(async () => {
    if (!enabled) return;
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true }));
    const { data, error } = await supabase.rpc(name, JSON.parse(key));
    if (id !== reqId.current) return;
    if (error) {
      const missing = isMissingFn(error);
      if (!(missing && quietMissing)) toast.error(`${label} yüklenemedi: ${errText(error)}`);
      setState({ data: null, loading: false, missing, error });
      return;
    }
    setState({ data, loading: false, missing: false, error: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, reload: load };
}

/** Edge function çağrısı (StudentVerificationPanel callFn kalıbı). */
export async function callHealthFn(fn, body) {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context?.json?.();
      if (j?.error || j?.message) msg = j.error || j.message;
    } catch {
      /* gövde JSON değil — genel mesaj kalır */
    }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  if (data?.success === false) throw new Error(data.message || "İşlem başarısız");
  return data;
}

export const arr = (v) => (Array.isArray(v) ? v : []);
