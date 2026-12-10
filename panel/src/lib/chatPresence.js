// =============================================================================
// Anlık durum: kullanıcı çevrimiçi mi + sohbette "yazıyor…" (Supabase Realtime)
// =============================================================================
// Uygulamadaki config/chatPresence.js ile AYNI kanal adları ve olay biçimi —
// ikisini birlikte değiştirin. Veritabanına hiçbir şey yazmaz.
//
//   online:<user_id>      uygulama açıkken kullanıcı orada görünür (biz yalnız
//                         DİNLERİZ, track etmeyiz).
//   fbchat:<feedback_id>  sohbet açıkken iki taraf: presence anahtarı
//                         "admin" / "user" + broadcast "typing" { role, typing }.
//
// Çevrimiçi değilse "Son görülme": app_events'teki son olay (panelde analiz
// yetkisi yoksa RLS boş döner → yalnız "Çevrimdışı" yazar).
// -----------------------------------------------------------------------------

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

const TYPING_THROTTLE_MS = 2000;
const TYPING_TTL_MS = 4000;

// ⚠️ removeChannel EŞZAMANSIZ: kanal listeden ancak "leave" cevabı gelince
// çıkar. O arada aynı adla supabase.channel() çağrılırsa realtime-js ESKİ
// (abone) kanalı döndürür, .on() hata fırlatır ve abonelik sessizce kopar.
// Bu yüzden kanalı listeden HEMEN çıkarıyoruz (çıkış mesajı yine gönderilir).
function dropChannel(ch) {
  if (!ch) return;
  try {
    ch.unsubscribe();
  } catch {
    // zaten kapalı
  }
  const rt = supabase.realtime;
  if (rt && Array.isArray(rt.channels)) rt.channels = rt.channels.filter((c) => c !== ch);
}

function freshChannel(topic, opts) {
  supabase
    .getChannels()
    .filter((c) => c.topic === `realtime:${topic}`)
    .forEach(dropChannel);
  return supabase.channel(topic, opts);
}

/**
 * Açık sohbetin karşı tarafı (kullanıcı) için anlık durum.
 * Dönüş: { online, inChat, typing, lastSeen, onDraftChange(text), stopTyping() }
 */
export function useChatPresence(userId, feedbackId) {
  const [online, setOnline] = useState(false);
  const [inChat, setInChat] = useState(false);
  const [typing, setTyping] = useState(false);
  const [lastSeen, setLastSeen] = useState(null);
  const chatRef = useRef(null);
  const lastSent = useRef(0);
  const typingTimer = useRef(null);

  // 1) Kullanıcının uygulamada olup olmadığı
  useEffect(() => {
    setOnline(false);
    setLastSeen(null);
    if (!userId) return undefined;
    const ch = freshChannel(`online:${userId}`, { config: { presence: { key: "panel" } } });
    const sync = () => {
      const st = ch.presenceState();
      setOnline(Array.isArray(st[userId]) && st[userId].length > 0);
    };
    ch.on("presence", { event: "sync" }, sync).subscribe();

    // Son görülme (bir kez; çevrimdışıyken gösterilir)
    let alive = true;
    supabase
      .from("app_events")
      .select("created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (alive && data?.[0]?.created_at) setLastSeen(data[0].created_at);
      });

    return () => {
      alive = false;
      dropChannel(ch);
    };
  }, [userId]);

  // 2) Sohbet kanalı: biz "admin" olarak bulunuruz; kullanıcının yazmasını dinleriz
  useEffect(() => {
    setInChat(false);
    setTyping(false);
    if (!feedbackId) return undefined;
    const ch = freshChannel(`fbchat:${feedbackId}`, {
      config: { broadcast: { self: false }, presence: { key: "admin" } },
    });
    chatRef.current = ch;
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState();
      setInChat(Array.isArray(st.user) && st.user.length > 0);
    })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (!payload || payload.role !== "user") return;
        clearTimeout(typingTimer.current);
        if (payload.typing) {
          setTyping(true);
          typingTimer.current = setTimeout(() => setTyping(false), TYPING_TTL_MS);
        } else {
          setTyping(false);
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") ch.track({ at: new Date().toISOString() });
      });
    return () => {
      clearTimeout(typingTimer.current);
      chatRef.current = null;
      lastSent.current = 0;
      ch.untrack();
      dropChannel(ch);
    };
  }, [feedbackId]);

  const send = useCallback((isTyping) => {
    chatRef.current?.send({ type: "broadcast", event: "typing", payload: { role: "admin", typing: isTyping } });
  }, []);

  const onDraftChange = useCallback(
    (text) => {
      if (!text || !text.trim()) {
        if (lastSent.current) {
          lastSent.current = 0;
          send(false);
        }
        return;
      }
      const now = Date.now();
      if (now - lastSent.current >= TYPING_THROTTLE_MS) {
        lastSent.current = now;
        send(true);
      }
    },
    [send],
  );

  const stopTyping = useCallback(() => {
    if (!lastSent.current) return;
    lastSent.current = 0;
    send(false);
  }, [send]);

  return { online, inChat, typing, lastSeen, onDraftChange, stopTyping };
}
