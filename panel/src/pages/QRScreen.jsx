import { useEffect, useRef, useState, useCallback } from "react";
import QRCode from "qrcode";
import { supabase } from "../lib/supabase";
import { loyaltyConfig, clampCount, LEGACY } from "../lib/loyalty";
import { usePanelAccess } from "../lib/panelAccess";
import {
  CalendarDays, Calculator, Coffee, ExternalLink, Monitor, MonitorOff, Pin, QrCode, RotateCw, Users, X,
} from "lucide-react";
import StaffGoals, { useStaffProgress } from "../components/StaffGoals.jsx";
import StaffPay from "../components/StaffPay.jsx";

const TTL_SECONDS = 60; // QR bu süre geçerli; okutulmazsa ölür.
// Realtime kaçırırsa okutma sonucu en geç bu kadar gecikmeyle görünür
// (bkz. listenForRedeem). PK ile tek satır okuma — QR başına en çok ~24 istek.
const POLL_MS = 2500;

/**
 * HIZLI ADET BUTONLARI — adisyon yazılımlarındaki gibi tek dokunuş.
 *
 * İKİ SATIR, İKİ AMAÇ:
 *   1-6  → masa siparişleri. Kafede en sık kullanılan aralık; her sayı
 *          ayrı buton çünkü 3 ile 4 arasındaki fark günlük iş.
 *   8-20 → toplu/kurumsal siparişler. Burada tek tek her sayı gerekmiyor
 *          (9 veya 11 kahvelik sipariş nadir), o yüzden yuvarlak
 *          basamaklar: aradaki değerler ± tuşuyla iki dokunuşta çıkıyor
 *          (ör. 9 = [8] + [+]).
 *
 * İKİ SATIR DA ALTI BUTON: aynı ızgarada, tam dikey hizada. Farklı sayıda
 * hücre olsaydı butonlar kayar ve dokunmatikte kas hafızası bozulurdu.
 *
 * NEDEN TEK SIRAYA SIĞDIRILMADI: 12 buton 620px'lik kartta ~40px genişliğe
 * düşüyor — dokunma minimumunun (44px) altı, dokunmatik kasa için dar.
 * İki satırda her buton 88px kalıyor ve gruplar da anlamsal olarak ayrışıyor.
 *
 * Üst sınırı (maxCoffeesPerScan) aşan butonlar devre dışı render edilir,
 * yani eski sistemde (sınır 1) yalnızca "1" tıklanabilir kalır.
 */
const QUICK_COUNTS = [1, 2, 3, 4, 5, 6];
/** Toplu sipariş kısayolları — yuvarlak basamaklar. */
const BULK_COUNTS = [8, 10, 12, 15, 18, 20];

// Ayarlar > Kasa'dan yazılan, tüm personelin gördüğü tek ortak hatırlatma
// (app_settings.staff_note → { text }). Kasa bütün gün açık kaldığı için
// dakikada bir ve sekmeye dönünce tazelenir.
function useStaffNote() {
  const [note, setNote] = useState("");
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("section", "staff_note")
        .maybeSingle();
      if (alive && !error) setNote((data?.value?.text || "").trim());
    };
    load();
    const timer = setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return note;
}

// Kasadan açılan harici uygulamalar. Sayfa içinde iframe olarak açılır;
// QR ekranı altta MONTE KALIR (açık QR, sayaç ve realtime dinleme sürer).
const EXTERNAL_APPS = [
  { key: "muhasebe", label: "Muhasebe", url: "https://muhasebe.koordinatcoffee.com", Icon: Calculator },
  { key: "kshift", label: "K-Shift", url: "https://kshift.koordinatcoffee.com/", Icon: Users },
];

function AppsNav({ onOpen }) {
  return (
    <nav className="qr-apps" aria-label="Uygulamalar">
      {EXTERNAL_APPS.map((app) => (
        <button key={app.key} className="qr-app-btn" onClick={() => onOpen(app)}>
          <app.Icon size={20} aria-hidden="true" />
          {app.label}
        </button>
      ))}
    </nav>
  );
}

