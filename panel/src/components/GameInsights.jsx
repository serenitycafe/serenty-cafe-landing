import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

// =============================================================================
// Oyun detayı — Analiz → Oyunlar bölümünün alt kısmı (Koordinat GameInsights)
// =============================================================================
// Veri: analytics_games_detail RPC (serentycafe-app/supabase/migrations/
// 20261212100700_content_analytics_parity_2.sql). Seçili oyun için dört soru:
//   1. Kim en yüksek skoru yaptı?        → sunucunun aylık en iyi skoru (game_bests), ilk 3
//   2. Oyunda ne kadar kalıyorlar?        → ortalama / medyan oturum, tur sayısı
//   3. Ne kadar süre sonra çıkıyorlar?    → oturum uzunluğu dağılımı
//   4. Günün hangi saatlerinde oynanıyor? → TR saatine göre tur sayısı
// Tur ve oturum kaynağı: uygulamanın app_events'e yazdığı game_round /
// game_session_ended olayları (src/lib/gameSession.js); ekran oturumu yoksa art
// arda turlardan türetilen oturum.
//
// Serenity'de oyun listesi sunucudan (games tablosu) gelir; bileşen veriyi
// seçili dönem için kendisi yükler (range = Analiz sayfasının dönemi).

// Oyun kimliği → emoji (uygulamadaki ikonların karşılığı; AnalyticsPanel ile aynı).
const GAME_EMOJI = { "spoon-hit": "🥄", parrot: "🦜", stack: "☕", "jet-barista": "🚀" };

const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

function fmtDur(s) {
  const v = Math.round(Number(s) || 0);
  if (v < 60) return `${v} sn`;
  if (v < 600) return `${Math.floor(v / 60)} dk ${v % 60} sn`;
  if (v < 3600) return `${Math.round(v / 60)} dk`;
  return `${Math.floor(v / 3600)} sa ${Math.round((v % 3600) / 60)} dk`;
}

const hh = (h) => `${String(h).padStart(2, "0")}:00`;

function fullName(u) {
  const n = `${u.first_name || ""} ${u.last_name ? u.last_name[0] + "." : ""}`.trim();
  return n || (u.member_code ? `Üye ${u.member_code}` : "İsimsiz");
}

const BUCKETS = [
  { key: "lt1", label: "1 dk'dan kısa" },
  { key: "m1_3", label: "1–3 dk" },
  { key: "m3_10", label: "3–10 dk" },
  { key: "gt10", label: "10 dk'dan uzun" },
];

