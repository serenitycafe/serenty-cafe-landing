import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import Wordmark from "../components/Wordmark.jsx";

// Müşteri ekranı (2. monitör) — yalnız QR + kısa metin.
// QR yükünü kasa penceresinden alır:
//   • Presentation API alıcısı (navigator.presentation.receiver) üzerinden, ya da
//   • window.opener postMessage (yeni pencere) üzerinden — yalnız aynı kökenden.
// Supabase'e bağlanmaz; oturum ve yetki kasa penceresinde kalır. Bu ekran "aptal" görüntüleyicidir.
const PAYLOAD_RE = /^SERENITY:QR:[A-Za-z0-9]{20,40}$/;
const QR_COLOR = { dark: "#193B24", light: "#FFFFFF" };

export default function CustomerScreen() {
  const canvasRef = useRef(null);
  const [payload, setPayload] = useState(null);
  const [count, setCount] = useState(1);
  const [expiresAt, setExpiresAt] = useState(null);
  const [left, setLeft] = useState(0);
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState(null);
  const resultTimer = useRef(null);

  const showResult = useCallback((r) => {
    if (!r) return;
    setResult(r);
    if (resultTimer.current) clearTimeout(resultTimer.current);
    resultTimer.current = setTimeout(() => setResult(null), 6000);
  }, []);

  useEffect(() => {
    document.title = "Serenity Cafe — Müşteri ekranı";
  }, []);

  useEffect(() => {
    if (!payload || !canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, payload, { width: 560, margin: 1, color: QR_COLOR, errorCorrectionLevel: "M" }).catch(() => {});
  }, [payload]);

  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt]);

  useEffect(() => {
    const handle = (data) => {
      if (!data || typeof data !== "object") return;
      if (data.type === "qr-token" && typeof data.payload === "string" && PAYLOAD_RE.test(data.payload)) {
        setPayload(data.payload);
        setCount(Math.max(1, Math.min(10, Number(data.count) || 1)));
        setExpiresAt(data.expiresAt || null);
        setReady(true);
      } else if (data.type === "qr-result") {
        // Okutulan QR ekranda kalmaz: sıradaki müşteri eski kodu okutmasın.
        setPayload(null);
        const r = data.result;
        if (r && typeof r === "object") {
          showResult({
            action: ["stamp", "redeem", "coupon"].includes(r.action) ? r.action : "stamp",
            name: typeof r.name === "string" ? r.name.slice(0, 40) : "",
            detail: typeof r.detail === "string" ? r.detail.slice(0, 120) : "",
          });
        }
      } else if (data.type === "qr-clear") {
        setPayload(null);
      }
    };

    const conns = [];
    if (navigator.presentation?.receiver) {
      navigator.presentation.receiver.connectionList
        .then((list) => {
          const wire = (c) => {
            conns.push(c);
            c.addEventListener("message", (e) => {
              try {
                handle(JSON.parse(e.data));
              } catch {
                /* yoksay */
              }
            });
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

    const onWinMsg = (e) => {
      if (e.origin !== window.location.origin) return;
      if (window.opener && e.source !== window.opener) return;
      handle(e.data);
    };
    window.addEventListener("message", onWinMsg);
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

  const resultText =
    result?.action === "redeem"
      ? "Ücretsiz kahven hazırlanıyor — afiyet olsun!"
      : result?.action === "coupon"
        ? `Kuponun kullanıldı${result.detail ? `: ${result.detail.replace(/^kupon:\s*/i, "")}` : ""}`
        : `${result?.detail || "Yaprak"} Huzur Kartına eklendi`;

  return (
    <div className="cust-screen">
      {result && (
        <div className="cust-result" role="status">
          <div className="cr-icon" aria-hidden="true">✓</div>
          <div className="cr-name">{result.name ? `Teşekkürler ${result.name}!` : "Teşekkürler!"}</div>
          <div className="cr-msg">{resultText}</div>
        </div>
      )}

      <div className="cust-inner">
        <Wordmark className="cust-wordmark" />
        <div className="cust-qrbox">
          {payload ? (
            <canvas ref={canvasRef} width={560} height={560} role="img" aria-label="Huzur Kartı QR kodu" />
          ) : (
            <div className="cust-waiting">{ready ? "QR bekleniyor…" : "Kasaya bağlanıyor…"}</div>
          )}
        </div>
        <div className="cust-title">Huzur Kartı</div>
        <div className="cust-sub">
          Serenity uygulamasında <b>QR Okut</b> ile bu kodu tara — yaprak, ücretsiz kahve ya da kupon
        </div>
        {payload && count > 1 && <div className="cust-count">{count} yaprak</div>}
        {payload && expiresAt && (
          <div className="cust-timer">
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </div>
        )}
      </div>
    </div>
  );
}
