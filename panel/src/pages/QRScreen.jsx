import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  BadgePercent, CalendarDays, Coffee, Gift, Leaf, Monitor, MonitorOff, QrCode, RefreshCw, RotateCw, Search, Ticket,
  UserRound, X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { errText, rpc } from "../lib/api";
import { can, usePanelAccess } from "../lib/panelAccess";
import { useInterval } from "../lib/hooks";
import { fmtDate, fmtRel } from "../lib/format";
import { eventKind } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import { Empty, useConfirm } from "../components/ui.jsx";

// Realtime kaçırırsa okutma sonucu en geç bu kadar gecikmeyle görünür (PK ile tek satır okuma).
const POLL_MS = 2500;
// Kimse okutmazsa QR kendiliğinden yenilenir; bu kadar boş turdan sonra durur (gereksiz kod üretilmesin).
const MAX_IDLE_ROTATIONS = 10;
const STAMP_BUTTONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const QR_COLOR = { dark: "#193B24", light: "#FFFFFF" };
const QR_TOKEN_COLUMNS = "token, stamps, used_at, used_by, used_action, used_label, expires_at";

// Kart hedefi (loyalty.stamp_goal — herkese açık ayar).
function useStampGoal() {
  const [goal, setGoal] = useState(8);
  useEffect(() => {
    supabase
      .from("app_settings")
      .select("value")
      .eq("key", "loyalty.stamp_goal")
      .maybeSingle()
      .then(({ data }) => {
        const n = Number(data?.value);
        if (n > 0) setGoal(n);
      });
  }, []);
  return goal;
}

// Not alanı için ürün adı önerileri (aktif menü — herkese açık).
function useProductNames() {
  const [names, setNames] = useState([]);
  useEffect(() => {
    supabase
      .from("products")
      .select("name")
      .eq("is_active", true)
      .order("sort")
      .then(({ data }) => setNames((data || []).map((p) => p.name)));
  }, []);
  return names;
}

/** "Elif Y. · +1 yaprak" → { name: "Elif Y.", detail: "+1 yaprak" } */
function splitLabel(label) {
  const s = String(label || "");
  const i = s.indexOf(" · ");
  return i < 0 ? { name: s, detail: "" } : { name: s.slice(0, i), detail: s.slice(i + 3) };
}

function StaffHeader({ name }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <header className="qr-hello">
      <span className="qr-hello-ic" aria-hidden="true">
        <Leaf size={26} strokeWidth={2.2} />
      </span>
      <div className="qr-hello-txt">
        <h1>Merhaba{name ? " " + name.split(" ")[0] : ""}</h1>
        <p>Keyfin en huzurlu hali — kolay gelsin.</p>
      </div>
      <div className="qr-date">
        <CalendarDays size={22} aria-hidden="true" />
        <div>
          <b>{now.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" })}</b>
          <span>
            {now.toLocaleDateString("tr-TR", { weekday: "long", timeZone: "Europe/Istanbul" })}{" "}
            {now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })}
          </span>
        </div>
      </div>
    </header>
  );
}

/** Okutma sonucu. Ücretsiz kahve ve kupon kasiyerin gözünden kaçmasın diye büyük ve kalıcıdır. */
function ScanBanner({ scan, goal, onClose }) {
  if (!scan) return null;
  const { action, name, detail, account } = scan;
  if (action === "redeem") {
    return (
      <div className="scan-alert redeem" role="alert">
        <Coffee size={34} aria-hidden="true" />
        <div className="scan-alert-txt">
          <span className="scan-alert-kicker">Ücretsiz kahve kullanıldı</span>
          <b>{name}</b>
          <span className="scan-alert-do">Bu kahve için ücret alma.</span>
        </div>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Tamam
        </button>
      </div>
    );
  }
  if (action === "coupon") {
    return (
      <div className="scan-alert coupon" role="alert">
        <BadgePercent size={34} aria-hidden="true" />
        <div className="scan-alert-txt">
          <span className="scan-alert-kicker">Çark kuponu kullanıldı</span>
          <b>{name}</b>
          <span className="scan-alert-do">İndirimi uygula: {detail.replace(/^kupon:\s*/i, "") || "kupon"}</span>
        </div>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Tamam
        </button>
      </div>
    );
  }
  return (
    <div className="scan-result" role="status">
      <button type="button" className="scan-close icon-btn" onClick={onClose} aria-label="Kapat">
        <X size={16} />
      </button>
      <div className="scan-check" aria-hidden="true">✓</div>
      <div className="scan-name">{name}</div>
      <div className="scan-msg">{detail || "Yaprak eklendi"}</div>
      {account && (
        <>
          <div className="scan-stamps" aria-label={`${account.stamps}/${goal} yaprak`}>
            {Array.from({ length: goal }).map((_, i) => (
              <span key={i} className={"sdot" + (i < account.stamps ? " on" : "")} />
            ))}
          </div>
          {account.rewards > 0 && <div className="scan-free">☕ {account.rewards} ücretsiz kahve hakkı var</div>}
          <div className="scan-total">Toplam {account.total_coffee} kahve</div>
        </>
      )}
    </div>
  );
}

