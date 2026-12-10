import { useCallback, useEffect, useState } from "react";
import { errText, rpc } from "../lib/api";
import { useToast } from "./Toast.jsx";
import { itemText } from "../lib/loyaltyItem";

// =============================================================================
// GameAwardsSerenity — Koordinat GameAwards'ın Serenity uyarlaması (Ayarlar → Oyun & Fal → Oyunlar)
// =============================================================================
// Sunucu: serentycafe-app/supabase/migrations/20261212100100_fal_quests.sql
//
// DÖNEM: son dağıtımdan şu ana kadar. Uygulamadaki sıralama da aynı dönemi gösteriyor
// (game_leaderboard p_month = null), yani burada "şu anki kazanan" olarak görünen kişi
// uygulamada da 1. sırada.
//   • Otomatik: her ayın seçilen günü + saatinde (TSİ) pg_cron dağıtır (game_award_tick).
//   • Şimdi dağıt: o anki birincilere kahve + bildirim, yeni dönem başlar.
//     Planlı dağıtım yine kendi gününde yapılır.
// Oyun listesi sunucudan gelir (games.prize = true) — burada tekrar yazılmaz.

const GAME_EMOJI = {
  "spoon-hit": "🥄",
  parrot: "🦜",
  stack: "🥛",
  "jet-barista": "🚀",
  blocks: "🧱",
  "bean-chase": "🫘",
};

const CODES = {
  invalid_day: "Gün 1–31 arasında olmalı.",
  invalid_time: "Saat SS:DD biçiminde olmalı.",
  get invalid_coffees() { return itemText("{Urun} adedi 1–10 arasında olmalı."); },
  period_empty: "Dönem henüz başladı.",
  not_found: "Skor bulunamadı (zaten silinmiş olabilir).",
};

const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1);

