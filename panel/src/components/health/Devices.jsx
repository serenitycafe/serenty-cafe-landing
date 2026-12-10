import { CrashFree, Empty, Note, RpcState, Section, Table } from "./ui.jsx";
import { arr, fmt, fmtDayKey, fmtRel, platLabel, useRpc } from "./util";

// Cihazlar ve Sürümler — app_health_devices(p)

export default function Devices({ p }) {
  const q = useRpc("app_health_devices", { p }, "Cihaz ve sürüm verisi");
  return (
    <RpcState q={q}>
      {(d) => {
        const models = arr(d.models);
        const os = arr(d.os);
        const builds = arr(d.builds);
        const updates = arr(d.updates);
        const hist = arr(d.version_history);
        return (
          <>
            <Section title="Sürüm karşılaştırması (son 90 gün)">
              <Note>
                Günlük anonim özetten hesaplanır: cihaz-gün başına çöken oran. Ham kayıtların 7 günlük sınırına tabi değildir;
                seçili tarih aralığı yerine son 90 günü kapsar (yalnız platform filtresi uygulanır). 30 cihaz-günün altındaki
                sürümde yüzde yerine "yetersiz veri" yazar.
              </Note>
              {!hist.length ? (
                <Empty>Henüz günlük özet yok</Empty>
              ) : (
                <Table
                  head={
                    <>
                      <th>Sürüm</th>
                      <th className="ah-r">Aktif cihaz-gün</th>
                      <th className="ah-r">Çöken cihaz-gün</th>
                      <th>İlk / son gün</th>
                      <th>Crash-free</th>
                    </>
                  }
                >
                  {hist.map((v) => (
                    <tr key={v.version || "?"}>
                      <td className="dt-name">{v.version || "Bilinmeyen"}</td>
                      <td className="ah-r dt-num">{fmt(v.active_installs_days)}</td>
                      <td className="ah-r dt-num">{fmt(v.crashed_installs_days)}</td>
                      <td className="ah-nowrap">
                        {fmtDayKey(v.first_day)} – {fmtDayKey(v.last_day)}
                      </td>
                      <td>
                        <CrashFree
                          rate={v.crash_free}
                          sampleOk={Number(v.active_installs_days) >= 30}
                          n={v.active_installs_days}
                        />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>

            <Section title="Build'ler (seçili aralık)">
              {!builds.length ? (
                <Empty />
              ) : (
                <Table
                  head={
                    <>
                      <th>Platform</th>
                      <th>Sürüm</th>
                      <th>Build</th>
                      <th className="ah-r">Aktif cihaz</th>
                      <th className="ah-r">Çöken</th>
                      <th>Crash-free</th>
                    </>
                  }
                >
                  {builds.map((b) => (
                    <tr key={`${b.platform}-${b.version}-${b.build}`}>
                      <td>{platLabel(b.platform)}</td>
                      <td className="dt-name">{b.version || "—"}</td>
                      <td className="ah-mono">{b.build || "—"}</td>
                      <td className="ah-r dt-num">{fmt(b.active)}</td>
                      <td className="ah-r dt-num">{fmt(b.crashed)}</td>
                      <td>
                        <CrashFree rate={b.crash_free} sampleOk={b.sample_ok} n={b.active} />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>

            <Section title="OTA güncellemeleri">
              {!updates.length ? (
                <Empty>Bu aralıkta OTA güncellemesiyle açılan cihaz yok</Empty>
              ) : (
                <Table
                  head={
                    <>
                      <th>Güncelleme</th>
                      <th>Sürüm</th>
                      <th className="ah-r">Aktif cihaz</th>
                      <th className="ah-r">Çöken</th>
                      <th>Son görülme</th>
                      <th>Crash-free</th>
                    </>
                  }
                >
                  {updates.map((u) => (
                    <tr key={u.update_id}>
                      <td className="ah-mono" title={u.update_id}>{String(u.update_id).slice(0, 8)}</td>
                      <td>{u.version || "—"}</td>
                      <td className="ah-r dt-num">{fmt(u.active)}</td>
                      <td className="ah-r dt-num">{fmt(u.crashed)}</td>
                      <td className="ah-nowrap">{fmtRel(u.last_seen)}</td>
                      <td>
                        <CrashFree rate={u.crash_free} sampleOk={u.sample_ok} n={u.active} />
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>

            <div className="an-two ah-two">
              <Section title="Cihaz modelleri">
                {!models.length ? (
                  <Empty />
                ) : (
                  <Table
                    minWidth={420}
                    head={
                      <>
                        <th>Model</th>
                        <th className="ah-r">Aktif</th>
                        <th className="ah-r">Çöken</th>
                        <th className="ah-r">Olay</th>
                      </>
                    }
                  >
                    {models.map((m) => (
                      <tr key={m.model}>
                        <td>
                          <span className="dt-name">{m.model}</span>
                          <div className="dt-sub">
                            {m.brand || "—"} · {platLabel(m.platform)}
                          </div>
                        </td>
                        <td className="ah-r dt-num">{fmt(m.active)}</td>
                        <td className="ah-r dt-num">{fmt(m.crashed)}</td>
                        <td className="ah-r dt-num">{fmt(m.events)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>
              <Section title="İşletim sistemi sürümleri">
                {!os.length ? (
                  <Empty />
                ) : (
                  <Table
                    minWidth={420}
                    head={
                      <>
                        <th>OS</th>
                        <th className="ah-r">Aktif</th>
                        <th className="ah-r">Çöken</th>
                        <th className="ah-r">Olay</th>
                      </>
                    }
                  >
                    {os.map((o) => (
                      <tr key={`${o.platform}-${o.os}`}>
                        <td className="dt-name">
                          {platLabel(o.platform)} {o.os || "?"}
                        </td>
                        <td className="ah-r dt-num">{fmt(o.active)}</td>
                        <td className="ah-r dt-num">{fmt(o.crashed)}</td>
                        <td className="ah-r dt-num">{fmt(o.events)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Section>
            </div>
          </>
        );
      }}
    </RpcState>
  );
}
