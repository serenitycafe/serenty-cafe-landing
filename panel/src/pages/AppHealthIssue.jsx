import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  Activity, ArrowLeft, Bot, ChevronDown, ChevronRight, Compass, Copy, FileText, Globe, Lightbulb,
  MousePointerClick, Smartphone, Sparkles, Wrench, Zap,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { can, usePanelAccess } from "../lib/panelAccess";
import { useToast } from "../components/Toast.jsx";
import { BarList, MiniBars } from "../components/health/charts.jsx";
import { issuePath } from "../components/health/Overview.jsx";
import { Empty, Loading, Note, Section, SeverityPill, StatusPill } from "../components/health/ui.jsx";
import {
  STATUS, STATUS_KEYS, arr, callHealthFn, catLabel, errText, fmt, fmtDateTime, fmtDayKey, fmtMs, fmtRel,
  fmtTime, isNum, kindLabel, platLabel,
} from "../components/health/util";

// =============================================================================
// Uygulama Sağlığı — sorun (hata grubu) detayı
// =============================================================================
// app_health_issue(p_id, 20): grup + son 7 günlük pencere + son olaylar.
// Durum: app_health_set_status. Kaynak haritası: edge app-health-symbolicate.
// AI analizi: edge app-health-ai (kesin teşhis DEĞİL — panelde açıkça yazar).

const CRUMB_ICON = {
  nav: Compass, app: Smartphone, net: Globe, tap: MousePointerClick, event: Activity, op: Zap, log: FileText,
};
const CRUMB_LABEL = { nav: "Gezinme", app: "Uygulama", net: "Ağ", tap: "Dokunma", event: "Olay", op: "İşlem", log: "Kayıt" };
const SOURCE = { client: "Uygulama (JS)", native: "Native rapor", server: "Sunucu" };
const NATIVE_FIELDS = [
  ["type", "Tür"], ["reason", "Sebep"], ["signal", "Sinyal"], ["exceptionType", "İstisna türü"],
  ["terminationReason", "Sonlanma sebebi"], ["memoryKb", "Bellek (KB)"],
];

function KV({ label, children, mono }) {
  if (children == null || children === "" || children === false) return null;
  return (
    <div className="ah-kv">
      <small>{label}</small>
      <span className={mono ? "ah-mono" : ""}>{children}</span>
    </div>
  );
}

function CodeBlock({ title, text, defaultOpen = true }) {
  const toast = useToast();
  const [open, setOpen] = useState(defaultOpen);
  if (!text) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Kopyalandı");
    } catch {
      toast.error("Kopyalanamadı");
    }
  };
  return (
    <div className="ah-code">
      <div className="ah-code-head">
        <button type="button" className="ah-code-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />} {title}
        </button>
        <button type="button" className="mini-btn" onClick={copy}>
          <Copy size={13} aria-hidden="true" /> Kopyala
        </button>
      </div>
      {open && <pre className="ah-pre">{text}</pre>}
    </div>
  );
}

