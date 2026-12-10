import { useEffect, useMemo, useState } from "react";
import { Ban, Download, RefreshCw, Search, SlidersHorizontal, Ticket, Trash2, UserCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errText, invokeFn, rpc, unwrap } from "../lib/api";
import { useAsync, useDebounced } from "../lib/hooks";
import { can, isAdmin, usePanelAccess } from "../lib/panelAccess";
import { downloadCsv, fmt, fmtDate, fmtDateTime, fmtRel, fullName } from "../lib/format";
import { CUSTOMER_FILTERS, CUSTOMER_SORTS, eventKind, FEEDBACK_STATUS } from "../lib/constants";
import { useToast } from "../components/Toast.jsx";
import { Drawer, Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Tabs, useConfirm } from "../components/ui.jsx";

const PAGE = 50;

const TIER_COLORS = ["#78936A", "#2D5925", "#C5A46D", "#193B24", "#7A5C28", "#566557"];

export function useTiers() {
  const q = useAsync(async () => unwrap(await supabase.from("tiers").select("id, name, min_coffee, is_active").order("min_coffee")) || [], []);
  return q.data || [];
}

export function TierBadge({ tierId, tiers }) {
  if (!tierId) return <span className="level-badge none">—</span>;
  const i = tiers.findIndex((x) => x.id === tierId);
  const t = tiers[i];
  return (
    <span className="level-badge" style={{ "--lvl": TIER_COLORS[Math.max(0, i) % TIER_COLORS.length] }} title={t ? `${t.name} · ${t.min_coffee}+ kahve` : tierId}>
      <i aria-hidden="true" />
      {t?.name || tierId}
    </span>
  );
}