export default function QRScreen() {
  const access = usePanelAccess();
  const toast = useToast();
  const goal = useStampGoal();
  const productNames = useProductNames();
  const canEdit = can(access, "qr", true);

  const [stamps, setStamps] = useState(1);
  const [note, setNote] = useState("");

  // "idle" | "active" | "used" | "paused" | "error" | "locked"
  const [state, setState] = useState(canEdit ? "idle" : "locked");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [errTxt, setErrTxt] = useState("");
  const [scan, setScan] = useState(null);
  const [issued, setIssued] = useState({ stamps: 1, note: "" });
  const [recentKey, setRecentKey] = useState(0);

  const canvasRef = useRef(null);
  const qrboxRef = useRef(null);
  const channelRef = useRef(null);
  const tokenRef = useRef(null);
  const expiresRef = useRef(0);
  const countdownTimer = useRef(null);
  const pollTimer = useRef(null);
  const handledRef = useRef(null);
  const idleRotations = useRef(0);
  const generateRef = useRef(null);
  const reissueTimer = useRef(null);

  // ---------------- Müşteri ekranı (2. monitör) ----------------
  const [shareState, setShareState] = useState("off"); // off | connecting | on
  const presConnRef = useRef(null);
  const popupRef = useRef(null);
  const lastMsgRef = useRef(null);

  const postToCustomer = useCallback((payload) => {
    lastMsgRef.current = payload.type === "qr-token" ? payload : null;
    if (presConnRef.current?.state === "connected") {
      try {
        presConnRef.current.send(JSON.stringify(payload));
      } catch {
        /* yoksay */
      }
    }
    if (popupRef.current && !popupRef.current.closed) {
      try {
        popupRef.current.postMessage(payload, window.location.origin);
      } catch {
        /* yoksay */
      }
    }
  }, []);

  const cleanupChannel = useCallback(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (countdownTimer.current) clearInterval(countdownTimer.current);
    if (pollTimer.current) clearInterval(pollTimer.current);
    countdownTimer.current = null;
    pollTimer.current = null;
  }, []);

  // Okutulmuş token satırını işle — yalnız ekrandaki token ve yalnız BİR KEZ.
  const applyUsedRow = useCallback(
    async (row) => {
      if (!row?.used_at || row.token !== tokenRef.current || handledRef.current === row.token) return;
      handledRef.current = row.token;
      clearTimers();
      cleanupChannel();
      idleRotations.current = 0;
      setState("used");
      const action = row.used_action || "stamp";
      const { name, detail } = splitLabel(row.used_label);
      let account = null;
      if (action === "stamp" && row.used_by) {
        const { data } = await supabase.from("loyalty_accounts").select("stamps, rewards, total_coffee").eq("user_id", row.used_by).maybeSingle();
        account = data || null;
      }
      const result = { action, name: name || "Müşteri", detail, account, at: Date.now() };
      setScan(result);
      if (action === "redeem") toast.warn(`${result.name} ücretsiz kahvesini kullandı — ücret alma.`, { duration: 9000 });
      else if (action === "coupon") toast.warn(`${result.name} kupon kullandı — ${detail.replace(/^kupon:\s*/i, "")}`, { duration: 9000 });
      else toast.success(row.used_label || `${result.name} · +${row.stamps} yaprak`);
      postToCustomer({ type: "qr-result", result: { action, name: result.name, detail } });
      setRecentKey((k) => k + 1);
      const box = qrboxRef.current;
      if (box) {
        box.classList.remove("flash");
        void box.offsetWidth;
        box.classList.add("flash");
      }
      // Sonraki müşteri için adet ve not sıfırlanır, hemen yeni kod üretilir.
      setStamps(1);
      setNote("");
      if (reissueTimer.current) clearTimeout(reissueTimer.current);
      reissueTimer.current = setTimeout(() => generateRef.current?.({ stamps: 1, note: "", keepScan: true }), 1200);
    },
    [cleanupChannel, clearTimers, postToCustomer, toast],
  );

  const fetchTokenRow = useCallback(
    async (token) => {
      const { data } = await supabase.from("qr_tokens").select(QR_TOKEN_COLUMNS).eq("token", token).maybeSingle();
      if (data) await applyUsedRow(data);
      return data;
    },
    [applyUsedRow],
  );

  // Üç yol birlikte: realtime (anlık), abonelik kurulunca bir okuma, kısa aralıklı yoklama.
  const listenForUse = useCallback(
    (token) => {
      cleanupChannel();
      channelRef.current = supabase
        .channel("qr-" + token)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "qr_tokens", filter: "token=eq." + token }, (payload) =>
          applyUsedRow(payload.new),
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") fetchTokenRow(token);
        });
      pollTimer.current = setInterval(() => fetchTokenRow(token), POLL_MS);
    },
    [applyUsedRow, cleanupChannel, fetchTokenRow],
  );

  const generate = useCallback(
    async ({ stamps: s = stamps, note: n = note, keepScan = false, auto = false } = {}) => {
      if (!canEdit) return;
      setBusy(true);
      setErrTxt("");
      if (!keepScan) setScan(null);
      clearTimers();
      cleanupChannel();
      try {
        const data = await rpc(
          "issue_qr_token",
          { p_stamps: s, p_note: n.trim() || null },
          { forbidden: "QR üretmek için Kasa QR modülünde düzenleme yetkisi gerekir.", invalid_stamps: "Bu yaprak sayısına izin verilmiyor (loyalty.max_stamps_per_qr)." },
        );
        tokenRef.current = data.token;
        handledRef.current = null;
        if (!auto) idleRotations.current = 0;
        if (canvasRef.current) {
          await QRCode.toCanvas(canvasRef.current, data.payload, { width: 320, margin: 1, color: QR_COLOR, errorCorrectionLevel: "M" });
        }
        const exp = new Date(data.expires_at).getTime();
        expiresRef.current = exp;
        setIssued({ stamps: data.stamps ?? s, note: n.trim() });
        setRemaining(Math.max(0, Math.round((exp - Date.now()) / 1000)));
        setState("active");
        postToCustomer({ type: "qr-token", payload: data.payload, count: data.stamps ?? s, expiresAt: data.expires_at });
        listenForUse(data.token);
        countdownTimer.current = setInterval(async () => {
          const left = Math.max(0, Math.round((expiresRef.current - Date.now()) / 1000));
          setRemaining(left);
          if (left <= 0 && tokenRef.current === data.token) {
            clearTimers();
            cleanupChannel();
            // Son saniyede okutulmuş ama olayı kaçırılmış bir sonuç ezilmesin.
            await fetchTokenRow(data.token);
            if (handledRef.current === data.token || tokenRef.current !== data.token) return;
            idleRotations.current += 1;
            if (idleRotations.current >= MAX_IDLE_ROTATIONS) {
              setState("paused");
              postToCustomer({ type: "qr-clear" });
            } else {
              generateRef.current?.({ auto: true, keepScan: true });
            }
          }
        }, 1000);
      } catch (e) {
        tokenRef.current = null;
        setErrTxt(errText(e));
        setState("error");
        postToCustomer({ type: "qr-clear" });
      } finally {
        setBusy(false);
      }
    },
    [canEdit, cleanupChannel, clearTimers, fetchTokenRow, listenForUse, note, postToCustomer, stamps],
  );
  generateRef.current = generate;

  // Adet değişince kod hemen yenilenir (yanlış adetli QR okutulmasın).
  const pick = (s) => {
    const ns = Math.max(1, Math.min(10, s));
    setStamps(ns);
    generate({ stamps: ns });
  };

  // İlk açılış: QR üret. Ekranı uyanık tut. Sayfadan çıkınca açık kodu iptal et.
  useEffect(() => {
    generate();
    let lock;
    (async () => {
      try {
        if ("wakeLock" in navigator) lock = await navigator.wakeLock.request("screen");
      } catch {
        /* yoksay */
      }
    })();
    const cancelOpen = () => {
      const t = tokenRef.current;
      if (t && handledRef.current !== t) {
        tokenRef.current = null;
        supabase.rpc("cancel_qr_token", { p_token: t }).then(() => {}, () => {});
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && tokenRef.current && pollTimer.current) fetchTokenRow(tokenRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", cancelOpen);
    return () => {
      clearTimers();
      cleanupChannel();
      if (reissueTimer.current) clearTimeout(reissueTimer.current);
      cancelOpen();
      postToCustomer({ type: "qr-clear" });
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", cancelOpen);
      try {
        lock?.release?.();
      } catch {
        /* yoksay */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------- Müşteri ekranı paylaşımı ----------------
  const wireConnection = useCallback((conn) => {
    presConnRef.current = conn;
    const sendCurrent = () => {
      if (lastMsgRef.current) {
        try {
          conn.send(JSON.stringify(lastMsgRef.current));
        } catch {
          /* yoksay */
        }
      }
    };
    conn.addEventListener("connect", () => {
      setShareState("on");
      sendCurrent();
    });
    conn.addEventListener("message", (e) => {
      try {
        if (JSON.parse(e.data)?.type === "ready") sendCurrent();
      } catch {
        /* yoksay */
      }
    });
    conn.addEventListener("close", () => setShareState("off"));
    conn.addEventListener("terminate", () => setShareState("off"));
    if (conn.state === "connected") {
      setShareState("on");
      sendCurrent();
    }
  }, []);

  const startSharing = useCallback(async () => {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}qr-ekran/`;
    if ("PresentationRequest" in window) {
      try {
        setShareState("connecting");
        const conn = await new window.PresentationRequest([url]).start();
        wireConnection(conn);
        return;
      } catch {
        setShareState("off");
      }
    }
    // Yeni pencere: 2. ekrana sürükleyip tam ekran (F11) yapılır.
    const w = window.open(url, "serenity-musteri-ekrani", "width=820,height=820");
    if (!w) {
      toast.error("Açılır pencere engellendi. Tarayıcıda bu site için açılır pencerelere izin ver.");
      return;
    }
    popupRef.current = w;
    setShareState("on");
    const onMsg = (e) => {
      if (e.origin !== window.location.origin || e.source !== w) return;
      if (e.data?.type === "ready" && lastMsgRef.current) {
        try {
          w.postMessage(lastMsgRef.current, window.location.origin);
        } catch {
          /* yoksay */
        }
      }
    };
    window.addEventListener("message", onMsg);
    const iv = setInterval(() => {
      if (w.closed) {
        setShareState("off");
        window.removeEventListener("message", onMsg);
        clearInterval(iv);
      }
    }, 1000);
  }, [toast, wireConnection]);

  const stopSharing = useCallback(() => {
    try {
      presConnRef.current?.terminate?.();
    } catch {
      /* yoksay */
    }
    try {
      if (popupRef.current && !popupRef.current.closed) popupRef.current.close();
    } catch {
      /* yoksay */
    }
    presConnRef.current = null;
    popupRef.current = null;
    setShareState("off");
  }, []);

  const overlay = { used: "Okutuldu", paused: "Duraklatıldı", error: "Hata", locked: "Yetki yok" }[state] || null;
  const mm = String(Math.floor(remaining / 60));
  const ss = String(remaining % 60).padStart(2, "0");
  const noteDirty = canEdit && state === "active" && note.trim() !== issued.note;

  return (
    <div className="qr-page">
      <StaffHeader name={access?.name} />

      <div className="qr-layout">
        <div className="qr-col">
          <ScanBanner scan={scan} goal={goal} onClose={() => setScan(null)} />

          <div className="qr-card">
            <div className="qr-head">
              <span className="title">
                <QrCode size={26} className="qr-title-ic" aria-hidden="true" />
                Huzur Kartı için okut
              </span>
              <div className="qr-head-actions">
                {shareState === "on" ? (
                  <button className="share-btn active" onClick={stopSharing} title="Müşteri ekranını kapat">
                    <MonitorOff size={16} aria-hidden="true" /> Müşteri ekranını kapat
                  </button>
                ) : (
                  <button className="share-btn" onClick={startSharing} disabled={shareState === "connecting" || !canEdit} title="QR'ı müşteriye dönük ikinci ekranda göster">
                    <Monitor size={16} aria-hidden="true" /> {shareState === "connecting" ? "Bağlanıyor…" : "Müşteri ekranı"}
                  </button>
                )}
                <button className="refresh-btn" onClick={() => generate()} disabled={busy || !canEdit} title="Yeni QR üret">
                  <RotateCw size={16} aria-hidden="true" className={busy ? "spin" : ""} /> Yeni QR
                </button>
              </div>
            </div>

            <div className="qr-body">
              <div className="qr-side">
                <div className="count-block">
                  <span className="count-label" id="stamp-label">
                    Yaprak adedi
                    <small>Her kahve 1 yaprak · {goal} yaprakta 1 ücretsiz kahve</small>
                  </span>
                  <div className="count-quick" role="group" aria-labelledby="stamp-label">
                    {STAMP_BUTTONS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={"quick-btn" + (issued.stamps === n && state === "active" ? " active" : "") + (stamps === n ? " picked" : "")}
                        onClick={() => pick(n)}
                        disabled={busy || !canEdit}
                        aria-pressed={stamps === n}
                        title={`${n} yapraklık QR üret`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  className="note-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    generate();
                  }}
                >
                  <label htmlFor="qr-note" className="count-label">
                    Not <small>İsteğe bağlı — müşterinin geçmişinde görünür (ör. ürün adı)</small>
                  </label>
                  <div className="inline-form">
                    <input
                      id="qr-note"
                      className="note-input"
                      list="qr-note-products"
                      maxLength={80}
                      placeholder="ör. Serenity Latte"
                      value={note}
                      disabled={!canEdit}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <button type="submit" className="btn-secondary" disabled={busy || !canEdit || !noteDirty}>
                      Uygula
                    </button>
                  </div>
                  <datalist id="qr-note-products">
                    {productNames.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                  {noteDirty && <span className="field-hint warn-hint">Notu QR'a işlemek için “Uygula”ya bas.</span>}
                </form>

                <p className="field-hint">
                  Müşteri uygulamada QR'ı okuturken ne yapacağını kendisi seçer: <b>yaprak</b>, <b>ücretsiz kahve</b> ya da{" "}
                  <b>çark kuponu</b>. Sonuç bu ekrana anında düşer.
                </p>
              </div>

              <div className="qr-main">
                <div className={"qrbox" + (state !== "active" ? " passive" : "")} ref={qrboxRef}>
                  <canvas ref={canvasRef} width={320} height={320} aria-label="Kasa QR kodu" role="img" />
                  {overlay && (
                    <div className="qr-overlay">
                      <div className="qr-overlay-badge">{overlay}</div>
                    </div>
                  )}
                </div>
                {state === "active" ? (
                  <>
                    <p className="hint">
                      Bu kod <b>{issued.stamps} yaprak</b> verir{issued.note ? ` · ${issued.note}` : ""}.
                    </p>
                    <div className={"countdown" + (remaining <= 20 ? " low" : "")} aria-live="off">
                      {mm}:{ss} geçerli · süre dolunca kendiliğinden yenilenir
                    </div>
                  </>
                ) : state === "used" ? (
                  <p className="hint">✓ Okutuldu. Yeni kod hazırlanıyor…</p>
                ) : state === "paused" ? (
                  <p className="hint">
                    Uzun süre okutulmadığı için durduruldu. <b>Yeni QR</b> ile devam et.
                  </p>
                ) : state === "error" ? (
                  <div className="status err" role="alert">
                    {errTxt}
                  </div>
                ) : state === "locked" ? (
                  <p className="hint">QR üretmek için Kasa QR modülünde düzenleme yetkisi gerekir.</p>
                ) : (
                  <p className="hint">Hazırlanıyor…</p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="qr-aside">
          <MemberBox
            canEdit={canEdit}
            stamps={stamps}
            note={note}
            goal={goal}
            onDone={() => {
              setRecentKey((k) => k + 1);
            }}
          />
          <RecentBox refreshKey={recentKey} />
        </div>
      </div>
    </div>
  );
}

// Telefonu olmayan / QR okutamayan müşteri: 6 haneli üye numarasıyla işlem.
function MemberBox({ canEdit, stamps, note, goal, onDone }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [code, setCode] = useState("");
  const [member, setMember] = useState(null);
  const [busy, setBusy] = useState(false);
  const valid = /^[0-9]{6}$/.test(code);

  const lookup = useCallback(
    async (c = code) => {
      setBusy(true);
      try {
        const r = await rpc("staff_lookup_member", { p_member_code: c }, { not_found: "Bu üye numarasıyla aktif bir müşteri bulunamadı." });
        setMember(r);
      } catch (err) {
        setMember(null);
        toast.error(errText(err));
      } finally {
        setBusy(false);
      }
    },
    [code, toast],
  );

  async function act(fn) {
    setBusy(true);
    try {
      await fn();
      onDone?.();
      if (member) {
        const r = await rpc("staff_lookup_member", { p_member_code: member.member_code });
        setMember(r);
      }
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  }

  const addStamps = () =>
    act(async () => {
      const r = await rpc(
        "staff_add_stamps",
        { p_member_code: member.member_code, p_stamps: stamps, p_note: note.trim() || null },
        { forbidden: "Üye numarasıyla yaprak eklemek için Kasa QR düzenleme yetkisi gerekir." },
      );
      toast.success(`${r.name || member.name} · +${stamps} yaprak${r.rewards_earned > 0 ? " · KART DOLDU, ücretsiz kahve tanımlandı" : ""}`);
    });

  const redeem = async () => {
    const ok = await confirm({
      title: "Ücretsiz kahve kullanılsın mı?",
      body: (
        <>
          <b>{member.name}</b> adlı müşterinin 1 ücretsiz kahvesi düşülecek. Bu kahve için ücret alma.
        </>
      ),
      confirmLabel: "Kullandır",
    });
    if (!ok) return;
    act(async () => {
      const r = await rpc("staff_redeem_reward", { p_member_code: member.member_code });
      toast.warn(`${r.name || member.name} ücretsiz kahvesini kullandı — ücret alma.`, { duration: 9000 });
    });
  };

  const applyCoupon = async (c) => {
    const ok = await confirm({
      title: "Kupon kullanılsın mı?",
      body: (
        <>
          <b>{member.name}</b> · <b>{c.title}</b> kuponu kullanılmış sayılacak. İndirimi hesaba uygula.
        </>
      ),
      confirmLabel: "Kuponu kullan",
    });
    if (!ok) return;
    act(async () => {
      const r = await rpc("staff_use_coupon", { p_coupon: c.id });
      toast.warn(`${r.name || member.name} · kupon: ${r.title || c.title} — indirimi uygula.`, { duration: 9000 });
    });
  };

  return (
    <section className="aside-card" aria-labelledby="member-box-title">
      <h3 id="member-box-title">
        <UserRound size={18} aria-hidden="true" /> Üye numarasıyla işlem
      </h3>
      <p className="field-hint">Telefonu yanında olmayan müşteriden profilindeki 6 haneli üye numarasını iste.</p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) lookup();
        }}
      >
        <input
          aria-label="6 haneli üye numarası"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          placeholder="000000"
          className="code-input"
          value={code}
          disabled={busy}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
            setMember(null);
          }}
        />
        <button className="btn-primary" type="submit" disabled={busy || !valid}>
          <Search size={15} aria-hidden="true" /> Bul
        </button>
      </form>

      {member && (
        <div className="member-card">
          <div className="member-top">
            <b>{member.name}</b>
            <span className="mono dim">#{member.member_code}</span>
          </div>
          <div className="scan-stamps left" aria-label={`${member.stamps}/${member.goal || goal} yaprak`}>
            {Array.from({ length: member.goal || goal }).map((_, i) => (
              <span key={i} className={"sdot" + (i < member.stamps ? " on" : "")} />
            ))}
          </div>
          <div className="member-stats">
            <span>
              <b>{member.stamps}</b>/{member.goal || goal} yaprak
            </span>
            <span>
              <b>{member.rewards}</b> ücretsiz kahve
            </span>
            <span>
              <b>{member.total_coffee}</b> toplam
            </span>
          </div>
          <div className="member-actions">
            <button type="button" className="btn-primary" disabled={!canEdit || busy} onClick={addStamps}>
              <Leaf size={15} aria-hidden="true" /> +{stamps} yaprak ekle
            </button>
            <button type="button" className="btn-gold" disabled={!canEdit || busy || member.rewards < 1} onClick={redeem}>
              <Gift size={15} aria-hidden="true" /> Ücretsiz kahve kullandır
            </button>
          </div>
          {note.trim() && <span className="field-hint">Not: {note.trim()}</span>}
          {member.coupons?.length > 0 && (
            <div className="member-coupons">
              <span className="count-label">Geçerli kuponlar</span>
              {member.coupons.map((c) => (
                <div key={c.id} className="coupon-row">
                  <Ticket size={16} aria-hidden="true" />
                  <span className="coupon-txt">
                    <b>{c.title}</b>
                    <small>
                      {c.value} · son gün {fmtDate(c.expires_at)}
                    </small>
                  </span>
                  <button type="button" className="mini-btn" disabled={!canEdit || busy} onClick={() => applyCoupon(c)}>
                    Kullan
                  </button>
                </div>
              ))}
            </div>
          )}
          {!canEdit && <p className="field-hint">İşlem yapmak için Kasa QR modülünde düzenleme yetkisi gerekir.</p>}
        </div>
      )}
    </section>
  );
}

function RecentBox({ refreshKey }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const data = await rpc("activity_feed", { p_kind: "all", p_limit: 12, p_offset: 0 });
      setRows(data || []);
      setErr("");
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  useInterval(load, 30_000);

  return (
    <section className="aside-card" aria-labelledby="recent-title">
      <h3 id="recent-title">
        <RefreshCw size={18} aria-hidden="true" /> Son işlemler
        <button type="button" className="icon-btn push-right" onClick={load} aria-label="Son işlemleri yenile">
          <RotateCw size={14} />
        </button>
      </h3>
      {err && <p className="field-hint">{err}</p>}
      {rows === null ? (
        <p className="field-hint">Yükleniyor…</p>
      ) : !rows.length ? (
        <Empty icon="🍃">Henüz işlem yok.</Empty>
      ) : (
        <ul className="activity compact">
          {rows.map((e) => {
            const k = eventKind(e.kind);
            return (
              <li key={e.id} className={"activity-row kind-" + e.kind}>
                <span className="activity-ic" aria-hidden="true">
                  {k.icon}
                </span>
                <span className="activity-main">
                  <b>{e.customer || "Müşteri"}</b>
                  <small>
                    {e.title}
                    {e.description ? ` · ${e.description}` : ""}
                  </small>
                </span>
                <span className="activity-meta">
                  {e.stamps_delta ? (
                    <span className="delta">
                      {e.stamps_delta > 0 ? "+" : ""}
                      {e.stamps_delta} yaprak
                    </span>
                  ) : null}
                  {e.rewards_delta ? (
                    <span className="delta">
                      {e.rewards_delta > 0 ? "+" : ""}
                      {e.rewards_delta} kahve
                    </span>
                  ) : null}
                  <small>{fmtRel(e.created_at)}</small>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
