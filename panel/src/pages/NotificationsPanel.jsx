import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { invokeFn, errText } from "../lib/api";
import { fetchProfileNames } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { NOTIF_TYPES } from "../lib/constants";
import { uploadImage as uploadMedia } from "../lib/media";
import { useToast } from "../components/Toast.jsx";
import { PUSH_TARGETS, buildLaunchUrl, parseLaunchUrl } from "../lib/pushTargets";
import "../styles/NotificationsPanel.css";

// =============================================================================
// Bildirim Gönder — Serenity
// =============================================================================
// Tek tablo: public.notifications. Sekmeler durumdan türetilir:
//   Taslaklar  → status = 'draft'
//   Planlanan  → status = 'scheduled' (pg_cron dispatch_due_notifications her dakika gönderir)
//   Geçmiş     → status in ('sending','sent','failed','cancelled')
// Hemen gönderim: satır taslak olarak yazılır, sonra send-notification { id }
// (notification_publish hedef kitleyi yazar + Expo push).
// Hedef kitle: segment jsonb (segment_user_ids) — alıcı sayısını
// notification_segment_count(p_segment, p_type) verir.
// Yalnız panelden oluşturulanlar listelenir (created_by dolu); sunucunun
// kişisel bildirimleri (doğum günü, görüş yanıtı…) notify_user ile yazılır.
// -----------------------------------------------------------------------------

// Push'ta görünen uzunluklar (sunucu sınırı: başlık 120, mesaj 500).
const MAX_TITLE = 65;
const MAX_MESSAGE = 240;

// Gönderim geçmişi sayfa boyutu.
const HISTORY_PAGE_SIZE = 6;

const SELECT =
  "id, type, title, body, image_url, href, target, segment, send_push, status, scheduled_at, sent_at, expires_at, recipient_count, push_stats, created_by, created_at, updated_at";

// Form TEK nesnede tutulur: taslak kaydetmek/açmak, planı düzenlemek ve
// geçmişten kopyalamak aynı şekli okuyup yazar.
const EMPTY_FORM = {
  type: "campaign",
  title: "",
  message: "",
  image: "",
  launchUrl: "",
  sendPush: true,
  expiresLocal: "",
  segment: "all",
  segmentParams: {},
};
const EMPTY_TIMING = { mode: "now", sendAtLocal: "" };

const TABS = [
  { key: "compose", label: "Oluştur" },
  { key: "drafts", label: "Taslaklar" },
  { key: "planned", label: "Planlanan" },
  { key: "history", label: "Geçmiş" },
];

const STATUS_PILL = {
  scheduled: { cls: "wait", label: "Bekliyor" },
  sending: { cls: "wait", label: "Gönderiliyor…" },
  failed: { cls: "passive", label: "Hata" },
  cancelled: { cls: "paused", label: "İptal edildi" },
};

const TYPE_ICON = { campaign: "📢", loyalty: "🍃", game: "🎮", system: "🔔" };

// --- Hedef kitle kataloğu (public.segment_user_ids ölçütleri) ---------------
// Her seçenek segment jsonb'sine çevrilir: fixed (sabit ölçütler) + params
// (sayı alanları). "custom" tüm ölçütleri birlikte düzenler — birden fazla
// ölçütle kaydedilmiş bir bildirim açıldığında da o seçilir.
const NUM_PARAMS = {
  inactive_days: { key: "inactive_days", label: "En az kaç gündür gelmeyen", min: 1, max: 365, default: 30 },
  active_days: { key: "active_days", label: "Son kaç günde gelen", min: 1, max: 365, default: 30 },
  new_days: { key: "new_days", label: "Son kaç günde katılan", min: 1, max: 365, default: 7 },
  min_stamps: { key: "min_stamps", label: "Kartında en az yaprak", min: 0, max: 50, default: 6 },
  min_coffee: { key: "min_coffee", label: "En az toplam kahve", min: 0, max: 100000, default: 10 },
  max_coffee: { key: "max_coffee", label: "En fazla toplam kahve", min: 0, max: 100000, default: "" },
};
const FLAG_PARAMS = [
  ["has_reward", "Kullanılmamış ücretsiz kahvesi olanlar"],
  ["birthday_month", "Doğum günü bu ay olanlar"],
  ["marketing_only", "Yalnız pazarlama izni (ETK) verenler"],
];

const SEGMENTS = [
  { key: "inactive", title: "Gelmeyi bırakanlar", description: "Belirli bir süredir kahve almayan (ya da hiç almamış) müşteriler.", params: [NUM_PARAMS.inactive_days] },
  { key: "active", title: "Son günlerde gelenler", description: "Yakın zamanda en az bir kez kahve alan müşteriler.", params: [NUM_PARAMS.active_days] },
  { key: "new", title: "Yeni katılanlar", description: "Uygulamaya son günlerde üye olanlar.", params: [NUM_PARAMS.new_days] },
  { key: "near_reward", title: "Kartı dolmak üzere olanlar", description: "Huzur Kartında en az belirtilen sayıda yaprağı olanlar.", params: [NUM_PARAMS.min_stamps] },
  { key: "has_reward", title: "Ücretsiz kahvesi olanlar", description: "Henüz kullanmadığı ücretsiz kahvesi bulunan müşteriler.", fixed: { has_reward: true }, params: [] },
  { key: "birthday", title: "Bu ay doğum günü olanlar", description: "Doğum günü içinde bulunduğumuz ayda olan müşteriler.", fixed: { birthday_month: true }, params: [] },
  { key: "tiers", title: "Seviyeye göre", description: "Seçilen seviyelerdeki müşteriler (toplam kahveye göre).", params: [], tiers: true },
  { key: "coffee", title: "Toplam kahveye göre", description: "Toplam kahve sayısı belirtilen aralıkta olanlar (boş = sınır yok).", params: [NUM_PARAMS.min_coffee, NUM_PARAMS.max_coffee] },
  { key: "marketing", title: "Pazarlama izni verenler", description: "Ticari ileti (ETK) izni vermiş müşteriler.", fixed: { marketing_only: true }, params: [] },
  { key: "custom", title: "Özel (birden çok ölçüt)", description: "Ölçütler VE ile birleşir; boş bırakılan ölçüt uygulanmaz.", params: Object.values(NUM_PARAMS), tiers: true, flags: true },
  { key: "user", title: "Belirli kişiler", description: "Aradığın müşterileri tek tek seç.", params: [] },
];

