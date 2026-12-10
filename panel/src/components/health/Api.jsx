import { useState } from "react";
import { BarList } from "./charts.jsx";
import { Empty, Note, RpcState, Section, Table } from "./ui.jsx";
import { arr, catLabel, fmt, fmtDateTime, fmtMs, fmtPct, isNum, useRpc } from "./util";

// API ve Supabase — app_health_api(p) + Bildirimler — app_health_push(p).

const KIND = { rest: "REST (tablo)", rpc: "RPC", fn: "Edge function", auth: "Auth", storage: "Storage", realtime: "Realtime" };
const kindLabel = (k) => KIND[k] || k || "—";
const SCHED = { pending: "Bekliyor", sent: "Gönderildi", failed: "Başarısız", cancelled: "İptal", processing: "İşleniyor", draft: "Taslak" };

function rateState(r) {
  if (!isNum(r)) return null;
  const v = Number(r);
  return v >= 5 ? { cls: "ah-crit", label: "Kritik" } : v >= 1 ? { cls: "ah-warn", label: "Uyarı" } : { cls: "ah-ok", label: "Sağlıklı" };
}

function EndpointTable({ rows }) {
  if (!rows.length) return <Empty />;
  return (
    <Table
      minWidth={760}
      head={
        <>
          <th>Uç nokta</th>
          <th className="ah-r">İstek</th>
          <th className="ah-r">Hata</th>
          <th className="ah-r">Zaman aşımı</th>
          <th>Hata oranı</th>
          <th className="ah-r">Ort.</th>
          <th className="ah-r">p95</th>
          <th className="ah-r">En uzun</th>
        </>
      }
    >
      {rows.map((r) => {
        const st = rateState(r.error_rate);
        return (
          <tr key={r.endpoint}>
            <td>
              <span className="ah-mono">{r.endpoint}</span>
              <div className="dt-sub">{kindLabel(r.kind)}</div>
            </td>
            <td className="ah-r dt-num">{fmt(r.requests)}</td>
            <td className="ah-r dt-num">{fmt(r.errors)}</td>
            <td className="ah-r dt-num">{fmt(r.timeouts)}</td>
            <td className="ah-nowrap">
              {fmtPct(r.error_rate)} {st && Number(r.requests) > 0 && <span className={"pill " + st.cls}>{st.label}</span>}
            </td>
            <td className="ah-r dt-num">{fmtMs(r.avg_ms)}</td>
            <td className="ah-r dt-num">{isNum(r.p95_ms) ? `≤ ${fmtMs(r.p95_ms)}` : "—"}</td>
            <td className="ah-r dt-num">{fmtMs(r.max_ms)}</td>
          </tr>
        );
      })}
    </Table>
  );
}

