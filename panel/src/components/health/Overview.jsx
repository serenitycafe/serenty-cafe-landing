import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { BarList, LineChart, SplitBar } from "./charts.jsx";
import { CrashFree, Empty, RpcState, Section, SeverityPill, StatusPill, Table } from "./ui.jsx";
import {
  arr, catLabel, crashFreeState, fmt, fmtDayKey, fmtPct, fmtRel, isNum, platLabel, useRpc,
} from "./util";

// Genel Bakış — app_health_overview(p)

export const issuePath = (id) => `/uygulama-sagligi/sorun/${id}`;

function IssueMini({ rows, metric }) {
  if (!rows.length) return <div className="ah-empty-sm">Bu aralıkta kayıt yok</div>;
  return (
    <div className="ah-mini-list">
      {rows.map((g) => (
        <Link key={g.id} to={issuePath(g.id)} className="ah-mini">
          <span className="ah-mini-main">
            <span className="ah-mini-title">{g.title || "(başlıksız)"}</span>
            <span className="ah-mini-meta">
              <SeverityPill severity={g.severity} /> <StatusPill status={g.status} />
              <span>{catLabel(g.category)}</span>
              {g.fatal && <span className="ah-fatal">çökme</span>}
              <span>· {fmtRel(g.last_seen)}</span>
            </span>
          </span>
          <b className="ah-mini-val">
            {metric === "installs" ? `${fmt(g.installs)} cihaz` : `${fmt(g.events)} olay`}
          </b>
        </Link>
      ))}
    </div>
  );
}

// İki en yeni sürüm (ikisi de yeterli örneklemli) arasında ≥1 puan düşüş.
function regression(versions) {
  const v = versions.filter((x) => x.version);
  if (v.length < 2) return null;
  const [cur, prev] = v;
  if (!cur.sample_ok || !prev.sample_ok || !isNum(cur.crash_free) || !isNum(prev.crash_free)) return null;
  const drop = Number(prev.crash_free) - Number(cur.crash_free);
  return drop >= 1 ? { cur, prev, drop } : null;
}

