import { useEffect, useRef, useState, useCallback } from "react";
import QRCode from "qrcode";
import { supabase } from "../lib/supabase";
import { rpc, errText as apiErrText } from "../lib/api";
import { can, usePanelAccess } from "../lib/panelAccess";
import { useStampGoal } from "../lib/useStampGoal";
import { useInterval } from "../lib/hooks";
import { fmtDate, fmtRel } from "../lib/format";
import { eventKind } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import {
  CalendarDays, Coffee, History, Monitor, MonitorOff, QrCode, RotateCw, Search, UserRound,
} from "lucide-react";
import "../styles/QRScreen.css";
import { BirthdayScanResult, StaffNoteBadge } from "../components/QrSettingsExtras.jsx";
import StaffGoals, { useStaffProgress } from "../components/StaffGoals.jsx";
import StaffPay from "../components/StaffPay.jsx";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";

// QR'ın geçerlilik süresini SUNUCU belirler (app_settings loyalty.qr_ttl_seconds,
// issue_qr_token → expires_at / ttl). Bu değer yalnız yanıt ttl taşımazsa yedek.
const TTL_FALLBACK = 120;
// Tek QR'la verilebilecek en fazla yaprak (loyalty.max_stamps_per_qr; sunucu
// üst sınırı 10). Ayar okunamazsa bu kullanılır — sunucu yine kendisi denetler.
const MAX_STAMPS_DEFAULT = 10;
const QR_COLOR = { dark: "#193B24", light: "#ffffff" };
const QR_TOKEN_COLUMNS = "token, stamps, used_at, used_by, used_action, used_label, expires_at" +
  // Okutma anında sunucuda yazılan seviye / indirim / rol (20261212100500_students_roles_discounts.sql).
  ", result_discount, result_tier_name, result_role";
// Realtime kaçırırsa okutma sonucu en geç bu kadar gecikmeyle görünür
// (bkz. listenForRedeem). PK ile tek satır okuma — QR başına en çok ~24 istek.
const POLL_MS = 2500;

/**
 * HIZLI ADET BUTONLARI — adisyon yazılımlarındaki gibi tek dokunuş.
 *
 * İKİ SATIR, AYNI IZGARA:
 *   1-6  → masa siparişleri (en sık kullanılan aralık).
 *   7-10 → toplu sipariş. Serenity'de tek QR en çok 10 yaprak verir
 *          (issue_qr_token, loyalty.max_stamps_per_qr). Aynı 6'lı ızgarada
 *          durur, böylece sütunlar dikey hizada kalır.
 *
 * Üst sınırı (loyalty.max_stamps_per_qr) aşan butonlar devre dışı render edilir.
 */
const QUICK_COUNTS = [1, 2, 3, 4, 5, 6];
/** Toplu sipariş kısayolları — Serenity'de tek QR en çok 10 yaprak verir. */
const BULK_COUNTS = [7, 8, 9, 10];

/** Adedi 1…max aralığına çeker (NaN/boş → 1). */
function clampCount(n, max) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < 1) return 1;
  return Math.min(v, Math.max(1, max));
}

/** "Elif Y. · +1 yaprak" → { name: "Elif Y.", detail: "+1 yaprak" } */
function splitLabel(label) {
  const s = String(label || "");
  const i = s.indexOf(" · ");
  return i < 0 ? { name: s, detail: "" } : { name: s.slice(0, i), detail: s.slice(i + 3) };
}

// Tek QR'la verilebilecek en fazla yaprak (app_settings loyalty.max_stamps_per_qr).
function useMaxStamps() {
  const [max, setMax] = useState(MAX_STAMPS_DEFAULT);
  useEffect(() => {
    let alive = true;
    supabase
      .from("app_settings")
      .select("value")
      .eq("key", "loyalty.max_stamps_per_qr")
      .maybeSingle()
      .then(({ data, error }) => {
        const n = Math.floor(Number(data?.value));
        if (alive && !error && n >= 1) setMax(Math.min(10, n));
      });
    return () => {
      alive = false;
    };
  }, []);
  return max;
}

// Not alanı için ürün adı önerileri (aktif menü).
function useProductNames() {
  const [names, setNames] = useState([]);
  useEffect(() => {
    let alive = true;
    supabase
      .from("products")
      .select("name")
      .eq("is_active", true)
      .order("sort")
      .then(({ data }) => alive && setNames((data || []).map((p) => p.name)));
    return () => {
      alive = false;
    };
  }, []);
  return names;
}