function AppFrame({ app, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="app-frame" role="dialog" aria-label={app.label}>
      <div className="app-frame-bar">
        <b>
          <app.Icon size={20} aria-hidden="true" /> {app.label}
        </b>
        <a className="app-frame-ext" href={app.url} target="_blank" rel="noopener noreferrer" title="Yeni sekmede aç">
          <ExternalLink size={18} aria-hidden="true" />
        </a>
        <button className="app-frame-close" onClick={onClose} title="Kapat (Esc)">
          <X size={20} aria-hidden="true" /> Kapat
        </button>
      </div>
      <iframe src={app.url} title={app.label} allow="clipboard-read; clipboard-write; fullscreen" />
    </div>
  );
}

// Selamlama + tarih/saat. Saat dakikada bir tazelenir (kasa bütün gün açık).
// Hatırlatma notu selamlamanın sağında, başlıkla aynı ağırlıkta; yoksa çizilmez.
function StaffHeader({ name, onOpenApp }) {
  // Yalnız yönetici görür — personel bu uygulamalara kasadan girmemeli.
  const isAdmin = usePanelAccess()?.role === "admin";
  // Not personele yazılıyor; yazan yöneticinin kendi kasasında çizilmez.
  const staffNote = useStaffNote();
  const note = isAdmin ? "" : staffNote;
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
        <p>Bugün harika bir kahve günü!</p>
      </div>
      {note && (
        <div className="qr-note" role="note" aria-label="Hatırlatma">
          <Pin size={22} strokeWidth={2.4} aria-hidden="true" />
          <span>{note}</span>
        </div>
      )}
      {isAdmin && <AppsNav onOpen={onOpenApp} />}
      <div className="qr-date">
        <CalendarDays size={22} aria-hidden="true" />
        <div>
          <b>{now.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })}</b>
          <span>
            {now.toLocaleDateString("tr-TR", { weekday: "long" })}{" "}
            {now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </div>
      </div>
    </header>
  );
}

