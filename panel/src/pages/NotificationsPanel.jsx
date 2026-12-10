import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { deleteImage, uploadImage as uploadMedia } from "../lib/media";
import { useToast } from "../components/Toast.jsx";
import { GAME_OPTIONS, PUSH_TARGETS, buildLaunchUrl, parseLaunchUrl } from "../lib/pushTargets";

// Her "Gönder" denemesinin tekil anahtarı (send-notification idempotency):
// çift tık / ağ tekrarı aynı anahtarla gelir → sunucu ikinci kez GÖNDERMEZ.
// Başarılı gönderimden ya da düzenleyici yeniden yüklenince yenilenir.
const newSendKey = () =>
  globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// Bildirim türü seçimi KALDIRILDI (uygulamadaki tür sekmeleri de yok). Panel
// her gönderimi tek türle yapar: "announcement" — send-notification'ın
// varsayılanı. Tür hâlâ push filtresini belirler: uygulamadaki bildirim
// tercihlerinden "Duyurular"ı kapatanlara bu bildirimler gitmez.
const NOTIF_TYPE = "announcement";
const NOTIF_ICON = "📢";

const MAX_TITLE = 65;
const MAX_SUBTITLE = 60;
const MAX_MESSAGE = 240;

// Gönderim geçmişi sayfa boyutu.
const HISTORY_PAGE_SIZE = 6;

// --- Taslak + zamanlama + tekrar (bkz. supabase/bildirim_taslak_tekrar.sql) ---
// Form TEK nesnede tutulur: taslak kaydetmek/açmak, planı düzenlemek ve
// geçmişten kopyalamak aynı şekli okuyup yazar. Taslak payload'ı = form +
// zamanlama seçimi (yarım kalan iş olduğu gibi geri gelsin).
const EMPTY_FORM = {
  title: "",
  subtitle: "",
  message: "",
  image: "",
  // Küçük ikon yükleme KALDIRILDI: uygulamadaki bildirim listesi her satırda
  // marka logosunu gösteriyor, panelden gelen ikon hiçbir yerde görünmüyordu.
  launchUrl: "",
  saveInApp: true,
  segment: "all",
  segmentParams: {},
};

const EMPTY_REC = {
  freq: "weekly",
  time: "10:00",
  days: [1],
  day: 1,
  month: 1,
  start: "",
  end: "never", // never | until | count
  until: "",
  count: 10,
};
const EMPTY_TIMING = { mode: "now", sendAtLocal: "", rec: EMPTY_REC };

const WEEKDAYS = [
  [1, "Pzt"],
  [2, "Sal"],
  [3, "Çar"],
  [4, "Per"],
  [5, "Cum"],
  [6, "Cmt"],
  [7, "Paz"],
];
const WEEKDAY_LABEL = Object.fromEntries(WEEKDAYS);
// Aylık tekrarda 31 = "ayın son günü" (SQL: ayda o gün yoksa son gün).
const LAST_DAY = 31;

const TABS = [
  { key: "compose", label: "Oluştur" },
  { key: "drafts", label: "Taslaklar" },
  { key: "planned", label: "Planlanan" },
  { key: "history", label: "Geçmiş" },
];

