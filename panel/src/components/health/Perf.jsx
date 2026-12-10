import { BarList } from "./charts.jsx";
import { Empty, Note, RpcState, Section, Table } from "./ui.jsx";
import { issuePath } from "./Overview.jsx";
import { arr, fmt, fmtMs, fmtRel, isNum, kindLabel, platLabel, useRpc } from "./util";

// Performans — app_health_perf(p). Ölçümler örneklemli; ölçülmeyen metrik
// gösterilmez (null → bölüm boş durum).

const STAGE = {
  native: "Native başlangıç",
  js_ready: "JS hazır",
  first_render: "İlk çizim",
  interactive: "Etkileşime hazır",
  splash_hidden: "Açılış ekranı kapandı",
};
const stageLabel = (s) => STAGE[s] || s;

export default function Perf({ p }) {
  const q = useRpc("app_health_perf", { p }, "Performans");
  return (
    <>
      <Note>
        Donmalar her oturumda ölçülür ve tam ayrıntısıyla Hatalar listesinde de yer alır. Açılış / ekran / takılma
        ölçümleri örneklemlidir; ölçülmeyen metrik gösterilmez (p50 = ortanca, p95 = en yavaş %5&apos;in eşiği).
      </Note>
      <RpcState q={q}>
        {(d) => {
          const startup = arr(d.startup);
          const screens = arr(d.screens);
          const js = d.js_stalls || {};
          const stallScreens = arr(d.stall_screens);
          const memory = arr(d.memory);
          const nativeM = arr(d.native_metrics);
          const slow = arr(d.devices_slowest);
          const freezes = arr(d.freezes);
          return (
            <>
              <Section title="Donmalar ve takılmalar">
                {!freezes.length ? (
                  <Empty>Bu aralıkta donma yok (ANR, iOS donması, ≥ 2 sn JS donması, ≥ 1,2 sn oyun karesi)</Empty>
                ) : (
                  <BarList
                    rows={freezes.map((f) => ({
                      key: `${f.group_id}-${f.place}`,
                      label: `${kindLabel(f.kind)} — ${f.place}`,
                      sub: `${fmt(f.installs)} cihaz · en uzun ${fmtMs(f.max_ms)} · ort. ${fmtMs(f.avg_ms)} · ${fmtRel(f.last_seen)}${arr(f.devices).length ? ` · ${arr(f.devices).join(", ")}` : ""}`,
                      value: f.events,
                      valueText: `${fmt(f.events)} olay`,
                      to: issuePath(f.group_id),
                    }))}
                  />
                )}
              </Section>

              <Section title="Açılış süresi">
                {!startup.length ? (
                  <Empty>Bu aralıkta açılış ölçümü yok</Empty>
                ) : (
                  <Table
                    head={
                      <>
                        <th>Platform</th>
                        <th>Aşama</th>
                        <th className="ah-r">Ölçüm</th>
                        <th className="ah-r">p50</th>
                        <th className="ah-r">p95</th>
                      </>
                    }
                  >
                    {startup.map((s) => (
                      <tr key={`${s.platform}-${s.stage}`}>
                        <td>{platLabel(s.platform)}</td>
                        <td>{stageLabel(s.stage)}</td>
                        <td className="ah-r dt-num">{fmt(s.n)}</td>
                        <td className="ah-r dt-num">{fmtMs(s.p50)}</td>
                        <td className="ah-r dt-num">{fmtMs(s.p95)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>

              <div className="an-two ah-two">
                <Section title="En yavaş ekranlar (p95 açılış)">
                  <div className="ah-card">
                    <BarList
                      empty="Yeterli ekran ölçümü yok (ekran başına en az 3)"
                      rows={screens.map((s) => ({
                        key: s.screen,
                        label: s.screen,
                        sub: `${fmt(s.n)} ölçüm · p50 ${fmtMs(s.p50)}`,
                        value: s.p95,
                        valueText: fmtMs(s.p95),
                      }))}
                    />
                  </div>
                </Section>
                <Section title="En yavaş açılan cihazlar (p95)">
                  <div className="ah-card">
                    <BarList
                      empty="Yeterli cihaz ölçümü yok (model başına en az 3)"
                      rows={slow.map((s) => ({
                        key: s.model,
                        label: s.model,
                        sub: `${fmt(s.n)} ölçüm`,
                        value: s.p95,
                        valueText: fmtMs(s.p95),
                      }))}
                    />
                  </div>
                </Section>
              </div>

              <Section title="JS donmaları">
                {!Number(js.events) ? (
                  <Empty>
                    Bu aralıkta JS donması kaydı yok
                    {isNum(js.sampled_sessions) ? ` (${fmt(js.sampled_sessions)} örneklenmiş oturum)` : ""}
                  </Empty>
                ) : (
                  <>
                    <div className="stat-cards ah-mini-stats">
                      <div className="stat-card">
                        <div className="stat-card-lbl">Donma</div>
                        <div className="stat-card-val">{fmt(js.events)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-lbl">Etkilenen oturum</div>
                        <div className="stat-card-val">{fmt(js.sessions)}</div>
                        <div className="an-kpi-foot">{fmt(js.sampled_sessions)} örneklenmiş oturumdan</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-lbl">p95 süre</div>
                        <div className="stat-card-val">{fmtMs(js.p95_ms)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-card-lbl">En uzun</div>
                        <div className="stat-card-val">{fmtMs(js.max_ms)}</div>
                      </div>
                    </div>
                    <div className="ah-card">
                      <BarList
                        rows={stallScreens.map((s) => ({
                          key: s.screen || "?",
                          label: s.screen || "Bilinmeyen ekran",
                          sub: `en uzun ${fmtMs(s.max_ms)}`,
                          value: s.n,
                          valueText: `${fmt(s.n)} donma`,
                        }))}
                      />
                    </div>
                  </>
                )}
              </Section>

              <Section title="Bellek">
                {!memory.length ? (
                  <Empty>Bu aralıkta bellek ölçümü yok</Empty>
                ) : (
                  <Table
                    head={
                      <>
                        <th>Platform</th>
                        <th className="ah-r">Ölçüm</th>
                        <th className="ah-r">Uygulama belleği p50</th>
                        <th className="ah-r">p95</th>
                        <th className="ah-r">Düşük bellek uyarısı</th>
                      </>
                    }
                  >
                    {memory.map((m) => (
                      <tr key={m.platform || "?"}>
                        <td>{platLabel(m.platform)}</td>
                        <td className="ah-r dt-num">{fmt(m.n)}</td>
                        <td className="ah-r dt-num">{isNum(m.app_used_p50) ? `${fmt(m.app_used_p50)} MB` : "—"}</td>
                        <td className="ah-r dt-num">{isNum(m.app_used_p95) ? `${fmt(m.app_used_p95)} MB` : "—"}</td>
                        <td className="ah-r dt-num">{fmt(m.low_memory)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>

              {nativeM.length > 0 && (
                <Section title="Native metrik raporları (son 20)">
                  <div className="ah-card ah-kv-list">
                    {nativeM.map((m, i) => (
                      <div key={i} className="ah-kv-row">
                        {Object.entries(m || {})
                          .filter(([, v]) => v !== null && typeof v !== "object")
                          .slice(0, 10)
                          .map(([k, v]) => (
                            <span key={k}>
                              <small>{k}</small> <b>{String(v)}</b>
                            </span>
                          ))}
                      </div>
                    ))}
                  </div>
                </Section>
              )}
            </>
          );
        }}
      </RpcState>
    </>
  );
}