export default function QRScreen() {
  // Bu okutmada kaç kahve alındı? Müşteri aynı anda 4 kahve aldıysa garson
  // 4 girer ve tek okutmada 4 damga basılır.
  //
  // ⚠️ ADET QR'A GÖMÜLÜDÜR, İSTEMCİDEN GELMEZ.
  // issue_qr_token adedi token satırına yazıyor; müşterinin telefonu yalnızca
  // token'ı okutuyor. Adet müşteri isteğiyle gönderilse kullanıcı isteği
  // değiştirip "40 kahve" diyebilirdi.
  //
  // BUNUN SONUCU: adet değişince YENİ QR üretilmesi gerekir (mevcut QR eski
  // adedi taşır). Aşağıdaki input değiştiğinde QR otomatik yenilenmiyor —
  // garson "Yeni QR" basmalı; bunu arayüzde açıkça söylüyoruz, çünkü sessiz
  // yenileme müşteri okutmaya çalışırken kodu değiştirip hataya yol açar.
  const [coffeeCount, setCoffeeCount] = useState(1);
  // Ekranda gösterilen QR hangi adetle üretildi? Input'tan farklıysa
  // "yeni QR gerekiyor" uyarısı çıkar.
  const [issuedCount, setIssuedCount] = useState(1);

  /**
   * Sadakat yapılandırması — PANEL AYARINDAN gelir (app_settings.loyalty_v2).
   *
   * ⚠️ VARSAYILAN ESKİ SİSTEM (LEGACY): ayar yüklenene kadar ve ağ hatasında
   * 5 damga / tek kahve. Böylece panel açılırken bir an "10 damga + adet
   * girişi" gösterip sonra geri çekilmiyor.
   *
   * `bulkEnabled` false ise adet girişi HİÇ RENDER EDİLMEZ — mevcut sistemde
   * çalışan garson yeni bir kutu görmez.
   */
  const [loyalty, setLoyalty] = useState(() => ({
    enabled: false,
    bulkEnabled: false,
    ...LEGACY,
  }));
  const canvasRef = useRef(null);
  const qrboxRef = useRef(null);
  const channelRef = useRef(null);
  const tokenRef = useRef(null);
  const expireTimer = useRef(null);
  const countdownTimer = useRef(null);
  const pollTimer = useRef(null);
  const handledRef = useRef(null); // sonucu ekrana basılmış son token

  // state: "idle" (buton bekliyor) | "active" (QR geçerli) | "used" (okutuldu) | "expired" | "error"
  const [state, setState] = useState("idle");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [errText, setErrText] = useState("");
  const [scan, setScan] = useState(null); // okutan kişinin sonucu
  // Her okutmada artar → hedef kartları ve prim kartı sayıyı anında tazeler.
  const [scanSeq, setScanSeq] = useState(0);
  const progress = useStaffProgress(scanSeq);
  const [openApp, setOpenApp] = useState(null); // iframe'de açık harici uygulama
  const closeApp = useCallback(() => setOpenApp(null), []);

  // Müşteri ekranı (2. monitör) paylaşımı
  const [shareState, setShareState] = useState("off"); // 'off' | 'connecting' | 'on'
  const [multiScreen, setMultiScreen] = useState(false); // 2. ekran bağlı mı?
  const presRef = useRef(null); // PresentationRequest
  const presConnRef = useRef(null); // aktif Presentation bağlantısı
  const popupRef = useRef(null); // yeni pencere fallback'i
  const activeToken = useRef(null); // müşteri ekranına gönderilecek son token
  const activeCount = useRef(1); // o token'ın kahve adedi (müşteri ekranı için)
  const activeStamps = useRef(LEGACY.stampsPerCard); // eşik (müşteri ekranı için)

  // Müşteri ekranına token gönder (hangi kanal aktifse ona).
  // `count` de gider: müşteri monitöründe "4 kahve için okut" yazsın, müşteri
  // kaç damga alacağını okutmadan önce görsün.
  const pushTokenToCustomer = useCallback(
    (token, count = 1, stampsPerCard = LEGACY.stampsPerCard) => {
    activeToken.current = token;
    activeCount.current = count;
    activeStamps.current = stampsPerCard;
    const msg = JSON.stringify({ type: "qr-token", token, count, stampsPerCard });
    // Presentation bağlantısı
    if (presConnRef.current && presConnRef.current.state === "connected") {
      try {
        presConnRef.current.send(msg);
      } catch {
        /* yoksay */
      }
    }
    // Yeni pencere fallback
    if (popupRef.current && !popupRef.current.closed) {
      try {
          popupRef.current.postMessage(
          { type: "qr-token", token, count, stampsPerCard },
          window.location.origin,
        );
      } catch {
        /* yoksay */
      }
    }
    },
    [],
  );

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

  // Okutma sonucunu (indirim dahil) müşteri ekranına gönder. Müşteri ekranı
  // sonucu alınca QR'ı kaldırır (bkz. CustomerScreen).
  //
  // ⚠️ OKUTULMUŞ / SÜRESİ DOLMUŞ QR EKRANDA KALMAZ (2026-10-16). Müşteri
  // ekranı eski QR'ı "bu kodu tara" yazısıyla göstermeye devam ediyordu;
  // sıradaki müşteri (çoğu yeni üye, ilk okutması) onu okutup "Bu QR zaten
  // kullanıldı" alıyor, barista "Yeni QR" basınca geçiyordu (günde 5 vaka).
  // Bağlanan müşteri ekranı da artık eski token'ı almaz (activeToken null).
  const pushResultToCustomer = useCallback((result) => {
    activeToken.current = null;
    postToCustomer({ type: "qr-result", result });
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
    pollTimer.current = null;
  }, []);

  // Okutulmuş token satırını ekrana uygula. Realtime, yoklama ve son kontrol
  // aynı satırı birden çok kez getirebilir → yalnızca EKRANDAKİ token ve
  // yalnızca BİR KEZ işlenir (hedef sayacı iki kez artmasın, eski QR'ın geç
  // gelen olayı yeni müşterinin ekranını ezmesin).
  const applyUsedRow = useCallback(
    (n) => {
      if (!n?.used_at || n.token !== tokenRef.current || handledRef.current === n.token) return;
      handledRef.current = n.token;
      const result = {
        name: n.result_name || "Müşteri",
        stamps: n.result_stamps ?? 0,
        total: n.result_total ?? 0,
        freeUsed: !!n.result_free_used,
        earnedFree: !!n.result_earned_free,
        freeRemaining: n.result_free_remaining ?? 0,
        discount: n.result_discount ?? 0,
        // Seviye adı (Bronz/Gold/UGC-HATAY…). Eski token'larda ve
        // trigger kurulmadan önce yazılmış kayıtlarda null gelir —
        // o durumda rozet çizilmez (bkz. indirim_kaynak_birlestir.sql).
        tierName: n.result_tier_name || null,
        // Kaç damga basıldı (çoklu okutma). Eski token'larda null
        // gelir → 1 sayılır.
        count: n.result_coffee_count ?? 1,
        // Doğum günü pastası teslimi mi (supabase/birthday.sql).
        // Bu okutma damga EKLEMEZ ve kahve hakkına dokunmaz; sonuç
        // ekranı bu bayrakla tamamen ayrı bir özet gösterir.
        birthday: !!n.result_birthday,
        // Hava / mikro kampanya kazanımı (Akıllı Modüller) — yoksa null.
        promo: n.result_promo || null,
      };
      setScan(result);
      setScanSeq((n) => n + 1);
      // Müşteri ekranı (2. monitör) açıksa sonucu oraya da yansıt.
      pushResultToCustomer(result);
      setState("used"); // QR pasifleşir — garson "Yeni QR" basmalı
      // ⚠️ ADET BİR SONRAKİ MÜŞTERİYE TAŞINMAZ: seçilen adet (ör. 3)
      // okutma tamamlandıktan sonra da duruyordu; "Yeni QR" sonraki
      // müşteriye yine 3 kahvelik kod üretiyordu. O müşteri ücretsiz
      // kahvesini kullanmak isteyince sunucu "Yeterli ücretsiz hakkın
      // yok: 1 hakkın var, 3 kahve okutuluyor" diye TAMAMEN reddediyordu
      // (kısmi harcama yok — bkz. loyalty_apply_stamp_birlesik.sql).
      // Okutma bitince adet 1'e döner; çoklu satışta garson yeniden seçer.
      setCoffeeCount(1);
      clearTimers();
      cleanupChannel();
      const box = qrboxRef.current;
      if (box) {
        box.classList.remove("flash");
        void box.offsetWidth;
        box.classList.add("flash");
      }
    },
    [cleanupChannel, clearTimers, pushResultToCustomer]
  );

  // Token satırını doğrudan oku (RLS: qr_tokens_select_admin → has_panel_perm('qr')).
  const fetchTokenRow = useCallback(async (token) => {
    const { data } = await supabase
      .from("qr_tokens")
      .select("*")
      .eq("token", token)
      .maybeSingle();
    if (data) applyUsedRow(data);
    return data;
  }, [applyUsedRow]);

  // Bu token okutulunca (used_at) sonucu göster + QR'ı pasifle.
  //
  // ⚠️ YALNIZ REALTIME'A GÜVENİLMEZ. Realtime olayı tek seferlik bir itmedir:
  // okutma anında soket kopuksa (kasa sekmesi uzun süre arka planda kaldı,
  // bilgisayar uykudan döndü, ağ dalgalandı) ya da kanal henüz katılmadıysa
  // olay KAYBOLUR ve sonradan tekrar gönderilmez. Personel ekranında "okutan
  // müşterinin bilgisi görünmüyor" şikâyetinin kök nedeni buydu — sunucu
  // sonucu yazıyor, ekran hiç öğrenmiyordu. Bu yüzden üç yol birlikte çalışır:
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

  // Yeni QR üret (buton, hızlı adet seçimi veya ilk yükleme).
  //
  // ⚠️ ADET PARAMETRE OLARAK GELİR, state'ten OKUNMAZ.
  // Hızlı seçim butonu `setCoffeeCount(3)` yapıp hemen `generate()` çağırıyor;
  // React state güncellemesi asenkron olduğu için o anda `coffeeCount` hâlâ
  // ESKİ değeri taşıyor ve QR yanlış adetle üretilirdi. Adedi açıkça
  // geçirmek bu yarışı tamamen kaldırıyor.
  const generate = useCallback(async (countArg) => {
    setBusy(true);
    setErrText("");
    setScan(null);
    clearTimers();
    try {
      // Adet SUNUCUYA geçiriliyor: token satırına yazılır ve okutma anında
      // sunucu o adetten damga basar (bkz. redeem_qr_token).
      const count = clampCount(
        countArg ?? coffeeCount,
        loyalty.maxCoffeesPerScan,
      );
      const r = await supabase.rpc("issue_qr_token", {
        p_ttl_seconds: TTL_SECONDS,
        p_coffee_count: count,
      });
      if (r.error) throw new Error(r.error.message);
      const data = r.data;
      if (data?.error) {
        throw new Error(
          data.error === "forbidden" ? "Bu hesabın QR ekranı yetkisi yok" : "Oturum gerekli"
        );
      }
      if (!data?.token) throw new Error("token alınamadı");

      tokenRef.current = data.token;
      if (canvasRef.current) {
        await QRCode.toCanvas(canvasRef.current, data.token, {
          width: 244,
          margin: 1,
          color: { dark: "#2B1000", light: "#ffffff" },
        });
      }
      // Müşteri ekranı açıksa yeni token'ı + adedi oraya da yansıt.
      pushTokenToCustomer(data.token, count, loyalty.stampsPerCard);
      // Sunucunun KABUL ETTİĞİ adet (kırpılmış olabilir) — arayüz bunu
      // gösteriyor ki garson gerçekte kaç damga basılacağını bilsin.
      const accepted = data.coffee_count ?? count;
      setIssuedCount(accepted);
      if (accepted !== coffeeCount) setCoffeeCount(accepted);
      setState("active");
      setRemaining(TTL_SECONDS);
      listenForRedeem(data.token);

      // Geri sayım
      countdownTimer.current = setInterval(() => {
        setRemaining((s) => (s > 0 ? s - 1 : 0));
      }, 1000);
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
      }, TTL_SECONDS * 1000);
    } catch (e) {
      setErrText(e.message);
      setState("error");
    } finally {
      setBusy(false);
    }
  }, [
    listenForRedeem,
    clearTimers,
    cleanupChannel,
    pushTokenToCustomer,
    clearCustomerQr,
    fetchTokenRow,
    coffeeCount,
    loyalty.maxCoffeesPerScan,
    loyalty.stampsPerCard,
  ]);

  /**
   * Adet seç + QR'ı ANINDA yenile.
   *
   * Hızlı seçim butonları ve ± tuşları bunu çağırıyor. Tek dokunuşla hem
   * adet belirlenip hem kod güncellendiği için "Yeni QR" basma adımı
   * ortadan kalkıyor — 2 kahvelik satış 3 dokunuştan 1'e iniyor.
   *
   * OKUTMA SIRASINDA DEĞİŞİM: müşteri tam okuturken adet değişirse kod
   * yenilenir ve o an taranan QR geçersiz olur ("Geçersiz QR kodu").
   * Bu bilinçli tercih: alternatifi YANLIŞ adetli bir QR'ın okutulması,
   * yani müşteriye eksik/fazla damga basılmasıydı. Kod yenilenince garson
   * hatayı görür ve müşteri tekrar okutur.
   */
  const pickCount = useCallback(
    (n) => {
      const c = clampCount(n, loyalty.maxCoffeesPerScan);
      setCoffeeCount(c);
      generate(c); // adet AÇIKÇA geçiriliyor (state'i beklemeden)
    },
    [generate, loyalty.maxCoffeesPerScan],
  );

  // Bağlantı kurulduğunda mevcut token'ı hemen yolla + "ready" beklemesi.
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
      // Receiver "ready" derse güncel token'ı yolla.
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
    const url = `${window.location.origin}/qr-ekran`;

    // 1) Presentation API (Chrome: 2. ekranı otomatik seçtirir)
    if ("PresentationRequest" in window) {
      try {
        setShareState("connecting");
        const req = new window.PresentationRequest([url]);
        presRef.current = req;
        const conn = await req.start(); // kullanıcı ekran seçer
        wireConnection(conn);
        return;
      } catch (e) {
        // Kullanıcı iptal etti veya desteklenmedi → fallback'e düş
        setShareState("off");
      }
    }

    // 2) Yeni pencere fallback'i (kurulumda 2. ekrana sürükle + F11)
    const w = window.open(url, "koordinat-musteri", "width=800,height=800");
    if (w) {
      popupRef.current = w;
      setShareState("on");
      // Pencere "ready" mesajı gönderince token'ı yollarız (CustomerScreen yapar).
      const onMsg = (e) => {
        // Yalnızca kendi müşteri ekranımız (aynı köken) konuşabilir.
        if (e.origin !== window.location.origin) return;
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
    }
  }, [wireConnection]);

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

  // Sadakat ayarını yükle (app_settings → loyalty_v2).
  //
  // Neden panel açılışında bir kez: ayar nadiren değişiyor ve değişince
  // sayfayı yenilemek yeterli. Realtime dinlemek, tek bir anahtar için
  // gereksiz bir kanal açmak olurdu.
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("section, value")
        .eq("section", "loyalty_v2")
        .maybeSingle();
      if (!alive || error) return; // hata → LEGACY'de kal (güvenli varsayılan)
      setLoyalty(loyaltyConfig({ loyalty_v2: data?.value }));
    })();
    return () => {
      alive = false;
    };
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

  // İlk yüklemede 1 QR üret. Ekranı uyanık tut.
  useEffect(() => {
    generate();
    let lock;
    (async () => {
      try {
        if ("wakeLock" in navigator) lock = await navigator.wakeLock.request("screen");
      } catch (e) {
        /* yoksay */
      }
    })();
    return () => {
      clearTimers();
      cleanupChannel();
      try {
        lock?.release?.();
      } catch (e) {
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
      : null;

  return (
    <div className="qr-page">
      <StaffHeader name={progress?.first_name} onOpenApp={setOpenApp} />
      {openApp && <AppFrame app={openApp} onClose={closeApp} />}

      {/* Personelin yeni üye hedefleri (yönetici belirler; yoksa çizilmez) */}
      <StaffGoals data={progress} />

      <div className={"qr-layout" + (progress?.pay ? " has-pay" : "")}>
        <div className="qr-card">
          <div className="qr-head">
            <span className="title">
              <QrCode size={28} className="qr-title-ic" aria-hidden="true" />
              Kahve için okut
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
                  disabled={shareState === "connecting" || !multiScreen}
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
                // ⚠️ `onClick={generate}` DEĞİL — o hâlde React TIKLAMA OLAYI
                // ilk argüman olarak `countArg`'a geçiyordu. Olay bir nesne
                // olduğu için Number(olay) = NaN, clampCount da NaN'ı 1'e
                // çeviriyordu: garson 5 seçse bile "Yeni QR" her seferinde
                // 1 kahvelik kod üretiyordu (sessiz veri kaybı).
                // Argümansız çağırmak `countArg ?? coffeeCount` dalını
                // çalıştırıyor, yani SEÇİLİ adet korunuyor.
                onClick={() => generate()}
                disabled={busy}
                title="Yeni QR üret"
              >
                <RotateCw size={16} aria-hidden="true" className={busy ? "spin" : ""} />
                Yeni QR
              </button>
            </div>
          </div>

          {/* GÖVDE — geniş ekranda iki sütun: solda okutma sonucu + adet,
              sağda QR. Böylece kart ekran yüksekliğine sığar ve garson
              kaydırmadan hem sonucu hem kodu görür. Dar ekranda alt alta. */}
          <div className={"qr-body" + (scan || loyalty.bulkEnabled ? " has-side" : "")}>
            {(scan || loyalty.bulkEnabled) && (
              <div className="qr-side">
                {/* Okutan kişinin sonucu */}
                {/* DOĞUM GÜNÜ PASTASI — tamamen ayrı sonuç ekranı.
                    Bu okutma damga eklemez ve kahve hakkına dokunmaz, bu yüzden damga
                    noktaları / "Toplam N kahve" özeti GÖSTERİLMEZ; hepsi 0 gelir ve
                    baristaya yanlış bilgi verirdi. Ekranın tek işi ne ikram edileceğini
                    tereddütsüz söylemek. */}
                {scan && scan.birthday && (
                  <div className="scan-result reward">
                    <div className="scan-check">🎂</div>
                    <div className="scan-name">{scan.name}</div>
                    <div className="scan-msg">DOĞUM GÜNÜ PASTASI</div>
                    <div className="scan-badges">
                      <div className="scan-free">🎂 Müşteri bir pasta seçecek — ikram edilecek</div>
                    </div>
                  </div>
                )}

                {scan && !scan.birthday && (
                  <div className={"scan-result" + (scan.freeUsed || scan.earnedFree ? " reward" : "")}>
                    <div className="scan-check">
                      {scan.freeUsed ? "🎁" : scan.earnedFree ? "🎉" : "✓"}
                    </div>
                    <div className="scan-name">{scan.name}</div>
                    {/* Damga noktaları — sayı EŞİKTEN gelir (sabit 5 değil). */}
                    <div className="scan-stamps">
                      {Array.from({ length: loyalty.stampsPerCard }).map((_, i) => (
                        <span key={i} className={"sdot" + (i < scan.stamps ? " on" : "")} />
                      ))}
                    </div>
                    <div className="scan-msg">
                      {/* ⚠️ Çoklu okutmada tek seferde birden fazla bedava harcanır
                          (result_coffee_count) — tekil yazı baristayı yanıltıp
                          bedava verilmiş kahveleri ücretlendirmesine yol açabiliyordu. */}
                      {scan.freeUsed
                        ? `${scan.count > 1 ? scan.count + " kahve" : "Bu kahve"} BEDAVA verildi ☕`
                        : scan.earnedFree
                        ? scan.freeRemaining > 0
                          ? `KART DOLDU! ${scan.freeRemaining} ücretsiz kahve hakkı 🎉`
                          : "KART DOLDU! Ücretsiz kahve hakkı kazandı 🎉"
                        : `${scan.count > 1 ? scan.count + " kahve" : "Kahve"} eklendi • ${
                            scan.stamps
                          }/${loyalty.stampsPerCard} damga`}
                    </div>
                    {/* Rozet satırı: ücretsiz hak + seviye/indirim yan yana, ARALIKLI
                        ve aynı yükseklikte; dar ekranda alt satıra geçer. */}
                    {((scan.freeRemaining > 0 && !scan.earnedFree) || scan.tierName || scan.discount > 0) && (
                      <div className="scan-badges">
                        {scan.freeRemaining > 0 && !scan.earnedFree && (
                          <div className="scan-free">🎁 {scan.freeRemaining} ücretsiz hakkı var</div>
                        )}

                    {/* ---- SEVİYE + İNDİRİM ŞERİDİ ----
                        ⚠️ KASADAKİ GÖREVLİ İÇİN EN KRİTİK BİLGİ BU: fiyatı o yazıyor.
                        Eskiden yalnızca "%5 indirim kazandı" yazan tek satır vardı;
                        hangi seviyeden geldiği görünmüyordu ve "kazandı" kelimesi
                        sanki O AN kazanılmış gibi okunuyordu (oysa süregelen bir hak).
                        Artık seviye adı + oran birlikte, indirim büyük punto ile. */}
                        {(scan.tierName || scan.discount > 0) && (
                          <div className="scan-tier">
                            {scan.tierName && <span className="scan-tier-name">{scan.tierName}</span>}
                            {scan.discount > 0 ? (
                              <span className="scan-tier-disc">%{scan.discount} indirim</span>
                            ) : (
                              <span className="scan-tier-nodisc">indirim yok</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ---- MİKRO KAMPANYA (hava fırsatı) ----
                        Bonus damga zaten karta eklendi; ÜRÜN indirimi kasada
                        elle uygulanır (seçili ürün), sipariş indirimi yukarıdaki
                        orana dahildir. */}
                    {scan.promo && (
                      <div className="scan-promo">
                        <b>⚡ {scan.promo.title}</b>
                        <span>
                          {[
                            scan.promo.bonus_stamps > 0 ? `+${scan.promo.bonus_stamps} bonus damga eklendi` : null,
                            scan.promo.free_coffees > 0 ? `+${scan.promo.free_coffees} ücretsiz kahve hesabına eklendi` : null,
                            scan.promo.discount_percent > 0
                              ? `${scan.promo.discount_label ? scan.promo.discount_label + " " : ""}%${scan.promo.discount_percent} indirim${
                                  scan.promo.discount_scope === "order" ? " (siparişe dahil)" : " — kasada uygula"
                                }`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    )}

                    <div className="scan-total">Toplam {scan.total} kahve</div>
                  </div>
                )}

                {/* ====== KAHVE ADEDİ ======
                    Müşteri aynı anda birkaç kahve aldıysa garson adedi buraya girer;
                    tek okutmada o kadar damga basılır.

                    ⚠️ ADET QR'IN İÇİNE GÖMÜLÜ olduğu için (issue_qr_token token
                    satırına yazıyor), adedi değiştirmek MEVCUT QR'ı geçersiz
                    kılmıyor — yeni QR üretmek gerekiyor. Bunu sessizce yapmıyoruz:
                    müşteri tam okutmaya çalışırken kodu değiştirmek hata verir.
                    Bunun yerine fark oluşunca aşağıda uyarı çıkıyor. */}
                {loyalty.bulkEnabled && (
                  <>
                    {/* ===== HIZLI ADET SEÇİMİ =====
                        Adisyon yazılımlarındaki gibi: en sık kullanılan adetler tek
                        dokunuşla. Kafede siparişlerin çoğunluğu 1-4 kişilik; 5-6
                        kalabalık masayı karşılıyor. Altısı tek sıraya sığdığı için
                        garsonun eli hep aynı bölgede kalıyor.

                        7+ için ± tuşları ve klavye girişi duruyor (nadir durum,
                        ekranı altı butondan fazlasıyla doldurmaya değmez). */}
                    {/* 1. SATIR — masa siparişleri (en sık kullanılan aralık) */}
                    <div className="count-quick">
                      {QUICK_COUNTS.map((n) => (
                        <button
                          key={n}
                          className={
                            "quick-btn" + (issuedCount === n ? " active" : "")
                          }
                          onClick={() => pickCount(n)}
                          disabled={busy || n > loyalty.maxCoffeesPerScan}
                          // AKTİF olan, ekrandaki QR'ın adedi (issuedCount) —
                          // input'taki değer DEĞİL. Garson "hangi kod ekranda?"
                          // sorusunun cevabını görmeli.
                          title={n + " kahve için QR üret"}
                        >
                          {n}
                        </button>
                      ))}
                    </div>

                    {/* 2. SATIR — toplu sipariş kısayolları.
                        Yalnızca üst sınır izin veriyorsa gösterilir: sınır 6 olsaydı
                        hepsi devre dışı bir satır çizmek ekranı boşuna doldururdu. */}
                    {loyalty.maxCoffeesPerScan > 6 && (
                      <div className="count-quick bulk">
                        {BULK_COUNTS.map((n) => (
                          <button
                            key={n}
                            className={
                              "quick-btn" + (issuedCount === n ? " active" : "")
                            }
                            onClick={() => pickCount(n)}
                            disabled={busy || n > loyalty.maxCoffeesPerScan}
                            title={n + " kahve için QR üret"}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="count-row">
                      <span className="count-label">Kahve adedi</span>
                      <div className="count-controls">
                        <button
                          className="count-btn"
                          onClick={() => pickCount(coffeeCount - 1)}
                          disabled={busy || coffeeCount <= 1}
                          title="Azalt"
                        >
                          −
                        </button>
                        <input
                          className="count-input"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={loyalty.maxCoffeesPerScan}
                          value={coffeeCount}
                          onChange={(e) => {
                            // Yazarken QR YENİLENMEZ: her tuş vuruşunda sunucuya
                            // istek atmak (ör. "12" yazarken önce "1") gereksiz
                            // token üretir. Yenileme blur veya Enter'da.
                            const v = e.target.value;
                            setCoffeeCount(v === "" ? "" : Number(v));
                          }}
                          onBlur={() => pickCount(coffeeCount)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") pickCount(coffeeCount);
                          }}
                        />
                        <button
                          className="count-btn"
                          onClick={() => pickCount(coffeeCount + 1)}
                          disabled={
                            busy ||
                            clampCount(coffeeCount, loyalty.maxCoffeesPerScan) >=
                              loyalty.maxCoffeesPerScan
                          }
                          title="Artır"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="qr-main">
              {/* UYARI BLOĞU KALDIRILDI: adet değişimi QR'ı ANINDA yeniliyor
                  (bkz. pickCount), yani "girilen adet ekrandaki QR'dan farklı"
                  durumu artık oluşmuyor. Uyarıyı bırakmak hiç görünmeyecek bir
                  ölü dal olurdu. */}
              <div className={"qrbox" + (state !== "active" ? " passive" : "")} ref={qrboxRef}>
                <canvas ref={canvasRef} width={244} height={244} />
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
                    {loyalty.bulkEnabled && issuedCount > 1 && (
                      <>
                        {" "}
                        Bu QR <b>{issuedCount} damga</b> basacak.
                      </>
                    )}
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
              ) : (
                <p className="hint">Hazırlanıyor…</p>
              )}
            </div>
          </div>
        </div>

        {/* Aylık prim + ücret (yönetici girdiyse; yoksa QR kartı tam genişlik) */}
        <StaffPay data={progress} />
      </div>
    </div>
  );
}