function Frames({ frames }) {
  return (
    <ol className="ah-frames">
      {frames.map((f, i) => (
        <li key={i}>
          <b className="ah-mono">{f.fn || "(anonim)"}</b>
          <span className="ah-mono ah-muted">
            {f.file || "?"}
            {isNum(f.line) ? `:${f.line}` : ""}
            {isNum(f.column) ? `:${f.column}` : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Breadcrumbs({ crumbs }) {
  if (!crumbs.length) return <div className="ah-empty-sm">Bu olayda iz kaydı yok</div>;
  return (
    <ol className="ah-crumbs">
      {crumbs.map((b, i) => {
        const Ic = CRUMB_ICON[b.c] || Activity;
        const d = b.d && typeof b.d === "object" && Object.keys(b.d).length ? JSON.stringify(b.d) : "";
        return (
          <li key={i} className="ah-crumb">
            <span className="ah-crumb-ic" title={CRUMB_LABEL[b.c] || b.c}>
              <Ic size={14} aria-hidden="true" />
            </span>
            <span className="ah-crumb-body">
              <span>
                <time className="ah-mono">{isNum(b.t) ? fmtTime(Number(b.t)) : "—"}</time> —{" "}
                <span className="ah-crumb-cat">{CRUMB_LABEL[b.c] || b.c || "?"}:</span> {b.m || ""}
              </span>
              {d && <small className="ah-mono">{d.length > 240 ? d.slice(0, 240) + "…" : d}</small>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Otomatik teşhis (app_health_panel.sql _ah_diagnose): kural tabanlı, olay
// başına. k: neden | eylem | bağlam.
const DIAG_GROUPS = [
  ["neden", "Ne oldu"],
  ["eylem", "Ne yapılmalı"],
  ["bağlam", "Olay anı bağlamı"],
];
function Diagnosis({ items }) {
  const list = arr(items);
  if (!list.length) return null;
  return (
    <div className="ah-card ah-diag">
      <div className="ah-h3">
        <Lightbulb size={15} aria-hidden="true" /> Olası neden (otomatik teşhis)
      </div>
      {DIAG_GROUPS.map(([k, label]) => {
        const rows = list.filter((x) => x.k === k);
        if (!rows.length) return null;
        return (
          <div key={k} className="ah-diag-group">
            <small>{label}</small>
            <ul className="ah-ul">
              {rows.map((x, i) => (
                <li key={i}>{x.t}</li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="ah-sub">Kayıttaki sinyal, yığın, bellek ve son adımlardan kurallarla çıkarılır; kesin teşhis değildir, nereye bakılacağını gösterir.</p>
    </div>
  );
}

// Olay anı bağlamı (istemci extra.ctx): uygulama / ekran süresi, bellek.
function EventContext({ ev }) {
  const c = ev?.extra?.ctx;
  const ex = ev?.extra || {};
  const dur = ex.hang_ms ?? ex.freeze_ms ?? ev?.duration_ms;
  if (!c && !isNum(dur) && !ex.game) return null;
  const secs = (v) => (isNum(v) ? `${fmt(v)} sn` : null);
  return (
    <div className="ah-card">
      <div className="ah-h3">Olay anı</div>
      <div className="ah-kv-grid">
        <KV label={ev.category === "freeze" ? "Donma süresi" : "Süre"}>{isNum(dur) ? fmtMs(dur) : null}</KV>
        <KV label="Oyun">{ex.game}</KV>
        <KV label="Uygulama açık kalma">{secs(c?.up_s)}</KV>
        <KV label="Ekranda geçen süre">{secs(c?.screen_s)}</KV>
        <KV label="Uygulama durumu">{c?.app_state}</KV>
        <KV label="Uygulama belleği">{isNum(c?.mem_used_mb) ? `${fmt(c.mem_used_mb)} MB${isNum(c?.mem_age_s) ? ` (${fmt(c.mem_age_s)} sn önce)` : ""}` : null}</KV>
        <KV label="Cihazın boş belleği">{isNum(c?.mem_avail_mb) ? `${fmt(c.mem_avail_mb)} MB${c?.mem_low ? " — düşük" : ""}` : null}</KV>
        <KV label="Süreç ömrü (native)">{secs(ex.uptime_s)}</KV>
      </div>
    </div>
  );
}

// "AI için kopyala": sorunun tamamı tek JSON — grup, dağılımlar, aynı
// oturumdaki diğer sorunlar ve son 50 olay (teşhisleriyle) + okuma rehberi.
const AI_GUIDE = {
  what: "Serenity Cafe mobil uygulamasında (Expo SDK 58 / React Native, Hermes; oyunlar HTML / WebView) tek bir sorunun (hata grubu) tüm kaydı. Yalnız gerçek cihazlar; ağ kopması / beklenen iş kuralı redleri kayda girmez.",
  read: "events[]: en yenisi önce. diagnosis = kural tabanlı olası neden (kesin değil). breadcrumbs = olaydan önceki son adımlar {t epoch ms, c kategori, m mesaj}. stack / native.stack = yığın; group.symbolicated = kaynak haritasıyla çözülmüş JS çerçeveleri (dosya:satır). extra.ctx = olay anı (up_s, screen_s, mem_used_mb, mem_avail_mb). native = Android ApplicationExitInfo / iOS MetricKit raporu. is_embedded_launch=true → OTA almamış mağaza paketi. related = aynı cihaz oturumundaki diğer sorunlar.",
  ask: "Kök nedeni, hangi dosya/bileşende olduğunu ve somut düzeltmeyi öner; emin olmadığın yerde hangi ek veriye ihtiyaç olduğunu söyle.",
};
function AiCopyButton({ id }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("app_health_issue", { p_id: Number(id), p_events: 50 });
      if (error) throw error;
      const text = JSON.stringify({ guide: AI_GUIDE, exported_at: new Date().toISOString(), ...data }, null, 1);
      try {
        await navigator.clipboard.writeText(text);
        toast.success(`Kopyalandı: ${fmt(arr(data?.events).length)} olay (${Math.round(text.length / 1024)} KB) — AI'ya yapıştırabilirsin`);
      } catch {
        const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `uygulama-sagligi_sorun-${id}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        toast.success("Panoya kopyalanamadı — dosya olarak indirildi");
      }
    } catch (e) {
      toast.error("Hazırlanamadı: " + errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="btn-secondary ah-btn-sm" onClick={run} disabled={busy} title="Bu sorunun tüm olayları, teşhisleri ve bağlamı tek JSON — yapay zekâya ver">
      <Bot size={14} aria-hidden="true" /> {busy ? "Hazırlanıyor…" : "AI için kopyala"}
    </button>
  );
}

function StatusModal({ status, onClose, onSave, busy }) {
  const [note, setNote] = useState("");
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Durumu değiştir" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Durum: {STATUS[status]?.label}</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">✕</button>
        </div>
        <p className="modal-sub">
          {status === "resolved"
            ? "Sorun, son görülen sürümde çözülmüş olarak işaretlenir. Daha yeni sürümde tekrar görülürse otomatik olarak “Tekrar ortaya çıktı” olur."
            : "İsteğe bağlı bir not ekleyebilirsin."}
        </p>
        <div className="field">
          <label htmlFor="ah-note">Not (isteğe bağlı)</label>
          <textarea id="ah-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Vazgeç</button>
          <button className="btn-primary" disabled={busy} onClick={() => onSave(note.trim())}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AiPanel({ group, canEdit, onUpdate }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const a = group.ai_analysis;
  const run = async (force) => {
    setBusy(true);
    try {
      const res = await callHealthFn("app-health-ai", force ? { group_id: group.id, force: true } : { group_id: group.id });
      if (!res?.analysis) throw new Error("Analiz sonucu boş döndü");
      onUpdate({ ai_analysis: res.analysis, ai_analyzed_at: res.analyzed_at || new Date().toISOString() });
      if (res.cached) toast.info("Kayıtlı analiz gösteriliyor");
    } catch (e) {
      toast.error("AI analizi yapılamadı: " + errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="AI analizi"
      right={
        canEdit &&
        (a ? (
          <button className="mini-btn" disabled={busy} onClick={() => run(true)}>
            <Sparkles size={13} aria-hidden="true" /> {busy ? "Analiz ediliyor…" : "Yeniden analiz et"}
          </button>
        ) : (
          <button className="btn-primary ah-btn-sm" disabled={busy} onClick={() => run(false)}>
            <Sparkles size={14} aria-hidden="true" /> {busy ? "Analiz ediliyor…" : "AI ile Analiz Et"}
          </button>
        ))
      }
    >
      {!a ? (
        <Empty>
          {canEdit ? "Henüz analiz yapılmadı." : "Henüz analiz yapılmadı (analiz için düzenleme yetkisi gerekir)."}
        </Empty>
      ) : (
        <div className="ah-card ah-ai">
          <div className="ah-banner ah-banner-warn ah-ai-warn" role="note">
            <b>Kesin teşhis değildir.</b> {a.disclaimer || "Yapay zekâ önerisidir; değişiklik yapmadan önce kodda doğrulayın."}
          </div>
          {a.summary && <p className="ah-ai-sum">{a.summary}</p>}
          {a.severity && (
            <p className="ah-sub">
              Önem tahmini: <b>{a.severity.level}</b>
              {a.severity.reason ? ` — ${a.severity.reason}` : ""}
            </p>
          )}
          {arr(a.root_causes).length > 0 && (
            <>
              <div className="ah-h3">Olası kök nedenler</div>
              <ul className="ah-ul">{arr(a.root_causes).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
          {arr(a.files).length > 0 && (
            <>
              <div className="ah-h3">İlgili dosyalar</div>
              <ul className="ah-ul ah-mono">{arr(a.files).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
          {arr(a.fixes).length > 0 && (
            <>
              <div className="ah-h3">Önerilen düzeltmeler</div>
              <ul className="ah-ul">{arr(a.fixes).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          )}
          {group.ai_analyzed_at && <p className="ah-sub">Analiz zamanı: {fmtRel(group.ai_analyzed_at)}</p>}
        </div>
      )}
    </Section>
  );
}

export default function AppHealthIssue() {
  const { id } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const access = usePanelAccess();
  const canEdit = can(access, "app_health", true);
  const [state, setState] = useState({ loading: true, data: null });
  const [evIdx, setEvIdx] = useState(0);
  const [pendingStatus, setPendingStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [sym, setSym] = useState({ busy: false, reason: null });
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const rid = ++reqId.current;
    setState((s) => ({ ...s, loading: true }));
    const { data, error } = await supabase.rpc("app_health_issue", { p_id: Number(id), p_events: 20 });
    if (rid !== reqId.current) return;
    if (error) {
      toast.error("Sorun detayı yüklenemedi: " + errText(error));
      setState({ loading: false, data: null });
      return;
    }
    setState({ loading: false, data });
  }, [id, toast]);

  useEffect(() => {
    setEvIdx(0);
    load();
  }, [load]);

  const patchGroup = (patch) =>
    setState((s) => (s.data ? { ...s, data: { ...s.data, group: { ...s.data.group, ...patch } } } : s));

  async function saveStatus(note) {
    setSaving(true);
    const { data, error } = await supabase.rpc("app_health_set_status", {
      p_id: Number(id), p_status: pendingStatus, p_note: note || null,
    });
    setSaving(false);
    if (error) return toast.error("Durum değiştirilemedi: " + errText(error));
    toast.success(`Durum: ${STATUS[pendingStatus]?.label}`);
    setPendingStatus(null);
    if (data) patchGroup(data);
  }

  async function symbolicate() {
    setSym({ busy: true, reason: null });
    try {
      const res = await callHealthFn("app-health-symbolicate", { group_id: Number(id) });
      if (!res?.available) {
        setSym({ busy: false, reason: res?.reason || "Bu sürüm için kaynak haritası bulunamadı." });
        return;
      }
      patchGroup({ symbolicated: { frames: arr(res.frames) }, symbolicated_at: new Date().toISOString() });
      setSym({ busy: false, reason: null });
    } catch (e) {
      setSym({ busy: false, reason: null });
      toast.error("Kaynak haritasıyla çözülemedi: " + errText(e));
    }
  }

  const back = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/uygulama-sagligi?tab=issues");
  };

  if (state.loading && !state.data) {
    return (
      <div className="wrap ah-wrap">
        <Loading />
      </div>
    );
  }
  const d = state.data;
  if (!d || !d.group) {
    return (
      <div className="wrap ah-wrap">
        <button className="ah-back" onClick={back}>
          <ArrowLeft size={16} aria-hidden="true" /> Uygulama Sağlığı
        </button>
        <Empty>Sorun bulunamadı (silinmiş ya da kayıt süresi dolmuş olabilir).</Empty>
      </div>
    );
  }

  const g = d.group;
  const w = d.window || {};
  const events = arr(d.events);
  const ev = events[Math.min(evIdx, Math.max(0, events.length - 1))];
  const symFrames = arr(g.symbolicated?.frames);
  const nat = ev?.native && typeof ev.native === "object" ? ev.native : null;
  const byDay = arr(d.by_day).map((x) => ({ key: x.day, label: fmtDayKey(x.day), title: fmtDayKey(x.day, { weekday: "long" }), value: x.n }));

  return (
    <div className="wrap ah-wrap">
      <button className="ah-back" onClick={back}>
        <ArrowLeft size={16} aria-hidden="true" /> Uygulama Sağlığı
      </button>

      {/* Özet */}
      <div className="ah-card ah-issue-head">
        <div className="ah-issue-pills">
          <SeverityPill severity={g.severity} />
          <StatusPill status={g.status} />
          <span className="ah-tag">{catLabel(g.category)}</span>
          {g.kind && <span className="ah-tag" title={g.kind}>{kindLabel(g.kind)}</span>}
          {g.module && <span className="ah-tag">{g.module}</span>}
          <span style={{ marginLeft: "auto" }}>
            <AiCopyButton id={id} />
          </span>
        </div>
        <h1 className="ah-issue-title">{g.title || "(başlıksız)"}</h1>
        {g.status === "resolved" && (
          <p className="ah-status-line ah-t-ok">
            Çözüldü{g.resolved_in_version ? ` (sürüm ${g.resolved_in_version})` : ""}
            {g.status_changed_at ? ` · ${fmtRel(g.status_changed_at)}` : ""}
          </p>
        )}
        {g.status === "regressed" && (
          <p className="ah-status-line ah-t-crit">
            Tekrar ortaya çıktı: {fmtDateTime(g.regressed_at || g.status_changed_at, { year: "numeric" })}
            {g.resolved_in_version ? ` (sürüm ${g.resolved_in_version}'de çözülmüştü)` : ""}
          </p>
        )}
        {g.status_note && <p className="ah-sub">Not: {g.status_note}</p>}

        <div className="ah-issue-stats">
          <KV label="İlk görülme">{fmtDateTime(g.first_seen, { year: "numeric" })}</KV>
          <KV label="Son görülme">{fmtRel(g.last_seen)}</KV>
          <KV label="Toplam olay">{fmt(g.events_total)}</KV>
          <KV label="Son 7 gün">{`${fmt(w.events)} olay`}</KV>
          <KV label="Etkilenen cihaz">{`${fmt(w.installs)} (7 gün) · ${fmt(g.installs_total)} toplam`}</KV>
          <KV label="Giriş yapmış kullanıcı">{fmt(w.users)}</KV>
          <KV label="Platform">{arr(g.platforms).map(platLabel).join(", ") || "—"}</KV>
          <KV label="Son sürüm">{g.last_app_version}</KV>
        </div>

        {canEdit && (
          <div className="ah-status-actions" role="group" aria-label="Durumu değiştir">
            <span className="ah-muted">Durumu değiştir:</span>
            {STATUS_KEYS.filter((s) => s !== g.status && s !== "regressed").map((s) => (
              <button key={s} className="mini-btn" onClick={() => setPendingStatus(s)}>
                {STATUS[s].label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Olay seçici */}
      <Section
        title="Olay"
        right={
          events.length > 0 && (
            <select
              className="filter-select ah-select"
              value={Math.min(evIdx, events.length - 1)}
              onChange={(e) => setEvIdx(Number(e.target.value))}
              aria-label="Olay seç"
            >
              {events.map((e, i) => (
                <option key={e.event_id || i} value={i}>
                  {fmtDateTime(e.occurred_at, { second: "2-digit" })} · {platLabel(e.platform)} · v{e.app_version || "?"}
                  {e.device_model ? ` · ${e.device_model}` : ""}
                </option>
              ))}
            </select>
          )
        }
      >
        {!ev ? (
          <Empty>Son 7 günde bu soruna ait olay kaydı yok (ham kayıtlar 7 gün saklanır).</Empty>
        ) : (
          <div className="ah-event">
            <div className="ah-card">
              <div className="ah-issue-pills">
                {ev.fatal && <span className="pill ah-crit">Ölümcül (çökme)</span>}
                <SeverityPill severity={ev.severity} />
                <span className="ah-tag">{SOURCE[ev.source] || ev.source}</span>
                <span className="ah-muted">{fmtDateTime(ev.occurred_at, { second: "2-digit", year: "numeric" })}</span>
              </div>
              <div className="ah-h3">Teknik mesaj</div>
              <pre className="ah-pre ah-pre-msg">{ev.message || "—"}</pre>
            </div>

            <Diagnosis items={ev.diagnosis} />
            <EventContext ev={ev} />

            <CodeBlock title="Stack trace" text={ev.stack} />
            <CodeBlock title="Bileşen yığını (component stack)" text={ev.component_stack} defaultOpen={false} />

            <div className="ah-card">
              <div className="an-block-head">
                <div className="ah-h3" style={{ margin: 0 }}>Kaynak konumu</div>
                {canEdit && (
                  <button className="mini-btn" disabled={sym.busy} onClick={symbolicate}>
                    <Wrench size={13} aria-hidden="true" /> {sym.busy ? "Çözülüyor…" : "Kaynak haritasıyla çöz"}
                  </button>
                )}
              </div>
              {symFrames.length > 0 ? (
                <>
                  <Frames frames={symFrames} />
                  {g.symbolicated_at && <p className="ah-sub">Kaynak haritasıyla çözüldü: {fmtRel(g.symbolicated_at)}</p>}
                </>
              ) : (
                <KV label="Üst çerçeve (derlenmiş)" mono>{ev.top_frame || g.top_frame || "—"}</KV>
              )}
              {sym.reason && <Note>Kaynak haritası kullanılamadı: {sym.reason}</Note>}
            </div>

            {nat && (
              <div className="ah-card">
                <div className="ah-h3">Native rapor</div>
                <div className="ah-kv-grid">
                  {NATIVE_FIELDS.map(([k, l]) => (
                    <KV key={k} label={l} mono>{nat[k] != null ? String(nat[k]) : null}</KV>
                  ))}
                </div>
                {nat.stack && (
                  <CodeBlock title="Native stack" text={typeof nat.stack === "string" ? nat.stack : JSON.stringify(nat.stack, null, 2)} />
                )}
              </div>
            )}

            <div className="ah-card">
              <div className="ah-h3">İz kaydı (olaydan önce)</div>
              <Breadcrumbs crumbs={arr(ev.breadcrumbs)} />
            </div>

            <div className="an-two ah-two">
              <div className="ah-card">
                <div className="ah-h3">Cihaz ve sistem</div>
                <div className="ah-kv-grid">
                  <KV label="Platform">{`${platLabel(ev.platform)} ${ev.os_version || ""}`}</KV>
                  <KV label="Cihaz">{[ev.device_brand || ev.device_manufacturer, ev.device_model].filter(Boolean).join(" ")}</KV>
                  <KV label="Model kimliği" mono>{ev.device_model_id}</KV>
                  <KV label="Bellek">{isNum(ev.device_memory_mb) ? `${fmt(ev.device_memory_mb)} MB` : null}</KV>
                  <KV label="Ağ">{ev.network_type}</KV>
                  <KV label="Dil">{ev.locale}</KV>
                  <KV label="Ekran" mono>{ev.screen}</KV>
                  <KV label="Modül">{ev.module}</KV>
                  <KV label="İşlem" mono>{ev.op}</KV>
                  <KV label="Kullanıcı" mono>
                    {ev.user_id || (ev.has_user ? "giriş yapmış kullanıcı" : "anonim")}
                  </KV>
                </div>
              </div>
              <div className="ah-card">
                <div className="ah-h3">Uygulama</div>
                <div className="ah-kv-grid">
                  <KV label="Sürüm">{ev.app_version}</KV>
                  <KV label="Build" mono>{ev.build_number}</KV>
                  <KV label="Runtime" mono>{ev.runtime_version}</KV>
                  <KV label="OTA güncellemesi" mono>{ev.update_id}</KV>
                  <KV label="Kanal">{ev.update_channel}</KV>
                  <KV label="Gömülü paket">{ev.is_embedded_launch == null ? null : ev.is_embedded_launch ? "Evet (OTA yok)" : "Hayır (OTA)"}</KV>
                </div>
                {(ev.endpoint || ev.http_status || ev.request_id) && (
                  <>
                    <div className="ah-h3">İlgili API isteği</div>
                    <div className="ah-kv-grid">
                      <KV label="Uç nokta" mono>{ev.endpoint}</KV>
                      <KV label="HTTP durumu" mono>{ev.http_status}</KV>
                      <KV label="İstek kimliği" mono>{ev.request_id}</KV>
                      <KV label="Süre">{isNum(ev.duration_ms) ? fmtMs(ev.duration_ms) : null}</KV>
                    </div>
                  </>
                )}
              </div>
            </div>

            {ev.extra && typeof ev.extra === "object" && Object.keys(ev.extra).length > 0 && (
              <CodeBlock title="Ek veri" text={JSON.stringify(ev.extra, null, 2)} defaultOpen={false} />
            )}
          </div>
        )}
      </Section>

      {arr(d.related).length > 0 && (
        <Section title="Aynı oturumlarda görülen diğer sorunlar">
          <div className="ah-card">
            <BarList
              rows={arr(d.related).map((x) => ({
                key: x.group_id,
                label: x.title || kindLabel(x.kind),
                to: issuePath(x.group_id),
                sub: `${kindLabel(x.kind)} · ${x.severity === "critical" ? "kritik" : x.severity === "error" ? "hata" : "uyarı"}`,
                value: x.n,
                valueText: `${fmt(x.n)} olay`,
              }))}
            />
            <p className="ah-sub">Aynı cihazın aynı uygulama oturumunda bu sorunla birlikte görülenler — zincir olabilir (ör. önce donma, sonra çökme).</p>
          </div>
        </Section>
      )}

      <AiPanel group={g} canEdit={canEdit} onUpdate={patchGroup} />

      <Section title="Günlere göre (son 7 gün)">
        <div className="ah-card">
          <MiniBars data={byDay} unit=" olay" />
        </div>
      </Section>

      <div className="an-two ah-two">
        <Section title="Cihazlar">
          <div className="ah-card">
            <BarList
              rows={arr(d.devices).map((x) => ({
                key: `${x.brand}-${x.model}`,
                label: x.model,
                sub: `${x.brand || "—"} · ${fmt(x.installs)} cihaz`,
                value: x.n,
                valueText: `${fmt(x.n)} olay`,
              }))}
            />
          </div>
        </Section>
        <Section title="Sürümler">
          <div className="ah-card">
            <BarList
              rows={arr(d.versions).map((x) => ({
                key: `${x.version}-${x.build}-${x.update_id}`,
                label: `v${x.version || "?"}${x.build ? ` (${x.build})` : ""}`,
                sub: x.update_id ? `OTA ${String(x.update_id).slice(0, 8)}` : "gömülü paket",
                value: x.n,
                valueText: `${fmt(x.n)} olay`,
              }))}
            />
          </div>
        </Section>
        <Section title="İşletim sistemi">
          <div className="ah-card">
            <BarList
              rows={arr(d.os).map((x) => ({
                key: `${x.platform}-${x.os}`,
                label: `${platLabel(x.platform)} ${x.os || "?"}`,
                value: x.n,
                valueText: `${fmt(x.n)} olay`,
              }))}
            />
          </div>
        </Section>
        <Section title="Ekranlar">
          <div className="ah-card">
            <BarList
              rows={arr(d.screens).map((x) => ({ key: x.screen, label: x.screen, value: x.n, valueText: `${fmt(x.n)} olay` }))}
            />
          </div>
        </Section>
      </div>

      {arr(d.endpoints).length > 0 && (
        <Section title="İlgili uç noktalar">
          <div className="ah-card">
            <BarList
              rows={arr(d.endpoints).map((x) => ({
                key: `${x.endpoint}-${x.status}`,
                label: x.endpoint,
                sub: x.status ? `HTTP ${x.status}` : "durum kodu yok",
                value: x.n,
                valueText: `${fmt(x.n)} olay`,
              }))}
            />
          </div>
        </Section>
      )}

      <p className="ah-foot">
        <Link to="/uygulama-sagligi?tab=issues" className="ah-link">Tüm hatalar →</Link>
      </p>

      {pendingStatus && (
        <StatusModal status={pendingStatus} busy={saving} onClose={() => setPendingStatus(null)} onSave={saveStatus} />
      )}
    </div>
  );
}
