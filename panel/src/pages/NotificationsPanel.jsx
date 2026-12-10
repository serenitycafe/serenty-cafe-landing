import { useEffect, useState } from "react";
import { Bell, CalendarClock, Copy, Save, Send, Trash2, Users, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errText, invokeFn, rpc, unwrap } from "../lib/api";
import { fetchProfileNames, useAsync, useDebounced } from "../lib/hooks";
import { can, usePanelAccess } from "../lib/panelAccess";
import { fmt, fmtDateTime, fmtRel, fromLocalInput, toLocalInput } from "../lib/format";
import { imageSrc } from "../lib/images";
import { DEEP_LINK_KINDS, DEEP_LINKS, NOTIF_STATUS, NOTIF_TYPES } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, ImageField, Loading, MultiChips, PageHead, Pill, Section, Switch, Tabs, useConfirm } from "../components/ui.jsx";

const SELECT =
  "id, type, title, body, icon, image_url, href, target, segment, send_push, status, scheduled_at, sent_at, expires_at, recipient_count, push_stats, created_by, created_at";
const HREF_RE = /^\/[A-Za-z0-9/_?=&\-[\]]*$/;
const PAGE = 30;

const blank = () => ({
  id: null, type: "campaign", title: "", body: "", icon: "", image_url: null, href: "",
  target: "all", segment: {}, send_push: true, scheduled_at: null, expires_at: null, status: "draft",
});

// Segmentten boş/varsayılan değerleri temizler (sunucuya yalnız kullanılan anahtarlar gider).
function cleanSegment(seg, target) {
  if (target === "all") return {};
  if (target === "user") return { user_ids: seg.user_ids || [] };
  const out = {};
  for (const [k, v] of Object.entries(seg || {})) {
    if (k === "user_ids") continue;
    if (Array.isArray(v) ? v.length : typeof v === "boolean" ? v : v !== "" && v !== null && v !== undefined) out[k] = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  }
  return out;
}

function segmentSummary(n, tiers = []) {
  if (n.target === "all") return "Herkes";
  const s = n.segment || {};
  if (n.target === "user") return `${(s.user_ids || []).length} kişi`;
  const parts = [];
  if (s.tiers?.length) parts.push(`Seviye: ${s.tiers.map((t) => tiers.find((x) => x.id === t)?.name || t).join(", ")}`);
  if (s.inactive_days) parts.push(`${s.inactive_days}+ gün gelmeyen`);
  if (s.active_days) parts.push(`Son ${s.active_days} günde gelen`);
  if (s.new_days) parts.push(`Son ${s.new_days} günde katılan`);
  if (s.min_stamps) parts.push(`≥${s.min_stamps} yaprak`);
  if (s.min_coffee) parts.push(`≥${s.min_coffee} kahve`);
  if (s.max_coffee) parts.push(`≤${s.max_coffee} kahve`);
  if (s.has_reward) parts.push("Ücretsiz kahvesi olan");
  if (s.birthday_month) parts.push("Bu ay doğum günü");
  if (s.marketing_only) parts.push("Pazarlama izni verenler");
  return parts.join(" · ") || "Tüm müşteriler";
}

function useActiveTiers() {
  const q = useAsync(async () => unwrap(await supabase.from("tiers").select("id, name, min_coffee").eq("is_active", true).order("min_coffee")) || [], []);
  return q.data || [];
}