// Kayda bağlı hedeflerin seçenek sorguları (lib/pushTargets.js param.table).
const RECORD_QUERIES = {
  products: () => supabase.from("products").select("id, name, is_active").order("sort").limit(500),

  campaigns: () => supabase.from("campaigns").select("id, title, is_active").order("sort").limit(500),

  games: () => supabase.from("games").select("id, name, is_active").order("sort").limit(500),

  posts: () => supabase.from("posts").select("id, title, is_active").order("sort").limit(500),
};

function fmt(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleDateString("tr-TR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function fmtLong(ts) {
  try {
    return new Date(ts).toLocaleString("tr-TR", {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const n0 = (v) => Number(v || 0).toLocaleString("tr-TR");

// ISO → <input type="datetime-local"> değeri (yerel saat).
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (s) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const snapshot = (form, timing) => JSON.stringify({ form, timing });

// Form (segment + segmentParams) → notifications.target + segment jsonb.
function buildSegment(form) {
  if (form.segment === "all") return { target: "all", segment: {} };
  const p = form.segmentParams || {};
  if (form.segment === "user") return { target: "user", segment: { user_ids: p.user_ids || [] } };
  const meta = SEGMENTS.find((s) => s.key === form.segment);
  const out = { ...(meta?.fixed || {}) };
  for (const prm of meta?.params || []) {
    const v = p[prm.key];
    if (v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v))) out[prm.key] = Math.trunc(Number(v));
  }
  if (meta?.tiers && p.tiers?.length) out.tiers = p.tiers;
  if (meta?.flags) for (const [k] of FLAG_PARAMS) if (p[k]) out[k] = true;
  return { target: "segment", segment: out };
}

// notifications satırı → form.segment / segmentParams (taslak, plan, kopya).
function segmentFromRow(target, seg = {}) {
  if (target === "all") return { segment: "all", segmentParams: {} };
  if (target === "user") return { segment: "user", segmentParams: { user_ids: seg.user_ids || [] } };
  const keys = Object.keys(seg || {}).sort();
  for (const s of SEGMENTS) {
    if (s.key === "custom" || s.key === "user") continue;
    const fixed = s.fixed || {};
    const allowed = new Set([...Object.keys(fixed), ...s.params.map((x) => x.key), ...(s.tiers ? ["tiers"] : [])]);
    const fixedOk = Object.entries(fixed).every(([k, v]) => seg[k] === v);
    const needed = Object.keys(fixed).length + (s.tiers ? 1 : 0);
    if (fixedOk && keys.length >= needed && keys.every((k) => allowed.has(k)) && (keys.length > 0 || s.params.length > 0)) {
      if (s.tiers && !seg.tiers?.length) continue;
      const segmentParams = {};
      for (const prm of s.params) segmentParams[prm.key] = seg[prm.key] ?? "";
      if (s.tiers) segmentParams.tiers = seg.tiers;
      return { segment: s.key, segmentParams };
    }
  }
  const segmentParams = { ...seg };
  for (const prm of Object.values(NUM_PARAMS)) if (segmentParams[prm.key] === undefined) segmentParams[prm.key] = "";
  return { segment: "custom", segmentParams };
}

function formFromRow(n) {
  return {
    ...EMPTY_FORM,
    type: NOTIF_TYPES[n.type] ? n.type : "campaign",
    title: String(n.title || "").slice(0, MAX_TITLE),
    message: String(n.body || "").slice(0, MAX_MESSAGE),
    image: n.image_url || "",
    launchUrl: n.href || "",
    sendPush: n.send_push !== false,
    expiresLocal: n.expires_at && new Date(n.expires_at) > new Date() ? toLocalInput(n.expires_at) : "",
    ...segmentFromRow(n.target, n.segment),
  };
}

function segDefaults(key) {
  const meta = SEGMENTS.find((c) => c.key === key);
  const d = {};
  // Özel segmentte ölçütler boş başlar (hepsi VE ile birleşir).
  for (const prm of meta?.params || []) d[prm.key] = key === "custom" ? "" : prm.default;
  if (meta?.tiers) d.tiers = [];
  if (key === "user") d.user_ids = [];
  return d;
}

export default function NotificationsPanel() {
  const toast = useToast();
  const canEdit = useCan("notifications", true);

  const [tab, setTab] = useState("compose");
  const [form, setForm] = useState(EMPTY_FORM);
  const [timing, setTiming] = useState(EMPTY_TIMING);
  // Düzenleyicide ne açık: null = yeni bildirim,
  // { kind: "draft", id } | { kind: "schedule", id, status }.
  const [editing, setEditing] = useState(null);
  // Son kaydedilen/açılan hâl — "kaydedilmemiş değişiklik" tespiti için.
  const [baseline, setBaseline] = useState(() => snapshot(EMPTY_FORM, EMPTY_TIMING));

  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploading, setUploading] = useState(null); // 'image' | null
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyPage, setHistoryPage] = useState(0);
  const [drafts, setDrafts] = useState([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [scheduled, setScheduled] = useState([]);
  const [loadingScheduled, setLoadingScheduled] = useState(true);

  // Seviyeler (segment: tiers) ve alıcı sayısı.
  const [tiers, setTiers] = useState([]);
  const [audience, setAudience] = useState(null); // { users, push_reachable } | null (hesaplanıyor) | -1 (hata)
  // Başlıktaki özet: tüm müşteriler / push alabilen.
  const [reach, setReach] = useState(null);

  const imageInputRef = useRef(null);
  // Hedef ekran seçici (href'i üretir). Ek bilgi geçersizken gönderim kapalı.
  const [target, setTarget] = useState({ key: "detail", param: "" });
  const [targetError, setTargetError] = useState(null);
  const [records, setRecords] = useState({}); // tablo → [{ id, label }]

  function pickTarget(key, param = "") {
    setTarget({ key, param });
    const r = buildLaunchUrl(key, param);
    setTargetError(r.error || null);
    setForm((f) => ({ ...f, launchUrl: r.url || "" }));
  }

  // Kayda bağlı hedeflerin (ürün / kampanya / oyun / yazı) seçenekleri.
  const targetMeta = PUSH_TARGETS.find((t) => t.key === target.key);
  const recTable = targetMeta?.param?.kind === "record" ? targetMeta.param.table : null;
  useEffect(() => {
    if (!recTable || records[recTable]) return;
    const meta = PUSH_TARGETS.find((t) => t.param?.table === recTable).param;
    RECORD_QUERIES[recTable]()
      .then(({ data, error }) => {
        if (error) console.error(error);
        setRecords((r) => ({
          ...r,
          [recTable]: (data || []).map((x) => ({ id: x.id, label: x[meta.labelField] + (x.is_active ? "" : " (pasif)") })),
        }));
      });
  }, [recTable, records]);

  useEffect(() => {
    supabase
      .rpc("notification_segment_count", { p_segment: {}, p_type: "system" })
      .then(({ data, error }) => {
        if (error) console.error(error);
        else setReach(data);
      });
    supabase
      .from("tiers")
      .select("id, name, min_coffee")
      .eq("is_active", true)
      .order("min_coffee")
      .then(({ data }) => setTiers(data || []));
  }, []);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const setParam = (k, v) => setForm((f) => ({ ...f, segmentParams: { ...f.segmentParams, [k]: v } }));

  const dirty = useMemo(() => snapshot(form, timing) !== baseline, [form, timing, baseline]);
  const editingSchedule = editing?.kind === "schedule";
  const editingDraft = editing?.kind === "draft";

  // Kaydedilmemiş değişiklikle sekmeyi kapatırken tarayıcı uyarsın.
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // --- Gönderim geçmişi ---
  // Okunma sayısı notification_reads'ten canlı sayılır (notification_stats).
  const loadHistory = useCallback(async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select(SELECT)
      .in("status", ["sending", "sent", "failed", "cancelled"])
      .not("created_by", "is", null)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      console.error(error);
      setLoadingHistory(false);
      return;
    }
    const rows = data || [];
    const sentIds = rows.filter((r) => r.status !== "cancelled").map((r) => r.id);
    let reads = {};
    if (sentIds.length) {
      const { data: stats, error: statsErr } = await supabase.rpc("notification_stats", { p_ids: sentIds });
      if (statsErr) console.error(statsErr);
      else {
        reads = Object.fromEntries(sentIds.map((id) => [id, 0]));
        for (const s of stats || []) reads[s.notification_id] = Number(s.reads) || 0;
      }
    }
    setHistory(rows.map((r) => ({ ...r, read_count: reads[r.id] ?? null })));
    setLoadingHistory(false);
  }, []);

  // Gönderimi süren kayıt varken geçmiş 10 sn'de bir tazelenir.
  const pushInFlight = history.some((h) => h.status === "sending");
  useEffect(() => {
    if (!pushInFlight) return undefined;
    const t = setInterval(loadHistory, 10_000);
    return () => clearInterval(t);
  }, [pushInFlight, loadHistory]);

  const loadScheduled = useCallback(async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select(SELECT)
      .eq("status", "scheduled")
      .order("scheduled_at", { ascending: true })
      .limit(50);
    if (error) console.error(error);
    else setScheduled(data || []);
    setLoadingScheduled(false);
  }, []);

  const loadDrafts = useCallback(async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select(SELECT)
      .eq("status", "draft")
      .not("created_by", "is", null)
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) console.error(error);
    else setDrafts(data || []);
    setLoadingDrafts(false);
  }, []);

  useEffect(() => {
    loadHistory();
    loadScheduled();
    loadDrafts();
  }, [loadHistory, loadScheduled, loadDrafts]);

  // Liste sekmesine geçince tazele: planların durumu cron'la değişiyor,
  // taslakları başka bir yönetici düzenlemiş olabilir.
  useEffect(() => {
    if (tab === "planned") loadScheduled();
    else if (tab === "drafts") loadDrafts();
    else if (tab === "history") loadHistory();
  }, [tab, loadScheduled, loadDrafts, loadHistory]);

  const segMeta = SEGMENTS.find((c) => c.key === form.segment) || null;
  const segLabel = (n) => {
    if (!n || n.target === "all") return "Tüm müşteriler";
    if (n.target === "user") return `${(n.segment?.user_ids || []).length} kişi`;
    const key = segmentFromRow(n.target, n.segment).segment;
    return SEGMENTS.find((c) => c.key === key)?.title || "Segment";
  };

  // Seçilen kitle için alıcı sayısı — türün bildirim tercihini kapatanlar ve
  // kampanyada pazarlama izni olmayanlar push sayısına girmez.
  const built = buildSegment(form);
  const segKey = JSON.stringify([built.target, built.segment, form.type]);
  useEffect(() => {
    const [tgt, seg, type] = JSON.parse(segKey);
    if (tgt === "user" && !(seg.user_ids || []).length) {
      setAudience({ users: 0, push_reachable: 0 });
      return undefined;
    }
    let cancelled = false;
    setAudience(null);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("notification_segment_count", { p_segment: seg, p_type: type });
      if (!cancelled) setAudience(error ? -1 : data || { users: 0, push_reachable: 0 });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [segKey]);

  function pickSegment(key) {
    setForm((f) => ({ ...f, segment: key, segmentParams: segDefaults(key) }));
  }

  // --- Düzenleyiciye yükleme ------------------------------------------------
  // Tek giriş noktası: taslak aç, planı düzenle, geçmişten kopyala, sıfırla.
  // asNew: içerik dolu ama henüz hiçbir yere kaydedilmemiş (kopya) → "kaydedilmemiş"
  // sayılsın ki sayfadan çıkarken kaybolmasın.
  function loadIntoComposer(nextForm, nextTiming, nextEditing, { asNew = false, force = false } = {}) {
    if (!force && dirty && !window.confirm("Düzenleyicide kaydedilmemiş değişiklikler var. Bunlar kaybolacak — devam edilsin mi?")) {
      return false;
    }
    setForm(nextForm);
    setTiming(nextTiming);
    setEditing(nextEditing);
    setTarget(parseLaunchUrl(nextForm.launchUrl));
    setTargetError(null);
    setBaseline(asNew ? snapshot(EMPTY_FORM, EMPTY_TIMING) : snapshot(nextForm, nextTiming));
    setTab("compose");
    return true;
  }

  const resetComposer = (opts) => loadIntoComposer(EMPTY_FORM, EMPTY_TIMING, null, opts);

  // --- Görsel yükleme (Cloudflare R2 — lib/media.js) ---
  // Değiştirilen/kaldırılan görsel hemen silinmez: geçmişteki kopyalar aynı
  // adresi kullanabilir. Kullanılmayanları aylık R2 bakımı (run_media_gc) temizler.
  async function upload(kind, file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Lütfen bir resim dosyası seç.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Görsel 10 MB'den küçük olmalı.");
      return;
    }
    setUploading(kind);
    try {
      const url = await uploadMedia(file, "notifications", { id: editing?.id || "yeni" });
      if (kind === "image") set("image")(url);
      toast.success("Görsel yüklendi");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setUploading(null);
    }
  }

  // --- Kayıt (taslak / plan / gönderim öncesi) -------------------------------
  // id verilirse günceller; yalnız taslak/plan durumundaki satır güncellenir
  // (bu arada cron göndermişse 0 satır → hata).
  async function persist(id, status, scheduledAt) {
    const { target: tgt, segment } = buildSegment(form);
    const values = {
      type: form.type,
      title: form.title.trim(),
      body: form.message.trim(),
      image_url: form.image || null,
      href: form.launchUrl.trim() || null,
      target: tgt,
      segment,
      send_push: !!form.sendPush,
      expires_at: fromLocalInput(form.expiresLocal),
      status,
      scheduled_at: scheduledAt,
    };
    if (id) {
      const { data, error } = await supabase
        .from("notifications")
        .update(values)
        .eq("id", id)
        .in("status", ["draft", "scheduled"])
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (data) return data.id;
      if (status === "scheduled" && editingSchedule) throw new Error("Plan bu arada gönderilmiş ya da iptal edilmiş.");
    }
    const { data: auth } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("notifications")
      .insert({ ...values, created_by: auth.user?.id || null })
      .select("id")
      .single();
    if (error) throw error;
    return data.id;
  }

  function checkContent() {
    if (!form.title.trim() || !form.message.trim()) return "Başlık ve mesaj zorunludur.";
    if (form.expiresLocal) {
      const exp = new Date(form.expiresLocal);
      if (Number.isNaN(exp.getTime()) || exp <= new Date()) return "Bitiş zamanı gelecekte olmalı.";
    }
    if (form.segment === "user" && !(form.segmentParams.user_ids || []).length) return "En az bir kişi seç.";
    return null;
  }

  // --- Taslaklar -------------------------------------------------------------
  const saveDraft = useCallback(async () => {
    if (editingSchedule || savingDraft || sending || !canEdit) return;
    // Sunucu taslakta da başlık ve mesajı zorunlu tutar (notifications CHECK).
    if (!form.title.trim() || !form.message.trim()) {
      toast.error("Taslak kaydetmek için başlık ve mesaj yaz.");
      return;
    }
    setSavingDraft(true);
    try {
      const sendAt = timing.mode === "later" ? fromLocalInput(timing.sendAtLocal) : null;
      const id = await persist(editingDraft ? editing.id : null, "draft", sendAt);
      setEditing({ kind: "draft", id });
      setBaseline(snapshot(form, timing));
      toast.success("Taslak kaydedildi");
      loadDrafts();
    } catch (e) {
      console.error(e);
      toast.error("Taslak kaydedilemedi: " + errText(e));
    } finally {
      setSavingDraft(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, editingDraft, editingSchedule, form, timing, savingDraft, sending, canEdit, toast, loadDrafts]);

  // ⌘S / Ctrl+S → taslağı kaydet (yalnızca Oluştur sekmesinde).
  const saveDraftRef = useRef(saveDraft);
  saveDraftRef.current = saveDraft;
  useEffect(() => {
    if (tab !== "compose") return undefined;
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveDraftRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  function openDraft(d) {
    loadIntoComposer(
      formFromRow(d),
      d.scheduled_at ? { mode: "later", sendAtLocal: toLocalInput(d.scheduled_at) } : EMPTY_TIMING,
      { kind: "draft", id: d.id }
    );
  }

  async function duplicateDraft(d) {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("notifications").insert({
      type: d.type,
      title: d.title,
      body: d.body,
      image_url: d.image_url,
      href: d.href,
      target: d.target,
      segment: d.segment,
      send_push: d.send_push,
      expires_at: d.expires_at,
      scheduled_at: d.scheduled_at,
      status: "draft",
      created_by: auth.user?.id || null,
    });
    if (error) toast.error("Kopyalanamadı: " + errText(error));
    else {
      toast.success("Taslak kopyalandı");
      loadDrafts();
    }
  }

  async function deleteDraft(d) {
    if (!window.confirm(`"${d.title || "Başlıksız"}" taslağı silinsin mi?`)) return;
    const { error } = await supabase.from("notifications").delete().eq("id", d.id).eq("status", "draft");
    if (error) {
      toast.error("Silinemedi: " + errText(error));
      return;
    }
    toast.success("Taslak silindi");
    // Düzenleyicide açıksa içerik kalsın ama artık kayıtsız (yeni) sayılsın.
    if (editingDraft && editing.id === d.id) {
      setEditing(null);
      setBaseline(snapshot(EMPTY_FORM, EMPTY_TIMING));
    }
    loadDrafts();
  }

  // --- Planlar ---------------------------------------------------------------
  function openSchedule(r) {
    loadIntoComposer(
      formFromRow(r),
      { mode: "later", sendAtLocal: toLocalInput(r.scheduled_at) },
      { kind: "schedule", id: r.id, status: r.status }
    );
  }

  async function cancelSchedule(r) {
    if (!window.confirm(`"${r.title}" zamanlanmış bildirim iptal edilsin mi?`)) return;
    const { data, error } = await supabase
      .from("notifications")
      .update({ status: "cancelled" })
      .eq("id", r.id)
      .eq("status", "scheduled")
      .select("id");
    if (error || !data?.length) {
      toast.error("İşlem yapılamadı: " + (error ? errText(error) : "bildirim bu arada gönderilmiş."));
      loadScheduled();
      return;
    }
    toast.success("Plan iptal edildi");
    if (editingSchedule && editing.id === r.id) resetComposer({ force: true });
    loadScheduled();
  }

  // --- Geçmişten kopyala -----------------------------------------------------
  // Kopya doğrudan göndermez; düzenleyiciye yüklenir — taslak olarak
  // saklanabilir, zamanlanabilir ve gönderim yine onay adımından geçer.
  function copyFromHistory(h) {
    const ok = loadIntoComposer(formFromRow(h), EMPTY_TIMING, null, { asNew: true });
    if (ok) toast.success("Bildirim düzenleyiciye kopyalandı");
  }

  // Başarısız gönderimi aynı hedef kitleyle yeniden dene (notification_publish
  // 'failed' durumunu kabul eder).
  async function resend(h) {
    if (!window.confirm(`"${h.title}" hedef kitleye yeniden gönderilsin mi?`)) return;
    try {
      const r = await invokeFn("send-notification", { id: h.id }, { invalid_status: "Bu bildirim zaten gönderilmiş ya da iptal edilmiş." });
      toast.success(`Gönderildi! ${n0(r.recipients)} kişi · ${n0(r.push?.sent)} cihaza anlık bildirim.`);
    } catch (e) {
      toast.error("Bildirim gönderilemedi: " + errText(e));
    }
    loadHistory();
  }

  // --- Gönder / zamanla / planı güncelle -------------------------------------
  const canSubmit =
    canEdit && form.title.trim() && form.message.trim() && !targetError && !sending && !savingDraft;

  async function submit() {
    const err = checkContent();
    if (err) {
      toast.error(err);
      return;
    }
    let sendAt = null;
    if (timing.mode === "later") {
      const d = timing.sendAtLocal ? new Date(timing.sendAtLocal) : null;
      if (!d || Number.isNaN(d.getTime()) || d.getTime() < Date.now() + 2 * 60 * 1000) {
        toast.error("Zamanlama için en az 2 dakika sonrası bir tarih seç.");
        return;
      }
      if (d.getTime() > Date.now() + 90 * 24 * 3600 * 1000) {
        toast.error("En fazla 90 gün sonrasına zamanlanabilir.");
        return;
      }
      sendAt = d.toISOString();
    }
    const users = audience && audience !== -1 ? audience.users : null;
    if (timing.mode === "now" && form.segment !== "all" && users === 0) {
      toast.error("Bu hedef kitlede şu an bildirim alacak kimse yok.");
      return;
    }

    const who =
      form.segment !== "all"
        ? `"${segMeta?.title || form.segment}" hedef kitlesindeki ${timing.mode === "now" ? `${users ?? "?"} kişiye` : "kişilere"}`
        : "TÜM müşterilere";
    const push = form.sendPush
      ? timing.mode === "now" && audience && audience !== -1
        ? ` (${audience.push_reachable} cihaza anlık bildirim)`
        : " (anlık bildirimle)"
      : " (yalnız uygulama içi)";
    const question =
      timing.mode === "now"
        ? `Bu bildirim ŞİMDİ ${who} gönderilecek${push}. Gönderim geri alınamaz.`
        : `Bu bildirim ${fmt(sendAt)} tarihinde ${who} gönderilecek${push}.` +
          (form.segment !== "all" ? "\nKitle gönderim anında yeniden hesaplanır." : "");
    if (!window.confirm(`${editingSchedule ? "Plan güncellenecek.\n" : ""}${question}\n\nDevam edilsin mi?`)) return;

    setSending(true);
    try {
      if (timing.mode === "later") {
        await persist(editing?.id || null, "scheduled", sendAt);
        toast.success(editingSchedule ? `Plan güncellendi · gönderim ${fmt(sendAt)}` : `Zamanlandı: ${fmt(sendAt)}`);
        loadScheduled();
        if (editingDraft) loadDrafts();
        resetComposer({ force: true });
        setTab("planned");
      } else {
        // Önce taslak olarak yaz (gönderim düşerse içerik kaybolmasın), sonra yayınla.
        const id = await persist(editingDraft ? editing.id : null, "draft", null);
        setEditing({ kind: "draft", id });
        const data = await invokeFn("send-notification", { id }, { invalid_status: "Bu bildirim zaten gönderilmiş ya da iptal edilmiş." });
        const p = data.push || {};
        toast.success(
          `Gönderildi! ${n0(data.recipients)} kişiye ulaştı` +
            (form.sendPush ? ` · ${n0(p.sent)} cihaza anlık bildirim${p.failed ? `, ${n0(p.failed)} başarısız` : ""}.` : ".")
        );
        setHistoryPage(0);
        loadHistory();
        loadDrafts();
        resetComposer({ force: true });
      }
    } catch (e) {
      console.error(e);
      toast.error((editingSchedule ? "Plan güncellenemedi: " : "Bildirim gönderilemedi: ") + errText(e));
      loadDrafts();
    } finally {
      setSending(false);
    }
  }

  const submitLabel = sending
    ? timing.mode === "now"
      ? "Gönderiliyor…"
      : "Kaydediliyor…"
    : editingSchedule
      ? "💾 Planı Güncelle"
      : timing.mode === "later"
        ? "⏰ Zamanla"
        : form.segment === "all"
          ? "🚀 Tüm Müşterilere Gönder"
          : "🎯 Hedef Kitleye Gönder";

  const ctxTitle = editingSchedule ? "Plan düzenleniyor" : editingDraft ? "Taslak" : "Yeni bildirim";
  const ctxSub = dirty
    ? "● Kaydedilmemiş değişiklik"
    : editingDraft
      ? "Kaydedildi"
      : editingSchedule
        ? STATUS_PILL[editing.status]?.label || ""
        : "";

  // Geçmiş sayfalama — istemci tarafında dilimleme (son 20 kayıt).
  const historyPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyPages - 1);
  const pagedHistory = history.slice(
    safeHistoryPage * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE + HISTORY_PAGE_SIZE
  );

  const counts = { drafts: drafts.length, planned: scheduled.length };
  const todayLocal = toLocalInput(new Date().toISOString());
  const logo = `${import.meta.env.BASE_URL}logo-sm.png`;

  return (
    <div className="wrap notif-panel">
      <div className="page-head">
        <div>
          <h1>Bildirim Gönder</h1>
          <p className="page-sub">
            Herkese ya da seçtiğin kitleye bildirim gönder — hemen ya da ileri
            bir saatte. Yarım kalanı taslak olarak sakla.
          </p>
          {reach ? (
            <p className="hint" title="Uygulamada etkin push kaydı olan müşteriler. Kampanya bildirimlerinde yalnız pazarlama izni verenlere push gider.">
              Toplam <b>{n0(reach.users)}</b> müşteri · {n0(reach.push_reachable)} kişi anlık bildirim alabiliyor
            </p>
          ) : null}
        </div>
      </div>

      <div className="rv-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={"rv-tab" + (tab === t.key ? " active" : "")}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {counts[t.key] ? <span className="rv-badge">{counts[t.key]}</span> : null}
            {t.key === "compose" && dirty && <span className="ct-dot" title="Kaydedilmemiş değişiklik" />}
          </button>
        ))}
      </div>

      {tab === "compose" && (
        <div className="notif-grid">
          {/* ---------- SOL: FORM ---------- */}
          <div className="notif-form content-section">
            <div className="notif-ctx">
              <div>
                <b>{ctxTitle}</b>
                {ctxSub && <small className={dirty ? "dirty" : ""}>{ctxSub}</small>}
              </div>
              {(editing || dirty) && (
                <button type="button" className="notif-hist-resend" onClick={() => resetComposer()}>
                  ＋ Yeni bildirim
                </button>
              )}
            </div>

            {/* Başlık */}
            <div className="notif-field">
              <label className="notif-label">
                Başlık (Title) <span className="req">*</span>
                <span className="notif-count">
                  {form.title.length}/{MAX_TITLE}
                </span>
              </label>
              <input
                className="notif-input"
                value={form.title}
                maxLength={MAX_TITLE}
                onChange={(e) => set("title")(e.target.value)}
                placeholder="Serenity'de Fırsatları Kaçırma 😍"
              />
            </div>

            {/* Mesaj */}
            <div className="notif-field">
              <label className="notif-label">
                Mesaj (Message) <span className="req">*</span>
                <span className="notif-count">
                  {form.message.length}/{MAX_MESSAGE}
                </span>
              </label>
              <textarea
                className="notif-input notif-textarea"
                value={form.message}
                maxLength={MAX_MESSAGE}
                rows={3}
                onChange={(e) => set("message")(e.target.value)}
                placeholder="Yapraklarını topla, kartın dolunca kahve senden değil bizden! 🎁"
              />
            </div>

            {/* Görsel */}
            <div className="notif-media">
              <div className="notif-field">
                <label className="notif-label">Büyük Görsel (Image)</label>
                {form.image ? (
                  <div className="notif-thumb">
                    <img src={form.image} alt="" />
                    <button type="button" className="notif-thumb-x" onClick={() => set("image")("")}>
                      ✕
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary upload-btn"
                    disabled={uploading === "image" || !canEdit}
                    onClick={() => imageInputRef.current?.click()}
                  >
                    {uploading === "image" ? "Yükleniyor…" : "＋ Görsel Yükle"}
                  </button>
                )}
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    upload("image", e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {/* Hedef ekran — uygulamanın rotaları (lib/pushTargets.js) */}
            <div className="notif-field">
              <label className="notif-label">Dokununca açılacak ekran</label>
              <select className="notif-input" value={target.key} onChange={(e) => pickTarget(e.target.value, "")}>
                {PUSH_TARGETS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              {targetMeta?.param?.kind === "record" && (
                <select
                  className="notif-input"
                  style={{ marginTop: 8 }}
                  value={target.param}
                  onChange={(e) => pickTarget(target.key, e.target.value)}
                  aria-label={targetMeta.param.label}
                >
                  <option value="">{records[recTable] ? `${targetMeta.param.label} seç…` : "Yükleniyor…"}</option>
                  {target.param && !(records[recTable] || []).some((r) => r.id === target.param) && (
                    <option value={target.param}>{target.param}</option>
                  )}
                  {(records[recTable] || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              )}
              <p className="hint">
                {targetError ||
                  (target.key === "detail"
                    ? "Bildirim, uygulamanın Bildirimler ekranında görseli ve tam metniyle açılır."
                    : "Giriş yapmamış kullanıcıda uygulama yalnızca açılır.")}
              </p>
            </div>

            {/* Anlık bildirim (push) — uygulama içi kayıt her zaman yazılır */}
            <label className="notif-check">
              <input type="checkbox" checked={form.sendPush} onChange={(e) => set("sendPush")(e.target.checked)} />
              <span>
                Anlık bildirim (push) olarak da gönder
                <small>Bildirim her zaman alıcıların Bildirimler ekranında görünür; kapalıysa telefona push gitmez.</small>
              </span>
            </label>

            {/* Bildirim türü — push filtresi ve ETK kuralı buna bağlı */}
            <div className="notif-field">
              <label className="notif-label">Bildirim Türü</label>
              <select className="notif-input" value={form.type} onChange={(e) => set("type")(e.target.value)}>
                {Object.entries(NOTIF_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
              <p className="hint">
                {NOTIF_TYPES[form.type]?.hint} Bildirim tercihinden bu türü kapatanlara push gitmez.
              </p>
            </div>

            {/* Hedef kitle */}
            <div className="notif-field">
              <label className="notif-label">Hedef Kitle</label>
              <select className="notif-input" value={form.segment} onChange={(e) => pickSegment(e.target.value)}>
                <option value="all">Tüm müşteriler</option>
                {SEGMENTS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.title}
                  </option>
                ))}
              </select>
              {segMeta && form.segment !== "all" && (
                <>
                  <p className="hint">{segMeta.description}</p>
                  {segMeta.params.length > 0 && (
                    <div className="notif-seg-params">
                      {segMeta.params.map((prm) => (
                        <label key={prm.key} className="notif-seg-param">
                          <span>{prm.label}</span>
                          <input
                            className="notif-input"
                            type="number"
                            min={prm.min}
                            max={prm.max}
                            value={form.segmentParams[prm.key] ?? ""}
                            onChange={(e) => setParam(prm.key, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  {segMeta.tiers && (
                    <div className="notif-chips" role="group" aria-label="Seviyeler">
                      {tiers.length === 0 && <span className="hint">Etkin seviye yok.</span>}
                      {tiers.map((t) => {
                        const on = (form.segmentParams.tiers || []).includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            aria-pressed={on}
                            className={"chip" + (on ? " on" : "")}
                            onClick={() =>
                              setParam(
                                "tiers",
                                on
                                  ? (form.segmentParams.tiers || []).filter((x) => x !== t.id)
                                  : [...(form.segmentParams.tiers || []), t.id]
                              )
                            }
                          >
                            {t.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {segMeta.flags && (
                    <div className="notif-seg-flags">
                      {FLAG_PARAMS.map(([k, label]) => (
                        <label key={k}>
                          <input type="checkbox" checked={!!form.segmentParams[k]} onChange={(e) => setParam(k, e.target.checked)} />
                          {label}
                        </label>
                      ))}
                    </div>
                  )}
                  {form.segment === "user" && (
                    <UserPicker value={form.segmentParams.user_ids || []} onChange={(v) => setParam("user_ids", v)} />
                  )}
                  <p className="notif-audience">
                    {audience === null
                      ? "Alıcılar hesaplanıyor…"
                      : audience === -1
                        ? "Alıcı sayısı hesaplanamadı"
                        : `👥 Şu an ${n0(audience.users)} kişi · ${n0(audience.push_reachable)} kişiye anlık bildirim ulaşabilir`}
                    <small>
                      {form.type === "campaign"
                        ? "Kampanya ticari iletidir: push yalnız pazarlama iznini (ETK) verenlere gider."
                        : "Bildirim tercihinden bu türü kapatanlar push sayısına girmez."}
                      {timing.mode !== "now" && " Zamanlanmış gönderimde kitle gönderim anında yeniden hesaplanır."}
                    </small>
                  </p>
                </>
              )}
            </div>

            {/* Gönderim zamanı */}
            <div className="notif-field">
              <label className="notif-label">Gönderim</label>
              <div className="notif-mode" role="radiogroup" aria-label="Gönderim zamanı">
                {[
                  ["now", "Hemen"],
                  ["later", "İleri tarihte"],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={timing.mode === key}
                    className={timing.mode === key ? "on" : ""}
                    // Mevcut bir plan "hemen gönder"e çevrilemez: plan iptal
                    // edilip yeni bildirim gönderilmeli (iki iş, iki onay).
                    disabled={key === "now" && editingSchedule}
                    onClick={() => setTiming((t) => ({ ...t, mode: key }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {timing.mode === "later" && (
              <div className="notif-field">
                <input
                  className="notif-input"
                  type="datetime-local"
                  min={todayLocal}
                  value={timing.sendAtLocal}
                  onChange={(e) => setTiming((t) => ({ ...t, sendAtLocal: e.target.value }))}
                />
                <p className="hint" style={{ margin: "6px 0 0" }}>
                  Seçilen saatte otomatik gönderilir (en geç 1 dakika gecikmeyle), en fazla 90 gün sonrası.
                </p>
              </div>
            )}

            {/* Bitiş — uygulamanın Bildirimler ekranından kalkar */}
            <div className="notif-field">
              <label className="notif-label">Bitiş (uygulamadan kalkar)</label>
              <input
                className="notif-input"
                type="datetime-local"
                min={todayLocal}
                value={form.expiresLocal}
                onChange={(e) => set("expiresLocal")(e.target.value)}
              />
              <p className="hint" style={{ margin: "6px 0 0" }}>
                Boş = kalıcı. Süreli kampanyalarda bitişten sonra bildirim kutusunda görünmez.
              </p>
            </div>

            <div className="notif-actions">
              {editingSchedule ? (
                <button type="button" className="btn-secondary" onClick={() => resetComposer()} disabled={sending}>
                  Vazgeç
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={saveDraft}
                  disabled={!canEdit || savingDraft || sending || (editingDraft && !dirty)}
                  title="Kısayol: ⌘S / Ctrl+S"
                >
                  {savingDraft ? "Kaydediliyor…" : editingDraft ? "Taslağı Kaydet" : "Taslak Olarak Kaydet"}
                </button>
              )}
              <button className="btn-primary notif-send" disabled={!canSubmit} onClick={submit}>
                {submitLabel}
              </button>
            </div>
            {!canEdit && <p className="hint">Bildirim göndermek için düzenleme yetkisi gerekir.</p>}
          </div>

          {/* ---------- SAĞ: ÖNİZLEME ---------- */}
          <div className="notif-preview-col">
            <label className="notif-label">Önizleme</label>

            {/* iOS bildirim önizlemesi */}
            <div className="notif-phone">
              <div className="notif-phone-time">9:41</div>
              <div className="ios-notif">
                <div className="ios-notif-icon">
                  <img src={logo} alt="" />
                </div>
                <div className="ios-notif-body">
                  <div className="ios-notif-app">SERENITY CAFE • şimdi</div>
                  <div className="ios-notif-title">{form.title || "Bildirim başlığı"}</div>
                  <div className="ios-notif-msg">{form.message || "Bildirim mesajı burada görünecek."}</div>
                </div>
                {form.image ? (
                  <div className="ios-notif-thumb">
                    <img src={form.image} alt="" />
                  </div>
                ) : null}
              </div>

              {form.image ? (
                <div className="ios-notif-expanded">
                  <img src={form.image} alt="" />
                </div>
              ) : null}
            </div>

            {/* Uygulama içi kart önizlemesi */}
            <div className="inapp-preview">
              <div className="inapp-ic" style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--brand)" }}>
                {TYPE_ICON[form.type] || "🔔"}
              </div>
              <div className="inapp-txt">
                <b>{form.title || "Bildirim başlığı"}</b>
                <span>{form.message || "Bildirim mesajı burada görünecek."}</span>
                <small>şimdi</small>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------- TASLAKLAR ---------- */}
      {tab === "drafts" && (
        <div className="content-section notif-history">
          <div className="content-head">
            <h2>Taslaklar</h2>
          </div>
          {loadingDrafts ? (
            <div className="skeleton-block" style={{ height: 120 }} />
          ) : drafts.length === 0 ? (
            <div className="empty">Henüz taslak yok. Oluştur sekmesinde “Taslak Olarak Kaydet”e bas (⌘S).</div>
          ) : (
            <div className="notif-hist-list">
              {drafts.map((d) => (
                <div
                  key={d.id}
                  className={"notif-hist-row clickable" + (editingDraft && editing.id === d.id ? " is-open" : "")}
                  onClick={() => openDraft(d)}
                >
                  <span className="notif-hist-ic">📝</span>
                  <div className="notif-hist-main">
                    <b>{d.title || "(Başlıksız)"}</b>
                    <span>{d.body || "—"}</span>
                    <span>
                      {segLabel(d)}
                      {d.scheduled_at ? ` · ⏰ ${fmt(d.scheduled_at)}` : ""}
                    </span>
                  </div>
                  <div className="notif-hist-meta">
                    <span className="notif-hist-date">Güncellendi {fmt(d.updated_at)}</span>
                  </div>
                  {canEdit && (
                    <div className="notif-row-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="notif-hist-resend" onClick={() => openDraft(d)}>
                        Düzenle
                      </button>
                      <button className="notif-hist-resend" onClick={() => duplicateDraft(d)} title="Kopyasını oluştur">
                        Çoğalt
                      </button>
                      <button className="notif-hist-resend danger" onClick={() => deleteDraft(d)}>
                        Sil
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------- PLANLANAN ---------- */}
      {tab === "planned" && (
        <div className="content-section notif-history">
          <div className="content-head">
            <h2>Planlanan Bildirimler</h2>
          </div>
          <p className="hint" style={{ marginTop: -4 }}>
            Saatler Türkiye saatidir. Zamanı gelen bildirimi sunucu her dakika
            kontrol edip gönderir; gönderilen bildirim Geçmiş&apos;e taşınır.
          </p>
          {loadingScheduled ? (
            <div className="skeleton-block" style={{ height: 120 }} />
          ) : scheduled.length === 0 ? (
            <div className="empty">Planlanmış bildirim yok.</div>
          ) : (
            <div className="notif-hist-list">
              {scheduled.map((r) => {
                const pill = STATUS_PILL[r.status];
                const isOpen = editingSchedule && editing.id === r.id;
                return (
                  <div key={r.id} className={"notif-hist-row" + (isOpen ? " is-open" : "")}>
                    <span className="notif-hist-ic">⏰</span>
                    <div className="notif-hist-main">
                      <b>{r.title}</b>
                      <span>
                        {fmtLong(r.scheduled_at)} · {segLabel(r)}
                      </span>
                    </div>
                    <div className="notif-hist-meta">
                      {pill && <span className={"pill " + pill.cls}>{pill.label}</span>}
                      <span className="notif-hist-date">{fmt(r.scheduled_at)}</span>
                    </div>
                    {canEdit && (
                      <div className="notif-row-actions">
                        <button className="notif-hist-resend" onClick={() => openSchedule(r)}>
                          Düzenle
                        </button>
                        <button className="notif-hist-resend danger" onClick={() => cancelSchedule(r)}>
                          İptal
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ---------- GÖNDERİM GEÇMİŞİ ---------- */}
      {tab === "history" && (
        <div className="content-section notif-history">
          <div className="content-head">
            <h2>Gönderim Geçmişi</h2>
          </div>
          <p className="hint" style={{ marginTop: -4 }}>
            👁 okunma: bildirimi uygulamada açan kişi / ulaşılan kişi · 📱 anlık
            bildirimin ulaştığı cihaz. Otomatik kişisel bildirimler (doğum günü,
            görüş yanıtı…) burada listelenmez.
          </p>
          {loadingHistory ? (
            <div className="skeleton-block" style={{ height: 120 }} />
          ) : history.length === 0 ? (
            <div className="empty">Henüz bildirim gönderilmedi.</div>
          ) : (
            <>
              <div className="notif-hist-list">
                {pagedHistory.map((h) => {
                  const ps = h.push_stats || {};
                  const pill = STATUS_PILL[h.status];
                  return (
                    <div className="notif-hist-row" key={h.id}>
                      <span className="notif-hist-ic">{TYPE_ICON[h.type] || "🔔"}</span>
                      <div className="notif-hist-main">
                        <b>{h.title}</b>
                        <span>{h.body}</span>
                        <span>
                          {NOTIF_TYPES[h.type]?.label || h.type} · {segLabel(h)}
                        </span>
                      </div>
                      <div className="notif-hist-meta">
                        {pill && <span className={"pill " + pill.cls}>{pill.label}</span>}
                        {h.status !== "cancelled" && (
                          <span className="notif-hist-count">
                            {h.read_count != null ? (
                              <span
                                className="notif-hist-read"
                                title={`${h.read_count} kişi okudu / ${h.recipient_count ?? 0} kişiye ulaştı`}
                              >
                                👁 {h.read_count}
                                {h.recipient_count ? `/${h.recipient_count}` : ""}
                              </span>
                            ) : null}
                            {h.send_push ? (
                              <span
                                title={
                                  `Expo: ${ps.sent ?? 0}/${ps.devices ?? 0} cihaz kabul edildi` +
                                  (ps.failed ? ` · ${ps.failed} başarısız` : "") +
                                  (ps.deactivated ? ` · ${ps.deactivated} geçersiz (uygulama silinmiş)` : "")
                                }
                              >
                                📱 {ps.sent ?? 0}
                                {h.status === "sending" ? " ⏳" : ""}
                                {ps.failed ? " ⚠️" : ""}
                              </span>
                            ) : (
                              <span title="Yalnız uygulama içi gönderildi">📱 —</span>
                            )}
                          </span>
                        )}
                        <span className="notif-hist-date">{fmt(h.sent_at || h.created_at)}</span>
                      </div>
                      <div className="notif-row-actions">
                        {canEdit && h.status === "failed" && (
                          <button className="notif-hist-resend" onClick={() => resend(h)} title="Aynı hedef kitleye yeniden gönder">
                            ↻ Yeniden gönder
                          </button>
                        )}
                        {/* Kopyala — doğrudan göndermez; düzenleyiciye yükler (yanlış
                            tıklamayla TÜM müşterilere bildirim gitmesin). */}
                        {canEdit && (
                          <button
                            className="notif-hist-resend"
                            onClick={() => copyFromHistory(h)}
                            title="Bu bildirimi düzenleyiciye kopyala (tekrar gönder, zamanla ya da taslak olarak sakla)"
                          >
                            ↻ Kopyala
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {history.length > HISTORY_PAGE_SIZE && (
                <div className="pagination">
                  <button
                    className="page-btn"
                    disabled={safeHistoryPage === 0}
                    onClick={() => setHistoryPage((p) => Math.max(0, p - 1))}
                  >
                    ‹ Önceki
                  </button>
                  <span className="page-info">
                    {safeHistoryPage + 1} / {historyPages}
                  </span>
                  <button
                    className="page-btn"
                    disabled={safeHistoryPage >= historyPages - 1}
                    onClick={() => setHistoryPage((p) => Math.min(historyPages - 1, p + 1))}
                  >
                    Sonraki ›
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// UserPicker — "Belirli kişiler" hedef kitlesi (panel_user_search)
// =============================================================================
function UserPicker({ value, onChange }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [names, setNames] = useState({});
  const label = (r) => `${r?.name?.trim() || "İsimsiz"}${r?.member_code ? ` (${r.member_code})` : ""}`;

  // Arama: en az 2 karakter, 350 ms gecikmeli.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("panel_user_search", { p_query: term, p_limit: 8 });
      if (cancelled) return;
      if (error) console.error(error);
      setResults(data || []);
      setSearching(false);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  // Kayıtlı seçimlerin adları (taslak/kopya açılınca).
  useEffect(() => {
    const missing = value.filter((id) => !names[id]);
    if (!missing.length) return;
    fetchProfileNames(missing)
      .then((m) => setNames((n) => ({ ...n, ...Object.fromEntries(Object.entries(m).map(([id, r]) => [id, r ? label(r) : "Bulunamadı"])) })))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="notif-seg-params" style={{ gridTemplateColumns: "1fr" }}>
      <div className="notif-chips">
        {value.map((id) => (
          <span key={id} className="chip on">
            {names[id] || id.slice(0, 8)}
            <button type="button" className="chip-x" aria-label="Kaldır" onClick={() => onChange(value.filter((x) => x !== id))}>
              ✕
            </button>
          </span>
        ))}
        {!value.length && <span className="hint">Henüz kişi seçilmedi.</span>}
      </div>
      <div>
        <input
          className="notif-input"
          type="search"
          placeholder="Ad, üye kodu ya da e-posta ile ara (en az 2 karakter)…"
          aria-label="Kişi ara"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {results.length > 0 && (
          <ul className="notif-user-results">
            {results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  disabled={value.includes(r.id)}
                  onClick={() => {
                    setNames((n) => ({ ...n, [r.id]: label(r) }));
                    onChange([...value, r.id]);
                    setQ("");
                  }}
                >
                  <b>{r.name?.trim() || "İsimsiz"}</b>
                  <small>
                    {r.member_code}
                    {r.email_hint ? ` · ${r.email_hint}` : ""}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {q.trim().length >= 2 && !searching && results.length === 0 && <p className="hint">Sonuç yok.</p>}
      </div>
    </div>
  );
}