export default function Customers({ mode = "users" }) {
  const friends = mode === "friends";
  const access = usePanelAccess();
  const tiers = useTiers();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState(friends ? "coffee" : "recent");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState(null);
  const debounced = useDebounced(search.trim(), 350);

  useEffect(() => setPage(0), [debounced, filter, sort]);

  const q = useAsync(
    () => rpc("admin_customers", { p_search: debounced || null, p_filter: filter, p_sort: sort, p_limit: PAGE, p_offset: page * PAGE }),
    [debounced, filter, sort, page],
  );
  const rows = q.data?.rows || [];
  const total = q.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  function exportCsv() {
    downloadCsv(`serenity-musteriler-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
      { label: "Ad", value: (r) => fullName(r) },
      { label: "E-posta", key: "email" },
      { label: "Telefon", key: "phone" },
      { label: "Üye no", key: "member_code" },
      { label: "Seviye", value: (r) => tiers.find((t) => t.id === r.tier)?.name || r.tier || "" },
      { label: "Yaprak", key: "stamps" },
      { label: "Ücretsiz kahve", key: "rewards" },
      { label: "Toplam kahve", key: "total_coffee" },
      { label: "Son alışveriş", value: (r) => (r.last_purchase_at ? fmtDateTime(r.last_purchase_at) : "") },
      { label: "Katılım", value: (r) => fmtDate(r.created_at) },
      { label: "Pazarlama izni", value: (r) => (r.marketing_consent_at ? "evet" : "hayır") },
      { label: "Aktif", value: (r) => (r.is_active ? "evet" : "hayır") },
    ]);
  }

  return (
    <div className="wrap wide">
      <PageHead
        title={friends ? "Kahve Dostları" : "Kullanıcılar"}
        sub={
          friends
            ? "Huzur Kartı sahipleri, en çok kahve içenden başlayarak. Satıra tıklayınca yaprak geçmişi, kuponlar ve düzeltme işlemleri açılır."
            : "Uygulamaya kayıtlı tüm hesaplar. Ad, e-posta, telefon ya da 6 haneli üye numarasıyla ara; satıra tıklayınca hesap ayrıntıları açılır."
        }
      />

      <div className="filter-bar">
        <div className="search-box">
          <Search size={16} aria-hidden="true" />
          <input className="search" type="search" placeholder="Ad, e-posta, telefon, üye no…" aria-label="Müşteri ara" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="filter-select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtre">
          {CUSTOMER_FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
        <select className="filter-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sıralama">
          {CUSTOMER_SORTS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
        <button type="button" className="btn-secondary" onClick={exportCsv} disabled={!rows.length}>
          <Download size={15} aria-hidden="true" /> CSV indir
        </button>
        <button type="button" className="btn-secondary icon-only" onClick={() => q.reload()} disabled={q.loading} aria-label="Yenile" title="Yenile">
          <RefreshCw size={15} className={q.loading ? "spin" : ""} aria-hidden="true" />
        </button>
      </div>
      <div className="result-meta">{q.loading ? "Yükleniyor…" : `${fmt(total)} kişi`}</div>
      <ErrorBox error={q.error} onRetry={q.reload} />

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable">
            <thead>
              <tr>
                <th>Üye no</th>
                <th>Müşteri</th>
                <th>Seviye</th>
                <th className="num">Yaprak</th>
                <th className="num">Ücretsiz kahve</th>
                <th className="num">Toplam kahve</th>
                <th>Son alışveriş</th>
                <th>Durum</th>
                <th className="actions-th">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {q.loading && !q.data ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="skeleton">
                    {Array.from({ length: 9 }).map((__, j) => (
                      <td key={j}>
                        <div className="skel-bar" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="dt-empty">
                    Sonuç yok.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className={"clickable" + (r.is_active ? "" : " inactive")} onClick={() => setOpenId(r.id)}>
                    <td className="dt-id mono" data-label="Üye no">{r.member_code}</td>
                    <td className="dt-primary">
                      <button type="button" className="link-btn dt-name" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>
                        {fullName(r)}
                      </button>
                      <div className="dt-sub">{[r.email, r.phone].filter(Boolean).join(" • ") || "—"}</div>
                    </td>
                    <td data-label="Seviye">
                      <TierBadge tierId={r.tier} tiers={tiers} />
                    </td>
                    <td className="num" data-label="Yaprak">{r.stamps}</td>
                    <td className="num" data-label="Ücretsiz kahve">{r.rewards > 0 ? <Pill cls="accent">{r.rewards}</Pill> : 0}</td>
                    <td className="num" data-label="Toplam kahve">{r.total_coffee}</td>
                    <td className="dt-sub" data-label="Son alışveriş">{r.last_purchase_at ? fmtRel(r.last_purchase_at) : "—"}</td>
                    <td data-label="Durum">
                      <span className="pill-row">
                        {!r.is_active && <Pill cls="danger">Pasif</Pill>}
                        {r.role !== "customer" && <Pill cls="info">{r.role === "admin" ? "Yönetici" : "Personel"}</Pill>}
                        {r.is_active && r.role === "customer" && <Pill cls="neutral">Aktif</Pill>}
                        {r.marketing_consent_at && <Pill cls="ok" title="Pazarlama (ticari ileti) izni var">İzinli</Pill>}
                      </span>
                    </td>
                    <td className="dt-actions-cell">
                      <div className="dt-actions">
                        <button type="button" className="mini-btn" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>
                          <SlidersHorizontal size={13} aria-hidden="true" /> Yönet
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {total > PAGE && (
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

      {openId && (
        <CustomerDrawer
          id={openId}
          tiers={tiers}
          canEdit={can(access, "customers", true)}
          admin={isAdmin(access)}
          onClose={() => setOpenId(null)}
          onChanged={() => q.reload({ silent: true })}
        />
      )}
    </div>
  );
}

function CustomerDrawer({ id, tiers, canEdit, admin, onClose, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState("events");
  const [adjust, setAdjust] = useState(false);
  const [giveCoupon, setGiveCoupon] = useState(false);
  const q = useAsync(() => rpc("admin_customer_detail", { p_user: id }), [id]);
  const d = q.data;
  const p = d?.profile;
  const a = d?.account;

  async function toggleActive() {
    if (p.is_active) {
      const res = await confirm({
        title: "Hesabı pasifleştir",
        body: (
          <>
            <b>{fullName(p)}</b> uygulamada işlem yapamayacak (QR okutma, çark, hediye, oyun…). Verileri silinmez; dilediğin zaman yeniden aktifleştirebilirsin.
          </>
        ),
        input: "textarea",
        inputLabel: "Sebep (denetim kaydına yazılır)",
        confirmLabel: "Pasifleştir",
        danger: true,
      });
      if (!res) return;
      try {
        await rpc("admin_set_user_active", { p_user: id, p_active: false, p_reason: res.value || null });
        toast.success("Hesap pasifleştirildi.");
        q.reload({ silent: true });
        onChanged();
      } catch (e) {
        toast.error(errText(e));
      }
    } else {
      if (!(await confirm({ title: "Hesabı aktifleştir", body: <>{fullName(p)} yeniden uygulamayı kullanabilecek.</>, confirmLabel: "Aktifleştir" }))) return;
      try {
        await rpc("admin_set_user_active", { p_user: id, p_active: true, p_reason: null });
        toast.success("Hesap aktifleştirildi.");
        q.reload({ silent: true });
        onChanged();
      } catch (e) {
        toast.error(errText(e));
      }
    }
  }

  async function deleteUser() {
    const ok = await confirm({
      title: "Kullanıcıyı kalıcı olarak sil",
      body: (
        <>
          <b>{fullName(p)}</b> ({p.email || p.member_code}) hesabı; yaprakları, ücretsiz kahveleri, kuponları ve mesajlarıyla birlikte <b>kalıcı olarak</b> silinir. Bu işlem geri alınamaz.
        </>
      ),
      requireText: "SİL",
      confirmLabel: "Kalıcı olarak sil",
      danger: true,
    });
    if (!ok) return;
    try {
      await invokeFn("panel-users", { action: "delete_user", user_id: id });
      toast.success("Kullanıcı silindi.");
      onChanged();
      onClose();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <Drawer
      title={p ? fullName(p) : "Müşteri"}
      sub={p ? `Üye no ${p.member_code} · ${p.email || p.phone || "iletişim yok"}` : null}
      onClose={onClose}
      footer={
        p && (
          <>
            <button type="button" className="btn-primary" disabled={!canEdit} onClick={() => setAdjust(true)}>
              <SlidersHorizontal size={15} aria-hidden="true" /> Yaprak / kahve düzelt
            </button>
            <button type="button" className="btn-secondary" disabled={!canEdit || !p.is_active} onClick={() => setGiveCoupon(true)}>
              <Ticket size={15} aria-hidden="true" /> Kupon tanımla
            </button>
            <button type="button" className="btn-secondary" disabled={!canEdit} onClick={toggleActive}>
              {p.is_active ? <Ban size={15} aria-hidden="true" /> : <UserCheck size={15} aria-hidden="true" />} {p.is_active ? "Pasifleştir" : "Aktifleştir"}
            </button>
            {admin && (
              <button type="button" className="btn-danger-ghost" onClick={deleteUser}>
                <Trash2 size={15} aria-hidden="true" /> Sil
              </button>
            )}
          </>
        )
      }
    >
      <ErrorBox error={q.error} onRetry={q.reload} />
      {!d && q.loading ? (
        <Loading />
      ) : d && p ? (
        <>
          <div className="detail-badges">
            <TierBadge tierId={d.tier} tiers={tiers} />
            {!p.is_active && <Pill cls="danger">Pasif{p.deleted_note ? ` — ${p.deleted_note}` : ""}</Pill>}
            {p.role !== "customer" && <Pill cls="info">{p.role === "admin" ? "Yönetici" : "Personel"}</Pill>}
            {p.marketing_consent_at ? <Pill cls="ok">Pazarlama izni var</Pill> : <Pill cls="neutral">Pazarlama izni yok</Pill>}
          </div>

          <div className="mini-stats">
            <div><b>{a?.stamps ?? 0}</b><span>Yaprak</span></div>
            <div><b>{a?.rewards ?? 0}</b><span>Ücretsiz kahve</span></div>
            <div><b>{a?.total_coffee ?? 0}</b><span>Toplam kahve</span></div>
            <div><b>{a?.rewards_redeemed ?? 0}</b><span>Kullanılan kahve</span></div>
            <div><b>{d.gifts?.sent ?? 0} / {d.gifts?.received ?? 0}</b><span>Hediye (gönd./alınan)</span></div>
            <div><b>{d.referrals ?? 0}</b><span>Davet ettiği</span></div>
          </div>

          <dl className="kv">
            <dt>E-posta</dt><dd>{p.email || "—"}</dd>
            <dt>Telefon</dt><dd>{p.phone || "—"}</dd>
            <dt>Doğum tarihi</dt><dd>{p.birth_date ? fmtDate(p.birth_date) : "—"}</dd>
            <dt>Katılım</dt><dd>{fmtDateTime(p.created_at)}</dd>
            <dt>Son görülme</dt><dd>{p.last_seen_at ? fmtRel(p.last_seen_at) : "—"}</dd>
            <dt>Son alışveriş</dt><dd>{a?.last_purchase_at ? fmtRel(a.last_purchase_at) : "—"}</dd>
            <dt>Davet kodu</dt><dd className="mono">{p.invite_code}</dd>
            <dt>Davet eden</dt><dd>{d.referred_by?.name || "—"}</dd>
            <dt>Push cihazı</dt><dd>{d.push_devices ?? 0}</dd>
            <dt>Pazarlama izni</dt><dd>{p.marketing_consent_at ? fmtDate(p.marketing_consent_at) : "Yok"}</dd>
            <dt>Sözleşme</dt><dd>{p.terms_version ? `${p.terms_version} · ${fmtDate(p.terms_accepted_at)}` : "—"}</dd>
            <dt>Liderlik tablosu</dt><dd>{p.show_on_leaderboard ? "Adı görünür" : "Gizli (“Serenity üyesi”)"}</dd>
          </dl>

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: "events", label: `Hareketler (${d.events?.length || 0})` },
              { key: "coupons", label: `Kuponlar (${d.coupons?.length || 0})` },
              { key: "games", label: `Oyunlar (${d.games?.length || 0})` },
              { key: "feedback", label: `Görüşler (${d.feedback?.length || 0})` },
            ]}
          />
          {tab === "events" &&
            (d.events?.length ? (
              <ul className="timeline">
                {d.events.map((e) => {
                  const k = eventKind(e.kind);
                  return (
                    <li key={e.id}>
                      <span className="tl-ic" aria-hidden="true">{k.icon}</span>
                      <span className="tl-main">
                        <b>{e.title}</b>
                        <small>
                          {k.label}
                          {e.description ? ` · ${e.description}` : ""}
                        </small>
                      </span>
                      <span className="tl-meta">
                        {[
                          e.stamps_delta ? `${e.stamps_delta > 0 ? "+" : ""}${e.stamps_delta} yaprak` : null,
                          e.rewards_delta ? `${e.rewards_delta > 0 ? "+" : ""}${e.rewards_delta} kahve` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        <small>{fmtRel(e.created_at)}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty icon="🍃">Hareket yok.</Empty>
            ))}
          {tab === "coupons" &&
            (d.coupons?.length ? (
              <ul className="simple-list">
                {d.coupons.map((c) => {
                  const expired = !c.used_at && new Date(c.expires_at) <= new Date();
                  return (
                    <li key={c.id}>
                      <span className="sl-main">
                        <b>{c.title}</b>
                        <small>
                          {c.value} · {c.source === "admin" ? "panelden tanımlandı" : "çarktan"} · {fmtDate(c.won_at)}
                        </small>
                      </span>
                      <span className="sl-meta">
                        {c.used_at ? <Pill cls="neutral">Kullanıldı</Pill> : expired ? <Pill cls="danger">Süresi doldu</Pill> : <Pill cls="ok">Geçerli</Pill>}
                        <small>{c.used_at ? fmtRel(c.used_at) : `son gün ${fmtDate(c.expires_at)}`}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty icon="🎟️">Kupon yok.</Empty>
            ))}
          {tab === "games" &&
            (d.games?.length ? (
              <ul className="simple-list">
                {d.games.map((g) => (
                  <li key={g.game_id + g.month}>
                    <span className="sl-main">
                      <b>{g.game_id}</b>
                      <small>{fmtDate(g.month, { day: undefined })}</small>
                    </span>
                    <span className="sl-meta">
                      En iyi {fmt(g.best)}
                      <small>{fmt(g.plays)} oyun</small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="🎮">Oyun skoru yok.</Empty>
            ))}
          {tab === "feedback" &&
            (d.feedback?.length ? (
              <ul className="simple-list">
                {d.feedback.map((t) => (
                  <li key={t.id}>
                    <span className="sl-main">
                      <b>{"🍃".repeat(t.rating)} {t.rating}/5</b>
                    </span>
                    <span className="sl-meta">
                      <Pill cls={FEEDBACK_STATUS[t.status]?.cls}>{FEEDBACK_STATUS[t.status]?.label}</Pill>
                      <small>{fmtRel(t.last_message_at)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="💬">Görüş yok.</Empty>
            ))}
        </>
      ) : null}

      {giveCoupon && p && (
        <CouponModal
          name={fullName(p)}
          userId={id}
          onClose={() => setGiveCoupon(false)}
          onDone={() => {
            setGiveCoupon(false);
            q.reload({ silent: true });
          }}
        />
      )}

      {adjust && p && (
        <AdjustModal
          name={fullName(p)}
          account={a}
          userId={id}
          onClose={() => setAdjust(false)}
          onDone={() => {
            setAdjust(false);
            q.reload({ silent: true });
            onChanged();
          }}
        />
      )}
    </Drawer>
  );
}

function Stepper({ id, label, value, onChange, min, max, hint }) {
  return (
    <Field label={label} id={id} hint={hint}>
      <div className="stepper">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`${label} azalt`}>
          −
        </button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || 0)))} />
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`${label} artır`}>
          +
        </button>
      </div>
    </Field>
  );
}

function AdjustModal({ name, account, userId, onClose, onDone }) {
  const toast = useToast();
  const [stamps, setStamps] = useState(0);
  const [rewards, setRewards] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const changed = stamps || rewards;
  const preview = useMemo(
    () => ({
      stamps: Math.max(0, (account?.stamps || 0) + stamps),
      rewards: Math.max(0, (account?.rewards || 0) + rewards),
    }),
    [account, stamps, rewards],
  );

  async function save() {
    if (!changed) return toast.error("Değişiklik yok.");
    if (note.trim().length < 3) return toast.error("Açıklama notu zorunlu (en az 3 karakter).");
    setBusy(true);
    try {
      await rpc("admin_adjust_loyalty", { p_user: userId, p_stamps: stamps, p_rewards: rewards, p_note: note.trim() });
      toast.success("Hesap güncellendi.");
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Yaprak / ücretsiz kahve düzeltmesi"
      sub={`${name} — değişiklik müşterinin hareket geçmişine ve denetim kaydına yazılır.`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy || !changed || note.trim().length < 3}>
            {busy ? "Kaydediliyor…" : "Uygula"}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Stepper id="adj-stamps" label="Yaprak" value={stamps} onChange={setStamps} min={-100} max={100} hint="Kart dolarsa ücretsiz kahveye çevrilir" />
        <Stepper id="adj-rewards" label="Ücretsiz kahve" value={rewards} onChange={setRewards} min={-20} max={20} hint="Pozitifse müşteriye bildirim gider" />
      </div>
      <div className="balance-preview">
        <span>Yaprak {account?.stamps ?? 0} → <b>{preview.stamps}</b>{stamps > 0 ? " (kart dolarsa kahveye döner)" : ""}</span>
        <span>Ücretsiz kahve {account?.rewards ?? 0} → <b>{preview.rewards}</b></span>
      </div>
      <Field label="Açıklama notu" id="adj-note" required hint="Ör. “Kasa arızası nedeniyle eksik yaprak”. Pozitif kahvede bildirim metni olarak da gider.">
        <textarea id="adj-note" rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}

function CouponModal({ name, userId, onClose, onDone }) {
  const toast = useToast();
  const prizes = useAsync(async () => unwrap(await supabase.from("wheel_prizes").select("id, title, value, valid_days, is_active").order("sort")) || [], []);
  const [prize, setPrize] = useState("");
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const list = prizes.data || [];
  const sel = list.find((x) => x.id === prize);

  async function save() {
    if (!prize) return toast.error("Bir kupon seç.");
    const d = days === "" ? null : Number(days);
    if (d !== null && (!Number.isInteger(d) || d < 1 || d > 90)) return toast.error("Geçerlilik 1–90 gün olmalı.");
    setBusy(true);
    try {
      await rpc("admin_give_coupon", { p_user: userId, p_prize: prize, p_days: d, p_note: note.trim() || null });
      toast.success("Kupon tanımlandı; müşteriye bildirim gitti.");
      onDone();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Kupon tanımla"
      sub={`${name} — örn. şikâyet telafisi. Müşteriye bildirim gider ve denetim kaydına yazılır.`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={busy || !prize}>
            {busy ? "Tanımlanıyor…" : "Tanımla"}
          </button>
        </>
      }
    >
      <ErrorBox error={prizes.error} onRetry={prizes.reload} />
      <Field label="Kupon (çark dilimi)" id="cp-prize" required>
        <select id="cp-prize" value={prize} onChange={(e) => setPrize(e.target.value)}>
          <option value="">Seç…</option>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title} ({x.value}){x.is_active ? "" : " · çarkta pasif"}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Geçerlilik (gün)" id="cp-days" hint={`Boş bırakılırsa ${sel?.valid_days ? `dilimin süresi (${sel.valid_days} gün)` : "wheel.coupon_days ayarı"} kullanılır.`}>
        <input id="cp-days" type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
      <Field label="Not" id="cp-note" hint="İsteğe bağlı; bildirim metnine eklenir.">
        <input id="cp-note" maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Modal>
  );
}
