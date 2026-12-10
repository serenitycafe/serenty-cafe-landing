import { useEffect, useRef, useState, useCallback } from "react";
import QRCode from "qrcode";
import { STAMP_GOAL } from "../lib/supabase";
import { useLoyaltyItem } from "../lib/loyaltyItem";

// Müşteri ekranı (2. monitör) — SADECE QR + kısa metin.
// Token'ı ana kasa penceresinden alır:
//   • Presentation API receiver (navigator.presentation.receiver) üzerinden, veya
//   • window.opener postMessage (yeni pencere fallback'i) üzerinden.
// Kendi başına Supabase'e bağlanmaz; token'ı alıp QR çizer. Böylece yetki/oturum
// ana pencerede kalır, bu ekran "aptal" bir görüntüleyicidir.
// Serenity QR yükü (issue_qr_token → payload). Başka bir içerik çizilmez.
const PAYLOAD_RE = /^SERENITY:QR:[A-Za-z0-9]{20,40}$/;
const QR_COLOR = { dark: "#193B24", light: "#ffffff" };

/** Kasadan gelen sonucu yalnız beklenen alanlarla, sınırlı uzunlukta al. */
function cleanResult(r) {
  if (!r || typeof r !== "object") return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(999, Number(v))) : 0);
  return {
    name: typeof r.name === "string" ? r.name.slice(0, 40) : "",
    stamps: n(r.stamps),
    count: Math.max(1, n(r.count)),
    freeUsed: !!r.freeUsed,
    earnedFree: !!r.earnedFree,
    freeRemaining: n(r.freeRemaining),
    coupon: typeof r.coupon === "string" ? r.coupon.slice(0, 80) : null,
    discount: Math.min(100, n(r.discount)),
    tierName: typeof r.tierName === "string" ? r.tierName.slice(0, 30) : null,
  };
}

export default function CustomerScreen() {
  // Ödül ürünü (loyalty.item, herkese açık ayar) — 2. monitör oturumsuz da okur.
  const item = useLoyaltyItem();
  const canvasRef = useRef(null);
  const [token, setToken] = useState(null);
  // Bu QR kaç yaprak verecek (kasa girdi). 1 ise ekstra bir şey yazılmıyor.
  const [count, setCount] = useState(1);
  /**
   * Yaprak hedefi — KASADAN gelir (qr-token mesajı).
   *
   * ⚠️ Bu ekran Supabase'e BAĞLANMIYOR (bilinçli: yetki/oturum ana pencerede
   * kalsın, burası "aptal görüntüleyici" olsun). Bu yüzden hedefi kendisi
   * okuyamaz; kasa penceresi mesajla bildiriyor. Mesaj gelmezse STAMP_GOAL (8).
   */
  const [stampsPerCard, setStampsPerCard] = useState(STAMP_GOAL);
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
      color: QR_COLOR,
      errorCorrectionLevel: "M",
    }).catch(() => {});
  }, [token]);

  useEffect(() => {
    document.title = "Serenity Cafe — Müşteri ekranı";
  }, []);

  useEffect(() => {
    const handleMessage = (data) => {
      if (!data || typeof data !== "object") return;
      if (data.type === "qr-token") {
        if (typeof data.token !== "string" || !PAYLOAD_RE.test(data.token)) return;
        setToken(data.token);
        setCount(Math.max(1, Math.min(10, Number(data.count) || 1)));
        const goal = Number(data.stampsPerCard);
        if (goal > 0 && goal <= 50) setStampsPerCard(goal);
        setReady(true);
      } else if (data.type === "qr-result") {
        // Okutulan QR ekranda kalmaz: sıradaki müşteri onu okutup "Bu QR
        // zaten kullanıldı" alıyordu. Kasa "Yeni QR" basınca yenisi gelir.
        setToken(null);
        showResult(cleanResult(data.result));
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
      if (window.opener && e.source !== window.opener) return;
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
      {/* Okutma sonucu overlay'i (kart durumu) */}
      {result && (
        <div
          className={
            "cust-result" +
            (result.freeUsed || result.earnedFree || result.coupon ? " reward" : "")
          }
        >
          <div className="cr-icon">
            {result.freeUsed ? "🎁" : result.coupon ? "🏷️" : result.earnedFree ? "🎉" : "✓"}
          </div>
          <div className="cr-name">{result.name || "Hoş geldin"}</div>
          {/* "kazandın" DEĞİL "indirimin var": seviyenin süregelen hakkı (Koordinat). */}
          {result.discount > 0 && (
            <div className="cr-discount">
              {result.tierName ? `${result.tierName} • ` : ""}%{result.discount} indirimin var
            </div>
          )}
          {result.coupon &&<div className="cr-discount">{result.coupon}</div>}
          <div className="cr-msg">
            {result.freeUsed
              ? `Bu ${item.name} bizden ${item.emoji}`
              : result.coupon
              ? "Kuponun kullanıldı — afiyet olsun!"
              : result.earnedFree
              ? `Kartın doldu! Sonraki ${item.poss2} bizden 🎉`
              : `${
                  result.count > 1 ? result.count + " yaprak" : "Yaprağın"
                } eklendi • ${result.stamps ?? 0}/${stampsPerCard} yaprak`}
          </div>
          {result.freeRemaining > 0 && !result.earnedFree && (
            <div className="cr-free">🎁 {result.freeRemaining} ücretsiz {item.name} hakkın var</div>
          )}
        </div>
      )}

      <div className="cust-inner">
        <div className="cust-qrbox">
          {token ? (
            <canvas ref={canvasRef} width={520} height={520} role="img" aria-label="Huzur Kartı QR kodu" />
          ) : (
            <div className="cust-waiting">
              {ready ? "QR bekleniyor…" : "Bağlanıyor…"}
            </div>
          )}
        </div>
        <div className="cust-title">Huzur Kartı</div>
        <div className="cust-sub">
          Uygulamandaki <b>QR Okut</b> ekranıyla bu kodu tara
        </div>
        {/* Çoklu alımda müşteri kaç yaprak alacağını OKUTMADAN ÖNCE görsün. */}
        {token && count > 1 && (
          <div className="cust-count">{count} {item.name} · {count} yaprak</div>
        )}
      </div>
    </div>
  );
}