export default function Overview({ p, rangeText }) {
  const q = useRpc("app_health_overview", { p }, "Genel bakış");
  return (
    <RpcState q={q}>
      {(d) => {
        const k = d.kpi || {};
        const trend = arr(d.trend);
        const versions = arr(d.versions);
        const platforms = arr(d.platforms);
        const reg = regression(versions);
        const cf = crashFreeState(k.crash_free_rate, k.sample_ok, k.active_installs);
        const lc = d.last_cleanup;
        return (
          <>
            {reg && (
              <div className="ah-banner ah-banner-crit" role="alert">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>
                  <b>Sürüm gerilemesi:</b> {reg.cur.version} sürümünde crash-free {fmtPct(reg.cur.crash_free, 1)} (önceki{" "}
                  {reg.prev.version}: {fmtPct(reg.prev.crash_free, 1)})
                </span>
              </div>
            )}

            <div className="stat-cards an-kpis ah-kpis">
              <div
                className="stat-card"
                title="Oran = çökme yaşamayan aktif kurulum / aktif kurulum (seçili aralıkta, cihaz bazlı)"
              >
                <div className="stat-card-lbl">Crash-free (cihaz)</div>
                <div className="stat-card-val">
                  {!isNum(k.crash_free_rate) ? "—" : k.sample_ok === false ? <span className="ah-val-sm">Yetersiz veri</span> : fmtPct(k.crash_free_rate)}
                </div>
                <div className="an-kpi-foot">
                  <span className={"pill " + cf.cls}>{cf.label}</span>
                  <span>
                    {fmt(k.crashed_installs)} / {fmt(k.active_installs)} cihaz çöktü
                  </span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-lbl">{rangeText} toplam hata</div>
                <div className="stat-card-val">{fmt(k.total_errors)}</div>
                <div className="an-kpi-foot">
                  <span>{fmt(k.fatal_events)} ölümcül (çökme)</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-lbl">Etkilenen kullanıcı</div>
                <div className="stat-card-val">
                  {fmt(k.affected_installs)} <span className="ah-val-unit">cihaz</span>
                </div>
                <div className="an-kpi-foot">
                  <span>{fmt(k.affected_users)} giriş yapmış kullanıcı</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-card-lbl">Aktif kritik sorun</div>
                <div className="stat-card-val">{fmt(k.active_critical)}</div>
                <div className="an-kpi-foot">
                  {isNum(k.active_critical) &&
                    (Number(k.active_critical) > 0 ? (
                      <span className="pill ah-crit">Kritik</span>
                    ) : (
                      <span className="pill ah-ok">Sağlıklı</span>
                    ))}
                  <span>yeni / incelenen / geri dönen</span>
                </div>
              </div>
            </div>

            <Section title="Günlük hata eğilimi">
              {!trend.length || !trend.some((t) => Number(t.errors) > 0) ? (
                <Empty>Bu aralıkta hata kaydı yok</Empty>
              ) : (
                <LineChart
                  ariaLabel="Günlük hata ve çökme sayısı"
                  labels={trend.map((t) => fmtDayKey(t.day))}
                  series={[
                    { key: "errors", label: "Hata olayı", color: "var(--accent)", values: trend.map((t) => t.errors) },
                    { key: "fatal", label: "Ölümcül (çökme)", color: "var(--danger)", dash: "5 4", values: trend.map((t) => t.fatal) },
                  ]}
                />
              )}
            </Section>

            <div className="ah-three">
              <Section title="En sık">
                <IssueMini rows={arr(d.top_frequent)} metric="events" />
              </Section>
              <Section title="En çok kullanıcı etkileyen">
                <IssueMini rows={arr(d.top_affecting)} metric="installs" />
              </Section>
              <Section title="En kritik">
                <IssueMini rows={arr(d.top_critical)} metric="events" />
              </Section>
            </div>

            <div className="an-two ah-two">
              <Section title="Android / iOS">
                {!platforms.length ? (
                  <Empty />
                ) : (
                  <div className="ah-card">
                    <SplitBar
                      parts={platforms.map((x) => ({
                        key: x.platform,
                        label: platLabel(x.platform),
                        value: x.active,
                        color: x.platform === "ios" ? "var(--accent)" : "var(--brand)",
                        detail: `${fmt(x.events)} olay · crash-free ${
                          x.sample_ok === false
                            ? `yetersiz veri (n=${fmt(x.active)})`
                            : fmtPct(x.crash_free)
                        }`,
                      }))}
                    />
                    <p className="ah-sub">Aktif cihaz sayısına göre pay.</p>
                  </div>
                )}
              </Section>
              <Section title="Sürüme göre olay">
                <div className="ah-card">
                  <BarList
                    rows={versions.slice(0, 6).map((v) => ({
                      key: v.version || "?",
                      label: v.version || "Bilinmeyen sürüm",
                      sub: `${fmt(v.active)} cihaz`,
                      value: v.events,
                      valueText: `${fmt(v.events)} olay`,
                    }))}
                  />
                </div>
              </Section>
            </div>

            <Section title="Sürümler">
              {!versions.length ? (
                <Empty />
              ) : (
                <Table
                  head={
                    <>
                      <th>Sürüm</th>
                      <th className="ah-r">Aktif cihaz</th>
                      <th className="ah-r">Çöken cihaz</th>
                      <th className="ah-r">Olay</th>
                      <th className="ah-r">Ölümcül</th>
                      <th>Crash-free</th>
                    </>
                  }
                >
                  {versions.map((v) => (
                    <tr key={v.version || "?"}>
                      <td className="dt-name">{v.version || "Bilinmeyen"}</td>
                      <td className="ah-r dt-num">{fmt(v.active)}</td>
                      <td className="ah-r dt-num">{fmt(v.crashed)}</td>
                      <td className="ah-r dt-num">{fmt(v.events)}</td>
                      <td className="ah-r dt-num">{fmt(v.fatal)}</td>
                      <td>
                        <CrashFree rate={v.crash_free} sampleOk={v.sample_ok} n={v.active} />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
              {d.min_sample != null && (
                <p className="ah-sub">Crash-free yalnız en az {fmt(d.min_sample)} aktif cihazı olan grupta yüzde olarak gösterilir.</p>
              )}
            </Section>

            <p className="ah-foot">
              Otomatik temizlik:{" "}
              {!lc
                ? "henüz çalışmadı"
                : lc.ok
                  ? `${fmtRel(lc.started_at)} — başarılı, ${fmt(lc.deleted)} kayıt silindi`
                  : `${fmtRel(lc.started_at)} — başarısız${lc.error ? `: ${lc.error}` : ""}`}
            </p>
          </>
        );
      }}
    </RpcState>
  );
}
