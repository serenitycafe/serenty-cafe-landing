import { useEffect, useState } from "react";
import { Pin } from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePanelAccess } from "../lib/panelAccess";

// QR ekranına Ayarlar'dan gelen iki ek (Koordinat QRScreen birebir):
//   StaffNoteBadge      → Ayarlar › Hatırlatma Notu (app_settings kasa.staff_note → { text })
//   BirthdayScanResult  → doğum günü pastası okutması (qr_tokens.used_action = 'birthday')

// Kasa bütün gün açık kaldığı için not dakikada bir ve sekmeye dönünce tazelenir.
function useStaffNote() {
  const [note, setNote] = useState("");
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.from("app_settings").select("value").eq("key", "kasa.staff_note").maybeSingle();
      if (alive && !error) setNote(String(data?.value?.text || "").trim());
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

/** Selamlamanın sağında kırmızı, büyük hatırlatma notu. Not personele yazılır; yöneticinin kasasında çizilmez. */
export function StaffNoteBadge() {
  const isAdmin = usePanelAccess()?.role === "admin";
  const note = useStaffNote();
  if (isAdmin || !note) return null;
  return (
    <div className="qr-note" role="note" aria-label="Hatırlatma">
      <Pin size={22} strokeWidth={2.4} aria-hidden="true" />
      <span>{note}</span>
    </div>
  );
}

/**
 * DOĞUM GÜNÜ PASTASI — tamamen ayrı sonuç ekranı. Bu okutma yaprak eklemez ve ücretsiz kahveye
 * dokunmaz; yaprak noktaları / özet gösterilmez. Tek işi ne ikram edileceğini söylemek.
 */
export function BirthdayScanResult({ name }) {
  return (
    <div className="scan-result reward">
      <div className="scan-check">🎂</div>
      <div className="scan-name">{name}</div>
      <div className="scan-msg">DOĞUM GÜNÜ PASTASI</div>
      <div className="scan-badges">
        <div className="scan-free">🎂 Müşteri bir pasta seçecek — ikram edilecek</div>
      </div>
    </div>
  );
}
