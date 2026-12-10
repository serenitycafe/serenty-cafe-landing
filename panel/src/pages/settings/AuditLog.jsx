import { Fragment, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { fetchProfileNames, useAsync, useDebounced } from "../../lib/hooks";
import { dayEndIso, dayStartIso, fmtDateTime, todayYmd, ymdAdd } from "../../lib/format";
import { itemText } from "../../lib/loyaltyItem";

// Ayarlar → Denetim Kaydı (Serenity ek modülü: audit → admin_audit_log).
// Koordinat'ın tablo / filtre çubuğu / sayfalama diliyle.

const PAGE = 50;
const ACTION_LABELS = {
  insert: "Ekleme",
  update: "Güncelleme",
  delete: "Silme",
  get adjust_loyalty() { return itemText("Yaprak / {urun} düzeltme"); },
  give_coupon: "Kupon tanımlama",
  user_activate: "Hesap aktifleştirme",
  user_deactivate: "Hesap pasifleştirme",
  set_role: "Rol değişikliği",
  set_permissions: "Yetki değişikliği",
  feedback_reply: "Görüş yanıtı",
  staff_add_stamps: "Üye numarasıyla yaprak",
  get staff_redeem_reward() { return itemText("Üye numarasıyla ücretsiz {urun}"); },
  staff_use_coupon: "Kupon kullandırma",
  award_game_winners: "Oyun ödülleri",
  panel_user_create: "Panel kullanıcısı oluşturma",
  panel_user_reset_password: "Şifre sıfırlama",
  user_delete: "Hesap silme",
};

const nameOf = (v, id) => v?.name || v?.member_code || id.slice(0, 8);

export default function AuditLog() {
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
    const { data } = await supabase
      .from("admin_audit_log")
      .select("action, actor_id")
      .order("created_at", { ascending: false })
      .limit(1000);
    const actions = [...new Set((data || []).map((r) => r.action))].sort();
    const actorIds = [...new Set((data || []).map((r) => r.actor_id).filter(Boolean))];
    const found = actorIds.length ? await fetchProfileNames(actorIds).catch(() => ({})) : {};
    const names = Object.fromEntries(Object.entries(found).filter(([, v]) => v).map(([id, v]) => [id, nameOf(v, id)]));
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
    if (dTarget) {
      const t = dTarget.replace(/[%,()]/g, "");
      query = query.or(`target_type.ilike.%${t}%,target_id.ilike.%${t}%`);
    }
    const { data, error, count } = await query;
    if (error) throw error;
    const UUID = /^[0-9a-f-]{36}$/i;
    const ids = (data || []).flatMap((r) => [r.actor_id, r.target_type === "profile" && UUID.test(r.target_id || "") ? r.target_id : null]);
    const found = await fetchProfileNames(ids).catch(() => ({}));
    const names = Object.fromEntries(Object.entries(found).filter(([, v]) => v).map(([id, v]) => [id, nameOf(v, id)]));
    return { rows: data || [], total: count || 0, names };
  }, [action, actor, dTarget, from, to, page]);

  const names = { ...(opts.data?.names || {}), ...(q.data?.names || {}) };
  const rows = q.data?.rows || [];
  // count başlığı okunamazsa (ör. CORS) en az sayfadaki satır kadar say.
  const total = Math.max(q.data?.total || 0, page * PAGE + rows.length);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const hasFilters = action || actor || target;
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Denetim Kaydı</h2>
      </div>
      <p className="hint">Panelde ve sunucuda yapılan yönetim işlemleri. Kayıtlar değiştirilemez ve silinemez.</p>

      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Hedef ara (tablo ya da kimlik)…"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <select className="filter-select" value={action} onChange={(e) => setAction(e.target.value)} title="İşlem filtresi">
          <option value="">Tüm işlemler</option>
          {(opts.data?.actions || []).map((a) => (
            <option key={a} value={a}>
              {ACTION_LABELS[a] || a}
            </option>
          ))}
        </select>
        <select className="filter-select" value={actor} onChange={(e) => setActor(e.target.value)} title="Kişi filtresi">
          <option value="">Tüm kişiler</option>
          {(opts.data?.actorIds || []).map((id) => (
            <option key={id} value={id}>
              {names[id] || id.slice(0, 8)}
            </option>
          ))}
        </select>
        <div className="date-range">
          <label htmlFor="au-from">Tarih</label>
          <input id="au-from" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <span>–</span>
          <input type="date" aria-label="Bitiş" value={to} min={from} max={todayYmd()} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
        {hasFilters && (
          <button
            className="chip clear"
            onClick={() => {
              setAction("");
              setActor("");
              setTarget("");
            }}
          >
            ✕ Temizle
          </button>
        )}
      </div>

      <div className="result-meta">
        {q.loading ? (
          <span>Yükleniyor…</span>
        ) : total === 0 ? (
          <span>Kayıt bulunamadı.</span>
        ) : (
          <span>
            {page * PAGE + 1}–{Math.min(total, page * PAGE + PAGE)} / {total} gösteriliyor
          </span>
        )}
      </div>

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable">
            <thead>
              <tr>
                <th aria-label="Ayrıntı" style={{ width: 36 }} />
                <th>Zaman</th>
                <th>Kişi</th>
                <th>İşlem</th>
                <th>Hedef</th>
              </tr>
            </thead>
            <tbody>
              {q.loading && !q.data ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="skeleton">
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}>
                        <div className="skel-bar" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : q.error ? (
                <tr>
                  <td colSpan={5} className="dt-empty">
                    Kayıtlar alınamadı: {q.error}{" "}
                    <button className="mini-btn" onClick={() => q.reload()}>
                      Tekrar dene
                    </button>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="dt-empty">
                    Bu aralıkta kayıt yok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const isOpen = !!open[r.id];
                  const hasDetails = r.details && Object.keys(r.details).length > 0;
                  return (
                    <Fragment key={r.id}>
                      <tr className={hasDetails ? "st-click" : ""} onClick={() => hasDetails && toggle(r.id)}>
                        <td>
                          {hasDetails && (
                            <button
                              className="st-expand"
                              aria-expanded={isOpen}
                              aria-label="Ayrıntıyı göster"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggle(r.id);
                              }}
                            >
                              {isOpen ? "▾" : "▸"}
                            </button>
                          )}
                        </td>
                        <td className="dt-sub" data-label="Zaman">
                          {fmtDateTime(r.created_at)}
                        </td>
                        <td data-label="Kişi">
                          {r.actor_id ? (
                            <span className="dt-name">{names[r.actor_id] || r.actor_id.slice(0, 8)}</span>
                          ) : (
                            <span className="dt-sub">Sistem</span>
                          )}
                        </td>
                        <td data-label="İşlem">{ACTION_LABELS[r.action] || r.action}</td>
                        <td data-label="Hedef">
                          <code className="st-code">{r.target_type}</code>
                          {r.target_id && (
                            <div className="dt-sub">
                              {names[r.target_id] ? `${names[r.target_id]} · ` : ""}
                              {r.target_id}
                            </div>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="st-detail-row">
                          <td colSpan={5}>
                            <pre className="st-json">{JSON.stringify(r.details, null, 2)}</pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pages > 1 && (
        <div className="pagination">
          <button className="page-btn" disabled={page === 0 || q.loading} onClick={() => setPage(0)} title="İlk sayfa">
            «
          </button>
          <button className="page-btn" disabled={page === 0 || q.loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            ‹ Önceki
          </button>
          <span className="page-info">
            {page + 1} / {pages}
          </span>
          <button className="page-btn" disabled={page >= pages - 1 || q.loading} onClick={() => setPage((p) => p + 1)}>
            Sonraki ›
          </button>
          <button className="page-btn" disabled={page >= pages - 1 || q.loading} onClick={() => setPage(pages - 1)} title="Son sayfa">
            »
          </button>
        </div>
      )}
    </section>
  );
}
