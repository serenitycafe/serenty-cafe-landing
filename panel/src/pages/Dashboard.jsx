import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { rpc } from "../lib/api";
import { useAsync, useInterval } from "../lib/hooks";
import { can, usePanelAccess } from "../lib/panelAccess";
import { fmt, fmtRel } from "../lib/format";
import { eventKind } from "../lib/constants";
import { Empty, ErrorBox, Loading, PageHead, Section, StatCard } from "../components/ui.jsx";

export default function Dashboard() {
  const access = usePanelAccess();
  const navigate = useNavigate();
  const q = useAsync(() => rpc("dashboard_overview"), []);
  useInterval(() => q.reload({ silent: true }), 60_000);

  const d = q.data;
  const go = (path, module) => (can(access, module) ? () => navigate(path) : undefined);
  const hello = access?.name ? `Merhaba ${access.name.split(" ")[0]}` : "Merhaba";

  return (
    <div className="wrap">
      <PageHead
        title={hello}
        sub={`${new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} · bugünün özeti ve bekleyen işler. Veriler dakikada bir yenilenir.`}
        actions={
          <button type="button" className="btn-secondary" onClick={() => q.reload()} disabled={q.loading}>
            <RefreshCw size={15} className={q.loading ? "spin" : ""} aria-hidden="true" /> Yenile
          </button>
        }
      />
      <ErrorBox error={q.error} onRetry={q.reload} />
      {!d && q.loading ? (
        <Loading />
      ) : d ? (
        <>
          <h2 className="block-title">Bugün</h2>
          <div className="stat-cards">
            <StatCard icon="🍃" label="Verilen yaprak" value={fmt(d.today?.stamps)} tone="accent" />
            <StatCard icon="🧍" label="Yaprak alan müşteri" value={fmt(d.today?.customers)} />
            <StatCard icon="☕" label="Kullanılan ücretsiz kahve" value={fmt(d.today?.redemptions)} />
            <StatCard icon="🏷️" label="Kullanılan kupon" value={fmt(d.today?.coupons_used)} />
            <StatCard icon="✨" label="Yeni üye" value={fmt(d.today?.new_users)} />
            <StatCard icon="🎡" label="Çark çevirme" value={fmt(d.today?.spins)} />
            <StatCard icon="🎮" label="Oyun oynayan" value={fmt(d.today?.game_players)} />
          </div>

          <h2 className="block-title">Bekleyen işler</h2>
          <div className="stat-cards">
            <StatCard
              icon="💬"
              label="Açık görüş & öneri"
              value={fmt(d.totals?.open_feedback)}
              tone={d.totals?.open_feedback > 0 ? "warn" : undefined}
              onClick={go("/gorus", "feedback")}
            />
            <StatCard icon="☕" label="Kullanılmamış ücretsiz kahve" value={fmt(d.totals?.open_rewards)} />
            <StatCard icon="🎟️" label="Geçerli çark kuponu" value={fmt(d.totals?.active_coupons)} onClick={go("/cark", "wheel")} />
          </div>

          <h2 className="block-title">Genel</h2>
          <div className="stat-cards">
            <StatCard icon="👥" label="Aktif üye" value={fmt(d.totals?.customers)} onClick={go("/kahve-dostlari", "customers")} />
            <StatCard icon="📣" label="Pazarlama izni veren" value={fmt(d.totals?.marketing_consents)} />
            <StatCard icon="📱" label="Push alabilen cihaz" value={fmt(d.totals?.push_devices)} onClick={go("/bildirimler", "notifications")} />
          </div>

          <Section
            title="Son hareketler"
            sub="Müşteri hesaplarındaki son 25 hareket."
            actions={
              can(access, "activity") && (
                <button type="button" className="btn-secondary btn-sm" onClick={() => navigate("/kasa/hareketler")}>
                  Tümünü gör
                </button>
              )
            }
          >
            {d.recent?.length ? (
              <ul className="activity">
                {d.recent.map((e) => {
                  const k = eventKind(e.kind);
                  return (
                    <li key={e.id} className={"activity-row kind-" + e.kind}>
                      <span className="activity-ic" aria-hidden="true">
                        {k.icon}
                      </span>
                      <span className="activity-main">
                        <b>{e.customer || "Müşteri"}</b> · {e.title}
                        {e.description && <small>{e.description}</small>}
                      </span>
                      <span className="activity-meta">
                        {e.stamps_delta ? (
                          <span className="delta">
                            {e.stamps_delta > 0 ? "+" : ""}
                            {e.stamps_delta} yaprak
                          </span>
                        ) : null}
                        {e.rewards_delta ? (
                          <span className="delta">
                            {e.rewards_delta > 0 ? "+" : ""}
                            {e.rewards_delta} ücretsiz kahve
                          </span>
                        ) : null}
                        <small>{fmtRel(e.created_at)}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty icon="🍃">Henüz hareket yok.</Empty>
            )}
          </Section>
        </>
      ) : null}
    </div>
  );
}