function fmtWhen(iso, withWeekday = false) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    ...(withWeekday ? { weekday: "long" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtScore(n) {
  return (Number(n) || 0).toLocaleString("tr-TR");
}

export default function GameAwardsSerenity({ canAward = true }) {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [plan, setPlan] = useState(null); // düzenlenen form
  const [savingPlan, setSavingPlan] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const [deleting, setDeleting] = useState(null); // score_id

  const load = useCallback(async ({ resetPlan = false } = {}) => {
    setLoading(true);
    try {
      const data = (await rpc("game_award_status")) || {};
      setStatus(data);
      if (resetPlan) setPlan(data.schedule || { enabled: true, day: 1, time: "14:00", coffees: 1 });
    } catch (e) {
      toast.error("Ödül durumu alınamadı: " + errText(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load({ resetPlan: true });
  }, [load]);

  const games = status?.games || [];
  const winners = games.filter((g) => g.enabled && g.top?.length > 0);
  const coffees = status?.schedule?.coffees || 1;

  async function savePlan() {
    setSavingPlan(true);
    try {
      const data = await rpc(
        "game_award_set_schedule",
        {
          p_enabled: plan.enabled !== false,
          p_day: Number(plan.day),
          p_time: plan.time,
          p_coffees: Number(plan.coffees),
        },
        CODES,
      );
      toast.success(
        data.next_run_at ? `Kaydedildi — sonraki dağıtım ${fmtWhen(data.next_run_at)}` : "Kaydedildi — otomatik dağıtım kapalı",
      );
      load({ resetPlan: true });
    } catch (e) {
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSavingPlan(false);
    }
  }

  async function distributeNow() {
    const list = winners.map((g) => `• ${g.name}: ${g.top[0].name} (${fmtScore(g.top[0].score)} puan)`).join("\n");
    const ok = window.confirm(
      `Şu anki birincilere ${coffees}'er ${itemText("ücretsiz {urun}")} tanımlanacak ve bildirim gidecek:\n\n` +
        `${list}\n\n` +
        `Sıralama sıfırlanır, yeni dönem başlar. Bu işlem geri alınamaz.`,
    );
    if (!ok) return;

    setDistributing(true);
    try {
      const data = await rpc("game_award_distribute_now", { p_coffees: coffees }, CODES);
      toast.success(
        data.winners ? `${data.winners} kazanana ${data.coffees} ${itemText("{urun}")} tanımlandı` : "Dönem kapatıldı — hiçbir oyunda skor yoktu",
      );
      load();
    } catch (e) {
      toast.error("Dağıtılamadı: " + errText(e));
    } finally {
      setDistributing(false);
    }
  }

  async function deleteScore(game, row) {
    const ok = window.confirm(
      `${row.name} kullanıcısının ${game.name} skoru (${fmtScore(row.score)} puan) silinsin mi?\n\n` +
        `Hileli/şüpheli skorlar için. Kişinin bu dönemdeki bir sonraki en iyi skoru sayılır.`,
    );
    if (!ok) return;
    setDeleting(row.score_id);
    try {
      await rpc("admin_delete_game_score", { p_id: row.score_id }, CODES);
      toast.success("Skor silindi");
      load();
    } catch (e) {
      toast.error("Skor silinemedi: " + errText(e));
    } finally {
      setDeleting(null);
    }
  }

  if (loading && !status) {
    return (
      <div className="settings-card" style={{ marginTop: 20 }}>
        <p className="hint">Ödül bilgisi yükleniyor…</p>
      </div>
    );
  }
  if (!status) {
    return (
      <div className="settings-card" style={{ marginTop: 20 }}>
        <p className="hint">Ödül bilgisi alınamadı.</p>
        <button className="btn-secondary" onClick={() => load({ resetPlan: true })}>
          Tekrar dene
        </button>
      </div>
    );
  }

  const history = (status.history || []).slice(0, 10);

  return (
    <>
      {/* ---- 1) ŞU ANKİ KAZANANLAR + ŞİMDİ DAĞIT ---- */}
      <div className="settings-card" style={{ marginTop: 20 }}>
        <div className="settings-card-head">
          <div>
            <h3>🏆 Şu Anki Kazananlar</h3>
            <p className="settings-card-sub">
              {fmtWhen(status.period_start)} tarihinden beri
              {status.next_run_at ? ` · otomatik dağıtım ${fmtWhen(status.next_run_at, true)}` : " · otomatik dağıtım kapalı"}
            </p>
          </div>
          {canAward && (
            <button
              className="btn-primary"
              disabled={distributing || winners.length === 0}
              onClick={distributeNow}
              title={winners.length === 0 ? "Bu dönemde hiçbir oyunda skor yok" : ""}
            >
              {distributing ? "Dağıtılıyor…" : "Şimdi dağıt"}
            </button>
          )}
        </div>

        <div className="ga-games">
          {games.map((g) => (
            <div className={"ga-game" + (g.enabled ? "" : " off")} key={g.game}>
              <div className="ga-game-head">
                <span className="ga-emoji">{GAME_EMOJI[g.game] || "🎲"}</span>
                <b>{g.name}</b>
                <span className="ga-players">{g.enabled ? `${fmtScore(g.players)} oyuncu` : "Kapalı — ödül verilmez"}</span>
              </div>
              {g.top.length === 0 ? (
                <div className="ga-empty">Bu dönemde skor yok</div>
              ) : (
                g.top.map((r) => (
                  <div className={"ga-row" + (r.rank === 1 ? " first" : "")} key={r.score_id}>
                    <span className="ga-rank">{["🥇", "🥈", "🥉"][r.rank - 1] || r.rank}</span>
                    <span className="ga-name">{r.name}</span>
                    <b className="ga-score">{fmtScore(r.score)}</b>
                    {canAward && (
                      <button
                        className="ga-del"
                        title="Skoru sil (hileli/şüpheli)"
                        aria-label={`${r.name} skorunu sil`}
                        disabled={deleting === r.score_id}
                        onClick={() => deleteScore(g, r)}
                      >
                        {deleting === r.score_id ? "…" : "✕"}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          ))}
        </div>

        <p className="hint" style={{ margin: "14px 0 0" }}>
          Her oyunun 1.&apos;sine {coffees} {itemText("ücretsiz {urun}")} tanımlanır, push ve uygulama içi bildirim gider.{" "}
          <b>Şimdi dağıt</b> sıralamayı sıfırlayıp yeni dönemi başlatır; planlı dağıtım yine kendi gününde yapılır.
        </p>
      </div>

      {/* ---- 2) OTOMATİK DAĞITIM PLANI ---- */}
      {plan && (
        <div className="settings-card">
          <div className="settings-card-head">
            <div>
              <h3>⏰ Otomatik Dağıtım</h3>
              <p className="settings-card-sub">
                {plan.enabled !== false
                  ? `Her ayın ${plan.day}. günü, saat ${plan.time} (Türkiye saati)`
                  : "Kapalı — ödüller yalnızca “Şimdi dağıt” ile verilir"}
              </p>
            </div>
            {canAward && (
              <button className="btn-primary" disabled={savingPlan} onClick={savePlan}>
                {savingPlan ? "Kaydediliyor…" : "Kaydet"}
              </button>
            )}
          </div>

          <label className="toggle-row">
            <div className="toggle-info">
              <span className="toggle-label">Otomatik dağıt</span>
              <span className="toggle-desc">Kapalıyken yalnızca elle dağıtılır</span>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={plan.enabled !== false}
                disabled={!canAward}
                onChange={(e) => setPlan((p) => ({ ...p, enabled: e.target.checked }))}
              />
              <span className="slider" />
            </span>
          </label>

          <div className="ga-plan-grid">
            <div className="field">
              <label htmlFor="ga-day">Ayın günü</label>
              <select
                id="ga-day"
                className="ga-select"
                value={plan.day}
                disabled={!canAward || plan.enabled === false}
                onChange={(e) => setPlan((p) => ({ ...p, day: Number(e.target.value) }))}
              >
                {DAY_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                    {d > 28 ? " (kısa ayda son gün)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ga-time">Saat</label>
              <input
                id="ga-time"
                type="time"
                value={plan.time}
                disabled={!canAward || plan.enabled === false}
                onChange={(e) => setPlan((p) => ({ ...p, time: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="ga-coffees">{itemText("{Urun} / kazanan")}</label>
              <input
                id="ga-coffees"
                type="number"
                min={1}
                max={10}
                value={plan.coffees}
                disabled={!canAward}
                onChange={(e) => setPlan((p) => ({ ...p, coffees: e.target.value }))}
              />
            </div>
          </div>
          <p className="field-hint" style={{ marginTop: 10 }}>
            Dağıtım seçilen saatten sonraki 5 dakika içinde yapılır. Bu ayın günü geçmişse plan gelecek aydan başlar.{" "}
            {itemText("{Urun} adedi elle dağıtımda da kullanılır.")}
          </p>
        </div>
      )}

      {/* ---- 3) SON ÖDÜLLER ---- */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Son Ödüller</h3>
            <p className="settings-card-sub">{itemText("Kime, ne zaman {urun} tanımlandı")}</p>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>
            Henüz ödül verilmedi.
          </p>
        ) : (
          <div className="ga-history">
            {history.map((h, i) => (
              <div className="ga-hrow" key={`${h.game}-${h.awarded_at}-${i}`}>
                <span className="ga-emoji">{GAME_EMOJI[h.game] || "🎲"}</span>
                <div className="ga-hmain">
                  <b>{h.name || "Silinmiş kullanıcı"}</b>
                  <span>
                    {h.game_name || h.game} · {fmtScore(h.score)} puan · {h.coffees} {itemText("{urun}")}
                  </span>
                </div>
                <div className="ga-hwhen">
                  <span>{fmtWhen(h.awarded_at)}</span>
                  <span className="ga-tag">{h.trigger === "manual" ? "elle" : "otomatik"}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
