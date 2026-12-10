import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useToast } from "./Toast.jsx";

// "Mekânda sayılma süresi" — Ayarlar > Sadakat & Kampanya > Sadakat.
// QR okutan müşteri mobil uygulamadaki "mekânda" listesinde bu kadar süre
// görünür (qr_presence RPC'si presence_settings.window_minutes'ı okur).
// Eskiden "Mekânda Kimler Var" sayfasındaydı; o sayfa kaldırıldı (2026-10).
// Yazma yetkisi: Ayarlar modülünde düzenleme (supabase/panel_users.sql).
export default function PresenceWindowSetting() {
  const toast = useToast();
  const [minutes, setMinutes] = useState(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase
      .from("presence_settings")
      .select("window_minutes")
      .eq("singleton", true)
      .single()
      .then(({ data, error: e }) => {
        if (e) setError(true);
        else setMinutes(data?.window_minutes ?? 120);
      });
  }, []);

  async function save(e) {
    e.preventDefault();
    const n = Number(minutes);
    if (!Number.isFinite(n) || n < 15 || n > 720) {
      toast.error("Süre 15–720 dakika arasında olmalı");
      return;
    }
    setSaving(true);
    const { error: err } = await supabase
      .from("presence_settings")
      .update({ window_minutes: n, updated_at: new Date().toISOString() })
      .eq("singleton", true);
    setSaving(false);
    if (err) toast.error("Kaydedilemedi: " + err.message);
    else toast.success("Mekânda sayılma süresi kaydedildi");
  }

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Mekânda sayılma süresi</h3>
          <p className="settings-card-sub">
            QR okutan müşteri uygulamadaki &quot;mekânda&quot; listesinde ne kadar süre görünsün.
          </p>
        </div>
      </div>

      {error ? (
        <p className="hint">Ayar okunamadı.</p>
      ) : minutes == null ? (
        <div className="skeleton-block" style={{ height: 72 }} />
      ) : (
        <form onSubmit={save} className="st-form">
          <div className="field">
            <label>Süre (dakika)</label>
            <input
              type="number"
              min={15}
              max={720}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
            <span className="field-hint">
              15–720 dk. Varsayılan 120 (2 saat). Kısa tutmak listeyi daha &quot;canlı&quot;
              yapar; uzun tutmak daha kalabalık gösterir.
            </span>
          </div>
          <button className="btn-primary" disabled={saving}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </form>
      )}
    </div>
  );
}
