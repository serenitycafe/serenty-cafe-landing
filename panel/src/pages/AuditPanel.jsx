import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ScrollText } from "lucide-react";
import { supabase } from "../lib/supabase";
import { fetchProfileNames, useAsync, useDebounced } from "../lib/hooks";
import { dayEndIso, dayStartIso, fmtDateTime, todayYmd, ymdAdd } from "../lib/format";
import { Empty, ErrorBox, Loading, PageHead } from "../components/ui.jsx";

const PAGE = 50;
const ACTION_LABELS = {
  insert: "Ekleme",
  update: "Güncelleme",
  delete: "Silme",
  adjust_loyalty: "Yaprak / kahve düzeltme",
  give_coupon: "Kupon tanımlama",
  user_activate: "Hesap aktifleştirme",
  user_deactivate: "Hesap pasifleştirme",
  set_role: "Rol değişikliği",
  set_permissions: "Yetki değişikliği",
  feedback_reply: "Görüş yanıtı",
  staff_add_stamps: "Üye numarasıyla yaprak",
  staff_redeem_reward: "Üye numarasıyla ücretsiz kahve",
  staff_use_coupon: "Kupon kullandırma",
  award_game_winners: "Oyun ödülleri",
  panel_user_create: "Panel kullanıcısı oluşturma",
  panel_user_reset_password: "Şifre sıfırlama",
  user_delete: "Hesap silme",
};

export default function AuditPanel() {
  const [action, setAction] = useState("");
  const [target, setTarget] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState(ymdAdd(todayYmd(), -6));
  const [to, setTo] = useState(todayYmd());
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState({});
  const dTarget = useDebounced(target.trim(), 400);

  useEffect(() => setPage(0), [action, dTarget, actor, from, to]);

  // Filtre seçenekleri: son kayıtlardaki işlemler ve kişiler.
  const opts = useAsync(async () => {
    const { data } = await supabase.from("admin_audit_log").select("action, actor_id").order("created_at", { ascending: false }).limit(1000);
    const actions = [...new Set((data || []).map((r) => r.action))].sort();
    const actorIds = [...new Set((data || []).map((r) => r.actor_id).filter(Boolean))];
    const found = actorIds.length ? await fetchProfileNames(actorIds).catch(() => ({})) : {};
    const names = Object.fromEntries(Object.entries(found).filter(([, v]) => v).map(([id, v]) => [id, v.name || v.member_code || id.slice(0, 8)]));
    return { actions, actorIds, names };
  }, []);

  const q = useAsync(async () => {
    let query = supabase
      .from("admin_audit_log")
      .select("id, actor_id, action, target_type, target_id, details, created_at", { count: "exact" })
      .gte("created_at", dayStartIso(from))
      .lte("created_at", dayEndIso(to))
      .order("created_at", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (action) query = query.eq("action", action);
    if (actor) query = query.eq("actor_id", actor);
    if (dTarget) query = query.or(`target_type.ilike.%${dTarget.replace(/[%,()]/g, "")}%,target_id.ilike.%${dTarget.replace(/[%,()]/g, "")}%`);
    const { data, error, count } = await query;
    if (error) throw error;
    const UUID = /^[0-9a-f-]{36}$/i;
    const ids = (data || []).flatMap((r) => [r.actor_id, r.target_type === "profile" && UUID.test(r.target_id || "") ? r.target_id : null]);
    const found = await fetchProfileNames(ids).catch(() => ({}));
    const pageNames = Object.fromEntries(Object.entries(found).filter(([, v]) => v).map(([id, v]) => [id, v.name || v.member_code || id.slice(0, 8)]));
    return { rows: data || [], total: count || 0, names: pageNames };
  }, [action, actor, dTarget, from, to, page]);

  const names = { ...(opts.data?.names || {}), ...(q.data?.names || {}) };
  const rows = q.data?.rows || [];
  const pages = Math.max(1, Math.ceil((q.data?.total || 0) / PAGE));

  return (
    <div className="wrap wide">
      <PageHead icon={ScrollText} title="Denetim kaydı" sub="Panelde ve sunucuda yapılan yönetim işlemleri. Kayıtlar değiştirilemez." />
      <div className="filter-bar">
        <select className="filter-select" value={action} onChange={(e) => setAction(e.target.value)} aria-label="İşlem">
          <option value="">Tüm işlemler</option>
          {(opts.data?.actions || []).map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a] || a}
            </option>
          ))}
        </select>
        <select className="filter-select" value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Kişi">
          <option value="">Tüm kişiler</option>
          {(opts.data?.actorIds || []).map((id) => (
            <option key={id} value={id}>
              {names[id] || id.slice(0, 8)}
            </option>
          ))}
        </select>
        <input className="search" type="search" placeholder="Hedef (tablo ya da kimlik)…" aria-label="Hedef ara" value={target} onChange={(e) => setTarget(e.target.value)} />
        <label className="inline-field">
          <span>Başlangıç</span>
          <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="inline-field">
          <span>Bitiş</span>
          <input type="date" value={to} min={from} max={todayYmd()} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
      </div>
      <div className="result-meta">{q.loading ? "Yükleniyor…" : `${q.data?.total ?? 0} kayıt`}</div>
      <ErrorBox error={q.error} onRetry={q.reload} />
      {q.loading && !q.data ? (
        <Loading />
      ) : !rows.length ? (
        <Empty icon="📜">Bu aralıkta kayıt yok.</Empty>
      ) : (
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  <th aria-label="Ayrıntı" />
                  <th>Zaman</th>
                  <th>Kişi</th>
                  <th>İşlem</th>
                  <th>Hedef</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isOpen = !!open[r.id];
                  const hasDetails = r.details && Object.keys(r.details).length > 0;
                  return (
                    <Fragment key={r.id}>
                      <tr className={hasDetails ? "clickable" : ""} onClick={() => hasDetails && setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))}>
                        <td className="expand-td">
                          {hasDetails && (
                            <button type="button" className="icon-btn" aria-expanded={isOpen} aria-label="Ayrıntıyı göster" onClick={(e) => { e.stopPropagation(); setOpen((o) => ({ ...o, [r.id]: !o[r.id] })); }}>
                              {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </button>
                          )}
                        </td>
                        <td className="dt-sub" data-label="Zaman">{fmtDateTime(r.created_at)}</td>
                        <td data-label="Kişi">{r.actor_id ? names[r.actor_id] || <code>{r.actor_id.slice(0, 8)}</code> : <span className="dim">Sistem</span>}</td>
                        <td data-label="İşlem">{ACTION_LABELS[r.action] || r.action}</td>
                        <td data-label="Hedef">
                          <code>{r.target_type}</code>
                          {r.target_id && <span className="dt-sub">{names[r.target_id] ? `${names[r.target_id]} · ` : ""}{r.target_id}</span>}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="detail-row">
                          <td colSpan={5}>
                            <pre className="json-view">{JSON.stringify(r.details, null, 2)}</pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {pages > 1 && (
        <div className="pagination">
          <button type="button" className="page-btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            ‹ Geri
          </button>
          <span className="page-info">
            {page + 1} / {pages}
          </span>
          <button type="button" className="page-btn" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
            İleri ›
          </button>
        </div>
      )}
    </div>
  );
}