function Push({ p }) {
  const q = useRpc("app_health_push", { p }, "Bildirim sağlığı");
  return (
    <Section title="Bildirimler">
      <RpcState q={q}>
        {(d) => {
          const del = d.deliveries || {};
          const sched = arr(d.scheduled);
          const created = sched.reduce((t, s) => t + (Number(s.n) || 0), 0);
          const steps = [
            { label: "Oluşturuldu", value: created, sub: "zamanlanmış bildirim" },
            { label: "Sağlayıcıya gönderildi", value: del.sent, sub: "gönderim isteği" },
            { label: "Sağlayıcı kabul etti", value: del.provider_accepted, sub: `${fmt(del.provider_failed)} reddedildi · ${fmt(del.recipients)} alıcı` },
            { label: "Kullanıcı açtı", value: d.opened, sub: Number(d.opened_legacy) ? `${fmt(d.opened_legacy)} eski sürüm kaydı` : "uygulamadan bildirilen" },
          ];
          return (
            <>
              <div className="ah-pipeline" role="list">
                {steps.map((s, i) => (
                  <div className="ah-step" role="listitem" key={s.label}>
                    <span className="ah-step-n">{i + 1}</span>
                    <div>
                      <small>{s.label}</small>
                      <b>{fmt(s.value)}</b>
                      <span>{s.sub}</span>
                    </div>
                  </div>
                ))}
              </div>
              <Note>
                {d.note || "Sağlayıcının mesajı kabul etmesi cihaza teslim anlamına gelmez."} Sağlayıcı kabulü ≠ cihaza teslim.
              </Note>
              {sched.length > 0 && (
                <div className="ah-tags ah-mb">
                  {sched.map((s) => (
                    <span className="ah-tag" key={s.status}>
                      {SCHED[s.status] || s.status} <b>{fmt(s.n)}</b>
                    </span>
                  ))}
                </div>
              )}
              <div className="an-two ah-two">
                <div>
                  <div className="ah-h3">Zamanlanmış bildirim hataları</div>
                  {!arr(d.scheduled_failures).length ? (
                    <div className="ah-empty-sm">Bu aralıkta hata yok</div>
                  ) : (
                    <div className="ah-card ah-err-list">
                      {arr(d.scheduled_failures).map((f, i) => (
                        <div key={i} className="ah-err-row">
                          <span className="ah-muted">{fmtDateTime(f.at)}</span>
                          <span className="ah-mono">{f.error || "—"}</span>
                          {Number(f.fail_streak) > 1 && <span className="pill ah-warn">{fmt(f.fail_streak)} kez üst üste</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <div className="ah-h3">Sağlayıcı hataları</div>
                  {!arr(d.delivery_errors).length ? (
                    <div className="ah-empty-sm">Bu aralıkta hata yok</div>
                  ) : (
                    <div className="ah-card ah-err-list">
                      {arr(d.delivery_errors).map((e, i) => (
                        <div key={i} className="ah-err-row">
                          <span className="ah-muted">{e.source}</span>
                          <span className="ah-mono">{e.error}</span>
                          <b>{fmt(e.n)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          );
        }}
      </RpcState>
    </Section>
  );
}

export default function Api({ p }) {
  const q = useRpc("app_health_api", { p }, "API sağlığı");
  const [view, setView] = useState("failing");
  return (
    <>
      <RpcState q={q}>
        {(d) => {
          const t = d.totals || {};
          const st = rateState(t.error_rate);
          const byKind = arr(d.by_kind);
          const lists = { failing: arr(d.failing), slowest: arr(d.slowest), endpoints: arr(d.endpoints) };
          return (
            <>
              {d.note && <Note>{d.note}</Note>}
              <div className="stat-cards an-kpis ah-kpis">
                <div className="stat-card">
                  <div className="stat-card-lbl">İstek</div>
                  <div className="stat-card-val">{fmt(t.requests)}</div>
                  <div className="an-kpi-foot">{fmt(t.timeouts)} zaman aşımı</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-lbl">Hata oranı</div>
                  <div className="stat-card-val">{fmtPct(t.error_rate)}</div>
                  <div className="an-kpi-foot">
                    {st && <span className={"pill " + st.cls}>{st.label}</span>}
                    <span>{fmt(t.errors)} hata</span>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-lbl">Ortalama süre</div>
                  <div className="stat-card-val">{fmtMs(t.avg_ms)}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card-lbl">p95 süre</div>
                  <div className="stat-card-val">{isNum(t.p95_ms) ? `≤ ${fmtMs(t.p95_ms)}` : "—"}</div>
                  <div className="an-kpi-foot">histogram kovası üst sınırı</div>
                </div>
              </div>

              <div className="an-two ah-two">
                <Section title="Türe göre">
                  {!byKind.length ? (
                    <Empty />
                  ) : (
                    <div className="ah-card">
                      <BarList
                        rows={byKind.map((k) => ({
                          key: k.kind,
                          label: kindLabel(k.kind),
                          sub: `${fmt(k.errors)} hata · ${fmt(k.timeouts)} zaman aşımı · oran ${fmtPct(k.error_rate)}`,
                          value: k.requests,
                          valueText: `${fmt(k.requests)} istek`,
                        }))}
                      />
                    </div>
                  )}
                </Section>
                <Section title="Ağ / sunucu hata kategorileri">
                  <div className="ah-card">
                    <BarList
                      rows={arr(d.error_categories).map((c) => ({
                        key: c.category,
                        label: catLabel(c.category),
                        sub: `${fmt(c.installs)} cihaz`,
                        value: c.n,
                        valueText: `${fmt(c.n)} olay`,
                      }))}
                    />
                  </div>
                </Section>
              </div>

              <Section
                title="Uç noktalar"
                right={
                  <div className="ah-seg" role="group" aria-label="Liste">
                    {[
                      ["failing", "En çok hata"],
                      ["slowest", "En yavaş"],
                      ["endpoints", "Tümü"],
                    ].map(([k, l]) => (
                      <button key={k} className={"chip" + (view === k ? " on" : "")} onClick={() => setView(k)}>
                        {l}
                      </button>
                    ))}
                  </div>
                }
              >
                <EndpointTable rows={lists[view]} />
                {view === "slowest" && <p className="ah-sub">En az 5 isteği olan uç noktalar.</p>}
              </Section>
            </>
          );
        }}
      </RpcState>
      <Push p={p} />
    </>
  );
}
