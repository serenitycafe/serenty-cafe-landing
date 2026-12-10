import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

// =============================================================================
// Yeni mesaj — panelden DİLEDİĞİN kullanıcıya mesaj başlat (Öneri & Şikayet)
// =============================================================================
// Kullanıcı ad / e-posta / telefon / Kahve ID ile aranır, seçilir, mesaj
// yazılır → feedback_admin_start (supabase/feedback_admin_start.sql):
// sohbet açar (ya da kullanıcının açık yönetici sohbetine ekler), uygulama içi
// bildirim + push gönderir. Kullanıcı bildirime dokununca sohbet açılır ve
// aynı yerden cevap yazabilir.
// -----------------------------------------------------------------------------

const MAX_LEN = 2000;

function nameOf(u) {
  const n = `${u.first_name || ""} ${u.last_name || ""}`.trim();
  return n || u.email || "İsimsiz";
}

export default function NewMessageModal({ onClose, onSent, toast }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [user, setUser] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);
  const textRef = useRef(null);

  // Kullanıcı arama (300 ms bekleyip; son isteğin cevabı geçerli)
  useEffect(() => {
    if (user) return undefined;
    const safe = query.replace(/[%,()]/g, " ").trim();
    if (safe.length < 2) {
      setResults([]);
      setSearching(false);
      return undefined;
    }
    const id = ++reqId.current;
    setSearching(true);
    const t = setTimeout(async () => {
      const like = `%${safe}%`;
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, email, phone, member_code")
        .or(
          `first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},phone.ilike.${like},member_code.ilike.${like}`,
        )
        .order("first_name", { ascending: true, nullsFirst: false })
        .limit(8);
      if (id !== reqId.current) return;
      setSearching(false);
      setResults(error ? [] : data || []);
    }, 300);
    return () => clearTimeout(t);
  }, [query, user]);

  useEffect(() => {
    if (user) textRef.current?.focus();
  }, [user]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function send() {
    const msg = text.trim();
    if (!user || !msg || busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("feedback_admin_start", {
      p_user_id: user.id,
      p_message: msg,
    });
    setBusy(false);
    if (error || !data?.success) {
      toast.error(
        error?.code === "PGRST202"
          ? "Önce supabase/feedback_admin_start.sql çalıştırılmalı."
          : data?.message || error?.message || "Mesaj gönderilemedi",
      );
      return;
    }
    if (data.push_error) toast.info("Mesaj gönderildi; push iletilemedi, uygulama içi bildirim düştü.");
    else toast.success(`${nameOf(user)} kişisine mesaj gönderildi`);
    onSent(data.feedback_id);
  }

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div
        className="modal modal-lg nm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="nm-title">Yeni mesaj</h3>
          <button className="modal-x" onClick={onClose} disabled={busy} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">
          Mesaj kullanıcıya push ve uygulama içi bildirim olarak gider; kullanıcı aynı
          sohbetten sana cevap yazabilir.
        </p>

        {/* Alıcı */}
        <div className="nm-label">Kime</div>
        {user ? (
          <div className="nm-picked">
            <div className="nm-avatar">{nameOf(user).slice(0, 1).toLocaleUpperCase("tr-TR")}</div>
            <div className="nm-who">
              <div className="nm-name">{nameOf(user)}</div>
              <div className="nm-meta">
                {[user.member_code, user.email, user.phone].filter(Boolean).join("  •  ")}
              </div>
            </div>
            <button className="nm-change" onClick={() => setUser(null)} disabled={busy}>
              Değiştir
            </button>
          </div>
        ) : (
          <div className="nm-search-wrap">
            <input
              className="search nm-search"
              autoFocus
              placeholder="Ad, e-posta, telefon ya da Kahve ID ara…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim().length >= 2 && (
              <div className="nm-results">
                {searching && results.length === 0 ? (
                  <div className="nm-empty">Aranıyor…</div>
                ) : results.length === 0 ? (
                  <div className="nm-empty">Kullanıcı bulunamadı.</div>
                ) : (
                  results.map((u) => (
                    <button key={u.id} className="nm-row" onClick={() => setUser(u)}>
                      <div className="nm-avatar sm">{nameOf(u).slice(0, 1).toLocaleUpperCase("tr-TR")}</div>
                      <div className="nm-who">
                        <div className="nm-name">{nameOf(u)}</div>
                        <div className="nm-meta">
                          {[u.member_code, u.email || u.phone].filter(Boolean).join("  •  ")}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Mesaj */}
        <div className="nm-label" style={{ marginTop: 16 }}>
          Mesaj
        </div>
        <textarea
          ref={textRef}
          className="nm-text"
          rows={5}
          maxLength={MAX_LEN}
          placeholder={user ? `${nameOf(user)} kişisine ne yazmak istersin?` : "Önce alıcıyı seç"}
          disabled={!user || busy}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
          }}
        />
        <div className="nm-count">
          {text.length}/{MAX_LEN}
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className="btn-primary" onClick={send} disabled={!user || !text.trim() || busy}>
            {busy ? "Gönderiliyor…" : "Gönder"}
          </button>
        </div>
      </div>
    </div>
  );
}