const STATUS_PILL = {
  pending: { cls: "wait", label: "Bekliyor" },
  paused: { cls: "paused", label: "Duraklatıldı" },
  sending: { cls: "wait", label: "Gönderiliyor…" },
  failed: { cls: "passive", label: "Hata" },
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

function fmtDate(ymd) {
  try {
    return new Date(`${ymd}T00:00:00`).toLocaleDateString("tr-TR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return ymd;
  }
}

// ISO → <input type="datetime-local"> değeri (yerel saat).
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const snapshot = (form, timing) => JSON.stringify({ form, timing });

// Paneldeki tekrar editörü → SQL kuralı (_notif_recurrence_norm doğrular).
function buildRecurrence(rec) {
  const r = { freq: rec.freq, time: rec.time };
  if (rec.freq === "weekly") r.days = [...rec.days].sort((a, b) => a - b);
  if (rec.freq === "monthly") r.day = Number(rec.day);
  // Yıllık + "start" yalnız İçerik Takvimi'nden gelir; burada düzenlenirse korunur.
  if (rec.freq === "yearly") Object.assign(r, { month: Number(rec.month), day: Number(rec.day) });
  if (rec.start) r.start = rec.start;
  if (rec.end === "until" && rec.until) r.until = rec.until;
  if (rec.end === "count") r.count = Number(rec.count);
  return r;
}

function recFromRule(rule) {
  return {
    ...EMPTY_REC,
    freq: rule.freq,
    time: rule.time,
    days: rule.days?.length ? rule.days : EMPTY_REC.days,
    day: rule.day || 1,
    month: rule.month || 1,
    start: rule.start || "",
    end: rule.until ? "until" : rule.count ? "count" : "never",
    until: rule.until || "",
    count: rule.count || EMPTY_REC.count,
  };
}

function describeRecurrence(r) {
  if (!r) return "";
  let s;
  if (r.freq === "daily") s = "Her gün";
  else if (r.freq === "weekly") {
    const days = r.days || [];
    const has = (list) => list.length === days.length && list.every((d) => days.includes(d));
    if (has([1, 2, 3, 4, 5, 6, 7])) s = "Her gün";
    else if (has([1, 2, 3, 4, 5])) s = "Hafta içi her gün";
    else if (has([6, 7])) s = "Hafta sonları";
    else s = "Her hafta " + (days.map((d) => WEEKDAY_LABEL[d]).join(", ") || "—");
  } else if (r.freq === "yearly") {
    s = `Her yıl ${new Date(2024, (Number(r.month) || 1) - 1, Number(r.day) || 1).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}`;
  } else s = Number(r.day) >= LAST_DAY ? "Her ayın son günü" : `Her ayın ${r.day}. günü`;
  s += ` · ${r.time || "--:--"}`;
  if (r.until) s += ` · ${fmtDate(r.until)} tarihine kadar`;
  if (r.count) s += ` · toplam ${r.count} kez`;
  return s;
}

// admin_notifications.segment: "all" ya da 'lapsed {"min_days":30}'.
function parseHistorySegment(s) {
  if (!s || s === "all") return { segment: "all", segmentParams: {} };
  const i = s.indexOf(" ");
  const segment = i < 0 ? s : s.slice(0, i);
  let segmentParams = {};
  if (i >= 0) {
    try {
      segmentParams = JSON.parse(s.slice(i + 1)) || {};
    } catch {
      /* bozuk kayıt → varsayılan parametreler */
    }
  }
  return { segment, segmentParams };
}

// Kayıtlı payload'ı (taslak/plan) güvenle forma çevirir.
function formFromPayload(p = {}) {
  return {
    ...EMPTY_FORM,
    title: String(p.title || "").slice(0, MAX_TITLE),
    subtitle: String(p.subtitle || "").slice(0, MAX_SUBTITLE),
    message: String(p.message || "").slice(0, MAX_MESSAGE),
    image: p.image || "",
    launchUrl: p.launchUrl || "",
    saveInApp: p.saveInApp !== false,
    segment: p.segment || "all",
    segmentParams: p.segmentParams && typeof p.segmentParams === "object" ? p.segmentParams : {},
    // İçerik Takvimi'nde yazılan İngilizce metin — bu sayfada düzenlenmez ama
    // plan burada güncellenirse kaybolmasın.
    ...(p.title_en && p.message_en ? { title_en: p.title_en, message_en: p.message_en } : {}),
  };
}

function timingFromDraft(t) {
  if (!t || typeof t !== "object") return EMPTY_TIMING;
  return {
    mode: ["now", "later", "repeat"].includes(t.mode) ? t.mode : "now",
    sendAtLocal: t.sendAtLocal || "",
    rec: { ...EMPTY_REC, ...(t.rec || {}) },
  };
}

function timingLabel(t) {
  if (!t) return "";
  if (t.mode === "later" && t.sendAtLocal) return `⏰ ${fmt(t.sendAtLocal)}`;
  if (t.mode === "repeat" && t.rec) return `🔁 ${describeRecurrence(buildRecurrence(t.rec))}`;
  return "";
}

export default function NotificationsPanel() {
  const toast = useToast();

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

  // --- Hedef kitle (bkz. supabase/bildirim_hedefli_zamanli.sql) ---
  // Segment kataloğu AI kampanyalarıyla ortak (campaign_segment_catalog):
  // hiç gelmeyenler, gelmeyi bırakanlar, kartı dolmak üzere olanlar… "all" =
  // eski davranış (tüm aboneler).
  const [catalog, setCatalog] = useState([]);
  const [audience, setAudience] = useState(null); // kişi sayısı | null (hesaplanıyor) | -1 (hata)
  // Tekrar kuralının önümüzdeki gönderimleri (SQL hesaplar).
  const [preview, setPreview] = useState(null); // { runs, error } | null (hesaplanıyor)

  const imageInputRef = useRef(null);
  const sendKeyRef = useRef(newSendKey());
  // Hedef ekran seçici (launchUrl'ü üretir). Ek bilgi geçersizken gönderim kapalı.
  const [target, setTarget] = useState({ key: "detail", param: "" });
  const [targetError, setTargetError] = useState(null);
  const [testing, setTesting] = useState(false);
  // Deneme alıcısı: boş = panele giriş yapan hesap. Test telefonunda uygulamaya
  // başka hesapla girilmişse o e-posta yazılır (tarayıcıda hatırlanır).
  const [testEmail, setTestEmail] = useState(() => {
    try {
      return localStorage.getItem("notif_test_email") || "";
    } catch {
      return "";
    }
  });
  const saveTestEmail = (v) => {
    setTestEmail(v);
    try {
      localStorage.setItem("notif_test_email", v.trim());
    } catch {
      /* yut */
    }
  };
  // Geçiş takibi: yeni (Expo) sürümde push alabilen cihaz / kişi.
  const [tokenSummary, setTokenSummary] = useState(null);

  function pickTarget(key, param = "") {
    setTarget({ key, param });
    const r = buildLaunchUrl(key, param);
    setTargetError(r.error || null);
    setForm((f) => ({ ...f, launchUrl: r.url || "" }));
  }

  useEffect(() => {
    supabase.rpc("admin_push_token_summary").then(({ data, error }) => {
      if (error) console.error(error);
      else setTokenSummary(data);
    });
  }, []);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const setRec = (fn) => setTiming((t) => ({ ...t, rec: fn(t.rec) }));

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
  // Okunma sayısı admin_notifications'ta tutulmaz (gönderim anında donar) —
  // notifications satırlarındaki is_read canlı sayılır. admin_notification_stats
  // RPC'si gönderim başına okunan/toplam değerini tek çağrıda döndürür.
  const loadHistory = useCallback(async () => {
    const { data, error } = await supabase
      .from("admin_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      console.error(error);
      setLoadingHistory(false);
      return;
    }

    const rows = data || [];
    const ids = rows.map((r) => r.id);

    let statsById = {};
    let pushById = {};
    const campIds = rows.map((r) => r.push_campaign_id).filter(Boolean);
    if (campIds.length) {
      const { data: ps, error: psErr } = await supabase.rpc("admin_push_campaign_stats", { p_ids: campIds });
      if (psErr) console.error(psErr);
      else pushById = Object.fromEntries((ps || []).map((x) => [x.id, x]));
    }
    if (ids.length) {
      const { data: stats, error: statsErr } = await supabase.rpc(
        "admin_notification_stats",
        { p_ids: ids }
      );
      if (statsErr) console.error(statsErr);
      else
        statsById = Object.fromEntries(
          (stats || []).map((s) => [s.broadcast_id, s])
        );
    }

    setHistory(
      rows.map((r) => {
        const s = statsById[r.id];
        return {
          ...r,
          // Expo kuyruğu: { status, targeted, sent, failed, invalid, legacy_users… } | undefined (eski kayıt)
          push: r.push_campaign_id ? pushById[r.push_campaign_id] : undefined,
          // Bağ kurulmamış eski kayıtlarda istatistik yok → null (UI gizler).
          read_count: s ? Number(s.read_count) : null,
          // Canlı toplam varsa onu kullan; yoksa gönderim anındaki sayıya düş.
          inapp_total: s ? Number(s.total_count) : r.in_app_count || 0,
        };
      })
    );
    setLoadingHistory(false);
  }, []);

  // Partiler hâlinde giden gönderim varken geçmiş 10 sn'de bir tazelenir.
  const pushInFlight = history.some((h) => ["queued", "sending"].includes(h.push?.status));
  useEffect(() => {
    if (!pushInFlight) return undefined;
    const t = setInterval(loadHistory, 10_000);
    return () => clearInterval(t);
  }, [pushInFlight, loadHistory]);

  const loadScheduled = useCallback(async () => {
    const { data, error } = await supabase
      .from("scheduled_notifications")
      .select("*")
      .in("status", ["pending", "paused", "sending", "failed"])
      .order("send_at", { ascending: true })
      .limit(50);
    if (error) console.error(error);
    else setScheduled(data || []);
    setLoadingScheduled(false);
  }, []);

  const loadDrafts = useCallback(async () => {
    const { data, error } = await supabase
      .from("notification_drafts")
      .select("id, payload, created_at, updated_at")
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) console.error(error);
    else setDrafts(data || []);
    setLoadingDrafts(false);
  }, []);

  useEffect(() => {
    supabase.rpc("campaign_segment_catalog").then(({ data }) => setCatalog(Array.isArray(data) ? data : []));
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

  const segMeta = catalog.find((c) => c.key === form.segment) || null;
  const segLabel = (key) =>
    !key || key === "all" ? "Tüm aboneler" : catalog.find((c) => c.key === key)?.title || key;

  // Seçilen segment için alıcı sayısı — "Duyurular" tercihini kapatanlar hariç.
  const segParamsKey = JSON.stringify(form.segmentParams);
  useEffect(() => {
    if (form.segment === "all") {
      setAudience(null);
      return undefined;
    }
    let cancelled = false;
    setAudience(null);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("notification_segment_count", {
        p_segment: form.segment,
        p_params: JSON.parse(segParamsKey),
        p_pref: NOTIF_TYPE,
      });
      if (!cancelled) setAudience(error ? -1 : Number(data) || 0);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [form.segment, segParamsKey]);

  // Tekrar önizlemesi — kuralı SQL doğrular ve sonraki gönderimleri döndürür
  // (cron da aynı fonksiyonu kullanıyor: panelde görülen = gerçekleşecek olan).
  const recKey = JSON.stringify(timing.rec);
  useEffect(() => {
    if (timing.mode !== "repeat") {
      setPreview(null);
      return undefined;
    }
    let cancelled = false;
    setPreview(null);
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("notification_preview_runs", {
        p_recurrence: buildRecurrence(JSON.parse(recKey)),
        p_n: 4,
      });
      if (!cancelled) setPreview(error ? { runs: [], error: error.message } : { runs: data || [], error: null });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [timing.mode, recKey]);

  function pickSegment(key) {
    const meta = catalog.find((c) => c.key === key);
    const defaults = {};
    for (const prm of meta?.params || []) defaults[prm.key] = prm.default;
    setForm((f) => ({ ...f, segment: key, segmentParams: defaults }));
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
    sendKeyRef.current = newSendKey();
    setBaseline(asNew ? snapshot(EMPTY_FORM, EMPTY_TIMING) : snapshot(nextForm, nextTiming));
    setTab("compose");
    return true;
  }

  const resetComposer = (opts) => loadIntoComposer(EMPTY_FORM, EMPTY_TIMING, null, opts);

  // --- Görsel yükleme (Cloudflare R2 — lib/media.js) ---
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
      // R2'ye yükle — JPEG: iOS push ekleri (ios_attachments) WebP'yi
      // garanti etmiyor (kasa-web/src/lib/media.js).
      const url = await uploadMedia(file, "notifications", { format: "jpeg" });

      if (kind === "image") {
        // Değiştirilen görsel R2'den bırakılır. Taslakta/planda/geçmişte hâlâ
        // kullanılıyorsa sunucu dokunmaz (media-upload "release" DB'yi tarar).
        if (form.image) deleteImage(form.image);
        set("image")(url);
      }
      toast.success("Görsel yüklendi");
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setUploading(null);
    }
  }

  // --- Taslaklar -------------------------------------------------------------
  const saveDraft = useCallback(async () => {
    if (editingSchedule || savingDraft || sending) return;
    if (!form.title.trim() && !form.message.trim() && !form.image) {
      toast.error("Boş taslak kaydedilemez — en azından bir başlık ya da mesaj yaz.");
      return;
    }
    setSavingDraft(true);
    try {
      const payload = { ...form, timing };
      let id = editingDraft ? editing.id : null;
      if (id) {
        const { data, error } = await supabase
          .from("notification_drafts")
          .update({ payload })
          .eq("id", id)
          .select("id")
          .maybeSingle();
        if (error) throw error;
        // Başka biri bu sırada silmiş/göndermiş → yeni taslak olarak sakla.
        if (!data) id = null;
      }
      if (!id) {
        const { data, error } = await supabase
          .from("notification_drafts")
          .insert({ payload })
          .select("id")
          .single();
        if (error) throw error;
        id = data.id;
      }
      setEditing({ kind: "draft", id });
      setBaseline(snapshot(form, timing));
      toast.success("Taslak kaydedildi");
      loadDrafts();
    } catch (e) {
      console.error(e);
      toast.error("Taslak kaydedilemedi: " + e.message);
    } finally {
      setSavingDraft(false);
    }
  }, [editing, editingDraft, editingSchedule, form, timing, savingDraft, sending, toast, loadDrafts]);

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
    loadIntoComposer(formFromPayload(d.payload), timingFromDraft(d.payload?.timing), { kind: "draft", id: d.id });
  }

  async function duplicateDraft(d) {
    const { error } = await supabase.from("notification_drafts").insert({ payload: d.payload });
    if (error) toast.error("Kopyalanamadı: " + error.message);
    else {
      toast.success("Taslak kopyalandı");
      loadDrafts();
    }
  }

  async function deleteDraft(d) {
    if (!window.confirm(`"${d.payload?.title || "Başlıksız"}" taslağı silinsin mi?`)) return;
    const { error } = await supabase.from("notification_drafts").delete().eq("id", d.id);
    if (error) {
      toast.error("Silinemedi: " + error.message);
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
      formFromPayload(r.payload),
      r.recurrence
        ? { mode: "repeat", sendAtLocal: "", rec: recFromRule(r.recurrence) }
        : { mode: "later", sendAtLocal: toLocalInput(r.send_at), rec: EMPTY_REC },
      { kind: "schedule", id: r.id, status: r.status }
    );
  }

  // Duraklat / sürdür / iptal — RLS + trigger korur (bkz. SQL). Sürdürünce
  // sonraki gönderim ŞİMDİDEN hesaplanır; kaçırılan turlar gönderilmez.
  async function setScheduleStatus(r, status) {
    if (status === "cancelled") {
      const what = r.recurrence ? "tekrarlayan plan sonlandırılsın" : "zamanlanmış bildirim iptal edilsin";
      if (!window.confirm(`"${r.payload?.title}" ${what} mi?`)) return;
    }
    const { error } = await supabase
      .from("scheduled_notifications")
      .update({ status })
      .eq("id", r.id)
      .in("status", ["pending", "paused", "failed"]);
    if (error) {
      toast.error("İşlem yapılamadı: " + error.message);
      return;
    }
    toast.success(
      status === "paused" ? "Plan duraklatıldı" : status === "pending" ? "Plan sürdürülüyor" : "Plan iptal edildi"
    );
    if (editingSchedule && editing.id === r.id) {
      if (status === "cancelled") resetComposer({ force: true });
      else setEditing((e) => ({ ...e, status }));
    }
    loadScheduled();
  }

  // --- Geçmişten kopyala -----------------------------------------------------
  // ⚠️ İKİ İNCE NOKTA:
  //  • DB kolonu `launch_url`, Edge Function gövdesi ise `launchUrl` — isim
  //    dönüşümü burada yapılır, yoksa bağlantı sessizce kaybolurdu.
  //  • `save_in_app` diye bir kolon YOK; o gönderimde uygulama içi satır
  //    yazılıp yazılmadığını `in_app_count > 0` ile çıkarıyoruz.
  // Eskiden bir "Tekrar gönder" modalı vardı; kopya artık düzenleyiciye
  // yükleniyor — böylece taslak olarak saklanabiliyor, zamanlanabiliyor ve
  // gönderim yine onay adımından geçiyor.
  function copyFromHistory(h) {
    const seg = parseHistorySegment(h.segment);
    const known = seg.segment === "all" || catalog.some((c) => c.key === seg.segment);
    const ok = loadIntoComposer(
      {
        ...EMPTY_FORM,
        title: (h.title || "").slice(0, MAX_TITLE),
        subtitle: (h.subtitle || "").slice(0, MAX_SUBTITLE),
        message: (h.message || "").slice(0, MAX_MESSAGE),
        image: h.image || "",
        launchUrl: h.launch_url || "",
        saveInApp: Number(h.in_app_count || 0) > 0,
        ...(known ? seg : {}),
      },
      EMPTY_TIMING,
      null,
      { asNew: true }
    );
    if (ok) toast.success("Bildirim düzenleyiciye kopyalandı");
  }

  // --- Gönder / zamanla / tekrarla / planı güncelle --------------------------
  // Hepsi TEK yoldan geçer (send-notification): iki ayrı invoke kopyası
  // tutmak, birinde yapılan düzeltmenin diğerine yansımaması demekti.
  async function invokeSend(body) {
    const { data, error } = await supabase.functions.invoke("send-notification", { body });
    if (error) {
      // FunctionsHttpError: gövdedeki asıl mesajı göster.
      let msg = error.message || "Gönderim başarısız";
      let duplicate = false;
      try {
        const j = await error.context?.json?.();
        if (j?.error) msg = j.error;
        duplicate = j?.duplicate === true;
      } catch {
        /* gövde JSON değil */
      }
      throw Object.assign(new Error(msg), { duplicate });
    }
    if (data?.error) throw new Error(typeof data.error === "string" ? data.error : "Gönderim başarısız");
    return data;
  }

  const recurrence = timing.mode === "repeat" ? buildRecurrence(timing.rec) : null;
  const canSubmit =
    form.title.trim() &&
    form.message.trim() &&
    !targetError &&
    !sending &&
    !testing &&
    !savingDraft &&
    !(timing.mode === "repeat" && (!preview || preview.error || preview.runs.length === 0));

  async function submit() {
    if (!form.title.trim() || !form.message.trim()) {
      toast.error("Başlık ve mesaj zorunludur.");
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
    if (timing.mode === "repeat" && (!preview || preview.error || !preview.runs.length)) {
      toast.error(preview?.error || "Tekrar kuralını kontrol et.");
      return;
    }
    if (timing.mode === "now" && form.segment !== "all" && audience === 0) {
      toast.error("Bu segmentte şu an bildirim alacak kimse yok.");
      return;
    }

    const who =
      form.segment !== "all"
        ? `"${segMeta?.title || form.segment}" segmentindeki ${
            timing.mode === "now" ? `${audience ?? "?"} kişiye` : "kişilere"
          }`
        : "TÜM kullanıcılara";
    const inApp = form.saveInApp ? " ve uygulama içi bildirimlerine de eklenecek" : "";
    const question =
      timing.mode === "now"
        ? `Bu bildirim ŞİMDİ ${who} gönderilecek${inApp}.`
        : timing.mode === "later"
          ? `Bu bildirim ${fmt(sendAt)} tarihinde ${who} gönderilecek${inApp}.`
          : `Bu bildirim ${describeRecurrence(recurrence)} düzeninde ${who} gönderilecek${inApp}.\nİlk gönderim: ${fmtLong(preview.runs[0])}` +
            (form.segment !== "all" ? "\nKitle her gönderimde yeniden hesaplanır." : "");
    if (!window.confirm(`${editingSchedule ? "Plan güncellenecek.\n" : ""}${question}\n\nDevam edilsin mi?`)) return;

    setSending(true);
    try {
      const data = await invokeSend({
        type: NOTIF_TYPE,
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || undefined,
        message: form.message.trim(),
        image: form.image || undefined,
        launchUrl: form.launchUrl.trim() || undefined,
        saveInApp: form.saveInApp,
        segment: form.segment,
        segmentParams: form.segment !== "all" ? form.segmentParams : undefined,
        title_en: form.title_en || undefined,
        message_en: form.message_en || undefined,
        sendAt: sendAt || undefined,
        recurrence: recurrence || undefined,
        scheduleId: editingSchedule ? editing.id : undefined,
        // Başarılıysa sunucu taslağı siler.
        draftId: editingDraft ? editing.id : undefined,
        idempotencyKey: timing.mode === "now" ? sendKeyRef.current : undefined,
      });

      if (data.scheduled) {
        toast.success(
          editingSchedule
            ? data.status === "paused"
              ? "Plan güncellendi (duraklatılmış durumda)"
              : `Plan güncellendi · sonraki gönderim ${fmt(data.send_at)}`
            : recurrence
              ? `Tekrar başladı · ilk gönderim ${fmt(data.send_at)}`
              : `Zamanlandı: ${fmt(data.send_at)}`
        );
        loadScheduled();
        resetComposer({ force: true });
        setTab("planned");
      } else {
        // Büyük kitle partiler hâlinde (saniyede ~500) gider: geçmişte ilerler.
        toast.success(
          (data.queued
            ? `Gönderim başladı: ${data.recipients} cihaz partiler hâlinde gönderiliyor (ilerleme Geçmiş'te)`
            : `Gönderildi! ${data.recipients} cihaza ulaştı`) +
            (form.saveInApp ? `, ${data.in_app_count} kullanıcıya uygulama içi eklendi.` : ".")
        );
        setHistoryPage(0);
        loadHistory();
        resetComposer({ force: true });
      }
      if (editingDraft) loadDrafts();
    } catch (e) {
      console.error(e);
      if (e.duplicate) {
        // Aynı gönderim zaten yapılmış (çift tık / tekrar): ikinci kez gitmedi.
        toast.info("Bu bildirim zaten gönderildi; tekrar gönderilmedi.");
        loadHistory();
        resetComposer({ force: true });
      } else {
        toast.error((editingSchedule ? "Plan güncellenemedi: " : "Bildirim gönderilemedi: ") + e.message);
      }
    } finally {
      setSending(false);
    }
  }

  // Yalnız kendi cihaz(lar)ına deneme: geçmişe ve kullanıcıların uygulama
  // içine yazılmaz. Ses / görsel / hedef ekranı gerçek cihazda görmek için.
  async function sendTest() {
    if (!form.title.trim() || !form.message.trim()) {
      toast.error("Başlık ve mesaj zorunludur.");
      return;
    }
    setTesting(true);
    try {
      const data = await invokeSend({
        type: NOTIF_TYPE,
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || undefined,
        message: form.message.trim(),
        image: form.image || undefined,
        launchUrl: form.launchUrl.trim() || undefined,
        testSelf: true,
        testEmail: testEmail.trim() || undefined,
        idempotencyKey: newSendKey(),
      });
      const who = data.test_email || "senin hesabın";
      if (!data.devices && !data.recipients) {
        toast.warn(`${who} için kayıtlı cihaz yok — uygulamanın yeni sürümüyle bu hesapla giriş yapıp bildirim izni ver.`);
      } else {
        toast.success(`Deneme gönderildi (${who}): ${data.devices} cihaz${data.recipients > data.devices ? " (+ eski sürüm)" : ""}.`);
      }
    } catch (e) {
      toast.error("Deneme gönderilemedi: " + e.message);
    } finally {
      setTesting(false);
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
        : timing.mode === "repeat"
          ? "🔁 Tekrarı Başlat"
          : form.segment === "all"
            ? "🚀 Tüm Cihazlara Gönder"
            : "🎯 Hedef Kitleye Gönder";

  const ctxTitle = editingSchedule
    ? "Plan düzenleniyor"
    : editingDraft
      ? "Taslak"
      : "Yeni bildirim";
  const ctxSub = dirty
    ? "● Kaydedilmemiş değişiklik"
    : editingDraft
      ? "Kaydedildi"
      : editingSchedule
        ? STATUS_PILL[editing.status]?.label || ""
        : "";

  // Geçmiş sayfalama — istemci tarafında dilimleme (loadHistory zaten en son
  // 20 kaydı çekiyor; sunucu tarafı range'e gerek yok).
  const historyPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyPages - 1);
  const pagedHistory = history.slice(
    safeHistoryPage * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE + HISTORY_PAGE_SIZE
  );

  const counts = { drafts: drafts.length, planned: scheduled.length };
  const todayLocal = toLocalInput(new Date().toISOString());

  return (
    <div className="wrap notif-panel">
      <div className="page-head">
        <div>
          <h1>Bildirim Gönder</h1>
          <p className="page-sub">
            Herkese ya da seçtiğin kitleye push bildirimi gönder — hemen, ileri
            bir saatte ya da düzenli aralıklarla. Yarım kalanı taslak olarak sakla.
          </p>
          {tokenSummary ? (
            <p className="hint" title="Uygulamanın yeni (Expo push) sürümünde kayıtlı cihazlar. Eski sürümdekilere geçiş süresince OneSignal'den gider.">
              Yeni sürümde push alabilen: <b>{tokenSummary.users}</b> kişi · {tokenSummary.reachable} cihaz
              (iOS {tokenSummary.ios} · Android {tokenSummary.android}
              {tokenSummary.denied ? ` · izin kapalı ${tokenSummary.denied}` : ""})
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
                placeholder="Koordinat'ta Fırsatları Kaçırma 😍"
              />
            </div>

            {/* Alt başlık (iOS) */}
            <div className="notif-field">
              <label className="notif-label">
                Alt Başlık (Subtitle) — yalnızca iOS
                <span className="notif-count">
                  {form.subtitle.length}/{MAX_SUBTITLE}
                </span>
              </label>
              <input
                className="notif-input"
                value={form.subtitle}
                maxLength={MAX_SUBTITLE}
                onChange={(e) => set("subtitle")(e.target.value)}
                placeholder="Sana özel kampanyalar seni bekliyor ☕"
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
                placeholder="Damgalarını topla, kartın dolunca kahve senden değil bizden! 🎁"
              />
            </div>

            {/* Görsel */}
            <div className="notif-media">
              <div className="notif-field">
                <label className="notif-label">Büyük Görsel (Image)</label>
                {form.image ? (
                  <div className="notif-thumb">
                    <img src={form.image} alt="" />
                    <button
                      type="button"
                      className="notif-thumb-x"
                      onClick={() => {
                        deleteImage(form.image); // kullanılmıyorsa R2'den silinir
                        set("image")("");
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary upload-btn"
                    disabled={uploading === "image"}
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

            {/* Hedef ekran — uygulamanın allowlist'indeki ekranlar (lib/pushTargets.js) */}
            <div className="notif-field">
              <label className="notif-label">Dokununca açılacak ekran</label>
              <select
                className="notif-input"
                value={target.key}
                onChange={(e) => pickTarget(e.target.value, "")}
              >
                {PUSH_TARGETS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              {(() => {
                const meta = PUSH_TARGETS.find((t) => t.key === target.key);
                if (!meta?.param) return null;
                if (meta.param.kind === "game") {
                  return (
                    <select
                      className="notif-input"
                      style={{ marginTop: 8 }}
                      value={target.param}
                      onChange={(e) => pickTarget(target.key, e.target.value)}
                    >
                      <option value="">{meta.param.optional ? "Tüm oyunlar" : "Oyun seç…"}</option>
                      {GAME_OPTIONS.map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  );
                }
                return (
                  <input
                    className="notif-input"
                    style={{ marginTop: 8 }}
                    value={target.param}
                    onChange={(e) => pickTarget(target.key, e.target.value)}
                    placeholder={meta.param.kind === "url" ? "https://…" : "ornek-yazi-adresi"}
                    aria-label={meta.param.label}
                  />
                );
              })()}
              <p className="hint">
                {targetError ||
                  (target.key === "url"
                    ? "Web bağlantısı bildirime dokununca değil, uygulamadaki bildirim detayından açılır."
                    : target.key === "detail"
                      ? "Bildirim, uygulamada görseli ve tam metniyle açılır."
                      : "Giriş yapmamış kullanıcıda uygulama yalnızca açılır.")}
              </p>
            </div>

            {/* Uygulama içi kayıt */}
            <label className="notif-check">
              <input
                type="checkbox"
                checked={form.saveInApp}
                onChange={(e) => set("saveInApp")(e.target.checked)}
              />
              <span>
                Uygulama içi bildirimlere de ekle
                <small>Alıcıların Bildirimler ekranında görünür.</small>
              </span>
            </label>

            {/* Hedef kitle */}
            <div className="notif-field">
              <label className="notif-label">Hedef Kitle</label>
              <select className="notif-input" value={form.segment} onChange={(e) => pickSegment(e.target.value)}>
                <option value="all">Tüm aboneler</option>
                {catalog
                  .filter((c) => c.key !== "all")
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.title}
                    </option>
                  ))}
              </select>
              {segMeta && form.segment !== "all" && (
                <>
                  <p className="hint">{segMeta.description}</p>
                  <div className="notif-seg-params">
                    {(segMeta.params || []).map((prm) => (
                      <label key={prm.key} className="notif-seg-param">
                        <span>{prm.label}</span>
                        <input
                          className="notif-input"
                          type="number"
                          min={prm.min}
                          max={prm.max}
                          value={form.segmentParams[prm.key] ?? prm.default}
                          onChange={(e) =>
                            set("segmentParams")({ ...form.segmentParams, [prm.key]: e.target.value })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <p className="notif-audience">
                    {audience === null
                      ? "Alıcılar hesaplanıyor…"
                      : audience === -1
                        ? "Alıcı sayısı hesaplanamadı (SQL kurulumu: bildirim_hedefli_zamanli.sql)"
                        : `👥 Şu an ${audience} kişi`}
                    <small>
                      Bildirim tercihlerinden &quot;Duyurular&quot;ı kapatanlar hariç.
                      {timing.mode !== "now" && " Zamanlanmış/tekrarlayan gönderimde kitle gönderim anında yeniden hesaplanır."}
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
                  ["repeat", "Tekrarlayan"],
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

            {timing.mode === "repeat" && <RecurrenceEditor rec={timing.rec} setRec={setRec} preview={preview} />}

            <div className="notif-test">
              <div className="notif-test-head">
                <span className="notif-rec-label">Önce kendine dene</span>
                <small>Yalnız deneme alıcısının cihazlarına ve bildirim kutusuna gider; geçmişe ve diğer kullanıcılara yazılmaz.</small>
              </div>
              <div className="notif-test-row">
                <input
                  className="notif-input"
                  type="email"
                  value={testEmail}
                  onChange={(e) => saveTestEmail(e.target.value)}
                  placeholder="Deneme alıcısı e-postası (boş = sen)"
                  title="Kendime Dene bu e-postanın hesabındaki cihazlara gider. Boş bırakırsan panele giriş yaptığın hesap."
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={sendTest}
                  disabled={testing || sending || !!targetError || !form.title.trim() || !form.message.trim()}
                >
                  {testing ? "Gönderiliyor…" : "📱 Kendime Dene"}
                </button>
              </div>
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
                  disabled={savingDraft || sending || (editingDraft && !dirty)}
                  title="Kısayol: ⌘S / Ctrl+S"
                >
                  {savingDraft ? "Kaydediliyor…" : editingDraft ? "Taslağı Kaydet" : "Taslak Olarak Kaydet"}
                </button>
              )}
              <button className="btn-primary notif-send" disabled={!canSubmit} onClick={submit}>
                {submitLabel}
              </button>
            </div>
          </div>

          {/* ---------- SAĞ: ÖNİZLEME ---------- */}
          <div className="notif-preview-col">
            <label className="notif-label">Önizleme</label>

            {/* iOS bildirim önizlemesi */}
            <div className="notif-phone">
              <div className="notif-phone-time">9:41</div>
              <div className="ios-notif">
                <div className="ios-notif-icon">
                  <span>☕</span>
                </div>
                <div className="ios-notif-body">
                  <div className="ios-notif-app">KOORDINAT COFFEE • şimdi</div>
                  <div className="ios-notif-title">{form.title || "Bildirim başlığı"}</div>
                  {form.subtitle ? <div className="ios-notif-sub">{form.subtitle}</div> : null}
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
              <div className="inapp-ic" style={{ background: "#FFF4ED", color: "var(--brand)" }}>
                {NOTIF_ICON}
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
            <div className="empty">
              Henüz taslak yok. Oluştur sekmesinde “Taslak Olarak Kaydet”e bas (⌘S).
            </div>
          ) : (
            <div className="notif-hist-list">
              {drafts.map((d) => {
                const p = d.payload || {};
                const when = timingLabel(p.timing);
                return (
                  <div
                    key={d.id}
                    className={"notif-hist-row clickable" + (editingDraft && editing.id === d.id ? " is-open" : "")}
                    onClick={() => openDraft(d)}
                  >
                    <span className="notif-hist-ic">📝</span>
                    <div className="notif-hist-main">
                      <b>{p.title || "(Başlıksız)"}</b>
                      <span>{p.message || "—"}</span>
                      <span>
                        {segLabel(p.segment)}
                        {when ? ` · ${when}` : ""}
                      </span>
                    </div>
                    <div className="notif-hist-meta">
                      <span className="notif-hist-date">Güncellendi {fmt(d.updated_at)}</span>
                    </div>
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
                  </div>
                );
              })}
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
            Saatler Türkiye saatidir. Tekrarlayan planlarda 6 saatten fazla
            gecikmiş bir tur gönderilmez, sonrakine geçilir; art arda 3 hata
            alan plan durur.
          </p>
          {loadingScheduled ? (
            <div className="skeleton-block" style={{ height: 120 }} />
          ) : scheduled.length === 0 ? (
            <div className="empty">Planlanmış bildirim yok.</div>
          ) : (
            <div className="notif-hist-list">
              {scheduled.map((r) => {
                const pill = STATUS_PILL[r.status];
                const last = r.result;
                const lastNote = last?.error
                  ? `${last.outcome === "skipped" ? "⏭" : "❌"} ${last.error}`
                  : last?.outcome === "sent"
                    ? `Son gönderim ${fmt(last.at)} · ${last.recipients ?? 0} alıcı`
                    : "";
                const isOpen = editingSchedule && editing.id === r.id;
                return (
                  <div key={r.id} className={"notif-hist-row" + (isOpen ? " is-open" : "")}>
                    <span className="notif-hist-ic">{r.recurrence ? "🔁" : "⏰"}</span>
                    <div className="notif-hist-main">
                      <b>{r.payload?.title}</b>
                      <span>
                        {r.recurrence ? describeRecurrence(r.recurrence) : fmtLong(r.send_at)} ·{" "}
                        {segLabel(r.payload?.segment)}
                      </span>
                      {lastNote && <span className={last?.error ? "notif-hist-note" : ""}>{lastNote}</span>}
                    </div>
                    <div className="notif-hist-meta">
                      {pill && <span className={"pill " + pill.cls}>{pill.label}</span>}
                      {r.status === "pending" && (
                        <span className="notif-hist-date">{r.recurrence ? "Sonraki: " : ""}{fmt(r.send_at)}</span>
                      )}
                      {r.recurrence && r.run_count > 0 && (
                        <span className="notif-hist-date">{r.run_count} kez gönderildi</span>
                      )}
                    </div>
                    {r.status !== "sending" && (
                      <div className="notif-row-actions">
                        <button className="notif-hist-resend" onClick={() => openSchedule(r)}>
                          Düzenle
                        </button>
                        {r.recurrence && r.status === "pending" && (
                          <button className="notif-hist-resend" onClick={() => setScheduleStatus(r, "paused")}>
                            Duraklat
                          </button>
                        )}
                        {r.recurrence && (r.status === "paused" || r.status === "failed") && (
                          <button className="notif-hist-resend" onClick={() => setScheduleStatus(r, "pending")}>
                            Sürdür
                          </button>
                        )}
                        <button className="notif-hist-resend danger" onClick={() => setScheduleStatus(r, "cancelled")}>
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
          {/* ⚠️ 20 EYLÜL 2026 ÖNCESİ KAYITLARDA OKUNMA SAYISI YOK.
              Okunma, notifications.broadcast_id ↔ admin_notifications.id bağı
              üzerinden sayılıyor. Bu bağı yazan Edge Function sürümü canlıya
              ancak 20 Eylül'de çıktı (deploy edilmemiş kalmıştı), o yüzden
              önceki 8063 satırın hepsinde broadcast_id null. Geriye dönük
              doldurmak MÜMKÜN DEĞİL: hangi satırın hangi gönderime ait olduğu
              yalnızca bu bağda tutuluyordu. Yeni gönderimler sayılıyor. */}
          <p className="hint" style={{ marginTop: -4 }}>
            👁 okunma ve toplam ulaşılan kişi sayısı <b>20 Eylül 2026&apos;dan
            sonraki</b> gönderimlerde görünür; daha eski kayıtlarda bu bağ
            tutulmuyordu. 🔁 işaretliler bir plandan gönderildi.
          </p>
          {loadingHistory ? (
            <div className="skeleton-block" style={{ height: 120 }} />
          ) : history.length === 0 ? (
            <div className="empty">Henüz bildirim gönderilmedi.</div>
          ) : (
            <>
              <div className="notif-hist-list">
                {pagedHistory.map((h) => (
                  <div className="notif-hist-row" key={h.id}>
                    <span className="notif-hist-ic">{h.schedule_id ? "🔁" : NOTIF_ICON}</span>
                    <div className="notif-hist-main">
                      <b>{h.title}</b>
                      <span>{h.message}</span>
                    </div>
                    <div className="notif-hist-meta">
                      <span className="notif-hist-count">
                        {/* Okunma: bildirime dokunup uygulamada açan kişi sayısı.
                            Eski kayıtlarda bağ (broadcast_id) yok → gizlenir. */}
                        {h.read_count != null ? (
                          <span
                            className="notif-hist-read"
                            title={`${h.read_count} kişi okudu / ${h.inapp_total} kişiye ulaştı`}
                          >
                            👁 {h.read_count}
                            {h.inapp_total ? `/${h.inapp_total}` : ""}
                          </span>
                        ) : null}
                        {h.push ? (
                          <span
                            title={
                              `Expo: ${h.push.sent}/${h.push.targeted} cihaz kabul edildi` +
                              (h.push.failed ? ` · ${h.push.failed} başarısız` : "") +
                              (h.push.invalid ? ` · ${h.push.invalid} geçersiz (uygulama silinmiş)` : "") +
                              (h.push.legacy_users ? ` · eski sürüm (OneSignal): ${h.push.legacy_users} kişi` : "") +
                              (h.push.last_error ? `\nSon hata: ${h.push.last_error}` : "")
                            }
                          >
                            📱 {h.push.sent + h.push.legacy_users}
                            {["queued", "sending"].includes(h.push.status) ? ` / ${h.push.targeted + h.push.legacy_users} ⏳` : ""}
                            {h.push.status === "failed" ? " ⚠️" : ""}
                          </span>
                        ) : (
                          <span title="Push gönderilen cihaz sayısı">📱 {h.recipients_count}</span>
                        )}
                      </span>
                      <span className="notif-hist-date">{fmt(h.created_at)}</span>
                    </div>
                    {/* Kopyala — doğrudan göndermez; düzenleyiciye yükler (yanlış
                        tıklamayla TÜM kullanıcılara bildirim gitmesin). */}
                    <button
                      className="notif-hist-resend"
                      onClick={() => copyFromHistory(h)}
                      title="Bu bildirimi düzenleyiciye kopyala (tekrar gönder, zamanla ya da taslak olarak sakla)"
                    >
                      ↻ Kopyala
                    </button>
                  </div>
                ))}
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
// RecurrenceEditor — "Tekrarlayan" gönderim kuralı
// =============================================================================
// Kuralın doğruluğunu ve sonraki gönderimleri SQL söyler (preview); burada
// yalnızca kural düzenlenir. Saatler Türkiye saati (Europe/Istanbul).
function RecurrenceEditor({ rec, setRec, preview }) {
  const set = (k) => (v) => setRec((r) => ({ ...r, [k]: v }));
  const toggleDay = (d) =>
    setRec((r) => ({ ...r, days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d] }));
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);

  return (
    <div className="notif-rec">
      <div className="notif-rec-row">
        <div className="notif-mode sm" role="radiogroup" aria-label="Sıklık">
          {[
            ["daily", "Her gün"],
            ["weekly", "Her hafta"],
            ["monthly", "Her ay"],
            ["yearly", "Her yıl"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={rec.freq === key}
              className={rec.freq === key ? "on" : ""}
              onClick={() => set("freq")(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="notif-rec-inline">
          <span>Saat</span>
          <input
            className="notif-input"
            type="time"
            step={300}
            value={rec.time}
            onChange={(e) => set("time")(e.target.value)}
          />
        </label>
      </div>

      {rec.freq === "weekly" && (
        <div className="notif-days" role="group" aria-label="Günler">
          {WEEKDAYS.map(([n, label]) => (
            <button
              key={n}
              type="button"
              aria-pressed={rec.days.includes(n)}
              className={"chip" + (rec.days.includes(n) ? " on" : "")}
              onClick={() => toggleDay(n)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {rec.freq === "monthly" && (
        <label className="notif-rec-inline">
          <span>Ayın</span>
          <select className="notif-input" value={rec.day} onChange={(e) => set("day")(Number(e.target.value))}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}.
              </option>
            ))}
            <option value={LAST_DAY}>son</option>
          </select>
          <span>günü</span>
        </label>
      )}

      {rec.freq === "yearly" && (
        <label className="notif-rec-inline">
          <span>Her yıl</span>
          <select className="notif-input" value={rec.day} onChange={(e) => set("day")(Number(e.target.value))}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select className="notif-input" value={rec.month || 1} onChange={(e) => set("month")(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {new Date(2024, m - 1, 1).toLocaleDateString("tr-TR", { month: "long" })}
              </option>
            ))}
          </select>
          <span>(yoksa ayın son günü)</span>
        </label>
      )}

      <div className="notif-rec-row">
        <span className="notif-rec-label">Bitiş</span>
        <div className="notif-mode sm" role="radiogroup" aria-label="Bitiş">
          {[
            ["never", "Yok"],
            ["until", "Tarihte"],
            ["count", "Gönderim sayısı"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={rec.end === key}
              className={rec.end === key ? "on" : ""}
              onClick={() => set("end")(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {rec.end === "until" && (
          <input
            className="notif-input notif-rec-auto"
            type="date"
            min={tomorrow}
            value={rec.until}
            onChange={(e) => set("until")(e.target.value)}
          />
        )}
        {rec.end === "count" && (
          <label className="notif-rec-inline">
            <input
              className="notif-input notif-rec-num"
              type="number"
              min={1}
              max={1000}
              value={rec.count}
              onChange={(e) => set("count")(e.target.value)}
            />
            <span>gönderimden sonra</span>
          </label>
        )}
      </div>

      <div className="notif-runs" aria-live="polite">
        <b>{describeRecurrence(buildRecurrence(rec))}</b>
        {preview === null ? (
          <span className="notif-runs-dim">Sonraki gönderimler hesaplanıyor…</span>
        ) : preview.error ? (
          <span className="notif-runs-err">{preview.error}</span>
        ) : preview.runs.length === 0 ? (
          <span className="notif-runs-err">Bu kurala göre ileride gönderim yok.</span>
        ) : (
          <>
            <span className="notif-runs-dim">Sonraki gönderimler:</span>
            <ol>
              {preview.runs.map((t) => (
                <li key={t}>{fmtLong(t)}</li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