/** Uygulama içi bağlantı seçici: sabit ekranlar + kampanya/ürün/yazı kayıtları. */
function HrefPicker({ value, onChange, disabled }) {
  const kind = DEEP_LINK_KINDS.find((k) => value?.startsWith(k.prefix));
  const mode = kind ? kind.key : DEEP_LINKS.some((l) => l.href === (value || "")) ? "static" : "custom";
  const records = useAsync(async () => {
    if (!kind) return [];
    return unwrap(await supabase.from(kind.table).select(`id, ${kind.labelField}`).order("sort").limit(500)) || [];
  }, [kind?.key]);
  return (
    <div className="href-picker">
      <select
        id="nt-href"
        aria-label="Bağlantı türü"
        value={mode}
        disabled={disabled}
        onChange={(e) => {
          const k = DEEP_LINK_KINDS.find((x) => x.key === e.target.value);
          onChange(k ? k.prefix : "");
        }}
      >
        <option value="static">Uygulama ekranı</option>
        {DEEP_LINK_KINDS.map((k) => (
          <option key={k.key} value={k.key}>
            {k.label}
          </option>
        ))}
        {mode === "custom" && <option value="custom">Özel: {value}</option>}
      </select>
      {mode === "static" && (
        <select aria-label="Ekran" value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {DEEP_LINKS.map((l) => (
            <option key={l.href} value={l.href}>
              {l.label}
              {l.href ? ` (${l.href})` : ""}
            </option>
          ))}
        </select>
      )}
      {kind && (
        <select aria-label={kind.label} value={value.slice(kind.prefix.length)} disabled={disabled} onChange={(e) => onChange(kind.prefix + e.target.value)}>
          <option value="">{records.loading ? "Yükleniyor…" : `${kind.label} seç…`}</option>
          {(records.data || []).map((r) => (
            <option key={r.id} value={r.id}>
              {r[kind.labelField]}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export default function NotificationsPanel() {
  const access = usePanelAccess();
  const canEdit = can(access, "notifications", true);
  const [tab, setTab] = useState("compose");
  const [draft, setDraft] = useState(blank);

  const edit = (n) => {
    setDraft({ ...blank(), ...n, href: n.href || "", icon: n.icon || "" });
    setTab("compose");
  };
  const duplicate = (n) => {
    setDraft({ ...blank(), ...n, id: null, status: "draft", scheduled_at: null, sent_at: null, recipient_count: null, href: n.href || "", icon: n.icon || "" });
    setTab("compose");
  };

  return (
    <div className="wrap wide">
      <PageHead icon={Bell} title="Bildirim Gönder" sub="Uygulama içi bildirim ve anlık (push) bildirim gönder. Hedef kitleyi daraltabilir, ileri bir tarihe zamanlayabilirsin." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "compose", label: draft.id ? "Düzenle" : "Yeni bildirim" },
          { key: "history", label: "Geçmiş" },
        ]}
      />
      {tab === "compose" ? (
        <Composer draft={draft} setDraft={setDraft} canEdit={canEdit} onDone={() => { setDraft(blank()); setTab("history"); }} />
      ) : (
        <History canEdit={canEdit} onEdit={edit} onDuplicate={duplicate} />
      )}
    </div>
  );
}

function Composer({ draft, setDraft, canEdit, onDone }) {
  const toast = useToast();
  const confirm = useConfirm();
  const tiers = useActiveTiers();
  const [busy, setBusy] = useState(false);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setSeg = (patch) => setDraft((d) => ({ ...d, segment: { ...(d.segment || {}), ...patch } }));
  const seg = draft.segment || {};
  const locked = !canEdit || !["draft", "scheduled", "failed", "cancelled"].includes(draft.status);

  // Canlı hedef sayısı
  const segKey = JSON.stringify([draft.target, cleanSegment(seg, draft.target), draft.type]);
  const debouncedKey = useDebounced(segKey, 500);
  const count = useAsync(async () => {
    const [target, s, type] = JSON.parse(debouncedKey);
    if (target === "user" && !(s.user_ids || []).length) return { users: 0, push_reachable: 0 };
    return rpc("notification_segment_count", { p_segment: s, p_type: type });
  }, [debouncedKey]);

  function validate() {
    if (!draft.title.trim()) return "Başlık zorunlu.";
    if (!draft.body.trim()) return "Mesaj zorunlu.";
    if (draft.href && !HREF_RE.test(draft.href)) return "Bağlantı uygulama içi bir yol olmalı.";
    if (DEEP_LINK_KINDS.some((k) => draft.href === k.prefix)) return "Bağlantı için kayıt seç ya da bağlantıyı kaldır.";
    if (draft.target === "user" && !(seg.user_ids || []).length) return "En az bir kişi seç.";
    if (draft.expires_at && new Date(draft.expires_at) <= new Date()) return "Bitiş zamanı gelecekte olmalı.";
    return null;
  }

  async function persist(status, scheduledAt = null) {
    const values = {
      type: draft.type,
      title: draft.title.trim(),
      body: draft.body.trim(),
      icon: draft.icon?.trim() || null,
      image_url: draft.image_url || null,
      href: draft.href || null,
      target: draft.target,
      segment: cleanSegment(seg, draft.target),
      send_push: !!draft.send_push,
      expires_at: draft.expires_at || null,
      status,
      scheduled_at: scheduledAt,
    };
    if (draft.id) {
      return unwrap(await supabase.from("notifications").update(values).eq("id", draft.id).select(SELECT).single());
    }
    const { data: auth } = await supabase.auth.getUser();
    return unwrap(await supabase.from("notifications").insert({ ...values, created_by: auth.user?.id || null }).select(SELECT).single());
  }

  async function saveDraft() {
    const err = validate();
    if (err) return toast.error(err);
    setBusy(true);
    try {
      const row = await persist("draft");
      setDraft((d) => ({ ...d, id: row.id, status: row.status }));
      toast.success("Taslak kaydedildi.");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function schedule() {
    const err = validate();
    if (err) return toast.error(err);
    if (!draft.scheduled_at || new Date(draft.scheduled_at) <= new Date(Date.now() + 60_000)) return toast.error("Gönderim zamanı en az 1 dakika sonrası olmalı.");
    setBusy(true);
    try {
      await persist("scheduled", draft.scheduled_at);
      toast.success(`Zamanlandı: ${fmtDateTime(draft.scheduled_at)}`);
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendNow() {
    const err = validate();
    if (err) return toast.error(err);
    const n = count.data?.users;
    const ok = await confirm({
      title: "Bildirim şimdi gönderilsin mi?",
      body: (
        <>
          <b>{draft.title}</b> — {n != null ? `${fmt(n)} kişiye` : "hedef kitleye"} gönderilecek
          {draft.send_push ? ` (${fmt(count.data?.push_reachable ?? 0)} cihaza anlık bildirim)` : " (yalnız uygulama içi)"}. Gönderim geri alınamaz.
        </>
      ),
      confirmLabel: "Gönder",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const row = await persist("draft");
      setDraft((d) => ({ ...d, id: row.id }));
      const r = await invokeFn("send-notification", { id: row.id }, { invalid_status: "Bu bildirim zaten gönderilmiş ya da iptal edilmiş." });
      const p = r.push || {};
      toast.success(`Gönderildi: ${fmt(r.recipients)} kişi${draft.send_push ? ` · push ${fmt(p.sent)} başarılı${p.failed ? `, ${fmt(p.failed)} başarısız` : ""}` : ""}`);
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  const img = imageSrc(draft);

  return (
    <div className="composer">
      <fieldset className="plain-fieldset composer-form" disabled={locked || busy}>
        {draft.id && (
          <p className="note-box">
            Kayıtlı bildirim düzenleniyor ({NOTIF_STATUS[draft.status]?.label}).{" "}
            <button type="button" className="link-btn" onClick={() => setDraft(blank())}>
              Yeni bildirime başla
            </button>
          </p>
        )}
        <Section title="İçerik">
          <div className="form-grid">
            <Field label="Tür" id="nt-type" hint={NOTIF_TYPES[draft.type]?.hint}>
              <select id="nt-type" value={draft.type} onChange={(e) => set({ type: e.target.value })}>
                {Object.entries(NOTIF_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="İkon" id="nt-icon" hint="Uygulamadaki ikon adı (boş = türün ikonu)">
              <input id="nt-icon" value={draft.icon || ""} maxLength={40} onChange={(e) => set({ icon: e.target.value })} placeholder="ör. coffee" />
            </Field>
            <Field label="Başlık" id="nt-title" required className="span-2" hint={`${draft.title.length}/120 — push bildiriminde ~50 karakter görünür`}>
              <input id="nt-title" value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
            </Field>
            <Field label="Mesaj" id="nt-body" required className="span-2" hint={`${draft.body.length}/500`}>
              <textarea id="nt-body" rows={3} maxLength={500} value={draft.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            <div className="field span-2">
              <label htmlFor="nt-href">Dokununca açılacak ekran</label>
              <HrefPicker value={draft.href} onChange={(v) => set({ href: v })} disabled={locked} />
            </div>
            <Field label="Bitiş (uygulamadan kalkar)" id="nt-exp" hint="Boş = kalıcı">
              <input id="nt-exp" type="datetime-local" value={toLocalInput(draft.expires_at)} onChange={(e) => set({ expires_at: fromLocalInput(e.target.value) })} />
            </Field>
            <div className="span-2">
              <ImageField url={draft.image_url} onUrl={(u) => set({ image_url: u })} module="notifications" recordId={draft.id || "yeni"} disabled={locked} allowKey={false} />
            </div>
          </div>
        </Section>

        <Section title="Hedef kitle">
          <div className="seg-target" role="radiogroup" aria-label="Hedef">
            {[
              { k: "all", l: "Herkes" },
              { k: "segment", l: "Segment" },
              { k: "user", l: "Belirli kişiler" },
            ].map((o) => (
              <label key={o.k} className={"radio-card" + (draft.target === o.k ? " on" : "")}>
                <input type="radio" name="nt-target" value={o.k} checked={draft.target === o.k} onChange={() => set({ target: o.k })} />
                {o.l}
              </label>
            ))}
          </div>

          {draft.target === "segment" && (
            <div className="form-grid">
              <div className="field span-2">
                <span className="field-label">Seviye</span>
                <MultiChips options={tiers.map((t) => ({ value: t.id, label: t.name }))} value={seg.tiers || []} onChange={(v) => setSeg({ tiers: v })} disabled={locked} />
              </div>
              <Field label="En az X gündür gelmeyen" id="sg-in">
                <input id="sg-in" type="number" min={1} value={seg.inactive_days ?? ""} onChange={(e) => setSeg({ inactive_days: e.target.value })} />
              </Field>
              <Field label="Son X günde gelen" id="sg-ac">
                <input id="sg-ac" type="number" min={1} value={seg.active_days ?? ""} onChange={(e) => setSeg({ active_days: e.target.value })} />
              </Field>
              <Field label="Son X günde katılan" id="sg-new">
                <input id="sg-new" type="number" min={1} value={seg.new_days ?? ""} onChange={(e) => setSeg({ new_days: e.target.value })} />
              </Field>
              <Field label="Kartında en az X yaprak" id="sg-ms">
                <input id="sg-ms" type="number" min={0} value={seg.min_stamps ?? ""} onChange={(e) => setSeg({ min_stamps: e.target.value })} />
              </Field>
              <Field label="En az toplam kahve" id="sg-minc">
                <input id="sg-minc" type="number" min={0} value={seg.min_coffee ?? ""} onChange={(e) => setSeg({ min_coffee: e.target.value })} />
              </Field>
              <Field label="En fazla toplam kahve" id="sg-maxc">
                <input id="sg-maxc" type="number" min={0} value={seg.max_coffee ?? ""} onChange={(e) => setSeg({ max_coffee: e.target.value })} />
              </Field>
              <div className="span-2 switch-grid">
                <Switch label="Yalnız pazarlama izni verenler" checked={!!seg.marketing_only} onChange={(v) => setSeg({ marketing_only: v })} disabled={locked} />
                <Switch label="Kullanılmamış ücretsiz kahvesi olanlar" checked={!!seg.has_reward} onChange={(v) => setSeg({ has_reward: v })} disabled={locked} />
                <Switch label="Doğum günü bu ay olanlar" checked={!!seg.birthday_month} onChange={(v) => setSeg({ birthday_month: v })} disabled={locked} />
              </div>
            </div>
          )}

          {draft.target === "user" && <UserPicker value={seg.user_ids || []} onChange={(v) => setSeg({ user_ids: v })} disabled={locked} />}

          {draft.type === "campaign" && (
            <p className="note-box">
              Kampanya bildirimi ticari iletidir: anlık bildirim (push) yalnız <b>pazarlama iznini (ETK) vermiş</b> müşterilere gider. Uygulama içi bildirim kutusunda hedef kitledeki herkes görür.
            </p>
          )}
          <div className="seg-count" aria-live="polite">
            <Users size={16} aria-hidden="true" />
            {count.loading ? (
              "Hesaplanıyor…"
            ) : count.error ? (
              <span className="dim">Sayı alınamadı: {errText(count.error)}</span>
            ) : (
              <>
                <b>{fmt(count.data?.users)}</b> kişi · <b>{fmt(count.data?.push_reachable)}</b> kişiye anlık bildirim ulaşabilir
              </>
            )}
          </div>
        </Section>

        <Section title="Gönderim">
          <div className="form-grid">
            <div className="span-2">
              <Switch label="Anlık bildirim (push) de gönder" desc="Kapalıysa yalnız uygulamadaki Bildirimler ekranında görünür." checked={draft.send_push} onChange={(v) => set({ send_push: v })} disabled={locked} />
            </div>
            <Field label="İleri tarihe zamanla" id="nt-sched" hint="Zamanlanan bildirimleri sunucu her dakika gönderir.">
              <input id="nt-sched" type="datetime-local" value={toLocalInput(draft.scheduled_at)} onChange={(e) => set({ scheduled_at: fromLocalInput(e.target.value) })} />
            </Field>
          </div>
        </Section>
      </fieldset>

      <aside className="composer-side">
        <div className="notif-preview" aria-label="Önizleme">
          <span className="np-app">
            <img src={`${import.meta.env.BASE_URL}logo-sm.png`} alt="" /> SERENITY CAFE · şimdi
          </span>
          <b>{draft.title || "Bildirim başlığı"}</b>
          <p>{draft.body || "Mesaj metni burada görünür."}</p>
          {img && <img className="np-img" src={img} alt="" />}
        </div>
        {canEdit && !locked && (
          <div className="composer-actions">
            <button type="button" className="btn-primary" onClick={sendNow} disabled={busy}>
              <Send size={15} aria-hidden="true" /> Şimdi gönder
            </button>
            <button type="button" className="btn-secondary" onClick={schedule} disabled={busy || !draft.scheduled_at}>
              <CalendarClock size={15} aria-hidden="true" /> Zamanla
            </button>
            <button type="button" className="btn-secondary" onClick={saveDraft} disabled={busy}>
              <Save size={15} aria-hidden="true" /> Taslak kaydet
            </button>
          </div>
        )}
        {!canEdit && <p className="note-box">Bildirim göndermek için düzenleme yetkisi gerekir.</p>}
        {canEdit && locked && <p className="note-box">Gönderilmiş bildirim düzenlenemez. Geçmiş sekmesinden kopyalayabilirsin.</p>}
      </aside>
    </div>
  );
}

function UserPicker({ value, onChange, disabled }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim(), 350);
  const [names, setNames] = useState({});
  const label = (r) => `${r.name?.trim() || "İsimsiz"}${r.member_code ? ` (${r.member_code})` : ""}`;
  // panel_user_search: bildirim ya da müşteri görüntüleme yetkisi yeterli, en az 2 karakter.
  const results = useAsync(async () => {
    if (dq.length < 2) return [];
    return (await rpc("panel_user_search", { p_query: dq, p_limit: 8 })) || [];
  }, [dq]);

  useEffect(() => {
    const missing = value.filter((id) => !names[id]);
    if (!missing.length) return;
    fetchProfileNames(missing)
      .then((m) => setNames((n) => ({ ...n, ...Object.fromEntries(Object.entries(m).map(([id, r]) => [id, r ? label(r) : "Bulunamadı"])) })))
      .catch(() => {});
  }, [value, names]);

  return (
    <div className="user-picker">
      <div className="chips">
        {value.map((id) => (
          <span key={id} className="chip on">
            {names[id] || id.slice(0, 8)}
            {!disabled && (
              <button type="button" className="chip-x" aria-label="Kaldır" onClick={() => onChange(value.filter((x) => x !== id))}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!value.length && <span className="dim">Henüz kişi seçilmedi.</span>}
      </div>
      <input type="search" className="search" placeholder="Ad, üye kodu ya da e-posta ile ara (en az 2 karakter)…" aria-label="Kişi ara" value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} />
      {results.error && <p className="field-error">{errText(results.error)}</p>}
      {results.data?.length > 0 && (
        <ul className="picker-results">
          {results.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={disabled || value.includes(r.id)}
                onClick={() => {
                  setNames((n) => ({ ...n, [r.id]: label(r) }));
                  onChange([...value, r.id]);
                  setQ("");
                }}
              >
                <b>{r.name?.trim() || "İsimsiz"}</b> <span className="dim">{r.member_code}{r.email_hint ? ` · ${r.email_hint}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {dq.length >= 2 && !results.loading && results.data?.length === 0 && <p className="field-hint">Sonuç yok.</p>}
    </div>
  );
}

function History({ canEdit, onEdit, onDuplicate }) {
  const toast = useToast();
  const confirm = useConfirm();
  const tiers = useActiveTiers();
  const [status, setStatus] = useState("");
  const [system, setSystem] = useState(false);
  const [page, setPage] = useState(0);
  const q = useAsync(async () => {
    let query = supabase.from("notifications").select(SELECT, { count: "exact" }).order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (status) query = query.eq("status", status);
    if (!system) query = query.not("created_by", "is", null);
    const { data, error, count } = await query;
    if (error) throw error;
    // Okunma sayıları (yalnız gönderilenler) — tek çağrı: notification_stats.
    const reads = {};
    const sentIds = (data || []).filter((n) => ["sent", "sending", "failed"].includes(n.status)).map((n) => n.id);
    if (sentIds.length) {
      const stats = await rpc("notification_stats", { p_ids: sentIds }).catch(() => null);
      if (stats) {
        for (const id of sentIds) reads[id] = 0;
        for (const r of stats) reads[r.notification_id] = Number(r.reads) || 0;
      }
    }
    return { rows: data || [], total: count || 0, reads };
  }, [status, system, page]);

  // Gönderim/zamanlama durum değişiklikleri canlı yansısın.
  useEffect(() => {
    const ch = supabase
      .channel("panel-notifications")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => q.reload({ silent: true }))
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cancel(n) {
    if (!(await confirm({ title: "Zamanlama iptal edilsin mi?", body: <>“{n.title}” gönderilmeyecek.</>, confirmLabel: "İptal et", danger: true }))) return;
    try {
      unwrap(await supabase.from("notifications").update({ status: "cancelled" }).eq("id", n.id).select("id"));
      toast.success("Zamanlama iptal edildi.");
      q.reload({ silent: true });
    } catch (e) {
      toast.error(errText(e));
    }
  }
  async function remove(n) {
    if (!(await confirm({ title: "Bildirim silinsin mi?", body: <>“{n.title}” kalıcı olarak silinecek.</>, confirmLabel: "Sil", danger: true }))) return;
    try {
      const { error } = await supabase.from("notifications").delete().eq("id", n.id);
      if (error) throw error;
      toast.success("Silindi.");
      q.reload({ silent: true });
    } catch (e) {
      toast.error(errText(e));
    }
  }
  async function resend(n) {
    if (!(await confirm({ title: "Yeniden gönderilsin mi?", body: <>“{n.title}” hedef kitleye yeniden gönderilecek.</>, confirmLabel: "Gönder" }))) return;
    try {
      const r = await invokeFn("send-notification", { id: n.id });
      toast.success(`Gönderildi: ${fmt(r.recipients)} kişi`);
      q.reload({ silent: true });
    } catch (e) {
      toast.error(errText(e));
    }
  }

  const rows = q.data?.rows || [];
  const pages = Math.max(1, Math.ceil((q.data?.total || 0) / PAGE));

  return (
    <Section
      title="Gönderim geçmişi"
      actions={
        <>
          <label className="inline-check">
            <input type="checkbox" checked={system} onChange={(e) => { setSystem(e.target.checked); setPage(0); }} /> Otomatik (kişisel) bildirimleri de göster
          </label>
          <select className="filter-select" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} aria-label="Durum">
            <option value="">Tüm durumlar</option>
            {Object.entries(NOTIF_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </>
      }
    >
      <ErrorBox error={q.error} onRetry={q.reload} />
      {q.loading && !q.data ? (
        <Loading />
      ) : !rows.length ? (
        <Empty icon="🔔">Bildirim yok.</Empty>
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Bildirim</th>
                  <th>Hedef</th>
                  <th>Durum</th>
                  <th className="num">Alıcı</th>
                  <th className="num">Okunma</th>
                  <th>Push</th>
                  <th aria-label="İşlemler" />
                </tr>
              </thead>
              <tbody>
                {rows.map((n) => {
                  const ps = n.push_stats || {};
                  const read = q.data.reads[n.id];
                  return (
                    <tr key={n.id}>
                      <td className="dt-primary">
                        <b>{n.title}</b>
                        <span className="dt-sub clamp-2">{n.body}</span>
                        <span className="dt-sub">
                          {NOTIF_TYPES[n.type]?.label} · {n.sent_at ? `Gönderim ${fmtDateTime(n.sent_at)}` : n.scheduled_at ? `Zaman ${fmtDateTime(n.scheduled_at)}` : `Oluşturma ${fmtRel(n.created_at)}`}
                        </span>
                      </td>
                      <td className="dt-sub" data-label="Hedef">{segmentSummary(n, tiers)}</td>
                      <td data-label="Durum">
                        <Pill cls={NOTIF_STATUS[n.status]?.cls}>{NOTIF_STATUS[n.status]?.label || n.status}</Pill>
                      </td>
                      <td className="num" data-label="Alıcı">{n.recipient_count != null ? fmt(n.recipient_count) : "—"}</td>
                      <td className="num" data-label="Okunma">
                        {read != null && n.recipient_count ? `${fmt(read)} (%${Math.round((read / n.recipient_count) * 100)})` : read != null ? fmt(read) : "—"}
                      </td>
                      <td className="dt-sub" data-label="Push">
                        {!n.send_push ? "Kapalı" : ps.sent != null || ps.failed != null ? `${fmt(ps.sent || 0)} ✓${ps.failed ? ` · ${fmt(ps.failed)} ✗` : ""}` : "—"}
                      </td>
                      <td className="dt-actions-cell">
                        <div className="dt-actions">
                          {canEdit && ["draft", "scheduled"].includes(n.status) && (
                            <button type="button" className="mini-btn" onClick={() => onEdit(n)}>
                              Düzenle
                            </button>
                          )}
                          {canEdit && n.status === "scheduled" && (
                            <button type="button" className="mini-btn" onClick={() => cancel(n)}>
                              İptal
                            </button>
                          )}
                          {canEdit && n.status === "failed" && (
                            <button type="button" className="mini-btn" onClick={() => resend(n)}>
                              <Send size={13} aria-hidden="true" /> Yeniden
                            </button>
                          )}
                          {canEdit && (
                            <button type="button" className="mini-btn" onClick={() => onDuplicate(n)} title="Kopyasını oluştur">
                              <Copy size={13} aria-hidden="true" />
                            </button>
                          )}
                          {canEdit && ["draft", "scheduled", "cancelled", "failed"].includes(n.status) && (
                            <button type="button" className="mini-btn danger" onClick={() => remove(n)} aria-label="Sil">
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {pages > 1 && (
        <div className="pagination">
          <button type="button" className="page-btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            ‹ Geri
          </button>
          <span className="page-info">
            {page + 1} / {pages}
          </span>
          <button type="button" className="page-btn" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
            İleri ›
          </button>
        </div>
      )}
    </Section>
  );
}
