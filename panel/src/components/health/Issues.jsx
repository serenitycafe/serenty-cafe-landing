import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { SeverityPill, StatusPill, Table } from "./ui.jsx";
import { issuePath } from "./Overview.jsx";
import { STATUS, STATUS_KEYS, arr, catLabel, fmt, fmtRel, kindLabel, platLabel, useRpc } from "./util";

// Hatalar — app_health_issues(p, p_sort, p_limit, p_offset); sunucu sayfalama.
// Varsayılan yalnız kritik + hata; uyarılar önem filtresinden "Uyarı" seçilince.

const PAGE = 25;
const COLS = [
  { key: null, label: "Sorun" },
  { key: "severity", label: "Önem" },
  { key: null, label: "Durum" },
  { key: "events", label: "Olay", right: true },
  { key: "installs", label: "Cihaz", right: true },
  { key: "first_seen", label: "İlk görülme" },
  { key: "last_seen", label: "Son görülme" },
];

export default function Issues({ p, params, setParams }) {
  const navigate = useNavigate();
  const status = params.get("status") || "";
  const sort = params.get("sort") || "last_seen";
  const page = Math.max(0, Number(params.get("page")) || 0);
  const qParam = params.get("q") || "";
  const [qInput, setQInput] = useState(qParam);

  // Arama: yazmayı bitirince (350 ms) sorgula
  useEffect(() => {
    if (qInput === qParam) return undefined;
    const t = setTimeout(() => setParams({ q: qInput.trim(), page: "" }), 350);
    return () => clearTimeout(t);
  }, [qInput, qParam, setParams]);
  useEffect(() => setQInput(qParam), [qParam]);

  const q = useRpc(
    "app_health_issues",
    { p: { ...p, ...(status ? { status } : {}), ...(qParam ? { q: qParam } : {}) }, p_sort: sort, p_limit: PAGE, p_offset: page * PAGE },
    "Hata listesi",
  );
  const rows = arr(q.data?.rows);
  const total = Number(q.data?.total) || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      <div className="filter-bar">
        <label className="ah-search">
          <Search size={16} aria-hidden="true" />
          <input
            className="search"
            type="search"
            placeholder="Başlık, modül ya da dosya ara…"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            aria-label="Hata ara"
          />
        </label>
      </div>
      <div className="filter-bar ah-chips" role="group" aria-label="Durum">
        <button className={"chip" + (!status ? " on" : "")} onClick={() => setParams({ status: "", page: "" })}>
          Tümü
        </button>
        {STATUS_KEYS.map((s) => (
          <button key={s} className={"chip" + (status === s ? " on" : "")} onClick={() => setParams({ status: s, page: "" })}>
            {STATUS[s].label}
          </button>
        ))}
      </div>

      <Table
        minWidth={820}
        head={COLS.map((c) => (
          <th
            key={c.label}
            className={(c.key ? "sortable " : "") + (c.right ? "ah-r" : "")}
            onClick={c.key ? () => setParams({ sort: c.key, page: "" }) : undefined}
            aria-sort={c.key && sort === c.key ? "descending" : undefined}
          >
            {c.label}
            {c.key && sort === c.key && <span className="sort-ind">↓</span>}
          </th>
        ))}
      >
        {q.loading && !q.data ? (
          <tr>
            <td colSpan={COLS.length} className="dt-empty">Yükleniyor…</td>
          </tr>
        ) : q.missing || (!rows.length && !q.loading) ? (
          <tr>
            <td colSpan={COLS.length} className="dt-empty">
              {q.missing ? "Veritabanı fonksiyonu henüz kurulmamış." : "Bu aralıkta gerçek sorun yok"}
            </td>
          </tr>
        ) : (
          rows.map((g) => (
            <tr key={g.id} className="ah-click" onClick={() => navigate(issuePath(g.id))}>
              <td className="ah-issue-cell">
                <a
                  href={issuePath(g.id)}
                  className="ah-link dt-name"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(issuePath(g.id));
                  }}
                >
                  {g.title || "(başlıksız)"}
                </a>
                <div className="dt-sub">
                  {kindLabel(g.kind)} · {catLabel(g.category)}
                  {g.module ? ` · ${g.module}` : ""}
                  {arr(g.platforms).length ? ` · ${arr(g.platforms).map(platLabel).join(", ")}` : ""}
                  {g.last_app_version ? ` · v${g.last_app_version}` : ""}
                </div>
                {g.top_frame && <div className="ah-frame">{g.top_frame}</div>}
              </td>
              <td><SeverityPill severity={g.severity} /></td>
              <td><StatusPill status={g.status} /></td>
              <td className="ah-r dt-num">
                {fmt(g.events)}
                <div className="dt-sub">toplam {fmt(g.events_total)}</div>
              </td>
              <td className="ah-r dt-num">
                {fmt(g.installs)}
                {g.users > 0 && <div className="dt-sub">{fmt(g.users)} kullanıcı</div>}
              </td>
              <td className="ah-nowrap">{fmtRel(g.first_seen)}</td>
              <td className="ah-nowrap">{fmtRel(g.last_seen)}</td>
            </tr>
          ))
        )}
      </Table>

      {total > 0 && (
        <div className="ah-pager">
          <span className="count">
            {fmt(page * PAGE + 1)}–{fmt(Math.min(total, (page + 1) * PAGE))} / {fmt(total)} sorun
          </span>
          <button className="mini-btn" disabled={page <= 0} onClick={() => setParams({ page: page - 1 ? String(page - 1) : "" })}>
            ‹ Önceki
          </button>
          <button className="mini-btn" disabled={page + 1 >= pages} onClick={() => setParams({ page: String(page + 1) })}>
            Sonraki ›
          </button>
        </div>
      )}
    </>
  );
}