// Selamlama + tarih/saat. Saat dakikada bir tazelenir (kasa bütün gün açık).
function StaffHeader({ name }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <header className="qr-hello">
      <span className="qr-hello-ic" aria-hidden="true">
        <Coffee size={30} strokeWidth={2.2} />
      </span>
      <div className="qr-hello-txt">
        <h1>Merhaba{name ? " " + name : ""}</h1>
        <p>{itemText("Bugün harika bir {urun} günü!")}</p>
      </div>
      <StaffNoteBadge />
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


export default function QRScreen() {
  useLoyaltyItem(); // ürün adı (loyalty.item) değişince ekran yenilensin
  const access = usePanelAccess();
  const toast = useToast();
  // QR üretmek / üye numarasıyla işlem yapmak düzenleme yetkisi ister
  // (issue_qr_token → has_panel_perm('qr', true)). Yalnız görüntüleme
  // yetkisi olan hesap ekranı görür ama kod üretemez.
  const canEdit = can(access, "qr", true);
  const firstName = (access?.name || "").trim().split(/\s+/)[0] || "";
  const stampGoal = useStampGoal();
  const maxStamps = useMaxStamps();
  const productNames = useProductNames();

  // Bu okutmada kaç yaprak verilecek? Müşteri aynı anda 4 kahve aldıysa
  // garson 4 seçer ve tek okutmada 4 yaprak eklenir.
  //
  // ⚠️ ADET QR'A GÖMÜLÜDÜR, İSTEMCİDEN GELMEZ.
  // issue_qr_token adedi token satırına yazıyor; müşterinin telefonu yalnızca
  // token'ı okutuyor. Adet değişince YENİ QR üretilir (bkz. pickCount).
  const [coffeeCount, setCoffeeCount] = useState(1);
  // Ekranda gösterilen QR hangi adetle üretildi?
  const [issuedCount, setIssuedCount] = useState(1);
  // İsteğe bağlı not (ör. ürün adı) — QR'a gömülür, müşterinin geçmişinde görünür.
  const [note, setNote] = useState("");
  const [issuedNote, setIssuedNote] = useState("");

  // Tek QR'la birden fazla yaprak verilebiliyorsa adet seçimi gösterilir.
  const bulkEnabled = maxStamps > 1;

  const canvasRef = useRef(null);
  const qrboxRef = useRef(null);
  const channelRef = useRef(null);
  const tokenRef = useRef(null);
  const expireTimer = useRef(null);
  const countdownTimer = useRef(null);
  const pollTimer = useRef(null);
  const handledRef = useRef(null); // sonucu ekrana basılmış son token

  // state: "idle" | "active" (QR geçerli) | "used" (okutuldu) | "expired" | "error" | "locked"
  const [state, setState] = useState(canEdit ? "idle" : "locked");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [errText, setErrText] = useState("");
  const [scan, setScan] = useState(null); // okutan kişinin sonucu
  // Her okutmada / kasada işlemde artar → "Son işlemler" listesi tazelenir.
  const [scanSeq, setScanSeq] = useState(0);
  // Personel hedefleri + prim kartı (my_staff_progress); her okutmada tazelenir.
  const progress = useStaffProgress(scanSeq);

  // Müşteri ekranı (2. monitör) paylaşımı
  const [shareState, setShareState] = useState("off"); // 'off' | 'connecting' | 'on'
  const [multiScreen, setMultiScreen] = useState(false); // 2. ekran bağlı mı?
  const presRef = useRef(null); // PresentationRequest
  const presConnRef = useRef(null); // aktif Presentation bağlantısı
  const popupRef = useRef(null); // yeni pencere fallback'i
  const activeToken = useRef(null); // müşteri ekranına gönderilecek son QR yükü
  const activeCount = useRef(1); // o QR'ın yaprak adedi (müşteri ekranı için)
  const activeStamps = useRef(stampGoal); // yaprak hedefi (müşteri ekranı için)
  activeStamps.current = stampGoal;

  // Müşteri ekranına QR yükünü gönder (hangi kanal aktifse ona).
  // `count` de gider: müşteri monitöründe "4 kahve · 4 yaprak" yazsın.
  const pushTokenToCustomer = useCallback((payload, count = 1) => {
    activeToken.current = payload;
    activeCount.current = count;
    const msg = { type: "qr-token", token: payload, count, stampsPerCard: activeStamps.current };
    // Presentation bağlantısı
    if (presConnRef.current && presConnRef.current.state === "connected") {
      try {
        presConnRef.current.send(JSON.stringify(msg));
      } catch {
        /* yoksay */
      }
    }
    // Yeni pencere fallback
    if (popupRef.current && !popupRef.current.closed) {
      try {
        popupRef.current.postMessage(msg, window.location.origin);
      } catch {
        /* yoksay */
      }
    }
  }, []);

  // Müşteri ekranına mesaj gönder (hangi kanal aktifse ona).
  const postToCustomer = useCallback((payload) => {
    if (presConnRef.current && presConnRef.current.state === "connected") {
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

  // Okutma sonucunu müşteri ekranına gönder. Müşteri ekranı sonucu alınca
  // QR'ı kaldırır (bkz. CustomerScreen) — okutulmuş / süresi dolmuş QR
  // ekranda kalmaz, sıradaki müşteri eski kodu okutmasın.
  const pushResultToCustomer = useCallback((result) => {
    activeToken.current = null;
    postToCustomer({
      type: "qr-result",
      result: {
        name: result.name,
        stamps: result.stamps,
        count: result.count,
        freeUsed: result.freeUsed,
        earnedFree: result.earnedFree,
        freeRemaining: result.freeRemaining,
        coupon: result.coupon,
        discount: result.discount,
        tierName: result.tierName,
      },
    });
  }, [postToCustomer]);

  const clearCustomerQr = useCallback(() => {
    activeToken.current = null;
    postToCustomer({ type: "qr-clear" });
  }, [postToCustomer]);

  const cleanupChannel = useCallback(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (expireTimer.current) clearTimeout(expireTimer.current);
    if (countdownTimer.current) clearInterval(countdownTimer.current);
    if (pollTimer.current) clearInterval(pollTimer.current);
    expireTimer.current = null;
    countdownTimer.current = null;
    pollTimer.current = null;
  }, []);

  // Okutulmuş token satırını ekrana uygula. Realtime, yoklama ve son kontrol
  // aynı satırı birden çok kez getirebilir → yalnızca EKRANDAKİ token ve
  // yalnızca BİR KEZ işlenir.
  //
  // Serenity'de müşteri okuturken ne yapacağını kendisi seçer
  // (qr_tokens.used_action): 'stamp' (yaprak), 'redeem' (ücretsiz kahve),
  // 'coupon' (çark kuponu). Kart durumu loyalty_accounts'tan okunur.
  const applyUsedRow = useCallback(
    async (n) => {
      if (!n?.used_at || n.token !== tokenRef.current || handledRef.current === n.token) return;
      handledRef.current = n.token;
      clearTimers();
      cleanupChannel();
      setState("used"); // QR pasifleşir — garson "Yeni QR" basmalı
      const action = n.used_action || "stamp";
      const { name, detail } = splitLabel(n.used_label);
      let account = null;
      if (n.used_by) {
        const { data } = await supabase
          .from("loyalty_accounts")
          .select("stamps, rewards, total_coffee")
          .eq("user_id", n.used_by)
          .maybeSingle();
        account = data || null;
      }
      const count = action === "stamp" ? n.stamps ?? 1 : 1;
      const stamps = account?.stamps ?? 0;
      const result = {
        action,
        name: name || "Müşteri",
        stamps,
        total: account?.total_coffee ?? 0,
        hasAccount: !!account,
        freeUsed: action === "redeem",
        // Doğum günü pastası teslimi mi (claim_birthday_qr).
        birthday: action === "birthday",
        // Kart doldu mu? Eklenen adet, eklemeden sonraki yapraktan büyükse
        // sayaç başa sarmıştır (yaprak % hedef).
        earnedFree: action === "stamp" && !!account && stamps < count,
        freeRemaining: account?.rewards ?? 0,
        coupon: action === "coupon" ? detail.replace(/^kupon:\s*/i, "") || "Kupon" : null,
        // Seviye (kahve / rol / kişiye özel / öğrenci → en yükseği) ve indirimi.
        discount: n.result_discount ?? 0,
        tierName: n.result_tier_name || null,
        role: n.result_role || null,
        count,
      };
      setScan(result);
      setScanSeq((x) => x + 1);
      // Müşteri ekranı (2. monitör) açıksa sonucu oraya da yansıt.
      pushResultToCustomer(result);
      // ⚠️ ADET VE NOT BİR SONRAKİ MÜŞTERİYE TAŞINMAZ.
      setCoffeeCount(1);
      setNote("");
      const box = qrboxRef.current;
      if (box) {
        box.classList.remove("flash");
        void box.offsetWidth;
        box.classList.add("flash");
      }
    },
    [cleanupChannel, clearTimers, pushResultToCustomer]
  );

  // Token satırını doğrudan oku (RLS: qr_tokens_panel_read → qr / activity / analytics).
  const fetchTokenRow = useCallback(async (token) => {
    const { data } = await supabase
      .from("qr_tokens")
      .select(QR_TOKEN_COLUMNS)
      .eq("token", token)
      .maybeSingle();
    if (data) await applyUsedRow(data);
    return data;
  }, [applyUsedRow]);

  // Bu token okutulunca (used_at) sonucu göster + QR'ı pasifle.
  //
  // ⚠️ YALNIZ REALTIME'A GÜVENİLMEZ. Üç yol birlikte çalışır:
  //   1) realtime (anlık),
  //   2) kanal SUBSCRIBED olunca bir kez okuma (katılmadan önceki okutma),
  //   3) QR aktifken kısa aralıklı yoklama (kopuk soket / sessiz kanal hatası).
  // Hepsi applyUsedRow'dan geçer, sonuç tek kez işlenir.
  const listenForRedeem = useCallback(
    (token) => {
      cleanupChannel();
      channelRef.current = supabase
        .channel("qr-" + token)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "qr_tokens",
            filter: "token=eq." + token,
          },
          (payload) => applyUsedRow(payload.new)
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") fetchTokenRow(token);
        });
      pollTimer.current = setInterval(() => fetchTokenRow(token), POLL_MS);
    },
    [cleanupChannel, applyUsedRow, fetchTokenRow]
  );

  // Yeni QR üret (buton, hızlı adet seçimi, not veya ilk yükleme).
  //
  // ⚠️ ADET / NOT PARAMETRE OLARAK GELİR, state'ten OKUNMAZ (React state
  // güncellemesi asenkron; hızlı seçimde eski adetle QR üretilirdi).
  const generate = useCallback(async (countArg, noteArg) => {
    if (!canEdit) return;
    setBusy(true);
    setErrText("");
    setScan(null);
    clearTimers();
    try {
      const count = clampCount(countArg ?? coffeeCount, maxStamps);
      const n = String(noteArg ?? note).trim().slice(0, 80);
      const data = await rpc(
        "issue_qr_token",
        { p_stamps: count, p_note: n || null },
        {
          forbidden: "Bu hesabın QR üretme yetkisi yok",
          invalid_stamps: "Bu yaprak adedine izin verilmiyor (en çok " + maxStamps + ")",
        },
      );
      if (!data?.token) throw new Error("token alınamadı");

      tokenRef.current = data.token;
      handledRef.current = null;
      if (canvasRef.current) {
        await QRCode.toCanvas(canvasRef.current, data.payload, {
          width: 244,
          margin: 1,
          color: QR_COLOR,
          errorCorrectionLevel: "M",
        });
      }
      // Sunucunun KABUL ETTİĞİ adet — arayüz bunu gösteriyor.
      const accepted = data.stamps ?? count;
      // Müşteri ekranı açıksa yeni QR'ı + adedi oraya da yansıt.
      pushTokenToCustomer(data.payload, accepted);
      setIssuedCount(accepted);
      setIssuedNote(n);
      if (accepted !== coffeeCount) setCoffeeCount(accepted);
      setState("active");
      const expMs = data.expires_at
        ? new Date(data.expires_at).getTime()
        : Date.now() + (data.ttl || TTL_FALLBACK) * 1000;
      const left = () => Math.max(0, Math.round((expMs - Date.now()) / 1000));
      setRemaining(left());
      listenForRedeem(data.token);

      // Geri sayım
      countdownTimer.current = setInterval(() => setRemaining(left()), 1000);
      // Süre dolunca pasifle — ama önce SON BİR KEZ oku: son saniyede
      // okutulmuş ve olayı kaçırılmış bir sonuç "Süre doldu" ile örtülmesin.
      const token = data.token;
      expireTimer.current = setTimeout(async () => {
        clearTimers();
        cleanupChannel();
        await fetchTokenRow(token);
        if (handledRef.current !== token && tokenRef.current === token) {
          setState("expired");
          clearCustomerQr();
        }
      }, left() * 1000);
    } catch (e) {
      tokenRef.current = null;
      setErrText(apiErrText(e));
      setState("error");
      clearCustomerQr();
    } finally {
      setBusy(false);
    }
  }, [
    canEdit,
    listenForRedeem,
    clearTimers,
    cleanupChannel,
    pushTokenToCustomer,
    clearCustomerQr,
    fetchTokenRow,
    coffeeCount,
    note,
    maxStamps,
  ]);

  /**
   * Adet seç + QR'ı ANINDA yenile (hızlı seçim butonları ve ± tuşları).
   * Okutma sırasında adet değişirse taranan QR geçersiz olur — bilinçli:
   * alternatifi yanlış adetli bir QR'ın okutulmasıydı.
   */
  const pickCount = useCallback(
    (n) => {
      const c = clampCount(n, maxStamps);
      setCoffeeCount(c);
      generate(c); // adet AÇIKÇA geçiriliyor (state'i beklemeden)
    },
    [generate, maxStamps],
  );

  // Not değiştiyse (blur / Enter) QR'ı yeni notla yenile.
  const applyNote = useCallback(() => {
    if (note.trim() === issuedNote && state === "active") return;
    generate(undefined, note);
  }, [generate, note, issuedNote, state]);

  // Bağlantı kurulduğunda mevcut QR'ı hemen yolla + "ready" beklemesi.
  const wireConnection = useCallback((conn) => {
    presConnRef.current = conn;
    const sendCurrent = () => {
      if (activeToken.current) {
        try {
          conn.send(
            JSON.stringify({
              type: "qr-token",
              token: activeToken.current,
              count: activeCount.current,
              stampsPerCard: activeStamps.current,
            }),
          );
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
      // Receiver "ready" derse güncel QR'ı yolla.
      try {
        const d = JSON.parse(e.data);
        if (d?.type === "ready") sendCurrent();
      } catch {
        /* yoksay */
      }
    });
    conn.addEventListener("close", () => setShareState("off"));
    conn.addEventListener("terminate", () => setShareState("off"));
    // Bazı tarayıcılarda 'connect' zaten tetiklenmiş olabilir.
    if (conn.state === "connected") {
      setShareState("on");
      sendCurrent();
    }
  }, []);

  // "QR Paylaş" — müşteri ekranını (2. monitör) aç. Önce Presentation API,
  // desteklenmezse yeni pencere fallback'i.
  const shareToCustomerScreen = useCallback(async () => {
    const url = `${window.location.origin}${import.meta.env.BASE_URL}qr-ekran`;

    // 1) Presentation API (Chrome: 2. ekranı otomatik seçtirir)
    if ("PresentationRequest" in window) {
      try {
        setShareState("connecting");
        const req = new window.PresentationRequest([url]);
        presRef.current = req;
        const conn = await req.start(); // kullanıcı ekran seçer
        wireConnection(conn);
        return;
      } catch {
        // Kullanıcı iptal etti veya desteklenmedi → fallback'e düş
        setShareState("off");
      }
    }

    // 2) Yeni pencere fallback'i (kurulumda 2. ekrana sürükle + F11)
    const w = window.open(url, "serenity-musteri", "width=800,height=800");
    if (w) {
      popupRef.current = w;
      setShareState("on");
      // Pencere "ready" mesajı gönderince QR'ı yollarız (CustomerScreen yapar).
      const onMsg = (e) => {
        // Yalnızca kendi müşteri ekranımız (aynı köken) konuşabilir.
        if (e.origin !== window.location.origin || e.source !== w) return;
        if (e.data?.type === "ready" && activeToken.current) {
          try {
            w.postMessage(
              {
                type: "qr-token",
                token: activeToken.current,
                count: activeCount.current,
                stampsPerCard: activeStamps.current,
              },
              window.location.origin,
            );
          } catch {
            /* yoksay */
          }
        }
      };
      window.addEventListener("message", onMsg);
      // Pencere kapanınca durumu güncelle
      const iv = setInterval(() => {
        if (w.closed) {
          setShareState("off");
          window.removeEventListener("message", onMsg);
          clearInterval(iv);
        }
      }, 1000);
    } else {
      toast.error("Açılır pencere engellendi. Tarayıcıda bu site için açılır pencerelere izin ver.");
    }
  }, [wireConnection, toast]);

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

  // 2. ekran bağlı mı? `screen.isExtended` izinsiz okunabilir (Chrome/Edge).
  // Ekran takılıp çıkarılınca 'change' ile güncellenir.
  useEffect(() => {
    const scr = window.screen;
    const update = () => setMultiScreen(!!scr && scr.isExtended === true);
    update();
    scr?.addEventListener?.("change", update);
    return () => scr?.removeEventListener?.("change", update);
  }, []);

  // Sekmeye dönülünce bekleyen QR'ı hemen kontrol et — arka planda tarayıcı
  // zamanlayıcıları kısıyor, soket de çoğu zaman kopmuş oluyor.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && tokenRef.current && pollTimer.current) {
        fetchTokenRow(tokenRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [fetchTokenRow]);

  // İlk yüklemede 1 QR üret. Ekranı uyanık tut. Sayfadan çıkınca açık kodu
  // iptal et (cancel_qr_token) — kasada kimse yokken geçerli kod kalmasın.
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
    window.addEventListener("pagehide", cancelOpen);
    return () => {
      clearTimers();
      cleanupChannel();
      cancelOpen();
      clearCustomerQr();
      window.removeEventListener("pagehide", cancelOpen);
      try {
        lock?.release?.();
      } catch {
        /* yoksay */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overlay =
    state === "used"
      ? "Kullanıldı"
      : state === "expired"
      ? "Süre doldu"
      : state === "error"
      ? "Hata"
      : state === "locked"
      ? "Yetki yok"
      : null;

  return (
    <div className="qr-page">
      <StaffHeader name={progress?.first_name || firstName} />

      {/* Personelin yeni üye hedefleri (yönetici belirler; yoksa çizilmez) */}
      <StaffGoals data={progress} />

      <div className="qr-layout has-pay">
        <div className="qr-card">
          <div className="qr-head">
            <span className="title">
              <QrCode size={28} className="qr-title-ic" aria-hidden="true" />
              {itemText("{Urun} için okut")}
            </span>
            <div className="qr-head-actions">
              {shareState === "on" ? (
                <button
                  className="share-btn active"
                  onClick={stopSharing}
                  title="Müşteri ekranını kapat"
                >
                  <MonitorOff size={16} aria-hidden="true" /> Paylaşımı Durdur
                </button>
              ) : (
                <button
                  className="share-btn"
                  onClick={shareToCustomerScreen}
                  disabled={shareState === "connecting" || !multiScreen || !canEdit}
                  title={
                    multiScreen
                      ? "QR'ı müşteri ekranında (2. monitör) göster"
                      : "2. ekran bağlı değil — müşteri ekranı için ikinci bir monitör bağlayın"
                  }
                >
                  {shareState !== "connecting" && <Monitor size={16} aria-hidden="true" />}
                  {shareState === "connecting"
                    ? "Bağlanıyor…"
                    : multiScreen
                    ? "QR Paylaş"
                    : "2. ekran gerekli"}
                </button>
              )}
              <button
                className="refresh-btn"
                // ⚠️ `onClick={generate}` DEĞİL — tıklama olayı `countArg`'a
                // geçerdi. Argümansız çağrı SEÇİLİ adeti korur.
                onClick={() => generate()}
                disabled={busy || !canEdit}
                title="Yeni QR üret"
              >
                <RotateCw size={16} aria-hidden="true" className={busy ? "spin" : ""} />
                Yeni QR
              </button>
            </div>
          </div>

          {/* GÖVDE — geniş ekranda iki sütun: solda okutma sonucu + adet + not,
              sağda QR. Dar ekranda alt alta. */}
          <div className="qr-body has-side">
            <div className="qr-side">
              {/* Okutan kişinin sonucu */}
              {scan && scan.birthday && <BirthdayScanResult name={scan.name} />}
              {scan && !scan.birthday && (
                <div className={"scan-result" + (scan.freeUsed || scan.earnedFree || scan.coupon ? " reward" : "")}>
                  <div className="scan-check">
                    {scan.freeUsed ? "🎁" : scan.coupon ? "🏷️" : scan.earnedFree ? "🎉" : "✓"}
                  </div>
                  <div className="scan-name">{scan.name}</div>
                  {/* Yaprak noktaları — sayı HEDEFTEN gelir (loyalty.stamp_goal). */}
                  {scan.hasAccount && (
                    <div className="scan-stamps">
                      {Array.from({ length: stampGoal }).map((_, i) => (
                        <span key={i} className={"sdot" + (i < scan.stamps ? " on" : "")} />
                      ))}
                    </div>
                  )}
                  <div className="scan-msg">
                    {scan.freeUsed
                      ? itemText("Bu {urun} BEDAVA verildi {urun.emoji} — ücret alma")
                      : scan.coupon
                      ? "ÇARK KUPONU kullanıldı — indirimi uygula"
                      : scan.earnedFree
                      ? scan.freeRemaining > 0
                        ? `KART DOLDU! ${scan.freeRemaining} ${itemText("ücretsiz {urun}")} hakkı 🎉`
                        : itemText("KART DOLDU! Ücretsiz {urun} hakkı kazandı 🎉")
                      : `${scan.count > 1 ? scan.count + " yaprak" : "Yaprak"} eklendi • ${
                          scan.stamps
                        }/${stampGoal} yaprak`}
                  </div>
                  {(scan.coupon || (scan.freeRemaining > 0 && !scan.earnedFree) || scan.tierName || scan.discount > 0) && (
                    <div className="scan-badges">
                      {/* SEVİYE + İNDİRİM ŞERİDİ (Koordinat) — kasadaki görevli fiyatı buna göre yazar. */}
                      {(scan.tierName || scan.discount > 0) && (
                        <div className="scan-tier">
                          {scan.tierName && <span className="scan-tier-name">{scan.tierName}</span>}
                          {scan.role && <span className="scan-tier-name">🏷️ {scan.role}</span>}
                          {scan.discount > 0 ? (
                            <span className="scan-tier-disc">%{scan.discount} indirim</span>
                          ) : (
                            <span className="scan-tier-nodisc">indirim yok</span>
                          )}
                        </div>
                      )}
                      {scan.coupon && (
                        <div className="scan-tier">
                          <span className="scan-tier-disc">🏷️ {scan.coupon}</span>
                        </div>
                      )}
                      {scan.freeRemaining > 0 && !scan.earnedFree && (
                        <div className="scan-free">🎁 {scan.freeRemaining} ücretsiz hakkı var</div>
                      )}
                    </div>
                  )}
                  {scan.hasAccount && <div className="scan-total">Toplam {scan.total} {itemText("{urun}")}</div>}
                </div>
              )}

              {/* ====== YAPRAK ADEDİ ======
                  Müşteri aynı anda birkaç kahve aldıysa garson adedi seçer;
                  tek okutmada o kadar yaprak eklenir. Seçim QR'ı anında yeniler. */}
              {bulkEnabled && (
                <>
                  {/* 1. SATIR — masa siparişleri (en sık kullanılan aralık) */}
                  <div className="count-quick">
                    {QUICK_COUNTS.map((n) => (
                      <button
                        key={n}
                        className={"quick-btn" + (issuedCount === n && state === "active" ? " active" : "")}
                        onClick={() => pickCount(n)}
                        disabled={busy || !canEdit || n > maxStamps}
                        title={n + " yapraklık QR üret"}
                      >
                        {n}
                      </button>
                    ))}
                  </div>

                  {/* 2. SATIR — toplu sipariş (üst sınır izin veriyorsa). */}
                  {maxStamps > 6 && (
                    <div className="count-quick bulk">
                      {BULK_COUNTS.map((n) => (
                        <button
                          key={n}
                          className={"quick-btn" + (issuedCount === n && state === "active" ? " active" : "")}
                          onClick={() => pickCount(n)}
                          disabled={busy || !canEdit || n > maxStamps}
                          title={n + " yapraklık QR üret"}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="count-row">
                    <span className="count-label">Yaprak adedi</span>
                    <div className="count-controls">
                      <button
                        className="count-btn"
                        onClick={() => pickCount(coffeeCount - 1)}
                        disabled={busy || !canEdit || coffeeCount <= 1}
                        title="Azalt"
                      >
                        −
                      </button>
                      <input
                        className="count-input"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={maxStamps}
                        value={coffeeCount}
                        disabled={!canEdit}
                        onChange={(e) => {
                          // Yazarken QR YENİLENMEZ; yenileme blur veya Enter'da.
                          const v = e.target.value;
                          setCoffeeCount(v === "" ? "" : Number(v));
                        }}
                        onBlur={() => {
                          if (clampCount(coffeeCount, maxStamps) !== issuedCount || state !== "active") pickCount(coffeeCount);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") pickCount(coffeeCount);
                        }}
                      />
                      <button
                        className="count-btn"
                        onClick={() => pickCount(coffeeCount + 1)}
                        disabled={busy || !canEdit || clampCount(coffeeCount, maxStamps) >= maxStamps}
                        title="Artır"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* ====== NOT (isteğe bağlı) ======
                  QR'a gömülür; müşterinin geçmişinde görünür (ör. ürün adı).
                  Adet gibi: blur / Enter'da QR yeni notla yenilenir. */}
              <div className="count-row qr-note-row">
                <label className="count-label" htmlFor="qr-note-input">Not</label>
                <input
                  id="qr-note-input"
                  className="qr-note-input"
                  list="qr-note-products"
                  maxLength={80}
                  placeholder="İsteğe bağlı — ör. Serenity Latte"
                  value={note}
                  disabled={!canEdit}
                  onChange={(e) => setNote(e.target.value)}
                  onBlur={applyNote}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyNote();
                  }}
                />
                <datalist id="qr-note-products">
                  {productNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="qr-main">
              <div className={"qrbox" + (state !== "active" ? " passive" : "")} ref={qrboxRef}>
                <canvas ref={canvasRef} width={244} height={244} role="img" aria-label="Kasa QR kodu" />
                {overlay && (
                  <div className="qr-overlay">
                    <div className="qr-overlay-badge">{overlay}</div>
                  </div>
                )}
              </div>

              {state === "active" ? (
                <>
                  <p className="hint">
                    Uygulamadaki <b>QR Okut</b> ekranıyla tara.
                    {issuedCount > 1 && (
                      <>
                        {" "}
                        Bu QR <b>{issuedCount} yaprak</b> verecek.
                      </>
                    )}
                    {issuedNote && <> · {issuedNote}</>}
                  </p>
                  <div className="countdown">{remaining} sn geçerli</div>
                </>
              ) : state === "used" ? (
                <p className="hint">
                  ✓ Okutuldu. Yeni müşteri için <b>Yeni QR</b> butonuna bas.
                </p>
              ) : state === "expired" ? (
                <p className="hint">Süre doldu. <b>Yeni QR</b> ile tekrar üret.</p>
              ) : state === "error" ? (
                <div className="status err">{errText}</div>
              ) : state === "locked" ? (
                <p className="hint">QR üretmek için Kasa QR modülünde düzenleme yetkisi gerekir.</p>
              ) : (
                <p className="hint">Hazırlanıyor…</p>
              )}
            </div>
          </div>
        </div>

        {/* Sağ sütun: Koordinat'taki aylık prim + ücret kartı (yönetici girdiyse)
            ve altında Serenity ekleri — üye numarasıyla işlem + son kasa hareketleri. */}
        <div className="qr-aside">
          <StaffPay data={progress} />
          <MemberBox
            canEdit={canEdit}
            stamps={clampCount(coffeeCount, maxStamps)}
            note={note}
            goal={stampGoal}
            onDone={() => setScanSeq((x) => x + 1)}
          />
          <RecentBox refreshKey={scanSeq} />
        </div>
      </div>
    </div>
  );
}

// Telefonu olmayan / QR okutamayan müşteri: 6 haneli üye numarasıyla işlem.
function MemberBox({ canEdit, stamps, note, goal, onDone }) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [member, setMember] = useState(null);
  const [busy, setBusy] = useState(false);
  const valid = /^[0-9]{6}$/.test(code);

  const lookup = useCallback(
    async (c) => {
      setBusy(true);
      try {
        const r = await rpc("staff_lookup_member", { p_member_code: c }, { not_found: "Bu üye numarasıyla aktif bir müşteri bulunamadı." });
        setMember(r);
      } catch (err) {
        setMember(null);
        toast.error(apiErrText(err));
      } finally {
        setBusy(false);
      }
    },
    [toast],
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
      toast.error(apiErrText(err));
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
      toast.success(`${r.name || member.name} · +${stamps} yaprak${r.rewards_earned > 0 ? itemText(" · KART DOLDU, ücretsiz {urun} tanımlandı") : ""}`);
    });

  const redeem = () => {
    if (!window.confirm(itemText(`${member.name} adlı müşterinin 1 ücretsiz {urun.poss3} düşülecek. Bu {urun} için ücret alma. Devam edilsin mi?`))) return;
    act(async () => {
      const r = await rpc("staff_redeem_reward", { p_member_code: member.member_code });
      toast.warn(itemText(`${r.name || member.name} ücretsiz {urun} hakkını kullandı — ücret alma.`), { duration: 9000 });
    });
  };

  const applyCoupon = (c) => {
    if (!window.confirm(`${member.name} · "${c.title}" kuponu kullanılmış sayılacak. İndirimi hesaba uygula. Devam edilsin mi?`)) return;
    act(async () => {
      const r = await rpc("staff_use_coupon", { p_coupon: c.id });
      toast.warn(`${r.name || member.name} · kupon: ${r.title || c.title} — indirimi uygula.`, { duration: 9000 });
    });
  };

  const g = member?.goal || goal;

  return (
    <section className="sp" aria-labelledby="member-box-title">
      <div className="sp-head">
        <UserRound size={22} className="sp-trophy" aria-hidden="true" />
        <h2 id="member-box-title">Üye numarasıyla işlem</h2>
      </div>
      <p className="qr-aside-hint">Telefonu yanında olmayan müşteriden profilindeki 6 haneli üye numarasını iste.</p>
      <form
        className="filter-bar qr-member-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) lookup(code);
        }}
      >
        <input
          className="search"
          aria-label="6 haneli üye numarası"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          placeholder="Üye no (000000)"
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
        <div className="qr-member">
          <div className="qr-member-top">
            <div className="dt-name">{member.name}</div>
            <div className="dt-sub">#{member.member_code}</div>
          </div>
          <div className="stamps qr-member-stamps">
            {Array.from({ length: g }).map((_, i) => (
              <span key={i} className={"dot" + (i < member.stamps ? " on" : "")} />
            ))}
          </div>
          <div className="sp-stats">
            <div className="sp-stat">
              <span className="sp-stat-label">Yaprak</span>
              <span className="sp-stat-val">{member.stamps}/{g}</span>
            </div>
            <div className="sp-stat">
              <span className="sp-stat-label">{itemText("Ücretsiz {urun}")}</span>
              <span className={"sp-stat-val" + (member.rewards > 0 ? " earned" : "")}>{member.rewards}</span>
            </div>
            <div className="sp-stat">
              <span className="sp-stat-label">Toplam</span>
              <span className="sp-stat-val">{member.total_coffee}</span>
            </div>
          </div>
          <div className="qr-member-actions">
            <button type="button" className="btn-primary" disabled={!canEdit || busy} onClick={addStamps}>
              +{stamps} yaprak ekle
            </button>
            <button type="button" className="btn-secondary" disabled={!canEdit || busy || member.rewards < 1} onClick={redeem}>
              🎁 {itemText("Ücretsiz {urun} kullandır")}
            </button>
          </div>
          {note.trim() && <p className="qr-aside-hint">Not: {note.trim()}</p>}
          {member.coupons?.length > 0 && (
            <div className="qr-member-coupons">
              <span className="sp-stat-label">Geçerli kuponlar</span>
              {member.coupons.map((c) => (
                <div key={c.id} className="feed-row qr-coupon-row">
                  <span className="feed-ic" aria-hidden="true">🏷️</span>
                  <span>
                    <div className="feed-name">{c.title}</div>
                    <div className="feed-info">
                      {c.value} · son gün {fmtDate(c.expires_at)}
                    </div>
                  </span>
                  <button type="button" className="mini-btn" disabled={!canEdit || busy} onClick={() => applyCoupon(c)}>
                    Kullan
                  </button>
                </div>
              ))}
            </div>
          )}
          {!canEdit && <p className="qr-aside-hint">İşlem yapmak için Kasa QR modülünde düzenleme yetkisi gerekir.</p>}
        </div>
      )}
    </section>
  );
}

// Son kasa hareketleri (activity_feed) — okutma / kasada işlem olunca ve
// 30 sn'de bir tazelenir.
function RecentBox({ refreshKey }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await rpc("activity_feed", { p_kind: "all", p_limit: 6, p_offset: 0 });
      setRows(Array.isArray(data) ? data : []);
      setErr("");
    } catch (e) {
      setErr(apiErrText(e));
      setRows((r) => r || []);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  useInterval(load, 30_000);

  return (
    <section className="sp" aria-labelledby="recent-title">
      <div className="sp-head">
        <History size={22} className="sp-trophy" aria-hidden="true" />
        <h2 id="recent-title">Son işlemler</h2>
        <button type="button" className="sp-info" onClick={load} title="Yenile" aria-label="Son işlemleri yenile">
          <RotateCw size={16} className={loading ? "spin" : ""} aria-hidden="true" />
        </button>
      </div>
      {err && <p className="qr-aside-hint">{err}</p>}
      {rows === null ? (
        <p className="qr-aside-hint">Yükleniyor…</p>
      ) : rows.length === 0 ? (
        <div className="empty">Henüz işlem yok.</div>
      ) : (
        <div className="qr-recent">
          {rows.map((e) => {
            const k = eventKind(e.kind);
            const delta = e.stamps_delta
              ? `${e.stamps_delta > 0 ? "+" : ""}${e.stamps_delta} yaprak`
              : e.rewards_delta
              ? `${e.rewards_delta > 0 ? "+" : ""}${e.rewards_delta} ${itemText("{urun}")}`
              : "";
            return (
              <div key={e.id} className="feed-row">
                <span className="feed-ic" aria-hidden="true">{k.icon}</span>
                <span className="qr-recent-main">
                  <div className="feed-name">{e.customer || "Müşteri"}</div>
                  <div className="feed-info">{e.title}{e.description ? ` · ${e.description}` : ""}</div>
                </span>
                <span className="feed-info">{delta}</span>
                <span className="feed-time">{fmtRel(e.created_at)}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
