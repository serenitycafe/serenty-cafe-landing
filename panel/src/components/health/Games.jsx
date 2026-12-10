import { Link } from "react-router-dom";
import { Note, RpcState } from "./ui.jsx";
import { issuePath } from "./Overview.jsx";
import { arr, fmt, fmtMs, fmtPct, isNum, kindLabel, useRpc } from "./util";

// Oyunlar — app_health_games(p): oyun başına bir kart. null → "— ölçüm yok".

function Metric({ label, value, sub }) {
  const none = value == null;
  return (
    <div className="ah-gm">
      <small>{label}</small>
      <b className={none ? "ah-muted" : ""}>{none ? "—" : value}</b>
      {none ? <span>ölçüm yok</span> : sub ? <span>{sub}</span> : null}
    </div>
  );
}

function GameCard({ g }) {
  const sessions = Number(g.sessions) || 0;
  const loadTotal = (Number(g.load_ok) || 0) + (Number(g.load_failed) || 0);
  const loadRate = loadTotal ? (100 * (Number(g.load_ok) || 0)) / loadTotal : null;
  const scoreTotal = ["score_ok", "score_queued", "score_rejected", "score_error"].reduce((t, k) => t + (Number(g[k]) || 0), 0);
  const problem = Number(g.crashes) > 0 ? { cls: "ah-crit", label: "Çökme var" }
    : Number(g.freeze_events) > 0 ? { cls: "ah-warn", label: "Donma var" }
    : Number(g.load_failed) > 0 || Number(g.errors) > 0 ? { cls: "ah-warn", label: "Hata var" }
    : sessions ? { cls: "ah-ok", label: "Sağlıklı" } : { cls: "ah-neutral", label: "Oturum yok" };
  return (
    <div className="ah-card ah-game">
      <div className="ah-game-head">
        <b>{g.label || g.key}</b>
        <span className={"pill " + problem.cls}>{problem.label}</span>
      </div>
      <div className="ah-sub">{fmt(sessions)} oturum ölçüldü</div>
      <div className="ah-gm-grid">
        <Metric
          label="Yükleme başarısı"
          value={loadRate == null ? null : fmtPct(loadRate, 1)}
          sub={`${fmt(g.load_failed)} başarısız`}
        />
        <Metric
          label="Yükleme süresi p50 / p95"
          value={isNum(g.load_p50) ? `${fmt(g.load_p50)} / ${fmtMs(g.load_p95)}` : null}
        />
        <Metric
          label="Kare süresi p50 / p95"
          value={isNum(g.ft_p50) || isNum(g.ft_p95) ? `${isNum(g.ft_p50) ? fmt(g.ft_p50) : "—"} / ${fmtMs(g.ft_p95)}` : null}
          sub={`${fmt(g.frame_sessions)} oturum`}
        />
        <Metric label="Ortalama FPS" value={isNum(g.fps_avg) ? fmt(g.fps_avg) : null} />
        <Metric label="Takılan kare (jank)" value={isNum(g.jank_pct) ? fmtPct(g.jank_pct) : null} />
        <Metric label="Donan kare (> 0,7 sn)" value={Number(g.frame_sessions) ? fmt(g.freezes) : null} />
      </div>

      <div className="ah-game-sec">
        <small>Skor gönderimi</small>
        {scoreTotal ? (
          <div className="ah-score-row">
            <span><b>{fmt(g.score_ok)}</b> kaydedildi</span>
            <span><b>{fmt(g.score_queued)}</b> kuyrukta / yeniden denendi</span>
            <span><b>{fmt(g.score_rejected)}</b> sunucu reddetti</span>
            <span><b>{fmt(g.score_error)}</b> hata</span>
          </div>
        ) : (
          <span className="ah-muted"> — ölçüm yok</span>
        )}
      </div>

      <div className="ah-game-sec">
        <small>Hatalar</small>
        <div className="ah-score-row">
          <span><b>{fmt(g.errors)}</b> sorun</span>
          <span><b>{fmt(g.crashes)}</b> çökme</span>
          <span><b>{fmt(g.freeze_events)}</b> donma olayı</span>
          <span><b>{fmt(g.asset_errors)}</b> varlık / ses hatası</span>
        </div>
      </div>

      {arr(g.top_issues).length > 0 && (
        <div className="ah-game-sec">
          <small>Sorunlar</small>
          <div className="ah-mini-list">
            {arr(g.top_issues).map((t) => (
              <Link key={t.group_id} to={issuePath(t.group_id)} className="ah-link">
                {kindLabel(t.kind)}: {t.title} <b>({fmt(t.n)})</b>
              </Link>
            ))}
          </div>
        </div>
      )}

      {arr(g.devices).length > 0 && (
        <div className="ah-game-sec">
          <small>En çok sorun yaşayan cihazlar</small>
          <div className="ah-tags">
            {arr(g.devices).map((d) => (
              <span key={d.model} className="ah-tag">
                {d.model} <b>{fmt(d.n)}</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Games({ p }) {
  const q = useRpc("app_health_games", { p }, "Oyun sağlığı");
  return (
    <RpcState q={q}>
      {(d) => (
        <>
          {d.note && <Note>{d.note}</Note>}
          <div className="ah-games">
            {arr(d.games).map((g) => (
              <GameCard key={g.key} g={g} />
            ))}
          </div>
        </>
      )}
    </RpcState>
  );
}
