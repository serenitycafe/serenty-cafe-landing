import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useToast } from "./Toast.jsx";

// =============================================================================
// ClashReview — Kahve Savaşları dereceli inceleme (Ayarlar → Oyunlar)
// =============================================================================
// Sunucu: supabase/game_kahve_savaslari.sql (clash_review_list / _set,
// clash_report_resolve). Yetki: has_panel_perm('settings') görüntüleme,
// ('settings', true) karar.
//
// • İncelemede: şüpheli işaret (aynı çiftle sık maç, çok kısa maç, hasarsız
//   terk) 3'e ulaşan oyuncu aylık ödül listesinden ÇIKAR (game_scores satırı
//   yazılmaz). "Onayla" ile listeye döner, "Dereceli yasak" ile çıkar.
// • Şikâyetler: yalnız kategori + maç + kişi (sohbet içeriği hiçbir yerde
//   saklanmaz). "Uygula" isteğe bağlı gün sayısı kadar çevrimiçi yasak koyar.
// =============================================================================

const REASON = { cheat: "Hile", abuse: "Hakaret / taciz", afk: "Oynamıyor", name: "Uygunsuz ad", other: "Diğer" };
const FLAG = { pair_cap: "Aynı çift sık maç", too_short: "Çok kısa maç", passive_loss: "Hasarsız terk", rules_mismatch: "Sürüm uyuşmazlığı" };
const STATE = { ok: "Normal", held: "İncelemede", approved: "Onaylı", banned: "Dereceli yasak" };

function fmtWhen(iso) {
  return iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
}

export default function ClashReview() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    const { data: d, error } = await supabase.rpc("clash_review_list");
    if (error) {
      // SQL henüz çalıştırılmadıysa bölüm sessizce gizlenir
      setData(false);
      return;
    }
    setData(d);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function setState(userId, state) {
    setBusy(userId);
    const { error } = await supabase.rpc("clash_review_set", { p_user: userId, p_state: state });
    setBusy(null);
    if (error) toast.error("Kaydedilemedi: " + error.message);
    else {
      toast.success("Kaydedildi");
      load();
    }
  }

  async function resolve(id, status) {
    let days = 0;
    if (status === "actioned") {
      const v = window.prompt("Çevrimiçi savaş yasağı kaç gün? (0 = yalnız kapat)", "3");
      if (v === null) return;
      days = Math.max(0, Math.min(3650, parseInt(v, 10) || 0));
    }
    setBusy(id);
    const { error } = await supabase.rpc("clash_report_resolve", { p_id: id, p_status: status, p_ban_days: days });
    setBusy(null);
    if (error) toast.error("Kaydedilemedi: " + error.message);
    else load();
  }

  if (data === false || data === null) return null;
  const held = data.held || [];
  const reports = data.reports || [];
  const flagged = data.flagged_matches || [];

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>☕ Kahve Savaşları · Dereceli İnceleme</h3>
          <p className="settings-card-sub">
            İncelemedeki oyuncu aylık ödül listesinde görünmez. Sohbet içeriği saklanmaz; şikâyetler yalnız kategori içerir.
          </p>
        </div>
        <button className="btn-secondary" onClick={load}>
          Yenile
        </button>
      </div>

      <h4 style={{ margin: "8px 0" }}>İşaretli oyuncular ({held.length})</h4>
      {held.length === 0 ? (
        <div className="ga-empty">Bu dönemde işaretli oyuncu yok</div>
      ) : (
        held.map((h) => (
          <div className="ga-row" key={h.user_id}>
            <span className="ga-name">
              {h.name} · {h.wins}-{h.losses} · {h.flags} işaret · <b>{STATE[h.state] || h.state}</b>
            </span>
            <b className="ga-score">{h.rating}</b>
            <button className="btn-secondary" disabled={busy === h.user_id} onClick={() => setState(h.user_id, "approved")}>
              Onayla
            </button>
            <button className="btn-secondary" disabled={busy === h.user_id} onClick={() => setState(h.user_id, "banned")}>
              Dereceli yasak
            </button>
          </div>
        ))
      )}

      <h4 style={{ margin: "16px 0 8px" }}>Açık şikâyetler ({reports.length})</h4>
      {reports.length === 0 ? (
        <div className="ga-empty">Açık şikâyet yok</div>
      ) : (
        reports.map((r) => (
          <div className="ga-row" key={r.id}>
            <span className="ga-name">
              {r.reported_name} · {REASON[r.reason] || r.reason} · {fmtWhen(r.at)} · toplam {r.count}
            </span>
            <button className="btn-secondary" disabled={busy === r.id} onClick={() => resolve(r.id, "dismissed")}>
              Kapat
            </button>
            <button className="btn-secondary" disabled={busy === r.id} onClick={() => resolve(r.id, "actioned")}>
              Uygula
            </button>
          </div>
        ))
      )}

      <h4 style={{ margin: "16px 0 8px" }}>Son işaretli maçlar</h4>
      {flagged.length === 0 ? (
        <div className="ga-empty">İşaretli maç yok</div>
      ) : (
        flagged.slice(0, 20).map((m) => (
          <div className="ga-row" key={m.id}>
            <span className="ga-name">
              {fmtWhen(m.at)} · {m.turns} tur · {(m.flags || []).map((f) => FLAG[f] || f).join(", ")} ·{" "}
              {(m.players || []).map((p) => `${p.name}${p.won ? " (K)" : ""} ${p.dmg} hasar${p.delta != null ? ` ${p.delta >= 0 ? "+" : ""}${p.delta}` : ""}${p.left ? " terk" : ""}`).join(" — ")}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
