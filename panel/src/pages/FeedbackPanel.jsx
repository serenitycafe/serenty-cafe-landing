import { useEffect, useRef, useState } from "react";
import { ArrowLeft, MessageSquare, PhoneCall, Send, UserCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errText, rpc, unwrap } from "../lib/api";
import { personLabel, useAsync, useProfileNames } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtDateTime, fmtRel } from "../lib/format";
import { refreshNavBadges } from "../lib/navBadges";
import { FEEDBACK_STATUS } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Loading, PageHead, Pill } from "../components/ui.jsx";

/** 1–5 yaprak puanı. */
export function Leaves({ value }) {
  const v = Math.max(0, Math.min(5, Number(value) || 0));
  return (
    <span className={"leaves" + (v <= 2 ? " low" : "")} role="img" aria-label={`${v} / 5 yaprak`} title={`${v} / 5`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < v ? "on" : ""} aria-hidden="true">
          🍃
        </span>
      ))}
    </span>
  );
}

const THREAD_SELECT = "id, user_id, rating, topics, wants_callback, status, unread_staff, unread_user, assigned_to, last_message_at, created_at";

export default function FeedbackPanel() {
  const canEdit = useCan("feedback", true);
  const [status, setStatus] = useState("open");
  const [rating, setRating] = useState("");
  const [callback, setCallback] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [me, setMe] = useState(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id || null));
  }, []);

  const q = useAsync(async () => {
    let query = supabase.from("feedback_threads").select(THREAD_SELECT).order("last_message_at", { ascending: false }).limit(200);
    if (status) query = query.eq("status", status);
    if (rating === "low") query = query.lte("rating", 2);
    else if (rating === "mid") query = query.eq("rating", 3);
    else if (rating === "high") query = query.gte("rating", 4);
    if (callback) query = query.eq("wants_callback", true);
    if (unreadOnly) query = query.eq("unread_staff", true);
    return unwrap(await query) || [];
  }, [status, rating, callback, unreadOnly]);

  useEffect(() => {
    const ch = supabase
      .channel("panel-feedback-threads")
      .on("postgres_changes", { event: "*", schema: "public", table: "feedback_threads" }, () => q.reload({ silent: true }))
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const threads = q.data || [];
  const listNames = useProfileNames(threads.map((t) => t.user_id));
  const open = threads.find((t) => t.id === openId) || null;

  return (
    <div className={"wrap wide fb-page" + (openId ? " has-open" : "")}>
      <PageHead icon={MessageSquare} title="Öneri & Şikayet" sub="Müşterilerin puan ve mesajları. Yanıtın müşteriye uygulama bildirimi olarak gider." />
      <div className="filter-bar">
        <select className="filter-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Durum">
          <option value="">Tüm durumlar</option>
          {Object.entries(FEEDBACK_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select className="filter-select" value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Puan">
          <option value="">Tüm puanlar</option>
          <option value="low">1–2 yaprak (memnun değil)</option>
          <option value="mid">3 yaprak</option>
          <option value="high">4–5 yaprak</option>
        </select>
        <label className="inline-check">
          <input type="checkbox" checked={callback} onChange={(e) => setCallback(e.target.checked)} /> Yalnız aranmak isteyenler
        </label>
        <label className="inline-check">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Yalnız okunmamış
        </label>
      </div>
      <ErrorBox error={q.error} onRetry={q.reload} />

      <div className="fb-layout">
        <div className="fb-list" role="list">
          {q.loading && !q.data ? (
            <Loading />
          ) : !threads.length ? (
            <Empty icon="💬">Mesaj yok.</Empty>
          ) : (
            threads.map((t) => (
              <button
                key={t.id}
                type="button"
                role="listitem"
                className={"fb-item" + (t.id === openId ? " active" : "") + (t.unread_staff ? " unread" : "")}
                onClick={() => setOpenId(t.id)}
              >
                <span className="fb-item-top">
                  <b>{personLabel(listNames, t.user_id)}</b>
                  <small>{fmtRel(t.last_message_at)}</small>
                </span>
                <span className="fb-item-sub">
                  <Leaves value={t.rating} />
                  {t.topics?.length ? ` ${t.topics.join(", ")}` : ""}
                </span>
                <span className="pill-row">
                  <Pill cls={FEEDBACK_STATUS[t.status]?.cls}>{FEEDBACK_STATUS[t.status]?.label}</Pill>
                  {t.wants_callback && <Pill cls="accent">Aranmak istiyor</Pill>}
                  {t.unread_staff && <span className="dot-unread" aria-label="Okunmamış" />}
                </span>
              </button>
            ))
          )}
        </div>
        <div className="fb-chat">
          {open ? (
            <Thread key={open.id} thread={open} me={me} canEdit={canEdit} onBack={() => setOpenId(null)} onChanged={() => q.reload({ silent: true })} />
          ) : (
            <Empty icon="💬">Soldan bir konuşma seç.</Empty>
          )}
        </div>
      </div>
    </div>
  );
}

function Thread({ thread, me, canEdit, onBack, onChanged }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const msgs = useAsync(
    async () => unwrap(await supabase.from("feedback_messages").select("id, sender, author_id, body, created_at").eq("thread_id", thread.id).order("created_at")) || [],
    [thread.id],
  );
  const names = useProfileNames([thread.assigned_to, thread.user_id, ...((msgs.data || []).map((m) => m.author_id))]);

  // Açılınca okundu işaretle (yalnız düzenleme yetkisiyle).
  useEffect(() => {
    if (!canEdit || !thread.unread_staff) return;
    rpc("feedback_mark_read", { p_thread: thread.id })
      .then(() => {
        onChanged();
        refreshNavBadges();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id]);

  useEffect(() => {
    const ch = supabase
      .channel("panel-feedback-" + thread.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "feedback_messages", filter: `thread_id=eq.${thread.id}` }, (p) => {
        msgs.setData((list) => (list || []).some((m) => m.id === p.new.id) ? list : [...(list || []), p.new]);
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs.data?.length]);

  async function send(close) {
    const text = body.trim();
    if (text.length < 1) return toast.error("Mesaj yaz.");
    setBusy(true);
    try {
      await rpc("feedback_admin_reply", { p_thread: thread.id, p_body: text, p_close: close });
      setBody("");
      toast.success(close ? "Yanıt gönderildi, konuşma kapatıldı." : "Yanıt gönderildi.");
      msgs.reload({ silent: true });
      onChanged();
      refreshNavBadges();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function update(patch, msg) {
    try {
      unwrap(await supabase.from("feedback_threads").update(patch).eq("id", thread.id).select("id"));
      toast.success(msg);
      onChanged();
      refreshNavBadges();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  const who = names[thread.user_id];
  return (
    <div className="fb-thread">
      <div className="fb-thread-head">
        <button type="button" className="icon-btn fb-back" onClick={onBack} aria-label="Listeye dön">
          <ArrowLeft size={18} />
        </button>
        <div className="fb-thread-title">
          <b>{personLabel(names, thread.user_id)}</b>
          <small>
            {who?.member_code ? `#${who.member_code} · ` : ""}
            {fmtDateTime(thread.created_at)}
          </small>
          <span className="fb-meta">
            <Leaves value={thread.rating} />
            {(thread.topics || []).map((tp) => (
              <Pill key={tp} cls="neutral">
                {tp}
              </Pill>
            ))}
            {thread.wants_callback && (
              <Pill cls="accent">
                <PhoneCall size={12} aria-hidden="true" /> Aranmak istiyor
              </Pill>
            )}
          </span>
        </div>
        <div className="fb-thread-actions">
          <Pill cls={FEEDBACK_STATUS[thread.status]?.cls}>{FEEDBACK_STATUS[thread.status]?.label}</Pill>
          {canEdit && (
            <>
              {thread.assigned_to !== me && me && (
                <button type="button" className="mini-btn" onClick={() => update({ assigned_to: me }, "Konuşma sana atandı.")}>
                  <UserCheck size={13} aria-hidden="true" /> Bana ata
                </button>
              )}
              {thread.status !== "closed" ? (
                <button type="button" className="mini-btn" onClick={() => update({ status: "closed" }, "Konuşma kapatıldı.")}>
                  Kapat
                </button>
              ) : (
                <button type="button" className="mini-btn" onClick={() => update({ status: "open" }, "Konuşma yeniden açıldı.")}>
                  Yeniden aç
                </button>
              )}
              {!thread.unread_staff && (
                <button type="button" className="mini-btn" onClick={() => update({ unread_staff: true }, "Okunmadı olarak işaretlendi.")}>
                  Okunmadı yap
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {thread.assigned_to && (
        <p className="fb-assignee">Atanan: {thread.assigned_to === me ? "Sen" : personLabel(names, thread.assigned_to, "Panel kullanıcısı")}</p>
      )}
      <div className="fb-messages" aria-live="polite">
        <ErrorBox error={msgs.error} onRetry={msgs.reload} />
        {msgs.loading && !msgs.data ? (
          <Loading />
        ) : (
          (msgs.data || []).map((m) => (
            <div key={m.id} className={"fb-msg " + (m.sender === "staff" ? "staff" : "user")}>
              <p>{m.body}</p>
              <small title={fmtDateTime(m.created_at)}>
                {m.sender === "staff" ? `Serenity Cafe${m.author_id && names[m.author_id]?.name ? ` (${names[m.author_id].name})` : ""}` : personLabel(names, thread.user_id)} · {fmtRel(m.created_at)}
              </small>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
      {canEdit ? (
        <form
          className="fb-reply"
          onSubmit={(e) => {
            e.preventDefault();
            send(false);
          }}
        >
          <textarea
            rows={3}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Yanıtını yaz… (Ctrl+Enter gönderir)"
            aria-label="Yanıt"
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(false);
            }}
          />
          <div className="fb-reply-actions">
            <button type="button" className="btn-secondary" onClick={() => send(true)} disabled={busy || !body.trim()}>
              Yanıtla ve kapat
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !body.trim()}>
              <Send size={15} aria-hidden="true" /> Gönder
            </button>
          </div>
        </form>
      ) : (
        <p className="note-box">Yanıt vermek için düzenleme yetkisi gerekir.</p>
      )}
    </div>
  );
}
