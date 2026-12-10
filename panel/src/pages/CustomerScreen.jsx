import { useEffect, useRef, useState, useCallback } from "react";
import QRCode from "qrcode";
import { LEGACY } from "../lib/loyalty";

// Müşteri ekranı (2. monitör) — SADECE QR + kısa metin.
// Token'ı ana kasa penceresinden alır:
//   • Presentation API receiver (navigator.presentation.receiver) üzerinden, veya
//   • window.opener postMessage (yeni pencere fallback'i) üzerinden.
// Kendi başına Supabase'e bağlanmaz; token'ı yalıp QR çizer. Böylece yetki/oturum
// ana pencerede kalır, bu ekran "aptal" bir görüntüleyicidir.
export default function CustomerScreen() {
  const canvasRef = useRef(null);
  const [token, setToken] = useState(null);
  // Bu QR kaç damga basacak (kasa girdi). 1 ise ekstra bir şey yazılmıyor.
  const [count, setCount] = useState(1);
  /**
   * Damga eşiği — KASADAN gelir (qr-token mesajı).
   *
   * ⚠️ Bu ekran Supabase'e BAĞLANMIYOR (bilinçli: yetki/oturum ana pencerede
   * kalsın, burası "aptal görüntüleyici" olsun). Bu yüzden eşiği kendisi
   * okuyamaz; kasa penceresi mesajla bildiriyor. Mesaj gelmezse LEGACY (5).
   */
  const [stampsPerCard, setStampsPerCard] = useState(LEGACY.stampsPerCard);
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState(null); // okutma sonucu (indirim + kart)
  const resultTimer = useRef(null);

  // Sonuç geldiğinde birkaç saniye göster, sonra gizle.
  const showResult = useCallback((r) => {
    if (!r) return;
    setResult(r);
    if (resultTimer.current) clearTimeout(resultTimer.current);
    resultTimer.current = setTimeout(() => setResult(null), 6000);
  }, []);

  // Gelen token'ı çiz.
  useEffect(() => {
    if (!token || !canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, token, {
      width: 520,
      margin: 1,
      color: { dark: "#2B1000", light: "#ffffff" },
    }).catch(() => {});
  }, [token]);

  useEffect(() => {
    const handleMessage = (data) => {
      if (!data || typeof data !== "object") return;
      if (data.type === "qr-token") {
        setToken(data.token || null);
        setCount(data.count || 1);
        if (data.stampsPerCard) setStampsPerCard(data.stampsPerCard);
        setReady(true);
      } else if (data.type === "qr-result") {
        // Okutulan QR ekranda kalmaz: sıradaki müşteri onu okutup "Bu QR
        // zaten kullanıldı" alıyordu. Kasa "Yeni QR" basınca yenisi gelir.
        setToken(null);
        showResult(data.result || null);
      } else if (data.type === "qr-clear") {
        setToken(null); // süre doldu
      }
    };

    // 1) Presentation API receiver yolu
    let connList = null;
    const conns = [];
    if (navigator.presentation && navigator.presentation.receiver) {
      navigator.presentation.receiver.connectionList
        .then((list) => {
          connList = list;
          const wire = (c) => {
            conns.push(c);
            c.addEventListener("message", (e) => {
              try {
                handleMessage(JSON.parse(e.data));
              } catch {
                /* yoksay */
              }
            });
            // Hazır olduğumuzu bildir (ana pencere ilk token'ı yollasın).
            try {
              c.send(JSON.stringify({ type: "ready" }));
            } catch {
              /* yoksay */
            }
          };
          list.connections.forEach(wire);
          list.addEventListener("connectionavailable", (e) => wire(e.connection));
        })
        .catch(() => {});
    }

    // 2) Yeni pencere fallback yolu (window.opener postMessage)
    // Yalnızca aynı kökenden (kasa paneli) gelen mesajlar: başka bir site bu
    // pencereye sahte QR/sonuç gönderemesin.
    const onWinMsg = (e) => {
      if (e.origin !== window.location.origin) return;
      handleMessage(e.data);
    };
    window.addEventListener("message", onWinMsg);
    // Açılışta opener'a hazır olduğumuzu bildir.
    try {
      if (window.opener) {
        window.opener.postMessage({ type: "ready" }, window.location.origin);
        setReady(true);
      }
    } catch {
      /* yoksay */
    }

    return () => {
      window.removeEventListener("message", onWinMsg);
      if (resultTimer.current) clearTimeout(resultTimer.current);
      conns.forEach((c) => {
        try {
          c.close();
        } catch {
          /* yoksay */
        }
      });
    };
  }, [showResult]);

  return (
    <div className="cust-screen">
      {/* Okutma sonucu overlay'i (indirim + kart durumu) */}
      {/* DOĞUM GÜNÜ PASTASI — ayrı kutlama ekranı.
          Damga/kahve özeti GÖSTERİLMEZ: pasta teslimi damga eklemiyor, hepsi
          0 gelir ve müşteriye "0/5 damga" demek kutlamayı bozardı. */}
      {result && result.birthday && (
        <div className="cust-result reward">
          <div className="cr-icon">🎂</div>
          <div className="cr-name">
            {result.name ? `İyi ki doğdun ${result.name}!` : "İyi ki doğdun!"}
          </div>
          <div className="cr-msg">Doğum günü pastan bizden 🎂</div>
          <div className="cr-free">Dilediğin pastayı seç — afiyet olsun</div>
        </div>
      )}

      {result && !result.birthday && (
        <div
          className={
            "cust-result" +
            (result.freeUsed || result.earnedFree ? " reward" : "")
          }
        >
          <div className="cr-icon">
            {result.freeUsed ? "🎁" : result.earnedFree ? "🎉" : "✓"}
          </div>
          <div className="cr-name">{result.name || "Hoş geldin"}</div>
          {/* ⚠️ "kazandın" DEĞİL "indirimin var": indirim o an kazanılan bir
              ödül değil, seviyenin süregelen hakkı. Her okutmada "kazandın"
              demek, müşteriye her seferinde yeni bir şey verildiği izlenimi
              yaratıyordu. Seviye adı da eklendi — hakkın nereden geldiği
              görünsün. */}
          {result.discount > 0 && (
            <div className="cr-discount">
              {result.tierName ? `${result.tierName} • ` : ""}
              %{result.discount} indirimin var
            </div>
          )}
          {/* Hava / mikro kampanya (Akıllı Modüller): müşteriye fırsatı göster. */}
          {result.promo && (
            <div className="cr-discount cr-promo">
              ⚡ {result.promo.title}
              {result.promo.bonus_stamps > 0 ? ` • +${result.promo.bonus_stamps} bonus damga` : ""}
              {result.promo.free_coffees > 0 ? ` • +${result.promo.free_coffees} ücretsiz kahve hediye` : ""}
              {result.promo.discount_percent > 0
                ? ` • ${result.promo.discount_label ? result.promo.discount_label + " " : ""}%${result.promo.discount_percent} indirim`
                : ""}
            </div>
          )}
          <div className="cr-msg">
            {result.freeUsed
              ? `${result.count > 1 ? result.count + " kahve" : "Bu kahve"} bizden ☕`
              : result.earnedFree
              ? "Kartın doldu! Sonraki kahven bizden 🎉"
              : `${
                  result.count > 1 ? result.count + " kahve" : "Kahven"
                } eklendi • ${result.stamps ?? 0}/${stampsPerCard} damga`}
          </div>
          {result.freeRemaining > 0 && !result.earnedFree && (
            <div className="cr-free">🎁 {result.freeRemaining} ücretsiz hakkın var</div>
          )}
        </div>
      )}

      <div className="cust-inner">
        <div className="cust-qrbox">
          {token ? (
            <canvas ref={canvasRef} width={520} height={520} />
          ) : (
            <div className="cust-waiting">
              {ready ? "QR bekleniyor…" : "Bağlanıyor…"}
            </div>
          )}
        </div>
        <div className="cust-title">Kahve Dostu</div>
        <div className="cust-sub">
          Uygulamandaki <b>QR Okut</b> ekranıyla bu kodu tara
        </div>
        {/* Çoklu alımda müşteri kaç damga alacağını OKUTMADAN ÖNCE görsün. */}
        {count > 1 && (
          <div className="cust-count">{count} kahve · {count} damga</div>
        )}
      </div>
    </div>
  );
}
