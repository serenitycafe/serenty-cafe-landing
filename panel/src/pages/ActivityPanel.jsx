import { useCallback, useEffect, useState } from "react";
import { rpc, errText } from "../lib/api";
import { downloadCsv, fmt, fmtDateTime, dayStartIso, todayYmd, ymdAdd } from "../lib/format";
import { ACTIVITY_FILTERS, eventKind } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import { itemText } from "../lib/loyaltyItem";

// =============================================================================
// Kasa Hareketleri — Serenity'ye özel ek modül (activity_feed RPC).
// Görsel dil Kahve Dostları listesiyle aynı: page-head, filter-bar,
// result-meta, dtable, pagination.
// activity_feed toplam sayı döndürmediği için sayfalama "bir fazlası" ile
// yapılır (PAGE_SIZE + 1 satır istenir; fazlası varsa "Sonraki" açık).
// =============================================================================

const PAGE_SIZE = 25;
const CSV_MAX = 5000;

const RANGES = [
  { key: "1", label: "Bugün", days: 1 },
  { key: "7", label: "Son 7 gün", days: 7 },
  { key: "30", label: "Son 30 gün", days: 30 },
  { key: "90", label: "Son 90 gün", days: 90 },
  { key: "all", label: "Tüm zamanlar", days: 0 },
];
const DEFAULT_RANGE = "7";

const COLUMNS = [
  { key: "customer", label: "Müşteri" },
  { key: "kind", label: "Hareket" },
  { key: "stamps", label: "Yaprak" },
  { key: "rewards", label: "Ücretsiz" },
  { key: "staff", label: "Personel" },
  { key: "created_at", label: "Zaman" },
];

function rangeFrom(key) {
  const r = RANGES.find((x) => x.key === key);
  if (!r || !r.days) return null;
  return dayStartIso(ymdAdd(todayYmd(), -(r.days - 1)));
}

const signed = (n) => (n ? (n > 0 ? "+" : "") + n : null);

