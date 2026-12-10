import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Empty, Note, RpcState, Section, Table } from "./ui.jsx";
import { arr, fmt, fmtDateTime, fmtMs, fmtPct, opLabel, platLabel, useRpc } from "./util";

const OUTCOME = { failure: "başarısız", uncertain: "belirsiz", rejected: "reddedildi", queued: "kuyrukta", skipped: "atlandı" };
// Kod sözlüğü (src/lib/health/healthOps.js + Serenity RPC kodları). Bilinmeyen kod olduğu gibi yazılır.
const CODE = {
  network: "ağ", timeout: "zaman aşımı", exception: "istisna", rpc_error: "RPC hatası", unexpected_response: "beklenmeyen yanıt",
  expired: "QR süresi dolmuş", used: "QR kullanılmış", already_yours: "zaten okutuldu", invalid: "geçersiz",
  invalid_mode: "geçersiz işlem", rate_limited: "hız sınırı", daily_limit: "günlük sınır", no_reward: "hak yetersiz",
  coupon_not_found: "kupon yok", coupon_used: "kupon kullanılmış", coupon_expired: "kupon süresi dolmuş",
  disabled: "kapalı", not_found: "üye bulunamadı", own: "kendi numarası", invalid_game: "geçersiz oyun",
  invalid_score: "geçersiz skor", cooldown: "bekleme süresi", no_prizes: "ödül yok",
  not_authenticated: "oturum yok", account_disabled: "hesap kapalı", not_configured: "yapılandırılmamış",
};

// QR ve Sadakat — app_health_ops(p). Tutarlılık kontrolleri YALNIZ raporlar.
// İşlem sonuçları "sorun" ve "beklenen" diye ayrılır (_ah_op_expected):
// süresi dolmuş QR gibi kural sonuçları hata gibi gösterilmez.

const SAMPLE_LABEL = {
  scan_id: "Okutma", gift_id: "Hediye", at: "Zaman", expected: "Beklenen", found: "Bulunan",
  kind: "Tür", member_code: "Üye no", issue: "Sorun", profile_value: "Profilde",
  ledger_value: "Defterde", user_id: "Kullanıcı",
};

