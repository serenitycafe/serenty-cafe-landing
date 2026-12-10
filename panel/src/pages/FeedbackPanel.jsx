// =============================================================================
// FeedbackPanel — Öneri & Şikayet: SÜRDÜRÜLEBİLİR SOHBET (Serenity)
// =============================================================================
// Her görüş (feedback_threads: puan 1–5, konular, geri arama isteği) o
// müşteriye özel bir sohbet dizisi:
//
//   sol  → konuşma listesi (son mesaj + okunmamış rozeti)
//   sağ  → seçili konuşmanın mesajları + her zaman açık yazma kutusu
//
// Mesajlar `feedback_messages` tablosunda; panel yazmayı yalnızca
// feedback_admin_reply RPC'siyle yapar (sender='staff' sunucuda yazılır,
// müşteriye uygulama içi bildirim + push gider). Okundu: feedback_mark_read.
// Durum (open / answered / closed) ve atama doğrudan tablo güncellemesiyle
// (grant: status, assigned_to, unread_staff).
//
// Koordinat'la eşitlik (migration 20261212100800_notifications_feedback_parity.sql):
//   • ✉️ Yeni mesaj — panelden müşteriye konuşma başlat (feedback_admin_start;
//     kind = 'admin', puansız). components/NewMessageModal.jsx
//   • Konuşma silme (feedback_admin_delete_thread) ve tek mesaj silme
//     (feedback_admin_delete_message).
//   • Çevrimiçi / sohbette / yazıyor… göstergesi (lib/chatPresence.js — Supabase
//     Realtime presence + broadcast; uygulamadaki src/lib/chatPresence.js ile aynı kanallar).
//   • Açılış kartı: müşterinin puanı/konuları her zaman sohbetin başında durur
//     (ilk yanıttan sonra kaybolmaz). Mesajlar 30 gün saklanır (feedback_purge_old).
// -----------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { errText, rpc } from "../lib/api";
import { fetchProfileNames } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { useToast } from "../components/Toast.jsx";
import { refreshNavBadges } from "../lib/navBadges";
import NewMessageModal from "../components/NewMessageModal.jsx";
import { useChatPresence } from "../lib/chatPresence";

// Uygulamadaki konu çipleri — serentycafe-app src/app/feedback.js TOPICS ile
// AYNI metinler (sunucuya etiketin kendisi yazılır). Listede olmayan konu
// 💬 ile gösterilir.
const TOPIC_ICON = {
  "Kahve lezzeti": "☕",
  "Tatlı & yemek": "🍰",
  Hizmet: "🧑‍🍳",
  "Ortam & müzik": "🎵",
  Temizlik: "🧼",
  Fiyat: "💳",
  Uygulama: "📱",
};

// Puan → rozet rengi: 1–2 şikayet, 3 nötr, 4–5 memnuniyet.
const ratingMeta = (r, kind) => {
  if (kind === "admin") return { label: "Serenity'den mesaj", icon: "✉️", cls: "fb-type-suggestion" };
  const v = Number(r) || 0;
  return {
    label: `${v}/5 yaprak`,
    icon: "🍃",
    cls: v <= 2 ? "fb-type-complaint" : v >= 4 ? "fb-type-suggestion" : "fb-type-other",
  };
};

const STATUS_LABEL = { open: "Açık", answered: "Yanıtlandı", closed: "Çözüldü" };

const THREAD_SELECT =
  "id, user_id, kind, rating, topics, wants_callback, status, unread_staff, unread_user, assigned_to, last_message_at, created_at";