export default function ActivityPanel() {
  const toast = useToast();
  const [kind, setKind] = useState("all");
  const [range, setRange] = useState(DEFAULT_RANGE);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setPage(0);
  }, [kind, range]);

  const args = useCallback(() => ({ p_kind: kind, p_from: rangeFrom(range), p_to: null }), [kind, range]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await rpc("activity_feed", { ...args(), p_limit: PAGE_SIZE + 1, p_offset: page * PAGE_SIZE });
      const list = Array.isArray(data) ? data : [];
      setRows(list.slice(0, PAGE_SIZE));
      setHasNext(list.length > PAGE_SIZE);
    } catch (e) {
      toast.error("Hareketler yüklenemedi: " + errText(e));
      setRows([]);
      setHasNext(false);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [args, page]);

  useEffect(() => {
    load();
  }, [load]);

  async function exportCsv() {
    setExporting(true);
    try {
      const out = [];
      for (let off = 0; off < CSV_MAX; off += 500) {
        const chunk = await rpc("activity_feed", { ...args(), p_limit: 500, p_offset: off });
        out.push(...(chunk || []));
        if (!chunk || chunk.length < 500) break;
      }
      downloadCsv(`serenity-kasa-hareketleri-${todayYmd()}.csv`, out, [
        { label: "Zaman", value: (r) => fmtDateTime(r.created_at) },
        { label: "Tür", value: (r) => eventKind(r.kind).label },
        { label: "Müşteri", key: "customer" },
        { label: "Üye no", key: "member_code" },
        { label: "Başlık", key: "title" },
        { label: "Açıklama", key: "description" },
        { label: "Yaprak", key: "stamps_delta" },
        { label: itemText("Ücretsiz {urun}"), key: "rewards_delta" },
        { label: "Personel", key: "staff" },
        { label: "Referans", key: "ref" },
      ]);
      if (out.length >= CSV_MAX) toast.info(`İlk ${fmt(CSV_MAX)} satır indirildi; daha fazlası için aralığı daralt.`);
      else toast.success(`${fmt(out.length)} satır indirildi.`);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setExporting(false);
    }
  }

  const hasActiveFilters = kind !== "all" || range !== DEFAULT_RANGE;
  const rangeStart = rows.length === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = page * PAGE_SIZE + rows.length;
  const rangeLabel = RANGES.find((r) => r.key === range)?.label || "";

  function resetFilters() {
    setKind("all");
    setRange(DEFAULT_RANGE);
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Kasa Hareketleri</h1>
          <p className="page-sub">
            Yaprak, {itemText("ücretsiz {urun}")}, kupon, hediye ve panel düzeltmeleri. Saatler Türkiye saatine göredir.
          </p>
        </div>
      </div>

      {/* Filtre çubuğu */}
      <div className="filter-bar">
        <select
          className="filter-select"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          title="Hareket türü"
        >
          {ACTIVITY_FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.key === "all" ? "Tüm hareketler" : f.label}
            </option>
          ))}
        </select>
        <select
          className="filter-select"
          value={range}
          onChange={(e) => setRange(e.target.value)}
          title="Tarih aralığı"
        >
          {RANGES.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label}
            </option>
          ))}
        </select>
        <button
          className="chip"
          onClick={exportCsv}
          disabled={exporting || loading || rows.length === 0}
          title="Filtreye uyan hareketleri CSV olarak indir"
        >
          ⬇ {exporting ? "Hazırlanıyor…" : "CSV indir"}
        </button>
        <button className="chip" onClick={() => load()} disabled={loading} title="Yenile">
          ↻ Yenile
        </button>
        {hasActiveFilters && (
          <button className="chip clear" onClick={resetFilters}>
            ✕ Temizle
          </button>
        )}
      </div>

      <div className="result-meta">
        {loading ? (
          <span>Yükleniyor…</span>
        ) : rows.length === 0 ? (
          <span>Kayıt bulunamadı.</span>
        ) : (
          <span>
            {rangeStart}–{rangeEnd}
            {hasNext ? "+" : ""} gösteriliyor ({rangeLabel.toLocaleLowerCase("tr-TR")})
          </span>
        )}
      </div>

      {/* Tablo */}
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr className="skeleton" key={i}>
                    {COLUMNS.map((c) => (
                      <td key={c.key}>
                        <div className="skel-bar" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td className="dt-empty" colSpan={COLUMNS.length}>
                    {hasActiveFilters ? "Filtrelere uyan hareket yok." : "Bu aralıkta hareket yok."}
                  </td>
                </tr>
              ) : (
                rows.map((e) => {
                  const k = eventKind(e.kind);
                  const st = signed(e.stamps_delta);
                  const rw = signed(e.rewards_delta);
                  return (
                    <tr key={e.id}>
                      <td className="dt-primary">
                        <div className="dt-name">{e.customer || "Müşteri"}</div>
                        <div className="dt-sub">{e.member_code ? `#${e.member_code}` : "—"}</div>
                      </td>
                      <td data-label="Hareket">
                        <div className="dt-name">
                          <span aria-hidden="true">{k.icon}</span> {e.title || k.label}
                        </div>
                        <div className="dt-sub">
                          {k.label}
                          {e.description ? ` · ${e.description}` : ""}
                        </div>
                      </td>
                      <td className="dt-num" data-label="Yaprak">
                        {st ?? <span className="dt-sub">—</span>}
                      </td>
                      <td data-label="Ücretsiz">
                        {rw ? (
                          <span className="pill free">{rw}</span>
                        ) : (
                          <span className="dt-sub">—</span>
                        )}
                      </td>
                      <td data-label="Personel">{e.staff || <span className="dt-sub">—</span>}</td>
                      <td className="dt-sub" data-label="Zaman">
                        {new Date(e.created_at).toLocaleString("tr-TR", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Europe/Istanbul",
                        })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sayfalama */}
      {(page > 0 || hasNext) && (
        <div className="pagination">
          <button
            className="page-btn"
            disabled={page === 0 || loading}
            onClick={() => setPage(0)}
            title="İlk sayfa"
          >
            «
          </button>
          <button
            className="page-btn"
            disabled={page === 0 || loading}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ‹ Önceki
          </button>
          <span className="page-info">{page + 1}. sayfa</span>
          <button
            className="page-btn"
            disabled={!hasNext || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Sonraki ›
          </button>
        </div>
      )}
    </div>
  );
}
