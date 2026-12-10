// =============================================================================
// FeedbackPanel — Öneri & Şikayet: SÜRDÜRÜLEBİLİR SOHBET
// =============================================================================
// Eskiden tek seferlikti: admin `admin_response` alanına bir cevap yazıyor ve
// konuşma bitiyordu (ikinci cevap ilkinin ÜZERİNE yazıyordu). Artık her geri
// bildirim, o kullanıcıya özel bir sohbet dizisi:
//
//   sol  → konuşma listesi (son mesaj + okunmamış rozeti)
//   sağ  → seçili konuşmanın mesajları + her zaman açık yazma kutusu
//
// Mesajlar `feedback_messages` tablosunda; yazma yalnızca RPC üzerinden yapılır
// (bkz. supabase/feedback_chat.sql — istemci `sender` alanını belirleyemez,
// yoksa kullanıcı kendi konuşmasına sahte "admin" mesajı ekleyebilirdi).
// -----------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/Toast.jsx";
import { refreshNavBadges } from "../lib/navBadges";
import NewMessageModal from "../components/NewMessageModal.jsx";
import { useChatPresence } from "../lib/chatPresence";

// Uygulamadaki geri bildirim tipleri — config/feedbackTypes.js ile AYNI
// `value` anahtarları. ⚠️ İki listenin ayrışması panelde "bilinmeyen tür"
// demek: kullanıcı "Müzik" seçer, panel onu "Diğer" gösterir ve filtre
// yakalamaz. Yeni tür eklenirse HER İKİ dosyaya da eklenmeli.
const TYPE_META = {
  cleanliness: { label: "Temizlik ve Hijyen", icon: "🧼", cls: "fb-type-other" },
  staff: { label: "Personel", icon: "🧑‍🍳", cls: "fb-type-other" },
  coffee_drinks: { label: "Kahve ve İçecekler", icon: "☕", cls: "fb-type-other" },
  food_desserts: { label: "Yiyecek ve Tatlılar", icon: "🍰", cls: "fb-type-other" },
  store_products: { label: "Mağaza / Ürünler", icon: "🛍️", cls: "fb-type-other" },
  music: { label: "Müzik", icon: "🎵", cls: "fb-type-other" },
  comfort: { label: "Mekân & Konfor", icon: "🛋️", cls: "fb-type-other" },
  garden: { label: "Bahçe / Dış Alan", icon: "🌿", cls: "fb-type-other" },
  app: { label: "Uygulama", icon: "📱", cls: "fb-type-other" },
  payment: { label: "Ödeme", icon: "💳", cls: "fb-type-other" },
  suggestion: { label: "Yeni fikir / Öneri", icon: "💡", cls: "fb-type-suggestion" },
  complaint: { label: "Şikayet", icon: "⚠️", cls: "fb-type-complaint" },
  satisfaction: { label: "Memnuniyet", icon: "😊", cls: "fb-type-suggestion" },
  other: { label: "Diğer", icon: "💬", cls: "fb-type-other" },
  // Öğrenci doğrulaması reddedilen kullanıcının iletişim mesajı (uygulamada
  // Öğrenci Doğrulama ekranından gelir; mesaj red sebebiyle başlar).
  student_verification: { label: "Öğrenci Doğrulama", icon: "🎓", cls: "fb-type-other" },
  // Panelden yöneticinin başlattığı sohbet (supabase/feedback_admin_start.sql)
  admin_message: { label: "Koordinat'tan mesaj", icon: "✉️", cls: "fb-type-suggestion" },
};

const typeMeta = (t) =>
  TYPE_META[t] || { label: t || "Diğer", icon: "💬", cls: "fb-type-other" };

// ⚠️ TABS KALDIRILDI: filtre şeridi (Tümü / Şikayet / Öneri) artık yok,
// tüm konuşmalar tek listede. Tür bilgisi satır rozetinde duruyor (TYPE_META).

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
    return d.toLocaleDateString("tr-TR", sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { day: "2-digit", month: "short" });
  } catch {
    return "";
  }
}

// Mesaj uzunluğu: push bildiriminde uzun metin kırpılır.
const MAX_REPLY = 750;