function fmt(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleDateString("tr-TR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

// Liste satırındaki kısa zaman: bugünse saat, değilse tarih.
function shortTime(ts) {
  if (!ts) return "";
  try {
    const d = new Date(ts);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    return d.toLocaleDateString("tr-TR", sameDay ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short" });
  } catch {
    return "";
  }
}

// Konuşmanın mesajsız özeti (müşteri yalnız puan verip konu seçebilir).
const ratingSummary = (t) =>
  t.kind === "admin" ? "Serenity'den mesaj" : `${t.rating}/5 yaprak${t.topics?.length ? ` · ${t.topics.join(", ")}` : ""}`;

// Mesaj uzunluğu: push bildiriminde uzun metin kırpılır (sunucu sınırı 2000).
const MAX_REPLY = 750;

export default function FeedbackPanel() {
  const canEdit = useCan("feedback", true);
  const [threads, setThreads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState({}); // user_id → { name, member_code }
  const [me, setMe] = useState(null);

  // Seçili konuşma + mesajları.
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [draft, setDraft] = useState("");
  // "Yeni mesaj" — dilediğin müşteriye sohbet başlat
  const [composeOpen, setComposeOpen] = useState(false);

  const listRef = useRef(null);
  const endRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id || null));
  }, []);

  // --- Konuşma listesi -----------------------------------------------------
  // İki sorgu: konuşmalar + bu konuşmaların mesajları (son mesaj ve okunmamış
  // sayısı istemcide çıkarılır — satır başına ayrı sorgu atılmaz).
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("feedback_threads")
      .select(THREAD_SELECT)
      .order("last_message_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error(error);
      toast.error("Geri bildirimler yüklenemedi: " + errText(error));
      setLoading(false);
      return;
    }
    const rows = data || [];
    const ids = rows.map((t) => t.id);
    const byThread = {};
    if (ids.length) {
      const { data: msgs, error: mErr } = await supabase
        .from("feedback_messages")
        .select("thread_id, sender, body, created_at")
        .in("thread_id", ids)
        .order("created_at", { ascending: false })
        .limit(2000);
      if (mErr) console.error(mErr);
      for (const m of msgs || []) (byThread[m.thread_id] ||= []).push(m);
    }
    setThreads(
      rows.map((t) => {
        const list = byThread[t.id] || []; // yeniden eskiye
        const last = list[0];
        // Okunmamış = son personel yanıtından sonraki müşteri mesajları.
        let trailing = 0;
        for (const m of list) {
          if (m.sender !== "user") break;
          trailing += 1;
        }
        return {
          ...t,
          last_message: last?.body || null,
          last_sender: last?.sender || null,
          unread_count: t.unread_staff ? Math.max(trailing, 1) : 0,
        };
      })
    );
    setLoading(false);
    const missing = [...new Set(rows.flatMap((t) => [t.user_id, t.assigned_to]).filter(Boolean))];
    if (missing.length) fetchProfileNames(missing).then((m) => setNames((n) => ({ ...n, ...m }))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Seçili konuşmanın mesajları ----------------------------------------
  const loadMessages = useCallback(
    async (id, { silent } = {}) => {
      if (!id) return setMessages([]);
      if (!silent) setMsgLoading(true);
      const { data, error } = await supabase
        .from("feedback_messages")
        .select("id, sender, author_id, body, created_at")
        .eq("thread_id", id)
        .order("created_at");
      if (!silent) setMsgLoading(false);

      if (error) {
        toast.error("Mesajlar yüklenemedi: " + errText(error));
        return;
      }
      setMessages(data || []);

      // Müşterinin mesajlarını okundu işaretle (rozet sıfırlansın).
      supabase.rpc("feedback_mark_read", { p_thread: id }).then(({ error: e }) => {
        if (!e) {
          refreshNavBadges();
          setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, unread_count: 0, unread_staff: false } : t)));
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadMessages(activeId);
    setDraft("");
  }, [activeId, loadMessages]);

  // --- SEKME ARKADAYKEN UYARI ---------------------------------------------
  // Yönetici başka sekmedeyken müşteri mesajı gelirse sayfa başlığı "(1) …"
  // olur; sekmeye dönünce başlık eski hâline döner.
  const pendingRef = useRef(0);
  const pingUnread = useCallback(() => {
    if (typeof document === "undefined") return;
    if (!document.hidden) return; // sekme öndeyse toast zaten yeterli
    pendingRef.current += 1;
    document.title = `(${pendingRef.current}) Yeni mesaj — Serenity`;
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const base = document.title;
    const onVisible = () => {
      if (!document.hidden) {
        pendingRef.current = 0;
        document.title = base;
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      document.title = base;
    };
  }, []);

  // activeId'yi realtime callback'inde GÜNCEL okumak için ref'te tut.
  const activeIdRef = useRef(null);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  // Realtime: yeni mesaj / yeni görüş gelince listeyi ve açık sohbeti tazele.
  // Abonelik BİR KEZ kurulur (güncel fonksiyonlar ref'ten); kanal adı bu
  // sayfa örneğine özel. İki tablo da supabase_realtime yayınında.
  const rtRef = useRef({});
  rtRef.current = { load, loadMessages, pingUnread, toast };
  useEffect(() => {
    const ch = supabase
      .channel(`panel-feedback-chat-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "feedback_messages" }, (payload) => {
        const { load, loadMessages, pingUnread, toast } = rtRef.current;
        load();
        const m = payload.new;
        // Açık olan konuşmaya geldiyse mesajı hemen ekle.
        if (m?.thread_id === activeIdRef.current) {
          loadMessages(activeIdRef.current, { silent: true });
        }
        // MÜŞTERİ yazdıysa uyar; kendi yanıtlarımız için uyarı gürültü olurdu.
        if (m?.sender === "user") {
          pingUnread();
          if (m.thread_id !== activeIdRef.current) toast.info("Yeni mesaj geldi");
        }
      })
      // Mesajsız görüş (yalnız puan) de listeye düşsün.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "feedback_threads" }, () => {
        const { load, pingUnread } = rtRef.current;
        load();
        pingUnread();
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  // Yeni mesaj gelince en alta kaydır.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // --- Eylemler ------------------------------------------------------------
  async function send() {
    const text = draft.trim();
    if (!text || !activeId || !canEdit) return;

    setBusy(true);
    live.stopTyping();
    try {
      await rpc(
        "feedback_admin_reply",
        { p_thread: activeId, p_body: text, p_close: false },
        { not_found: "Konuşma bulunamadı.", invalid: "Mesaj boş olamaz." }
      );
      toast.success("Mesaj gönderildi");
      setDraft("");
      loadMessages(activeId, { silent: true });
      load();
      refreshNavBadges();
    } catch (e) {
      toast.error("Mesaj gönderilemedi: " + errText(e));
    } finally {
      setBusy(false);
    }
  }

  // Enter gönderir, Shift+Enter satır atlar (sohbet arayüzü beklentisi).
  function onDraftKey(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim() && !busy) send();
    }
  }

  async function updateThread(id, patch, okText) {
    setBusy(true);
    const { data, error } = await supabase.from("feedback_threads").update(patch).eq("id", id).select("id");
    setBusy(false);
    if (error || !data?.length) {
      return toast.error("İşlem başarısız: " + (error ? errText(error) : "yetkin olmayabilir."));
    }
    setThreads((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    refreshNavBadges();
    toast.success(okText);
  }

  async function remove(id) {
    if (!window.confirm("Bu konuşmayı ve TÜM mesajlarını kalıcı olarak silmek istiyor musun?")) return;
    setBusy(true);
    try {
      await rpc("feedback_admin_delete_thread", { p_thread: id }, { not_found: "Konuşma zaten silinmiş." });
      setThreads((prev) => prev.filter((f) => f.id !== id));
      if (activeId === id) setActiveId(null);
      refreshNavBadges();
      toast.success("Konuşma silindi");
    } catch (e) {
      toast.error("Silinemedi: " + errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeMessage(m) {
    if (!window.confirm("Bu mesaj sohbetten (müşterinin ekranından da) kalıcı olarak silinsin mi?")) return;
    try {
      await rpc("feedback_admin_delete_message", { p_id: m.id }, { not_found: "Mesaj zaten silinmiş." });
      setMessages((prev) => prev.filter((x) => x.id !== m.id));
      load();
      toast.success("Mesaj silindi");
    } catch (e) {
      toast.error("Silinemedi: " + errText(e));
    }
  }

  // --- Türetilmiş veriler --------------------------------------------------
  const active = useMemo(() => threads.find((t) => t.id === activeId) || null, [threads, activeId]);

  // Anlık durum: müşteri uygulamada mı, sohbette mi, yazıyor mu (lib/chatPresence)
  const live = useChatPresence(active?.user_id || null, active?.id || null);
  const liveStatus = live.typing
    ? { cls: "typing", text: "yazıyor…" }
    : live.online
      ? { cls: "online", text: live.inChat ? "Çevrimiçi · sohbette" : "Çevrimiçi" }
      : { cls: "offline", text: live.lastSeen ? `Son görülme: ${fmt(live.lastSeen)}` : "Çevrimdışı" };

  const authorName = (f) => names[f?.user_id]?.name?.trim() || "Müşteri";
  const memberCode = (f) => names[f?.user_id]?.member_code;

  const initials = (f) => {
    const n = authorName(f);
    const parts = n.split(/\s+/).filter(Boolean);
    const s = (parts[0]?.[0] || "") + (parts[1]?.[0] || "");
    return (s || "M").toLocaleUpperCase("tr-TR");
  };

  const assigneeLabel = (f) =>
    !f?.assigned_to ? null : f.assigned_to === me ? "Sen" : names[f.assigned_to]?.name?.trim() || "Panel kullanıcısı";

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Öneri &amp; Şikayet</h1>
          <p className="page-sub">
            Her görüş, o müşteriye özel bir sohbettir. Yazdığın her mesaj
            müşteriye push + uygulama içi bildirim olarak gider; müşteri de aynı
            sohbetten sana geri yazabilir. Mesajlar 30 gün saklanır, sonra
            otomatik silinir.
          </p>
        </div>
        {canEdit && (
          <button className="btn-primary" onClick={() => setComposeOpen(true)}>
            ✉️ Yeni mesaj
          </button>
        )}
      </div>

      {composeOpen && (
        <NewMessageModal
          toast={toast}
          onClose={() => setComposeOpen(false)}
          onSent={async (threadId) => {
            setComposeOpen(false);
            await load();
            setActiveId(threadId);
            loadMessages(threadId);
          }}
        />
      )}

      {/* İki bölme: konuşma listesi | sohbet. Telefonda liste ve sohbet
          sırayla gösterilir (bkz. styles.css fb-chat mobil kuralları). */}
      <div className={"fb-chat" + (activeId ? " has-active" : "")}>
        {/* ---------------- SOL: KONUŞMA LİSTESİ ---------------- */}
        <aside className="fb-threads" ref={listRef}>
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => <div className="fb-thread skeleton" key={i} style={{ height: 66 }} />)
          ) : threads.length === 0 ? (
            <div className="empty">Kayıt yok.</div>
          ) : (
            threads.map((f) => {
              const meta = ratingMeta(f.rating, f.kind);
              const unread = Number(f.unread_count) || 0;
              return (
                <button
                  key={f.id}
                  className={"fb-thread" + (activeId === f.id ? " on" : "") + (unread > 0 ? " unread" : "")}
                  onClick={() => setActiveId(f.id)}
                >
                  <span className="fb-avatar">{initials(f)}</span>
                  <span className="fb-thread-main">
                    <span className="fb-thread-top">
                      <b>{authorName(f)}</b>
                      <span className="fb-thread-time">{shortTime(f.last_message_at || f.created_at)}</span>
                    </span>
                    <span className="fb-thread-sub">
                      <span className={"fb-dot " + meta.cls} title={meta.label}>
                        {meta.icon}
                        {f.kind === "admin" ? "" : f.rating}
                      </span>
                      {f.wants_callback && (
                        <span className="fb-dot" title="Aranmak istiyor">
                          📞
                        </span>
                      )}
                      <span className="fb-thread-last">
                        {f.status === "closed" ? "✓ " : ""}
                        {f.last_sender === "staff" ? "Sen: " : ""}
                        {f.last_message || ratingSummary(f)}
                      </span>
                      {unread > 0 && <span className="fb-unread">{unread}</span>}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </aside>

        {/* ---------------- SAĞ: SOHBET ---------------- */}
        <section className="fb-conv">
          {!active ? (
            <div className="fb-conv-empty">
              <div className="fb-conv-empty-ic">💬</div>
              <p>Soldan bir konuşma seç.</p>
            </div>
          ) : (
            <>
              <header className="fb-conv-head">
                {/* Telefonda listeye dönüş — geniş ekranda gizli. */}
                <button className="fb-back" onClick={() => setActiveId(null)} aria-label="Listeye dön">
                  ‹
                </button>
                <span className="fb-avatar">{initials(active)}</span>
                <div className="fb-conv-who">
                  <b>{authorName(active)}</b>
                  {/* Anlık durum (realtime): ● Çevrimiçi / yazıyor… / Son görülme */}
                  <span className={"fb-live " + liveStatus.cls}>
                    <i className="fb-live-dot" />
                    {liveStatus.text}
                  </span>
                  <span>
                    {memberCode(active) ? `#${memberCode(active)} · ` : ""}
                    {STATUS_LABEL[active.status] || active.status}
                    {assigneeLabel(active) ? ` · Atanan: ${assigneeLabel(active)}` : ""}
                  </span>
                  {active.kind !== "admin" && (
                    <span>
                      {active.topics?.length
                        ? active.topics.map((t) => `${TOPIC_ICON[t] || "💬"} ${t}`).join("  ")
                        : "Konu seçilmedi"}
                      {active.wants_callback ? "  ·  📞 Aranmak istiyor" : ""}
                    </span>
                  )}
                </div>
                <div className="fb-conv-actions">
                  <span className={"fb-type " + ratingMeta(active.rating, active.kind).cls}>
                    {ratingMeta(active.rating, active.kind).icon} {ratingMeta(active.rating, active.kind).label}
                  </span>
                  {canEdit && me && active.assigned_to !== me && (
                    <button
                      className="mini-btn"
                      disabled={busy}
                      onClick={() => updateThread(active.id, { assigned_to: me }, "Konuşma sana atandı")}
                    >
                      👤 Bana ata
                    </button>
                  )}
                  {canEdit &&
                    (active.status === "closed" ? (
                      <button
                        className="mini-btn"
                        disabled={busy}
                        onClick={() => updateThread(active.id, { status: "open" }, "Açık olarak işaretlendi")}
                      >
                        ↩ Açık yap
                      </button>
                    ) : (
                      <button
                        className="mini-btn"
                        disabled={busy}
                        onClick={() => updateThread(active.id, { status: "closed" }, "Çözüldü olarak işaretlendi")}
                      >
                        ✓ Çözüldü
                      </button>
                    ))}
                  {canEdit && (
                    <button className="mini-btn danger" disabled={busy} onClick={() => remove(active.id)}>
                      🗑 Sil
                    </button>
                  )}
                </div>
              </header>

              <div className="fb-msgs">
                {msgLoading ? (
                  <div className="empty">Yükleniyor…</div>
                ) : (
                  <>
                    {/* Açılış kartı: müşterinin puanı ve konuları HER ZAMAN sohbetin
                        başında durur (Koordinat'taki "açılış mesajı kayboluyor"
                        hatasının karşılığı — ilk yanıttan sonra da görünür). */}
                    {active.kind !== "admin" && (
                      <div className="fb-msg user">
                        <div className="fb-bubble">
                          <p>
                            {"🍃".repeat(Math.max(0, Math.min(5, Number(active.rating) || 0)))} {ratingSummary(active)}
                            {active.wants_callback ? " · Aranmak istiyor" : ""}
                          </p>
                          <span className="fb-msg-time">{fmt(active.created_at)}</span>
                        </div>
                      </div>
                    )}
                    {messages.length === 0 && active.kind === "admin" && <div className="empty">Henüz mesaj yok.</div>}
                  </>
                )}
                {!msgLoading &&
                  messages.map((m) => (
                    <div key={m.id} className={"fb-msg " + (m.sender === "staff" ? "admin" : "user")}>
                      <div className="fb-bubble">
                        {m.sender === "staff" && (
                          <span className="fb-bubble-who">
                            🛡 {m.author_id && m.author_id === me ? "Sen" : names[m.author_id]?.name?.trim() || "Serenity Cafe"}
                          </span>
                        )}
                        <p>{m.body}</p>
                        <span className="fb-msg-time">
                          {fmt(m.created_at)}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => removeMessage(m)}
                              title="Mesajı sil"
                              aria-label="Mesajı sil"
                              style={{ marginLeft: 6, border: 0, background: "none", padding: 0, cursor: "pointer", color: "inherit", opacity: 0.6, font: "inherit" }}
                            >
                              🗑
                            </button>
                          )}
                        </span>
                      </div>
                    </div>
                  ))}
                <div ref={endRef} />
              </div>

              {/* Yazma kutusu HER ZAMAN açık — sohbet bitmiş sayılmaz. */}
              <footer className="fb-composer">
                <textarea
                  rows={2}
                  maxLength={MAX_REPLY}
                  value={draft}
                  disabled={!canEdit || busy}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    live.onDraftChange(e.target.value);
                  }}
                  onKeyDown={onDraftKey}
                  placeholder={canEdit ? `${authorName(active)} kullanıcısına yaz…` : "Yanıt vermek için düzenleme yetkisi gerekir."}
                />
                <div className="fb-composer-side">
                  <button className="btn-primary" disabled={!canEdit || !draft.trim() || busy} onClick={send}>
                    {busy ? "…" : "➤"}
                  </button>
                  <span className="field-hint">
                    {draft.length}/{MAX_REPLY}
                  </span>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
