import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "../lib/supabase";
import { rpc, invokeFn, errText } from "../lib/api";
import { can, isAdmin, usePanelAccess } from "../lib/panelAccess";
import { downloadCsv, fmt, fmtDate, fmtDateTime, fmtRel } from "../lib/format";
import { eventKind, FEEDBACK_STATUS } from "../lib/constants";
import { useStampGoal } from "../lib/useStampGoal";
import { useToast } from "../components/Toast.jsx";
import { fetchCustomers } from "./AdminPanel.jsx";
import { RolesManager, RoleModal, assignCustomerRole, useCustomerRoles } from "../components/CustomerRoles.jsx";
import "../styles/UsersPanel.css";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";

const PAGE_SIZE = 12;

// Hızlı bedava kahve tanımlama miktarları. admin_adjust_loyalty tek seferde
// en çok ±20 ücretsiz kahve / ±100 yaprak kabul eder.
const QUICK_AMOUNTS = [1, 2, 3, 5, 10];
const MAX_REWARD_DELTA = 20;
const MAX_STAMP_DELTA = 100;

// Seviye ikonları (tiers.icon — Seviyeler sayfasındaki ikon anahtarları).
const TIER_ICON_EMOJI = {
  sprout: "🌱",
  leaf: "🍃",
  leaves: "🌿",
  tree: "🌳",
  "pine-tree": "🌲",
  flower: "🌸",
  coffee: "☕",
  star: "⭐",
  crown: "👑",
  gem: "💎",
  award: "🏅",
  trophy: "🏆",
  sparkles: "✨",
};
const tierEmoji = (t) => TIER_ICON_EMOJI[t?.icon] || "🏷️";

// Segment filtresi (admin_customers p_filter). Koordinat'ın "Rol" filtresinin
// yerini alır — Serenity'de müşteri rolleri yok. RPC tek filtre aldığı için
// segment / durum / ücretsiz hakkı filtreleri birbirini dışlar.
const SEGMENTS = [
  { key: "all", label: "Tüm müşteriler" },
  { key: "active", label: "Son 30 günde gelen" },
  { key: "inactive_14", label: "14+ gündür gelmeyen" },
  { key: "new_7", label: "Son 7 günde katılan" },
  { key: "birthday", label: "Bu ay doğum günü" },
  { key: "marketing", label: "Pazarlama izni veren" },
  { key: "staff", label: "Panel kullanıcıları" },
];

// Sıralanabilir tablo kolonları.
//
// Sıralama SUNUCUDA (admin_customers p_sort) yapılıyor çünkü tablo sayfalanmış.
// `sort`: RPC anahtarı, `nativeDir`: RPC'nin o anahtardaki yönü (ters yön
// fetchCustomers'ta sondan okunarak elde edilir). Seviye toplam kahveden
// hesaplandığı için kahve sayısıyla sıralanır. Üye no, ücretsiz kahve ve durum
// için RPC'de sıralama yok.
const COLUMNS = [
  { key: "member_code", label: "Üye No", sortable: false },
  { key: "name", label: "Müşteri", sortable: true, sort: "name", nativeDir: "asc" },
  // Koordinat "Rol" kolonu: rol rozeti + efektif seviye (kahve / rol / kişiye özel / öğrenci).
  { key: "custom_role", label: "Rol", sortable: true, sort: "role", nativeDir: "asc" },
  { key: "total_coffee", label: "Toplam", sortable: true, sort: "coffee", nativeDir: "desc" },
  { key: "free", label: "Ücretsiz", sortable: false },
  { key: "status", label: "Durum", sortable: false },
  { key: "actions", label: "İşlemler", sortable: false },
];

function displayName(u) {
  const n = `${u.first_name || ""} ${u.last_name || ""}`.trim();
  return n || u.email || "İsimsiz";
}
function freeOf(u) {
  return Math.max(0, u.rewards || 0);
}