function Check({ c }) {
  const [open, setOpen] = useState(false);
  const n = Number(c.count) || 0;
  const samples = arr(c.samples);
  const st = !n ? { cls: "ah-ok", label: "Sorun yok" } : c.severity === "critical" ? { cls: "ah-crit", label: "Kritik" } : { cls: "ah-warn", label: "Uyarı" };
  const cols = samples.length ? Object.keys(samples[0]).filter((k) => samples.some((s) => s[k] != null)) : [];
  return (
    <div className="ah-check">
      <button
        type="button"
        className="ah-check-head"
        onClick={() => samples.length && setOpen((v) => !v)}
        aria-expanded={samples.length ? open : undefined}
        disabled={!samples.length}
      >
        {samples.length ? (open ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : <span className="ah-ic-sp" />}
        <span className="ah-check-label">{c.label || c.key}</span>
        <span className={"pill " + st.cls}>{st.label}</span>
        <b className="dt-num">{fmt(n)}</b>
      </button>
      {open && samples.length > 0 && (
        <div className="ah-check-body">
          <Table head={cols.map((k) => <th key={k}>{SAMPLE_LABEL[k] || k}</th>)} minWidth={480}>
            {samples.map((s, i) => (
              <tr key={i}>
                {cols.map((k) => (
                  <td key={k} className={k === "user_id" || k.endsWith("_id") ? "ah-mono" : ""}>
                    {s[k] == null ? "—" : k === "at" ? fmtDateTime(s[k], { second: "2-digit" }) : String(s[k])}
                  </td>
                ))}
              </tr>
            ))}
          </Table>
          <p className="ah-sub">Örnekler en fazla 10–20 kayıttır; kullanıcı kimliği yalnız yöneticiye gösterilir.</p>
        </div>
      )}
    </div>
  );
}

export default function Ops({ p }) {
  const q = useRpc("app_health_ops", { p }, "QR ve sadakat");
  return (
    <RpcState q={q}>
      {(d) => {
        const ops = arr(d.ops);
        const s = d.server || {};
        return (
          <>
            <div className="stat-cards an-kpis ah-kpis">
              {[
                ["QR okutma", s.qr_scans],
                ["Yaprak", s.stamps],
                ["Ücretsiz kullanım", s.redeems],
                ["Hediye", s.gifts],
              ].map(([l, v]) => (
                <div className="stat-card" key={l}>
                  <div className="stat-card-lbl">{l}</div>
                  <div className="stat-card-val">{fmt(v)}</div>
                  <div className="an-kpi-foot">sunucu kaydı</div>
                </div>
              ))}
            </div>

            <Section title="Uygulamadaki işlem sonuçları">
              {!ops.length ? (
                <Empty>Bu aralıkta işlem ölçümü yok</Empty>
              ) : (
                <Table
                  minWidth={760}
                  head={
                    <>
                      <th>İşlem</th>
                      <th className="ah-r">Toplam</th>
                      <th className="ah-r">Başarılı</th>
                      <th className="ah-r">Sorun</th>
                      <th>Sorun nedeni</th>
                      <th className="ah-r">Beklenen (hata değil)</th>
                      <th className="ah-r">p95</th>
                    </>
                  }
                >
                  {ops.map((o) => {
                    const tot = Number(o.total) || 0;
                    const prob = Number(o.problems) || 0;
                    return (
                      <tr key={o.op}>
                        <td className="dt-name">{opLabel(o.op)}</td>
                        <td className="ah-r dt-num">{fmt(o.total)}</td>
                        <td className="ah-r dt-num">
                          {fmt(o.success)}
                          {tot > 0 && <div className="dt-sub">{fmtPct((100 * o.success) / tot, 1)}</div>}
                        </td>
                        <td className={"ah-r dt-num" + (prob ? " ah-t-crit" : "")}>{fmt(prob)}</td>
                        <td>
                          {arr(o.codes).length ? (
                            <div className="ah-tags">
                              {arr(o.codes).map((c) => (
                                <span key={c.code + c.outcome} className="ah-tag ah-mono" title={OUTCOME[c.outcome] || c.outcome}>
                                  {CODE[c.code] || c.code} <b>{fmt(c.n)}</b>
                                </span>
                              ))}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="ah-r dt-num ah-muted" title={arr(o.expected_codes).map((c) => `${CODE[c.code] || c.code}: ${c.n}`).join("\n")}>
                          {fmt(o.expected)}
                        </td>
                        <td className="ah-r dt-num">{fmtMs(o.p95_ms)}</td>
                      </tr>
                    );
                  })}
                </Table>
              )}
              <p className="ah-sub">
                Sorun = başarısız (istisna), belirsiz (bağlantı koptu, işlem sunucuda olmuş olabilir) ya da beklenmeyen ret.
                Beklenen = sunucu kuralı doğru çalıştı (süresi dolmuş QR, çark bekleme süresi, günlük sınır) ya da işlem kuyrukta
                bekliyor — hata sayılmaz (ayrıntı için sayının üzerine gel).
              </p>
            </Section>

            {arr(d.problem_samples).length > 0 && (
              <Section title="Sorunlu işlemler (son 20)">
                <Table
                  minWidth={820}
                  head={
                    <>
                      <th>Zaman</th>
                      <th>İşlem</th>
                      <th>Sonuç</th>
                      <th>Cihaz</th>
                      <th>Sürüm</th>
                      <th>Ağ</th>
                      <th className="ah-r">Süre</th>
                    </>
                  }
                >
                  {arr(d.problem_samples).map((x, i) => (
                    <tr key={i}>
                      <td className="ah-mono">{fmtDateTime(x.at, { second: "2-digit" })}</td>
                      <td>
                        {opLabel(x.op)}
                        {x.data?.game && <div className="dt-sub">{x.data.game}</div>}
                      </td>
                      <td>
                        <span className="ah-tag ah-mono">{OUTCOME[x.outcome] || x.outcome}</span>{" "}
                        {x.code && <span className="ah-mono">{CODE[x.code] || x.code}</span>}
                      </td>
                      <td>{[platLabel(x.platform), x.device].filter(Boolean).join(" · ")}</td>
                      <td className="ah-mono">
                        {x.version || "—"}
                        {x.update_id && <div className="dt-sub">OTA {String(x.update_id).slice(0, 8)}</div>}
                      </td>
                      <td>{x.network || "—"}</td>
                      <td className="ah-r dt-num">{fmtMs(x.ms)}</td>
                    </tr>
                  ))}
                </Table>
              </Section>
            )}

            <Section title="Tutarlılık kontrolleri">
              <Note>{d.note || "Tutarlılık kontrolleri yalnız raporlar; hiçbir bakiye otomatik değiştirilmez."}</Note>
              {!arr(d.checks).length ? (
                <Empty />
              ) : (
                <div className="ah-card ah-checks">
                  {arr(d.checks).map((c) => (
                    <Check key={c.key} c={c} />
                  ))}
                </div>
              )}
            </Section>
          </>
        );
      }}
    </RpcState>
  );
}