// range: { from, to } (ms) — Analiz sayfasının yüklü dönemi. Kendi verisini yükler.
export default function GameInsights({ range, loading: parentLoading }) {
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(true);
  const req = useRef(0);
  const from = range?.from;
  const to = range?.to;
  useEffect(() => {
    if (from == null || to == null) return;
    const id = ++req.current;
    setBusy(true);
    supabase
      .rpc("analytics_games_detail", { p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() })
      .then(({ data, error }) => {
        if (id !== req.current) return;
        setDetail(error ? null : data);
        setBusy(false);
      });
  }, [from, to]);
  const loading = parentLoading || busy;

  const GAMES = useMemo(() => {
    const out = {};
    for (const g of detail?.catalog || []) out[g.game] = { name: g.name, emoji: GAME_EMOJI[g.game] || "🎮" };
    for (const g of detail?.games || []) out[g.game] ||= { name: g.name, emoji: GAME_EMOJI[g.game] || "🎮" };
    return out;
  }, [detail]);

  const byGame = useMemo(() => {
    const m = (list) => new Map((list || []).map((r) => [r.game, r]));
    return {
      games: m(detail?.games),
      sessions: m(detail?.sessions),
      rounds: m(detail?.round_sessions),
    };
  }, [detail]);

  // Varsayılan: dönemin en çok oynanan oyunu.
  const defaultKey = useMemo(() => {
    const keys = Object.keys(GAMES);
    return keys.reduce(
      (best, k) =>
        (Number(byGame.games.get(k)?.plays) || 0) > (Number(byGame.games.get(best)?.plays) || 0)
          ? k
          : best,
      keys[0],
    );
  }, [byGame, GAMES]);
  // null = kullanıcı seçmedi → en çok oynanan; seçim dönem değişiminde korunur.
  const [picked, setPicked] = useState(null);
  const key = picked && GAMES[picked] ? picked : defaultKey;

  const g = byGame.games.get(key);
  const screen = byGame.sessions.get(key);
  const sess = Number(screen?.sessions) ? screen : byGame.rounds.get(key);
  const fromScreen = sess === screen && !!screen;

  const hours = useMemo(
    () => Array.from({ length: 24 }, (_, h) => Number(g?.hours?.[h]) || 0),
    [g],
  );
  const maxHour = Math.max(0, ...hours);
  const peak = maxHour ? hours.indexOf(maxHour) : null;

  const totalSess = Number(sess?.sessions) || 0;
  const pct = (n) => (totalSess ? Math.round(((Number(n) || 0) / totalSess) * 100) : 0);

  return (
    <div className="gi">
      <div className="filter-bar gi-tabs">
        {Object.entries(GAMES).map(([k, m]) => (
          <button
            key={k}
            className={"chip" + (k === key ? " on" : "")}
            onClick={() => setPicked(k)}
          >
            {m.emoji} {m.name}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="chart-empty">Yükleniyor…</div>
      ) : !key ? (
        <div className="chart-empty">Oyun verisi yok.</div>
      ) : !g ? (
        <div className="chart-empty">Bu dönemde {GAMES[key].name} oynanmadı.</div>
      ) : (
        <>
          <div className="an-two">
            {/* 1) En yüksek skorlar */}
            <div className="analytics-block">
              <div className="block-title">En yüksek skorlar</div>
              <div className="an-list">
                {!g.top.length && <div className="chart-empty">Bu dönemde skor rekoru yok.</div>}
                {g.top.map((u, i) => (
                  <div className="an-li" key={u.user_id}>
                    <span className="an-li-rank">{["🥇", "🥈", "🥉"][i]}</span>
                    <span className="an-li-name">
                      {fullName(u)}
                      <span className="gi-sub">
                        {new Date(u.at).toLocaleDateString("tr-TR", {
                          day: "numeric",
                          month: "short",
                          timeZone: "Europe/Istanbul",
                        })}
                      </span>
                    </span>
                    <b className="an-li-val">{fmt(u.score)} puan</b>
                  </div>
                ))}
              </div>
            </div>

            {/* 2) Oyunda kalma */}
            <div className="analytics-block">
              <div className="block-title">Oyunda kalma</div>
              <div className="gi-stats">
                <div className="gi-stat">
                  <b>{sess ? fmtDur(sess.median_s) : "—"}</b>
                  <span>tipik oturum (medyan)</span>
                </div>
                <div className="gi-stat">
                  <b>{sess ? fmtDur(sess.avg_s) : "—"}</b>
                  <span>ortalama oturum</span>
                </div>
                <div className="gi-stat">
                  <b>{sess?.avg_rounds != null ? fmt(sess.avg_rounds) : "—"}</b>
                  <span>oturum başına tur</span>
                </div>
                <div className="gi-stat">
                  <b>{g.median_round_s != null ? fmtDur(g.median_round_s) : "—"}</b>
                  <span>bir tur (medyan)</span>
                </div>
              </div>
              <div className="gi-src">
                {fromScreen
                  ? `${fmt(totalSess)} ekran oturumu · ${fmt(screen.no_play)} kişi oynamadan çıktı · ${fmt(
                      screen.exit_background,
                    )} uygulamayı arka plana attı`
                  : sess
                    ? `${fmt(totalSess)} oturum, art arda turlardan hesaplandı (aradaki boşluk 3 dk'dan az)`
                    : "Oturum verisi yok."}
              </div>
            </div>
          </div>

          <div className="an-two gi-row">
            {/* 3) Ne kadar sonra çıkıyorlar */}
            <div className="analytics-block">
              <div className="block-title">Ne kadar sonra çıkıyorlar</div>
              <div className="an-list gi-buckets">
                {BUCKETS.map((b) => (
                  <div className="gi-bucket" key={b.key}>
                    <span>{b.label}</span>
                    <div className="an-game-bar">
                      <div className="an-game-fill" style={{ width: `${pct(sess?.[b.key])}%` }} />
                    </div>
                    <b>%{pct(sess?.[b.key])}</b>
                  </div>
                ))}
              </div>
            </div>

            {/* 4) Günün saatleri */}
            <div className="analytics-block">
              <div className="an-block-head">
                <div className="block-title" style={{ margin: 0 }}>Günün saatleri</div>
                {peak != null && (
                  <span className="an-pill">
                    En yoğun: {hh(peak)}–{hh((peak + 1) % 24)}
                  </span>
                )}
              </div>
              <div className="chart gi-hours">
                <div className="chart-bars">
                  {hours.map((v, h) => (
                    <div className="chart-col" key={h}>
                      <div className="chart-stack" title={`${hh(h)}: ${fmt(v)} tur`}>
                        <div
                          className="chart-bar scans an-bar"
                          style={{ height: `${maxHour ? (v / maxHour) * 100 : 0}%` }}
                        />
                      </div>
                      <div className="chart-xlabel">{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
