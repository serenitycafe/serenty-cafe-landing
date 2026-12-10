import { useState } from "react";
import { Download, History, RefreshCw } from "lucide-react";
import { errText, rpc } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { downloadCsv, fmt, fmtDateTime } from "../lib/format";
import { ACTIVITY_FILTERS, eventKind } from "../lib/constants";
import RangeButton, { useDateRange } from "../components/RangeButton.jsx";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, PageHead } from "../components/ui.jsx";

const PAGE = 100;
const CSV_MAX = 5000;

export default function ActivityPanel() {
  const toast = useToast();
  const dr = useDateRange(7);
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);

  const args = { p_kind: kind, p_from: dr.fromIso, p_to: dr.toIso };
  const q = useAsync(
    () => rpc("activity_feed", { ...args, p_limit: PAGE + 1, p_offset: page * PAGE }),
    [kind, dr.fromIso, dr.toIso, page],
  );
  const all = q.data || [];
  const rows = all.slice(0, PAGE);
  const hasNext = all.length > PAGE;

  const changeKind = (k) => {
    setKind(k);
    setPage(0);
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const out = [];
      for (let off = 0; off < CSV_MAX; off += 500) {
        const chunk = await rpc("activity_feed", { ...args, p_limit: 500, p_offset: off });
        out.push(...(chunk || []));
        if (!chunk || chunk.length < 500) break;
      }
      downloadCsv(`serenity-kasa-hareketleri-${dr.range.from}_${dr.range.to}.csv`, out, [
        { label: "Zaman", value: (r) => fmtDateTime(r.created_at) },
        { label: "Tür", value: (r) => eventKind(r.kind).label },
        { label: "Müşteri", key: "customer" },
        { label: "Üye no", key: "member_code" },
        { label: "Başlık", key: "title" },
        { label: "Açıklama", key: "description" },
        { label: "Yaprak", key: "stamps_delta" },
        { label: "Ücretsiz kahve", key: "rewards_delta" },
        { label: "Personel", key: "staff" },
        { label: "Referans", key: "ref" },
      ]);
      if (out.length >= CSV_MAX) toast.info(`İlk ${fmt(CSV_MAX)} satır indirildi; daha fazlası için aralığı daralt.`);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="wrap wide">
      <PageHead
        icon={History}
        title="Kasa Hareketleri"
        sub="Yaprak, ücretsiz kahve, kupon, hediye ve panel düzeltmeleri. Saatler Türkiye saatine göredir."
        actions={
          <>
            <RangeButton dr={{ ...dr, setRange: (r) => { dr.setRange(r); setPage(0); } }} />
            <button type="button" className="btn-secondary" onClick={exportCsv} disabled={exporting || !rows.length}>
              <Download size={15} aria-hidden="true" /> {exporting ? "Hazırlanıyor…" : "CSV"}
            </button>
            <button type="button" className="btn-secondary icon-only" onClick={() => q.reload()} aria-label="Yenile" title="Yenile">
              <RefreshCw size={15} className={q.loading ? "spin" : ""} aria-hidden="true" />
            </button>
          </>
        }
      />

      <div className="chips filter-chips" role="group" aria-label="Hareket türü">
        {ACTIVITY_FILTERS.map((f) => (
          <button key={f.key} type="button" className={"chip" + (kind === f.key ? " on" : "")} aria-pressed={kind === f.key} onClick={() => changeKind(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      <ErrorBox error={q.error} onRetry={q.reload} />
      {q.loading && !q.data ? (
        <div className="table-wrap">
          <div className="skel-rows">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skel-bar" />
            ))}
          </div>
        </div>
      ) : !rows.length ? (
        <Empty icon="🍃">Bu aralıkta hareket yok.</Empty>
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Zaman</th>
                  <th>Müşteri</th>
                  <th>Hareket</th>
                  <th className="num">Yaprak</th>
                  <th className="num">Ücretsiz kahve</th>
                  <th>Personel</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const k = eventKind(e.kind);
                  return (
                    <tr key={e.id}>
                      <td data-label="Zaman" className="nowrap">{fmtDateTime(e.created_at)}</td>
                      <td data-label="Müşteri">
                        <b>{e.customer || "—"}</b>
                        {e.member_code && <span className="dt-sub mono">#{e.member_code}</span>}
                      </td>
                      <td data-label="Hareket">
                        <span className="dt-name">
                          <span aria-hidden="true">{k.icon}</span> {e.title}
                        </span>
                        <span className="dt-sub">
                          {k.label}
                          {e.description ? ` · ${e.description}` : ""}
                        </span>
                      </td>
                      <td data-label="Yaprak" className="num">
                        {e.stamps_delta ? (e.stamps_delta > 0 ? "+" : "") + e.stamps_delta : "—"}
                      </td>
                      <td data-label="Ücretsiz kahve" className="num">
                        {e.rewards_delta ? (e.rewards_delta > 0 ? "+" : "") + e.rewards_delta : "—"}
                      </td>
                      <td data-label="Personel">{e.staff || <span className="dim">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(page > 0 || hasNext) && (
        <div className="pagination">
          <button type="button" className="page-btn" disabled={page === 0 || q.loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            ‹ Geri
          </button>
          <span className="page-info">{page + 1}. sayfa</span>
          <button type="button" className="page-btn" disabled={!hasNext || q.loading} onClick={() => setPage((p) => p + 1)}>
            İleri ›
          </button>
        </div>
      )}
    </div>
  );
}