export default function FeedbackPanel() {
  const [threads, setThreads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Seçili konuşma + mesajları.
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [draft, setDraft] = useState("");

  // Sohbet migration'ı (feedback_chat.sql) çalıştırılmış mı?
  // null = bilinmiyor. false ise sohbet arayüzü yerine kurulum uyarısı çıkar.
  const [chatReady, setChatReady] = useState(null);
  // "Yeni mesaj" — dilediğin kullanıcıya sohbet başlat
  const [composeOpen, setComposeOpen] = useState(false);

  const listRef = useRef(null);
  const endRef = useRef(null);
  const toast = useToast();

  // --- Konuşma listesi -----------------------------------------------------
  const load = useCallback(async () => {
    // feedback_threads(): tek çağrıda başlık + son mesaj + okunmamış sayısı.
    // N+1 sorgu yapmamak için RPC; her satır için ayrı mesaj sorgusu atmak
    // 50 konuşmada 51 istek demekti.
    const { data, error } = await supabase.rpc("feedback_threads");

    if (error) {
      // PGRST202 = fonksiyon yok → migration çalıştırılmamış. Panel yine de
      // çalışsın: eski düz sorguya düşüp salt okunur liste gösteriyoruz.
      if (error.code === "PGRST202") {
        setChatReady(false);
        const fb = await supabase
          .from("feedback")
          .select(
            "id, type, message, is_resolved, created_at, user_id, admin_response, responded_at, profiles!feedback_user_id_fkey ( first_name, last_name, email )",
          )
          .order("created_at", { ascending: false });
        if (!fb.error) {
          setThreads(
            (fb.data || []).map((f) => ({
              ...f,
              first_name: f.profiles?.first_name,
              last_name: f.profiles?.last_name,
              email: f.profiles?.email,
              last_message: f.admin_response || f.message,
              last_sender: f.admin_response ? "admin" : "user",
              last_message_at: f.responded_at || f.created_at,
              unread_count: 0,
            })),
          );
        } else {
          toast.error("Geri bildirimler yüklenemedi: " + fb.error.message);
        }
      } else {
        console.error(error);
        toast.error("Geri bildirimler yüklenemedi: " + error.message);
      }
      setLoading(false);
      return;
    }

    setChatReady(true);
    setThreads(data || []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Seçili konuşmanın mesajları ----------------------------------------
  const loadMessages = useCallback(
    async (id, { silent } = {}) => {
      if (!id) return setMessages([]);
      if (!silent) setMsgLoading(true);
      const { data, error } = await supabase
        .from("feedback_messages")
        .select("id, sender, message, created_at, read_at")
        .eq("feedback_id", id)
        .order("created_at");
      if (!silent) setMsgLoading(false);

      if (error) {
        // Tablo yoksa (migration yok) sohbet gösterilemez.
        if (error.code === "42P01") setChatReady(false);
        else toast.error("Mesajlar yüklenemedi: " + error.message);
        return;
      }
      setMessages(data || []);

      // Kullanıcının mesajlarını okundu işaretle (rozet sıfırlansın).
      supabase.rpc("feedback_mark_read", { p_feedback_id: id }).then(({ error: e }) => {
        if (!e) {
          refreshNavBadges();
          setThreads((prev) =>
            prev.map((t) => (t.id === id ? { ...t, unread_count: 0 } : t)),
          );
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadMessages(activeId);
    setDraft("");
  }, [activeId, loadMessages]);

  // --- SEKME ARKADAYKEN UYARI ---------------------------------------------
  // Admin başka sekmedeyken kullanıcı mesajı gelirse ekranda hiçbir şey
  // görmüyordu. Sayfa başlığını "(1) …" yapıp sekme listesinde fark edilir
  // kılıyoruz; sekmeye dönünce başlık eski hâline döner.
  const pendingRef = useRef(0);
  const pingUnread = useCallback(() => {
    if (typeof document === "undefined") return;
    if (!document.hidden) return; // sekme öndeyse toast zaten yeterli
    pendingRef.current += 1;
    document.title = `(${pendingRef.current}) Yeni mesaj — Koordinat`;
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

  // activeId'yi realtime callback'inde GÜNCEL okumak için ref'te tut: callback
  // abonelik kurulduğu andaki değeri kapatır (stale closure) — ref olmadan
  // sohbet değiştirildiğinde yeni mesaj açık pencereye düşmezdi.
  const activeIdRef = useRef(null);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  // Realtime: yeni mesaj gelince listeyi ve açık sohbeti tazele. Kullanıcı
  // uygulamadan yazdığında admin sayfayı yenilemeden görmeli.
  //
  // ⚠️ ABONELİK BİR KEZ KURULUR (bağımlılık yok, güncel fonksiyonlar ref'ten):
  // eskiden [toast, …]'a bağlıydı; her toast'ta (ör. "Yeni mesaj geldi")
  // abonelik kapatılıp AYNI ADLA yeniden açılıyordu. removeChannel eşzamansız
  // olduğu için realtime-js kapanmakta olan eski kanalı döndürüyor, abonelik
  // kopuyor ve mesajlar ancak sayfa yenilenince görünüyordu. Kanal adı da
  // bu sayfa örneğine özel (benzersiz) — aynı ad çakışması bir daha olmasın.
  const rtRef = useRef({});
  rtRef.current = { load, loadMessages, pingUnread, toast };
  useEffect(() => {
    const ch = supabase
      .channel(`admin-feedback-chat-${Math.random().toString(36).slice(2)}`)
      // ⚠️ "feedback" TABLOSU DİNLENMEZ: realtime yayınında (supabase_realtime)
      // değil. Aynı kanala eklendiğinde sunucu kanalın TÜM postgres_changes
      // kurulumunu reddediyordu ("Unable to subscribe to changes…") → mesaj
      // olayları da hiç gelmiyor, yeni mesaj ancak sayfa yenilenince
      // görünüyordu. Yeni konuşma da her zaman bir mesajla açıldığı için
      // feedback_messages INSERT'i listeyi tazelemeye yeter.
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "feedback_messages" },
        (payload) => {
          const { load, loadMessages, pingUnread, toast } = rtRef.current;
          load();
          const m = payload.new;
          // Açık olan konuşmaya geldiyse mesajı hemen ekle.
          if (m?.feedback_id === activeIdRef.current) {
            loadMessages(activeIdRef.current, { silent: true });
          }
          // KULLANICI yazdıysa admin'i uyar. Kendi gönderdiğimiz admin
          // mesajları için uyarı vermek gürültü olurdu.
          // Sekme arkadaysa sayfa başlığı da yanıp söner (aşağıdaki effect).
          if (m?.sender === "user") {
            pingUnread();
            if (m.feedback_id !== activeIdRef.current) {
              toast.info("Yeni mesaj geldi");
            }
          }
        },
      )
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
    if (!text || !activeId) return;

    setBusy(true);
    live.stopTyping();
    const { data, error } = await supabase.rpc("feedback_admin_message", {
      p_feedback_id: activeId,
      p_message: text,
      p_close: false,
    });
    setBusy(false);

    if (error) {
      if (error.code === "PGRST202") {
        toast.error(
          "Sohbet kurulu değil: supabase/feedback_chat.sql dosyasını çalıştır.",
        );
        setChatReady(false);
      } else {
        toast.error("Mesaj gönderilemedi: " + error.message);
      }
      return;
    }
    if (data && data.success === false) {
      toast.error(data.message || "Mesaj gönderilemedi");
      return;
    }

    // Uygulama içi bildirim RPC tarafından HER ZAMAN yazılır; push ek katman.
    if (data?.push_error) {
      toast.error(
        "Mesaj kaydedildi — ancak push gönderilemedi: " + data.push_error,
      );
    } else {
      toast.success("Mesaj gönderildi");
    }

    setDraft("");
    loadMessages(activeId, { silent: true });
    load();
  }

  // Enter gönderir, Shift+Enter satır atlar (sohbet arayüzü beklentisi).
  function onDraftKey(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim() && !busy) send();
    }
  }

  async function toggleResolved(id, next) {
    setBusy(true);
    const { error } = await supabase
      .from("feedback")
      .update({ is_resolved: next })
      .eq("id", id);
    setBusy(false);
    if (error) return toast.error("İşlem başarısız: " + error.message);
    setThreads((prev) =>
      prev.map((f) => (f.id === id ? { ...f, is_resolved: next } : f)),
    );
    toast.success(next ? "Çözüldü olarak işaretlendi" : "Açık olarak işaretlendi");
  }

  async function remove(id) {
    if (
      !window.confirm(
        "Bu konuşmayı ve TÜM mesajlarını kalıcı olarak silmek istiyor musun?",
      )
    )
      return;
    setBusy(true);
    const { error } = await supabase.from("feedback").delete().eq("id", id);
    setBusy(false);
    if (error) return toast.error("Silinemedi: " + error.message);
    setThreads((prev) => prev.filter((f) => f.id !== id));
    if (activeId === id) setActiveId(null);
    toast.success("Konuşma silindi");
  }

  // --- Türetilmiş veriler --------------------------------------------------
  // ⚠️ counts / unresolvedCount / filtered KALDIRILDI: üçü de yalnızca
  // filtre şeridini besliyordu (rozet sayıları + süzme). Şerit kalkınca
  // liste doğrudan `threads` üzerinden çiziliyor — hiçbir konuşma gizlenmiyor.

  const active = useMemo(
    () => threads.find((t) => t.id === activeId) || null,
    [threads, activeId],
  );

  // Anlık durum: kullanıcı uygulamada mı, sohbette mi, yazıyor mu (lib/chatPresence)
  const live = useChatPresence(active?.user_id || null, active?.id || null);
  const liveStatus = live.typing
    ? { cls: "typing", text: "yazıyor…" }
    : live.online
      ? { cls: "online", text: live.inChat ? "Çevrimiçi · sohbette" : "Çevrimiçi" }
      : { cls: "offline", text: live.lastSeen ? `Son görülme: ${fmt(live.lastSeen)}` : "Çevrimdışı" };

  const authorName = (f) => {
    const name = `${f?.first_name || ""} ${f?.last_name || ""}`.trim();
    return name || "Kullanıcı";
  };

  const initials = (f) => {
    const n = authorName(f);
    const parts = n.split(/\s+/).filter(Boolean);
    const s = (parts[0]?.[0] || "") + (parts[1]?.[0] || "");
    return (s || "K").toLocaleUpperCase("tr-TR");
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Öneri &amp; Şikayet</h1>
          <p className="page-sub">
            Her geri bildirim, o kullanıcıya özel bir sohbettir. Yazdığın her
            mesaj kullanıcıya push + uygulama içi bildirim olarak gider; kullanıcı
            da aynı sohbetten sana geri yazabilir. Mesajlar 30 gün saklanır,
            sonra otomatik silinir.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setComposeOpen(true)}>
          ✉️ Yeni mesaj
        </button>
      </div>

      {composeOpen && (
        <NewMessageModal
          toast={toast}
          onClose={() => setComposeOpen(false)}
          onSent={async (feedbackId) => {
            setComposeOpen(false);
            await load();
            setActiveId(feedbackId);
            loadMessages(feedbackId);
          }}
        />
      )}

      {/* ⚠️ FİLTRE ŞERİDİ KALDIRILDI (Tümü / Şikayet / Öneri / tür listesi /
          "Sadece Açık"). Artık TÜM konuşmalar solda tek listede duruyor.

          Sebep yalnızca sadeleştirme değil: filtreler konuşmaların EKRANDAN
          KAYBOLMASINA yol açıyordu. "Sadece Açık" seçiliyken admin cevap
          gönderir göndermez konuşma listeden düşüyordu (o sırada RPC
          is_resolved=true yapıyordu — bkz. supabase/feedback_chat.sql).
          Tür sekmeleri de benzer şekilde konuşmaların bir kısmını gizliyordu.

          Tür bilgisi KAYBOLMADI: her satırda rozet olarak görünmeye devam
          ediyor (aşağıdaki typeMeta kullanımı). */}

      {/* İki bölme: konuşma listesi | sohbet. Telefonda liste ve sohbet
          sırayla gösterilir (bkz. styles.css fb-chat mobil kuralları). */}
      <div className={"fb-chat" + (activeId ? " has-active" : "")}>
        {/* ---------------- SOL: KONUŞMA LİSTESİ ---------------- */}
        <aside className="fb-threads" ref={listRef}>
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div className="fb-thread skeleton" key={i} style={{ height: 66 }} />
            ))
          ) : threads.length === 0 ? (
            <div className="empty">
              Kayıt yok.
            </div>
          ) : (
            threads.map((f) => {
              const meta = typeMeta(f.type);
              const unread = Number(f.unread_count) || 0;
              return (
                <button
                  key={f.id}
                  className={
                    "fb-thread" +
                    (activeId === f.id ? " on" : "") +
                    (unread > 0 ? " unread" : "")
                  }
                  onClick={() => setActiveId(f.id)}
                >
                  <span className="fb-avatar">{initials(f)}</span>
                  <span className="fb-thread-main">
                    <span className="fb-thread-top">
                      <b>{authorName(f)}</b>
                      <span className="fb-thread-time">
                        {shortTime(f.last_message_at || f.created_at)}
                      </span>
                    </span>
                    <span className="fb-thread-sub">
                      <span className={"fb-dot " + meta.cls} title={meta.label}>
                        {meta.icon}
                      </span>
                      <span className="fb-thread-last">
                        {f.last_sender === "admin" ? "Sen: " : ""}
                        {f.last_message || f.message}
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
                <button
                  className="fb-back"
                  onClick={() => setActiveId(null)}
                  aria-label="Listeye dön"
                >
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
                  <span>{active.email || "—"}</span>
                </div>
                <div className="fb-conv-actions">
                  <span className={"fb-type " + typeMeta(active.type).cls}>
                    {typeMeta(active.type).icon} {typeMeta(active.type).label}
                  </span>
                  {active.is_resolved ? (
                    <button
                      className="mini-btn"
                      disabled={busy}
                      onClick={() => toggleResolved(active.id, false)}
                    >
                      ↩ Açık yap
                    </button>
                  ) : (
                    <button
                      className="mini-btn"
                      disabled={busy}
                      onClick={() => toggleResolved(active.id, true)}
                    >
                      ✓ Çözüldü
                    </button>
                  )}
                  <button
                    className="mini-btn danger"
                    disabled={busy}
                    onClick={() => remove(active.id)}
                  >
                    🗑 Sil
                  </button>
                </div>
              </header>

              <div className="fb-msgs">
                {msgLoading ? (
                  <div className="empty">Yükleniyor…</div>
                ) : messages.length === 0 ? (
                  // Sohbet tablosu yoksa en azından açılış mesajını göster.
                  <div className="fb-msg user">
                    <div className="fb-bubble">
                      <p>{active.message}</p>
                      <span className="fb-msg-time">{fmt(active.created_at)}</span>
                    </div>
                  </div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={"fb-msg " + m.sender}>
                      <div className="fb-bubble">
                        {m.sender === "admin" && (
                          <span className="fb-bubble-who">🛡 Sen</span>
                        )}
                        <p>{m.message}</p>
                        <span className="fb-msg-time">{fmt(m.created_at)}</span>
                      </div>
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              {/* Yazma kutusu HER ZAMAN açık — sohbet bitmiş sayılmaz.
                  Eski tasarımda cevap yazılınca kutu kapanıyordu ve ikinci kez
                  yazmak ilk cevabın üzerine yazıyordu. */}
              <footer className="fb-composer">
                <textarea
                  rows={2}
                  maxLength={MAX_REPLY}
                  value={draft}
                  disabled={chatReady === false || busy}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    live.onDraftChange(e.target.value);
                  }}
                  onKeyDown={onDraftKey}
                  placeholder={
                    chatReady === false
                      ? "Sohbet kurulu değil…"
                      : `${authorName(active)} kullanıcısına yaz…`
                  }
                />
                <div className="fb-composer-side">
                  <button
                    className="btn-primary"
                    disabled={!draft.trim() || busy || chatReady === false}
                    onClick={send}
                  >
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
