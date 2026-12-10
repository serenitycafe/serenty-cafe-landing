import { useMemo } from "react";
import { ChartColumn, Download, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import { rpc, unwrap } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { downloadCsv, fmt, fmtDayKey, fmtPct, fmtRel } from "../lib/format";
import RangeButton, { useDateRange } from "../components/RangeButton.jsx";
import Paged from "../components/Paged.jsx";
import { BarList, Heatmap, LineChart, MiniBars } from "../components/charts.jsx";
import { Empty, ErrorBox, Loading, PageHead, Section, StatCard } from "../components/ui.jsx";

const SERIES = [
  { key: "stamps", label: "Yaprak", color: "var(--c1)" },
  { key: "buyers", label: "Yaprak alan müşteri", color: "var(--c2)", dash: "5 3" },
  { key: "new_users", label: "Yeni üye", color: "var(--c3)", dash: "2 3" },
];
const SERIES_2 = [
  { key: "redemptions", label: "Ücretsiz kahve", color: "var(--c1)" },
  { key: "spins", label: "Çark", color: "var(--c2)", dash: "5 3" },
  { key: "coupons_used", label: "Kupon kullanımı", color: "var(--c3)", dash: "2 3" },
];

export default function AnalyticsPanel() {
  const dr = useDateRange(30);
  const p = { p_from: dr.fromIso, p_to: dr.toIso };

  const summary = useAsync(() => rpc("analytics_summary", p), [dr.fromIso, dr.toIso]);
  const series = useAsync(() => rpc("analytics_series", p), [dr.fromIso, dr.toIso]);
  const hourly = useAsync(() => rpc("analytics_hourly", p), [dr.fromIso, dr.toIso]);
  const top = useAsync(() => rpc("analytics_top_customers", { ...p, p_limit: 50 }), [dr.fromIso, dr.toIso]);
  const tiers = useAsync(() => rpc("analytics_tiers"), []);
  // Seviye adları (katalog; panel kullanıcısı okuyabilir).
  const tierNames = useAsync(async () => unwrap(await supabase.from("tiers").select("id, name, min_coffee").order("min_coffee")), []);

  const s = summary.data;
  const rows = useMemo(() => series.data || [], [series.data]);
  const labels = rows.map((r) => fmtDayKey(r.day));
  const tierLabel = (id) => (id === "none" ? "Seviyesiz" : tierNames.data?.find((t) => t.id === id)?.name || id);
  const tierOrder = (id) => tierNames.data?.findIndex((t) => t.id === id) ?? 99;

  const reloadAll = () => [summary, series, hourly, top, tiers].forEach((x) => x.reload());

  function exportSeries() {
    downloadCsv(`serenity-analiz-${dr.range.from}_${dr.range.to}.csv`, rows, [
      { label: "Gün", key: "day" },
      { label: "Yaprak", key: "stamps" },
      { label: "Yaprak alan müşteri", key: "buyers" },
      { label: "Yeni üye", key: "new_users" },
      { label: "Ücretsiz kahve", key: "redemptions" },
      { label: "Çark", key: "spins" },
      { label: "Kupon kullanımı", key: "coupons_used" },
    ]);
  }

  return (
    <div className="wrap wide">
      <PageHead
        icon={ChartColumn}
        title="Analiz"
        sub="Tarih aralığı seç. Günler Türkiye saatine göredir."
        actions={
          <>
            <RangeButton dr={dr} />
            <button type="button" className="btn-secondary" onClick={exportSeries} disabled={!rows.length}>
              <Download size={15} aria-hidden="true" /> CSV
            </button>
            <button type="button" className="btn-secondary icon-only" onClick={reloadAll} aria-label="Yenile" title="Yenile">
              <RefreshCw size={15} aria-hidden="true" />
            </button>
          </>
        }
      />

      <ErrorBox error={summary.error} onRetry={summary.reload} />
      {s ? (
        <div className="stat-cards">
          <StatCard icon="🍃" label="Verilen yaprak" value={fmt(s.stamps)} tone="accent" />
          <StatCard icon="🧍" label="Yaprak alan müşteri" value={fmt(s.buyers)} sub={`Tekrar gelme oranı ${fmtPct(s.repeat_rate)}`} />
          <StatCard icon="✨" label="Yeni üye" value={fmt(s.new_users)} />
          <StatCard icon="📱" label="Aktif kullanıcı" value={fmt(s.active_users)} sub="uygulamayı açan" />
          <StatCard icon="🎉" label="Dolan kart" value={fmt(s.rewards_earned)} />
          <StatCard icon="☕" label="Kullanılan ücretsiz kahve" value={fmt(s.rewards_redeemed)} />
          <StatCard icon="🎁" label="Kahve hediyesi" value={fmt(s.gifts)} />
          <StatCard icon="🎡" label="Çark çevirme" value={fmt(s.spins)} sub={`${fmt(s.coupons_used)} kupon kullanıldı`} />
          <StatCard icon="🎮" label="Oyun oynayan" value={fmt(s.game_players)} />
          <StatCard icon="🤝" label="Ödüllenen davet" value={fmt(s.referrals)} />
          <StatCard icon="💬" label="Görüş" value={fmt(s.feedback)} sub={s.avg_rating ? `Ortalama ${String(s.avg_rating).replace(".", ",")} / 5 yaprak` : null} />
        </div>
      ) : summary.loading ? (
        <Loading />
      ) : null}

      <div className="grid-2">
        <Section title="Günlük sadakat">
          <ErrorBox error={series.error} />
          {series.loading && !series.data ? (
            <Loading />
          ) : rows.length ? (
            <LineChart labels={labels} series={SERIES.map((x) => ({ ...x, values: rows.map((r) => r[x.key]) }))} ariaLabel="Günlük yaprak, müşteri ve yeni üye" />
          ) : (
            <Empty />
          )}
        </Section>
        <Section title="Ücretsiz kahve · Çark · Kupon">
          {series.loading && !series.data ? (
            <Loading />
          ) : rows.length ? (
            <LineChart labels={labels} series={SERIES_2.map((x) => ({ ...x, values: rows.map((r) => r[x.key]) }))} ariaLabel="Günlük ücretsiz kahve, çark ve kupon" />
          ) : (
            <Empty />
          )}
        </Section>
      </div>

      <div className="grid-2">
        <Section title="Yoğun saatler" sub="Gün × saat, verilen yaprak">
          <ErrorBox error={hourly.error} />
          {hourly.loading && !hourly.data ? <Loading /> : <Heatmap unit="yaprak" cells={(hourly.data || []).map((c) => ({ dow: c.dow, hour: c.hour, value: c.stamps }))} />}
        </Section>
        <Section title="Seviye dağılımı" sub="Aktif üyeler (bugün itibarıyla, toplam kahveye göre)">
          <ErrorBox error={tiers.error} />
          {tiers.loading && !tiers.data ? (
            <Loading />
          ) : (
            <BarList
              rows={[...(tiers.data || [])]
                .sort((a, b) => tierOrder(a.tier) - tierOrder(b.tier))
                .map((l) => ({ key: l.tier, label: tierLabel(l.tier), value: l.users }))}
            />
          )}
        </Section>
      </div>

      <Section title="En sadık müşteriler" sub="Seçili aralıkta en çok yaprak alanlar">
        <ErrorBox error={top.error} />
        {top.loading && !top.data ? (
          <Loading />
        ) : top.data?.length ? (
          <Paged items={top.data.map((c, i) => ({ ...c, rank: i + 1 }))} size={10}>
            {(slice) => (
              <div className="table-wrap">
                <div className="table-scroll">
                  <table className="dtable compact">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Müşteri</th>
                        <th className="num">Yaprak</th>
                        <th className="num">Ziyaret</th>
                        <th>Son</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slice.map((c) => (
                        <tr key={c.id}>
                          <td data-label="#">{c.rank}</td>
                          <td data-label="Müşteri">
                            <b>{c.name || "İsimsiz"}</b>
                            <span className="dt-sub mono">#{c.member_code}</span>
                          </td>
                          <td data-label="Yaprak" className="num">{fmt(c.stamps)}</td>
                          <td data-label="Ziyaret" className="num">{fmt(c.visits)}</td>
                          <td data-label="Son" className="dt-sub">{fmtRel(c.last_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Paged>
        ) : (
          <Empty />
        )}
      </Section>

      {rows.length > 1 && (
        <Section title="Günlük yaprak (çubuk)">
          <MiniBars data={rows.map((r) => ({ key: r.day, label: fmtDayKey(r.day), title: fmtDayKey(r.day, { weekday: "short" }), value: r.stamps }))} unit=" yaprak" />
        </Section>
      )}
    </div>
  );
}
