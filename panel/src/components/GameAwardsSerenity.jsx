import { useCallback, useEffect, useState } from "react";
import { errText, rpc } from "../lib/api";
import { todayYmd } from "../lib/format";
import { useToast } from "./Toast.jsx";

// =============================================================================
// GameAwardsSerenity — Koordinat GameAwards'ın Serenity uyarlaması
// (Ayarlar → Oyun & Çark → Oyunlar)
// =============================================================================
// Sunucu (serentycafe-app/supabase):
//   admin_game_overview(p_month)  → ayın liderleri + ödül geçmişi
//   award_game_winners(p_month)   → geçmiş bir ayın birincilerine ücretsiz kahve
// DÖNEM: takvim ayı. Zamanlayıcı her gün geçen ayı ödüllendirir (idempotent);
// panelden elle de tetiklenebilir. Koordinat'taki skor silme ve dağıtım planı
// (gün/saat) Serenity'de olmadığı için yok.

const GAME_EMOJI = {
  "spoon-hit": "🥄",
  parrot: "🦜",
  stack: "🥛",
  "jet-barista": "🚀",
  blocks: "🧱",
  "bean-chase": "🫘",
};

const thisMonth = () => todayYmd().slice(0, 7);
const prevMonth = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};
const monthLabel = (v) => {
  const ym = String(v || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return "—";
  return new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
};

function fmtWhen(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const fmtScore = (n) => (Number(n) || 0).toLocaleString("tr-TR");

export default function GameAwardsSerenity({ canAward, prizeRewards = 1, onAwarded }) {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [distributing, setDistributing] = useState(false);
  const last = prevMonth(thisMonth());

  const load = useCallback(async (m) => {
    setLoading(true);
    try {
      const data = await rpc("admin_game_overview", { p_month: `${m}-01` });
      setStatus(data);
      setFailed(false);
    } catch (e) {
      setFailed(true);
      toast.error("Ödül durumu alınamadı: " + errText(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load(month);
  }, [load, month]);

  async function distribute() {
    if (
      !window.confirm(
        `${monthLabel(last)} birincileri ödüllendirilsin mi?\n\nÖdüllü ve aktif her oyunun ay birincisine ${prizeRewards} ücretsiz kahve tanımlanır ve bildirim gider. Daha önce ödüllendirilmiş oyunlar atlanır.`,
      )
    )
      return;
    setDistributing(true);
    try {
      const r = await rpc("award_game_winners", { p_month: `${last}-01` });
      const n = (r?.winners || []).length;
      toast.success(n ? `${n} oyuncu ödüllendirildi` : "Ödüllendirilecek yeni birinci yok (zaten verilmiş ya da oyuncu yok)");
      load(month);
      onAwarded?.();
    } catch (e) {
      toast.error("Dağıtılamadı: " + errText(e));
    } finally {
      setDistributing(false);
    }
  }

  if (loading && !status) {
    return (
      <div className="settings-card" style={{ marginTop: 20 }}>
        <p className="hint">Ödül bilgisi yükleniyor…</p>
      </div>
    );
  }
  if (!status || failed) {
    return (
      <div className="settings-card" style={{ marginTop: 20 }}>
        <p className="hint">Ödül bilgisi alınamadı.</p>
        <button className="btn-secondary" onClick={() => load(month)}>
          Tekrar dene
        </button>
      </div>
    );
  }

  const games = status.games || [];
  const names = Object.fromEntries(games.map((g) => [g.id, g.name]));
  const history = (status.awards || []).slice(0, 10);

  return (
    <>
      {/* ---- 1) AYIN LİDERLERİ + GEÇEN AYI ÖDÜLLENDİR ---- */}
      <div className="settings-card" style={{ marginTop: 20 }}>
        <div className="settings-card-head">
          <div>
            <h3>🏆 Ayın Liderleri</h3>
            <p className="settings-card-sub">
              {monthLabel(status.month || month)} · her oyunun ilk 10&apos;u · ödüller ay bitince otomatik dağıtılır
            </p>
          </div>
          <div className="st-head-actions">
            <input
              type="month"
              className="filter-select st-month"
              aria-label="Ay"
              value={month}
              max={thisMonth()}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
            {canAward && (
              <button className="btn-primary" disabled={distributing} onClick={distribute}>
                {distributing ? "Dağıtılıyor…" : "Geçen ayı ödüllendir"}
              </button>
            )}
          </div>
        </div>

        <div className="ga-games">
          {games.map((g) => {
            const on = g.is_active && g.prize;
            return (
              <div className={"ga-game" + (on ? "" : " off")} key={g.id}>
                <div className="ga-game-head">
                  <span className="ga-emoji">{GAME_EMOJI[g.id] || "🎲"}</span>
                  <b>{g.name}</b>
                  <span className="ga-players">
                    {!g.is_active
                      ? "Pasif — ödül verilmez"
                      : !g.prize
                        ? "Ödülsüz"
                        : `${fmtScore(g.players)} oyuncu · ${fmtScore(g.plays)} oyun`}
                  </span>
                </div>
                {g.award && (
                  <div className="ga-empty">
                    🏅 {g.award.user ? `${g.award.user} · ${fmtScore(g.award.score)} puan · ${g.award.rewards} kahve` : "Bu ay için oyuncu yoktu"}
                  </div>
                )}
                {(g.top || []).length === 0 ? (
                  <div className="ga-empty">Bu dönemde skor yok</div>
                ) : (
                  g.top.map((r, i) => (
                    <div className={"ga-row" + (i === 0 ? " first" : "")} key={`${r.member_code}-${i}`}>
                      <span className="ga-rank">{["🥇", "🥈", "🥉"][i] || i + 1}</span>
                      <span className="ga-name">
                        {r.name} <span className="dt-sub">#{r.member_code}</span>
                      </span>
                      <b className="ga-score">{fmtScore(r.score)}</b>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>

        <p className="hint" style={{ margin: "14px 0 0" }}>
          Ödüllü ve aktif her oyunun ay 1.&apos;sine {prizeRewards} ücretsiz kahve tanımlanır, push ve uygulama içi
          bildirim gider. Sunucu her gün geçen ayı kontrol eder; <b>Geçen ayı ödüllendir</b> bunu hemen yapar. Aynı ay
          ikinci kez ödüllendirilmez.
        </p>
      </div>

      {/* ---- 2) SON ÖDÜLLER ---- */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Son Ödüller</h3>
            <p className="settings-card-sub">Kime, ne zaman kahve tanımlandı</p>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>Henüz ödül verilmedi.</p>
        ) : (
          <div className="ga-history">
            {history.map((h, i) => (
              <div className="ga-hrow" key={`${h.game_id}-${h.month}-${i}`}>
                <span className="ga-emoji">{GAME_EMOJI[h.game_id] || "🎲"}</span>
                <div className="ga-hmain">
                  <b>{h.user ? `${h.user}${h.member_code ? ` #${h.member_code}` : ""}` : "Oyuncu yok"}</b>
                  <span>
                    {names[h.game_id] || h.game_id} · {h.score != null ? `${fmtScore(h.score)} puan · ` : ""}
                    {h.rewards} kahve
                  </span>
                </div>
                <div className="ga-hwhen">
                  <span>{fmtWhen(h.awarded_at)}</span>
                  <span className="ga-tag">{monthLabel(h.month)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