export default function UsersPanel() {
  const item = useLoyaltyItem();
  // Yaprak hedefi panel ayarından (loyalty.stamp_goal) — bkz. useStampGoal.
  const STAMP_GOAL = useStampGoal();
  const access = usePanelAccess();
  const canEdit = can(access, "customers", true);
  const admin = isAdmin(access);
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // filtre/arama durumu
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortCol, setSortCol] = useState("created_at"); // varsayılan: en yeni kayıt
  const [sortDir, setSortDir] = useState("desc");
  const [segment, setSegment] = useState("all");
  const [onlyFree, setOnlyFree] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all"); // all | passive
  const [page, setPage] = useState(0);

  // aksiyon modalı: { user, mode: 'free' | 'coupon' } · detay çekmecesi: kullanıcı id
  const [modal, setModal] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const channelRef = useRef(null);
  const toast = useToast();

  // SEVİYELER — tiers tablosundan (Seviyeler & Rozetler sayfasından yönetiliyor).
  // admin_customers her satıra `tier` (seviye id) ekliyor; ad/ikon buradan.
  const [tiers, setTiers] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("tiers")
        .select("id, name, min_coffee, icon, is_active, discount, color, is_student")
        .order("min_coffee", { ascending: true });
      if (cancelled || error || !Array.isArray(data)) return;
      setTiers(data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const tierOf = (id) => tiers.find((t) => t.id === id) || null;

  // MÜŞTERİ ROLLERİ (Koordinat "Roller") — components/CustomerRoles.jsx.
  // Rol tanımı discounts, rol atama customers ya da discounts düzenleme yetkisi ister.
  const { roles, loadRoles, tierOptions } = useCustomerRoles(tiers);
  const [roleFilter, setRoleFilter] = useState(""); // "" = tümü, "__none" = rolsüz
  const canRoles = can(access, "discounts", true);
  const canAssignRole = can(access, ["customers", "discounts"], true);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, sortCol, sortDir, segment, onlyFree, statusFilter, roleFilter]);

  const filter = roleFilter ? `role:${roleFilter === "__none" ? "" : roleFilter}` : onlyFree ? "reward" : statusFilter === "passive" ? "disabled" : segment;

  const load = useCallback(async () => {
    setLoading(true);
    const col = COLUMNS.find((c) => c.key === sortCol);
    try {
      const { rows, total: t } = await fetchCustomers({
        search: debouncedQuery,
        filter,
        sort: col?.sort || "recent",
        reverse: !!col?.sort && sortDir !== col.nativeDir,
        page,
        pageSize: PAGE_SIZE,
      });
      setUsers(rows);
      setTotal(t);
    } catch (error) {
      console.error(error);
      toast.error("Kullanıcılar yüklenemedi: " + errText(error));
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, sortCol, sortDir, filter, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: görünen satırın sadakat hesabı güncellenirse yerinde tazele.
  useEffect(() => {
    channelRef.current = supabase
      .channel("users-loyalty")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "loyalty_accounts" },
        (payload) => {
          const a = payload.new;
          if (!a?.user_id) return;
          setUsers((prev) => {
            const idx = prev.findIndex((x) => x.id === a.user_id);
            if (idx === -1) return prev;
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              stamps: a.stamps,
              rewards: a.rewards,
              total_coffee: a.total_coffee,
              rewards_redeemed: a.rewards_redeemed,
              last_purchase_at: a.last_purchase_at,
            };
            return copy;
          });
        }
      )
      .subscribe();
    return () => {
      if (channelRef.current) supabase.removeChannel(channelRef.current);
    };
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, (page + 1) * PAGE_SIZE);
  const hasActiveFilters =
    onlyFree || segment !== "all" || debouncedQuery || statusFilter !== "all" || !!roleFilter;

  function toggleSort(col) {
    const c = COLUMNS.find((x) => x.key === col);
    if (!c?.sortable) return;
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir(c.nativeDir || "desc");
    }
  }

  // admin_customers tek filtre alır → filtreler birbirini dışlar.
  function pickSegment(v) {
    setSegment(v);
    if (v !== "all") {
      setRoleFilter("");
      setOnlyFree(false);
      setStatusFilter("all");
    }
  }
  function pickStatus(v) {
    setStatusFilter(v);
    if (v !== "all") {
      setRoleFilter("");
      setOnlyFree(false);
      setSegment("all");
    }
  }
  function toggleFree() {
    setOnlyFree((v) => {
      if (!v) {
        setSegment("all");
        setStatusFilter("all");
        setRoleFilter("");
      }
      return !v;
    });
  }

  function resetFilters() {
    setQuery("");
    setSortCol("created_at");
    setSortDir("desc");
    setSegment("all");
    setOnlyFree(false);
    setStatusFilter("all");
    setRoleFilter("");
  }
  function pickRole(v) {
    setRoleFilter(v);
    if (v) {
      setSegment("all");
      setOnlyFree(false);
      setStatusFilter("all");
    }
  }

  function flash(userId) {
    setFlashId(userId);
    setTimeout(() => setFlashId(null), 1500);
  }

  // Yaprak / ücretsiz kahve düzeltmesi (fark olarak). Hareket geçmişine ve
  // denetim kaydına yazılır; pozitif kahvede müşteriye bildirim gider.
  async function adjust(userId, stamps, rewards, note) {
    try {
      await rpc("admin_adjust_loyalty", {
        p_user: userId,
        p_stamps: stamps,
        p_rewards: rewards,
        p_note: note,
      });
    } catch (e) {
      toast.error("Ayarlanamadı: " + errText(e));
      return false;
    }
    toast.success("Hesap güncellendi");
    flash(userId);
    load();
    return true;
  }

  // Elle kupon tanımla (çark diliminden).
  async function giveCoupon(userId, prize, days, note) {
    try {
      await rpc("admin_give_coupon", {
        p_user: userId,
        p_prize: prize,
        p_days: days,
        p_note: note || null,
      });
    } catch (e) {
      toast.error("Kupon tanımlanamadı: " + errText(e));
      return false;
    }
    toast.success("Kupon tanımlandı; müşteriye bildirim gitti");
    flash(userId);
    return true;
  }

  // Rol ata / kaldır (+ opsiyonel kişiye özel seviye). forcedTier: "" = otomatik.
  async function setUserRole(userId, roleName, applyDefault, forcedTier) {
    try {
      toast.success(await assignCustomerRole(userId, roleName, applyDefault, forcedTier));
    } catch (e) {
      toast.error("Rol atanamadı: " + errText(e));
      return false;
    }
    flash(userId);
    load();
    return true;
  }

  // Pasifleştir / aktifleştir.
  async function toggleActive(u) {
    const next = !(u.is_active !== false);
    try {
      await rpc("admin_set_user_active", {
        p_user: u.id,
        p_active: next,
        p_reason: null,
      });
    } catch (e) {
      toast.error("İşlem başarısız: " + errText(e));
      return false;
    }
    toast.success(next ? "Hesap aktifleştirildi" : "Hesap pasifleştirildi");
    flash(u.id);
    load();
    return true;
  }

  // Kalıcı sil (yalnız yönetici — panel-users edge function).
  async function deleteUser(u) {
    if (
      !window.confirm(
        `"${displayName(u)}" kalıcı olarak silinsin mi?\nBu işlem GERİ ALINAMAZ; yaprakları, ${itemText("ücretsiz {urun} hakları")}, kuponları ve mesajları da silinir.`
      )
    )
      return false;
    try {
      await invokeFn("panel-users", { action: "delete_user", user_id: u.id });
    } catch (e) {
      toast.error("Silinemedi: " + errText(e));
      return false;
    }
    toast.success("Kullanıcı silindi");
    load();
    return true;
  }

  function exportCsv() {
    downloadCsv(`serenity-kullanicilar-${new Date().toISOString().slice(0, 10)}.csv`, users, [
      { label: "Üye no", key: "member_code" },
      { label: "Ad", value: (r) => displayName(r) },
      { label: "E-posta", key: "email" },
      { label: "Telefon", key: "phone" },
      { label: "Rol", value: (r) => r.custom_role || "" },
      { label: "Seviye", value: (r) => tierOf(r.tier)?.name || r.tier || "" },
      { label: "Yaprak", key: "stamps" },
      { label: itemText("Ücretsiz {urun}"), key: "rewards" },
      { label: itemText("Toplam {urun}"), key: "total_coffee" },
      { label: "Son alışveriş", value: (r) => (r.last_purchase_at ? fmtDateTime(r.last_purchase_at) : "") },
      { label: "Katılım", value: (r) => (r.created_at ? fmtDate(r.created_at) : "") },
      { label: "Pazarlama izni", value: (r) => (r.marketing_consent_at ? "evet" : "hayır") },
      { label: "Aktif", value: (r) => (r.is_active !== false ? "evet" : "hayır") },
    ]);
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Kullanıcılar</h1>
          <p className="page-sub">
            Toplam <b>{total}</b> kayıtlı müşteri. Bedava {item.name} ve yaprak düzelt,
            kupon tanımla, hesabı pasifleştir{admin ? " veya sil" : ""}. Ada
            tıklayınca hesap ayrıntıları açılır.
          </p>
        </div>
        <button className="btn-secondary" onClick={exportCsv} disabled={!users.length}>
          ⬇ CSV indir
        </button>
      </div>

      {/* ============ ROLLER ============ */}
      <RolesManager roles={roles} tierOptions={tierOptions} onChanged={loadRoles} toast={toast} canEdit={canRoles} />

      {/* Filtre çubuğu */}
      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Ad, e-posta, telefon veya üye no ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <select
          className="filter-select"
          value={segment}
          onChange={(e) => pickSegment(e.target.value)}
          title="Müşteri segmenti"
        >
          {SEGMENTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={roleFilter}
          onChange={(e) => pickRole(e.target.value)}
          title="Rol filtresi"
        >
          <option value="">Tüm roller</option>
          <option value="__none">Rolsüz</option>
          {roles.map((r) => (
            <option key={r.name} value={r.name}>
              {r.name}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={statusFilter}
          onChange={(e) => pickStatus(e.target.value)}
          title="Durum filtresi"
        >
          <option value="all">Tüm durumlar</option>
          <option value="passive">Pasif</option>
        </select>

        <button
          className={"chip" + (onlyFree ? " on" : "")}
          onClick={toggleFree}
          title={`Sadece ücretsiz ${item.name} hakkı olanlar`}
        >
          🎁 Ücretsiz hakkı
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
        ) : total === 0 ? (
          <span>Kayıt bulunamadı.</span>
        ) : (
          <span>
            {rangeStart}–{rangeEnd} / {total} gösteriliyor
          </span>
        )}
      </div>

      {/* Tablo */}
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable users-table">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    className={(c.sortable ? "sortable" : "") + (c.key === "actions" ? " th-actions" : "")}
                    onClick={() => toggleSort(c.key)}
                  >
                    {c.label}
                    {c.sortable && sortCol === c.key && (
                      <span className="sort-ind">
                        {sortDir === "asc" ? "▲" : "▼"}
                      </span>
                    )}
                  </th>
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
              ) : users.length === 0 ? (
                <tr>
                  <td className="dt-empty" colSpan={COLUMNS.length}>
                    {hasActiveFilters
                      ? "Filtrelere uyan kayıt yok."
                      : "Henüz kullanıcı yok."}
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const free = freeOf(u);
                  const meta =
                    [u.email, u.phone].filter(Boolean).join("  •  ") || "—";
                  const tier = tierOf(u.tier);
                  const active = u.is_active !== false;
                  const staff = u.role && u.role !== "customer";
                  const roleDef = roles.find((r) => r.name === u.custom_role);
                  const forced = u.forced_tier ? tierOptions.find((t) => t.key === u.forced_tier) : null;
                  return (
                    <tr
                      key={u.id}
                      className={
                        (flashId === u.id ? "flash" : "") +
                        (active ? "" : " inactive")
                      }
                    >
                      {/* data-label: telefonda tablo KART düzenine döner ve
                          her hücrenin başına kolon adı yazılır (bkz.
                          styles.css "TABLO → KART"). İlk hücre kart
                          başlığıdır, etiket almaz. */}
                      <td className="dt-id" data-label="Üye No">
                        {u.member_code || "—"}
                      </td>
                      <td className="dt-primary">
                        <div className="dt-name">
                          <button
                            type="button"
                            className="us-name-btn"
                            onClick={() => setDetailId(u.id)}
                            title="Hesap ayrıntıları, hareket geçmişi, kuponlar"
                          >
                            {displayName(u)}
                          </button>
                          {/* Telefon (kart) düzeninde ID kolonu gizli → başlıkta */}
                          {u.member_code && <span className="dt-id-inline">{u.member_code}</span>}
                        </div>
                        {/* Uzun e-posta kolonu genişletmesin: tek satır + "…",
                            tamamı üzerine gelince (title) görünür. */}
                        <div className="dt-sub dt-ellipsis" title={meta}>{meta}</div>
                      </td>
                      <td data-label="Rol">
                        {u.custom_role && (
                          <span className="role-badge" style={{ background: roleDef?.color || "#B87333" }}>
                            {u.custom_role}
                          </span>
                        )}
                        {/* Efektif seviye; kişiye özel atanmışsa 📌 ile işaretli */}
                        {u.tier ? (
                          <span
                            className="tier-badge us-tier-badge"
                            title={
                              u.forced_tier
                                ? `Atanmış sabit seviye: ${forced?.label || u.forced_tier}`
                                : tier
                                ? `${tier.min_coffee}+ ${item.name}`
                                : u.tier
                            }
                          >
                            {u.forced_tier ? "📌 " : ""}
                            {tierEmoji(tier)} {tier?.name || u.tier}
                          </span>
                        ) : (
                          !u.custom_role && <span className="dt-sub">—</span>
                        )}
                        {u.is_student && (
                          <span className="tier-badge" title="Öğrenci belgesi onaylı">
                            🎓 Öğrenci
                          </span>
                        )}
                      </td>
                      <td className="dt-num" data-label="Toplam">
                        {u.total_coffee || 0}
                        <div className="dt-sub">
                          {u.stamps || 0}/{STAMP_GOAL} yaprak
                        </div>
                      </td>
                      <td data-label="Ücretsiz">
                        {free > 0 ? (
                          <span className="pill free">{free}</span>
                        ) : (
                          <span className="dt-sub">—</span>
                        )}
                      </td>
                      <td data-label="Durum">
                        <span className={"pill " + (active ? "active" : "passive")}>
                          {active ? "Aktif" : "Pasif"}
                        </span>
                        {staff && (
                          <span className="pill pu-staff us-role-pill">
                            {u.role === "admin" ? "Yönetici" : "Personel"}
                          </span>
                        )}
                      </td>
                      <td className="dt-actions-cell">
                        {/* Butonlar EMOJİ + ETİKETLİ — salt emoji ne iş
                            yaptıklarını anlatmıyordu. */}
                        <div className="dt-actions">
                          <button
                            className="mini-btn"
                            disabled={!canEdit}
                            onClick={() => setModal({ user: u, mode: "free" })}
                            title={`Bedava ${item.name} / yaprak ekle veya çıkar`}
                          >
                            {item.emoji} Bedava
                          </button>
                          <button
                            className="mini-btn"
                            disabled={!canAssignRole}
                            onClick={() => setModal({ user: u, mode: "role" })}
                            title="Rol ata veya kaldır (VIP vb.), kişiye özel seviye"
                          >
                            🏷️ Rol
                          </button>
                          <button
                            className="mini-btn"
                            disabled={!canEdit || !active}
                            onClick={() => setModal({ user: u, mode: "coupon" })}
                            title="Müşteriye çark kuponu tanımla (ör. şikâyet telafisi)"
                          >
                            🎟️ Kupon
                          </button>
                          <button
                            className="mini-btn"
                            disabled={!canEdit}
                            onClick={() => toggleActive(u)}
                            title={
                              active
                                ? "Hesabı pasifleştir — QR okutamaz"
                                : "Hesabı yeniden aktifleştir"
                            }
                          >
                            {active ? "⏸ Pasifleştir" : "▶ Aktifleştir"}
                          </button>
                          {admin && (
                            <button
                              className="mini-btn danger"
                              onClick={() => deleteUser(u)}
                              title="Kullanıcıyı KALICI olarak sil (geri alınamaz)"
                            >
                              🗑 Sil
                            </button>
                          )}
                        </div>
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
      {total > PAGE_SIZE && (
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
          <span className="page-info">
            {page + 1} / {totalPages}
          </span>
          <button
            className="page-btn"
            disabled={page >= totalPages - 1 || loading}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          >
            Sonraki ›
          </button>
          <button
            className="page-btn"
            disabled={page >= totalPages - 1 || loading}
            onClick={() => setPage(totalPages - 1)}
            title="Son sayfa"
          >
            »
          </button>
        </div>
      )}

      {/* Hesap detayı çekmecesi */}
      {detailId && (
        <CustomerDrawer
          id={detailId}
          tierOf={tierOf}
          canEdit={canEdit}
          admin={admin}
          onClose={() => setDetailId(null)}
          onAdjust={(u) => setModal({ user: u, mode: "free" })}
          onCoupon={(u) => setModal({ user: u, mode: "coupon" })}
          onToggleActive={toggleActive}
          onDelete={async (u) => {
            if (await deleteUser(u)) setDetailId(null);
          }}
          reloadKey={flashId}
        />
      )}

      {/* Aksiyon modalları */}
      {modal?.mode === "free" && (
        <FreeCoffeeModal
          user={users.find((x) => x.id === modal.user.id) || modal.user}
          stampGoal={STAMP_GOAL}
          onClose={() => setModal(null)}
          onSet={adjust}
        />
      )}
      {modal?.mode === "role" && (
        <RoleModal
          user={users.find((x) => x.id === modal.user.id) || modal.user}
          displayName={displayName}
          roles={roles}
          tierOptions={tierOptions}
          onClose={() => setModal(null)}
          onSet={setUserRole}
        />
      )}
      {modal?.mode === "coupon" && (
        <CouponModal
          user={modal.user}
          onClose={() => setModal(null)}
          onGive={giveCoupon}
        />
      )}
    </div>
  );
}

// =============================================================================
// Hesap detayı çekmecesi — admin_customer_detail
// =============================================================================
function CustomerDrawer({
  id,
  tierOf,
  canEdit,
  admin,
  onClose,
  onAdjust,
  onCoupon,
  onToggleActive,
  onDelete,
  reloadKey,
}) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState("events");

  const loadDetail = useCallback(async () => {
    try {
      setD(await rpc("admin_customer_detail", { p_user: id }));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, [id]);

  // İlk açılış + listedeki bir işlem (flash) sonrası tazele.
  useEffect(() => {
    loadDetail();
  }, [loadDetail, reloadKey]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const p = d?.profile;
  const a = d?.account;
  const tier = d?.tier ? tierOf(d.tier) : null;
  // Modallar liste satırı biçiminde kullanıcı bekler.
  const asRow = p
    ? {
        ...p,
        stamps: a?.stamps ?? 0,
        rewards: a?.rewards ?? 0,
        total_coffee: a?.total_coffee ?? 0,
      }
    : null;
  const title = p ? displayName(p) : "Müşteri";

  const TABS = [
    { key: "events", label: "Hareketler", n: d?.events?.length || 0 },
    { key: "coupons", label: "Kuponlar", n: d?.coupons?.length || 0 },
    { key: "games", label: "Oyunlar", n: d?.games?.length || 0 },
    { key: "feedback", label: "Görüşler", n: d?.feedback?.length || 0 },
  ];

  return (
    <div className="ct-drawer-root">
      <div className="ct-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="ct-drawer us-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <header className="ct-drawer-head">
          <div className="us-drawer-title">
            <h3>{title}</h3>
            {p && (
              <span className="dt-sub">
                Üye no {p.member_code} · {p.email || p.phone || "iletişim yok"}
              </span>
            )}
          </div>
          <button className="ct-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </header>

        <div className="ct-drawer-body">
          {err && <div className="empty">{err}</div>}
          {!d && !err ? (
            <div className="empty">Yükleniyor…</div>
          ) : p ? (
            <>
              <div className="us-badges">
                {tier || d.tier ? (
                  <span className="tier-badge us-tier-badge">
                    {tierEmoji(tier)} {tier?.name || d.tier}
                  </span>
                ) : null}
                <span className={"pill " + (p.is_active ? "active" : "passive")}>
                  {p.is_active ? "Aktif" : `Pasif${p.deleted_note ? ` — ${p.deleted_note}` : ""}`}
                </span>
                {p.role !== "customer" && (
                  <span className="pill pu-staff">{p.role === "admin" ? "Yönetici" : "Personel"}</span>
                )}
                <span className={"pill " + (p.marketing_consent_at ? "active" : "paused")}>
                  {p.marketing_consent_at ? "Pazarlama izni var" : "Pazarlama izni yok"}
                </span>
              </div>

              <div className="us-stats">
                <div><b>{a?.stamps ?? 0}</b><span>Yaprak</span></div>
                <div><b>{a?.rewards ?? 0}</b><span>{itemText("Ücretsiz {urun}")}</span></div>
                <div><b>{a?.total_coffee ?? 0}</b><span>{itemText("Toplam {urun}")}</span></div>
                <div><b>{a?.rewards_redeemed ?? 0}</b><span>{itemText("Kullanılan {urun}")}</span></div>
                <div><b>{d.gifts?.sent ?? 0} / {d.gifts?.received ?? 0}</b><span>Hediye (gönd./alınan)</span></div>
                <div><b>{d.referrals ?? 0}</b><span>Davet ettiği</span></div>
              </div>

              <dl className="us-kv">
                <dt>E-posta</dt><dd>{p.email || "—"}</dd>
                <dt>Telefon</dt><dd>{p.phone || "—"}</dd>
                <dt>Doğum tarihi</dt><dd>{p.birth_date ? fmtDate(p.birth_date) : "—"}</dd>
                <dt>Katılım</dt><dd>{fmtDateTime(p.created_at)}</dd>
                <dt>Son görülme</dt><dd>{p.last_seen_at ? fmtRel(p.last_seen_at) : "—"}</dd>
                <dt>Son alışveriş</dt><dd>{a?.last_purchase_at ? fmtRel(a.last_purchase_at) : "—"}</dd>
                <dt>Davet kodu</dt><dd className="us-mono">{p.invite_code || "—"}</dd>
                <dt>Davet eden</dt><dd>{d.referred_by?.name || "—"}</dd>
                <dt>Push cihazı</dt><dd>{d.push_devices ?? 0}</dd>
                <dt>Pazarlama izni</dt><dd>{p.marketing_consent_at ? fmtDate(p.marketing_consent_at) : "Yok"}</dd>
                <dt>Sözleşme</dt><dd>{p.terms_version ? `${p.terms_version} · ${fmtDate(p.terms_accepted_at)}` : "—"}</dd>
                <dt>Liderlik tablosu</dt><dd>{p.show_on_leaderboard ? "Adı görünür" : "Gizli (“Serenity üyesi”)"}</dd>
              </dl>

              <div className="rv-tabs us-tabs">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    className={"rv-tab" + (tab === t.key ? " active" : "")}
                    onClick={() => setTab(t.key)}
                  >
                    {t.label} ({t.n})
                  </button>
                ))}
              </div>

              {tab === "events" &&
                (d.events?.length ? (
                  <ul className="us-list">
                    {d.events.map((e) => {
                      const k = eventKind(e.kind);
                      const deltas = [
                        e.stamps_delta ? `${e.stamps_delta > 0 ? "+" : ""}${e.stamps_delta} yaprak` : null,
                        e.rewards_delta ? `${e.rewards_delta > 0 ? "+" : ""}${e.rewards_delta} ${itemText("{urun}")}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <li key={e.id}>
                          <span className="us-list-ic" aria-hidden="true">{k.icon}</span>
                          <span className="us-list-main">
                            <b>{e.title}</b>
                            <small>
                              {k.label}
                              {e.description ? ` · ${e.description}` : ""}
                            </small>
                          </span>
                          <span className="us-list-meta">
                            {deltas}
                            <small>{fmtRel(e.created_at)}</small>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="empty">Hareket yok.</div>
                ))}
              {tab === "coupons" &&
                (d.coupons?.length ? (
                  <ul className="us-list">
                    {d.coupons.map((c) => {
                      const expired = !c.used_at && new Date(c.expires_at) <= new Date();
                      return (
                        <li key={c.id}>
                          <span className="us-list-ic" aria-hidden="true">🎟️</span>
                          <span className="us-list-main">
                            <b>{c.title}</b>
                            <small>
                              {c.value} · {c.source === "admin" ? "panelden tanımlandı" : "çarktan"} · {fmtDate(c.won_at)}
                            </small>
                          </span>
                          <span className="us-list-meta">
                            {c.used_at ? (
                              <span className="pill paused">Kullanıldı</span>
                            ) : expired ? (
                              <span className="pill passive">Süresi doldu</span>
                            ) : (
                              <span className="pill active">Geçerli</span>
                            )}
                            <small>{c.used_at ? fmtRel(c.used_at) : `son gün ${fmtDate(c.expires_at)}`}</small>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="empty">Kupon yok.</div>
                ))}
              {tab === "games" &&
                (d.games?.length ? (
                  <ul className="us-list">
                    {d.games.map((g) => (
                      <li key={g.game_id + g.month}>
                        <span className="us-list-ic" aria-hidden="true">🎮</span>
                        <span className="us-list-main">
                          <b>{g.game_id}</b>
                          <small>{fmtDate(g.month, { day: undefined })}</small>
                        </span>
                        <span className="us-list-meta">
                          En iyi {fmt(g.best)}
                          <small>{fmt(g.plays)} oyun</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty">Oyun skoru yok.</div>
                ))}
              {tab === "feedback" &&
                (d.feedback?.length ? (
                  <ul className="us-list">
                    {d.feedback.map((t) => (
                      <li key={t.id}>
                        <span className="us-list-ic" aria-hidden="true">💬</span>
                        <span className="us-list-main">
                          <b>{"🍃".repeat(t.rating)} {t.rating}/5</b>
                        </span>
                        <span className="us-list-meta">
                          {FEEDBACK_STATUS[t.status]?.label || t.status}
                          <small>{fmtRel(t.last_message_at)}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty">Görüş yok.</div>
                ))}
            </>
          ) : null}
        </div>

        {p && (
          <footer className="ct-drawer-foot us-drawer-foot">
            <button className="btn-primary" disabled={!canEdit} onClick={() => onAdjust(asRow)}>
              {itemText("{urun.emoji} Yaprak / {urun}")}
            </button>
            <button className="btn-secondary" disabled={!canEdit || !p.is_active} onClick={() => onCoupon(asRow)}>
              🎟️ Kupon
            </button>
            <button
              className="btn-secondary"
              disabled={!canEdit}
              onClick={async () => {
                if (await onToggleActive(asRow)) loadDetail();
              }}
            >
              {p.is_active ? "⏸ Pasifleştir" : "▶ Aktifleştir"}
            </button>
            <span className="ct-foot-space" />
            {admin && (
              <button className="ct-del" onClick={() => onDelete(asRow)}>
                🗑 Sil
              </button>
            )}
          </footer>
        )}
      </aside>
    </div>
  );
}

// =============================================================================
// Bedava kahve modalı — HEDEF ODAKLI: "yeni bakiye kaç olsun?" tek ekran.
// Serenity: admin_adjust_loyalty fark (delta) alır → hedef − mevcut gönderilir.
// Ek olarak yaprak düzeltmesi ve zorunlu açıklama notu (denetim kaydı).
// =============================================================================
function FreeCoffeeModal({ user, stampGoal, onClose, onSet }) {
  const current = freeOf(user);
  const currentStamps = Math.max(0, user.stamps || 0);
  const [target, setTarget] = useState(current); // hedef yeni bakiye
  const [stampTarget, setStampTarget] = useState(currentStamps);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const name = displayName(user);

  const minFree = Math.max(0, current - MAX_REWARD_DELTA);
  const maxFree = current + MAX_REWARD_DELTA;
  const value = Math.min(maxFree, Math.max(minFree, Number(target) || 0));
  const delta = value - current; // önizleme için fark

  const minStamps = Math.max(0, currentStamps - MAX_STAMP_DELTA);
  const maxStamps = currentStamps + MAX_STAMP_DELTA;
  const stampValue = Math.min(maxStamps, Math.max(minStamps, Number(stampTarget) || 0));
  const stampDelta = stampValue - currentStamps;

  const changed = delta !== 0 || stampDelta !== 0;
  const noteOk = note.trim().length >= 3;

  async function save() {
    setBusy(true);
    const ok = await onSet(user.id, stampDelta, delta, note.trim());
    setBusy(false);
    if (ok) onClose();
  }

  // Hızlı +/- (hedefi göreli değiştirir; sınırlar içinde).
  const bump = (d) =>
    setTarget((v) => Math.min(maxFree, Math.max(minFree, (Number(v) || 0) + d)));
  const bumpStamps = (d) =>
    setStampTarget((v) => Math.min(maxStamps, Math.max(minStamps, (Number(v) || 0) + d)));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{itemText("Bedava {Urun}")}</h3>
          <button className="modal-x" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="modal-sub">
          <b>{name}</b> kullanıcısının bedava {itemText("{urun}")} hakkını ve yaprağını ayarla.
          Değişiklik hareket geçmişine ve denetim kaydına yazılır.
        </p>

        <div className="modal-body">
          {/* Mevcut → Yeni bakiye özeti (ne olacağı tek bakışta belli) */}
          <div className="fc-summary">
            <div className="fc-summary-col">
              <span className="fc-summary-lbl">Mevcut</span>
              <span className="fc-summary-val">{current}</span>
            </div>
            <span className="fc-summary-arrow">→</span>
            <div className="fc-summary-col">
              <span className="fc-summary-lbl">Yeni</span>
              <span
                className={
                  "fc-summary-val fc-new" +
                  (delta > 0 ? " up" : delta < 0 ? " down" : "")
                }
              >
                {value}
              </span>
            </div>
            {delta !== 0 && (
              <span className={"fc-delta" + (delta > 0 ? " up" : " down")}>
                {delta > 0 ? `+${delta}` : delta}
              </span>
            )}
          </div>

          {/* Stepper: −  [sayı]  + */}
          <div className="fc-stepper">
            <button
              type="button"
              className="fc-step-btn"
              onClick={() => bump(-1)}
              disabled={value <= minFree}
              aria-label="Azalt"
            >
              −
            </button>
            <input
              type="number"
              min={minFree}
              max={maxFree}
              className="fc-step-input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <button
              type="button"
              className="fc-step-btn"
              onClick={() => bump(1)}
              disabled={value >= maxFree}
              aria-label="Artır"
            >
              +
            </button>
          </div>

          {/* Hızlı ekleme miktarları (mevcudun üstüne ekler) */}
          <div className="field">
            <label>Hızlı ekle</label>
            <div className="fc-quick">
              {QUICK_AMOUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="fc-quick-btn"
                  onClick={() => bump(n)}
                  disabled={value >= maxFree}
                >
                  +{n}
                </button>
              ))}
              <button
                type="button"
                className="fc-quick-btn fc-quick-zero"
                onClick={() => setTarget(minFree)}
                disabled={current === 0 && value === 0}
                title="Bedava hakları sıfırla (tek seferde en çok 20)"
              >
                Sıfırla
              </button>
            </div>
          </div>

          {/* Yaprak düzeltmesi — kart dolarsa sunucu ücretsiz kahveye çevirir */}
          <div className="field">
            <label>
              Yaprak ({currentStamps}/{stampGoal} → {stampValue}
              {stampDelta !== 0 ? `, ${stampDelta > 0 ? "+" : ""}${stampDelta}` : ""})
            </label>
            <div className="fc-stepper">
              <button
                type="button"
                className="fc-step-btn"
                onClick={() => bumpStamps(-1)}
                disabled={stampValue <= minStamps}
                aria-label="Yaprak azalt"
              >
                −
              </button>
              <input
                type="number"
                min={minStamps}
                max={maxStamps}
                className="fc-step-input"
                value={stampTarget}
                onChange={(e) => setStampTarget(e.target.value)}
              />
              <button
                type="button"
                className="fc-step-btn"
                onClick={() => bumpStamps(1)}
                disabled={stampValue >= maxStamps}
                aria-label="Yaprak artır"
              >
                +
              </button>
            </div>
            {stampDelta > 0 && (
              <span className="field-hint">{itemText("Kart dolarsa yapraklar ücretsiz {urun.dat} döner.")}</span>
            )}
          </div>

          <div className="field">
            <label>Açıklama notu (zorunlu)</label>
            <textarea
              rows={2}
              maxLength={200}
              value={note}
              placeholder="Ör. Kasa arızası nedeniyle eksik yaprak"
              onChange={(e) => setNote(e.target.value)}
            />
            <span className="field-hint">
              {itemText("Pozitif {urun.loc} müşteriye bildirim metni olarak da gider.")}
            </span>
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button
            className="btn-primary"
            disabled={busy || !changed || !noteOk}
            onClick={save}
            title={changed && !noteOk ? "Açıklama notu en az 3 karakter olmalı" : ""}
          >
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Kupon tanımlama modalı — admin_give_coupon (Serenity'ye özel)
// =============================================================================
function CouponModal({ user, onClose, onGive }) {
  const [prizes, setPrizes] = useState([]);
  const [prize, setPrize] = useState("");
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const name = displayName(user);
  const sel = prizes.find((x) => x.id === prize);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("wheel_prizes")
        .select("id, title, value, valid_days, is_active")
        .order("sort", { ascending: true });
      if (!cancelled && !error && Array.isArray(data)) setPrizes(data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const d = days === "" ? null : Number(days);
  const daysOk = d === null || (Number.isInteger(d) && d >= 1 && d <= 90);

  async function submit() {
    setBusy(true);
    const ok = await onGive(user.id, prize, d, note.trim());
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Kupon Tanımla</h3>
          <button className="modal-x" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="modal-sub">
          <b>{name}</b> kullanıcısına çark kuponu tanımla (ör. şikâyet telafisi).
          Müşteriye bildirim gider ve denetim kaydına yazılır.
        </p>

        <div className="modal-body">
          <div className="field">
            <label>Kupon (çark dilimi)</label>
            <select
              className="filter-select"
              value={prize}
              onChange={(e) => setPrize(e.target.value)}
            >
              <option value="">Seç…</option>
              {prizes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title} ({x.value}){x.is_active ? "" : " · çarkta pasif"}
                </option>
              ))}
            </select>
            {prizes.length === 0 && (
              <span className="field-hint">Henüz çark dilimi yok — Ayarlar → Çark'tan ekle.</span>
            )}
          </div>
          <div className="field">
            <label>Geçerlilik (gün)</label>
            <input
              type="number"
              min={1}
              max={90}
              value={days}
              placeholder={sel?.valid_days ? String(sel.valid_days) : "Varsayılan"}
              onChange={(e) => setDays(e.target.value)}
            />
            <span className="field-hint">
              Boş bırakılırsa {sel?.valid_days ? `dilimin süresi (${sel.valid_days} gün)` : "çark ayarındaki süre"} kullanılır (1–90).
            </span>
          </div>
          <div className="field">
            <label>Not</label>
            <input
              maxLength={100}
              value={note}
              placeholder="İsteğe bağlı; bildirim metnine eklenir"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy || !prize || !daysOk} onClick={submit}>
            {busy ? "Tanımlanıyor…" : "Tanımla"}
          </button>
        </div>
      </div>
    </div>
  );
}
