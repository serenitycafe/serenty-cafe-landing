import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { supabase } from "../lib/supabase";
import { useStampGoal } from "../lib/useStampGoal";
import { useToast } from "../components/Toast.jsx";

const PAGE_SIZE = 12;

// Hızlı bedava kahve tanımlama miktarları.
const QUICK_AMOUNTS = [5, 10, 20, 50, 100];

// Seviye anahtarına göre emoji (bilinen 4 fabrika anahtarı).
// ⚠️ ANAHTARLAR ARTIK SABİT DEĞİL: seviyeler panelden (Seviye & İndirim)
// keyfi anahtarlarla eklenebiliyor ve öğrenci onayı forced_tier'a panelde
// "öğrenci" işaretli seviyenin anahtarını yazıyor. Bilinmeyen anahtar için
// emoji seviyenin ikonundan (TIER_ICON_EMOJI) ya da öğrenci işaretinden gelir.
const TIER_EMOJI = {
  "": "⚙️",
  bronz: "🥉",
  gumus: "🥈",
  gold: "🥇",
  platin: "💎",
};
// LevelDiscountsPanel'deki ikon seçenekleriyle aynı eşleme.
const TIER_ICON_EMOJI = {
  cafe: "☕",
  ribbon: "🎗️",
  star: "⭐",
  diamond: "💎",
  trophy: "🏆",
  sparkles: "✨",
  flame: "🔥",
  medal: "🏅",
};
const tierEmoji = (t) =>
  TIER_EMOJI[t.key] || (t.student ? "🎓" : TIER_ICON_EMOJI[t.icon]) || "🏷️";

// Seviye adları DB'den okunamazsa kullanılacak yedek liste.
//
// ⚠️ BU ARTIK GÖRÜNEN ADIN KAYNAĞI DEĞİL — YALNIZCA FALLBACK.
// Önce bu liste sabit olarak kullanılıyordu ve panel seviyeleri her zaman
// "Bronz / Gümüş / Gold / Platin" diye gösteriyordu. Oysa seviye adları
// app_settings.loyalty_tiers'ten geliyor ve panelin Seviye & İndirim
// bölümünden yeniden adlandırılabiliyor. Adlar değiştirildiğinde (ör.
// platin → "Diamond") mobil uygulama yeni adı gösteriyor, bu panel ise
// eski sabit adı göstermeye devam ediyordu — aynı kullanıcı iki yerde
// farklı seviye adıyla görünüyordu.
// Adlar app_settings.loyalty_tiers'teki GÜNCEL adlarla aynı tutulur; mobil
// tarafın fallback'i (config/loyaltyTiers.js DEFAULT_TIERS) de aynı olmalı.
const DEFAULT_TIER_NAMES = {
  bronz: "Classic",
  gumus: "Silver",
  gold: "Gold",
  platin: "Diamond",
};

// DB okunamazsa kullanılacak seviye listesi (düşükten yükseğe).
const DEFAULT_TIERS = Object.entries(DEFAULT_TIER_NAMES).map(([key, name]) => ({ key, name }));

// Sıralanabilir tablo kolonları.
//
// `sortField`: kolonun DB'de karşılık geldiği alan. Kolon adı ile DB alanı
// aynı değilse (ör. "free" → free_coffees_available) burada belirtilir.
// Sıralama SUNUCUDA yapılıyor (Supabase .order) çünkü tablo sayfalanmış —
// istemcide sıralamak yalnızca görünen 25 kaydı sıralar, yanlış sonuç verir.
const COLUMNS = [
  // Kahve ID (KCF111111…, supabase/free_coffee_gift.sql). Hepsi aynı uzunlukta
  // → metin sıralaması numara sırasıyla aynı.
  { key: "member_code", label: "ID", sortable: true },
  { key: "name", label: "Müşteri", sortable: true },
  { key: "custom_role", label: "Rol", sortable: true },
  { key: "total_coffees", label: "Toplam", sortable: true },
  // "Ücretsiz" hücresi earned-used farkını gösteriyor. Bu fark DB'de
  // free_coffees_available generated column'u olarak duruyor ve indeksli
  // (bkz. supabase/migrations_admin_panel.sql) — aynı formül, sıralanabilir.
  { key: "free", label: "Ücretsiz", sortable: true, sortField: "free_coffees_available" },
  { key: "status", label: "Durum", sortable: true, sortField: "is_active" },
  { key: "actions", label: "İşlemler", sortable: false },
];

function displayName(u) {
  const n = `${u.first_name || ""} ${u.last_name || ""}`.trim();
  return n || u.email || "İsimsiz";
}
function freeOf(u) {
  return Math.max(0, (u.free_coffees_earned || 0) - (u.free_coffees_used || 0));
}

export default function UsersPanel() {
  // Damga eşiği panel ayarından (5 | 10) — sabit değil, bkz. useStampGoal.
  const STAMP_GOAL = useStampGoal();
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // roller
  const [roles, setRoles] = useState([]);

  // filtre/arama durumu
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortCol, setSortCol] = useState("updated_at");
  const [sortDir, setSortDir] = useState("desc");
  const [roleFilter, setRoleFilter] = useState(""); // "" = tümü, "__none" = rolsüz
  const [onlyFree, setOnlyFree] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all"); // all | active | passive
  const [page, setPage] = useState(0);

  // aksiyon modalı: { user, mode: 'free' | 'role' }
  const [modal, setModal] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const channelRef = useRef(null);
  const toast = useToast();

  // SEVİYELER — app_settings.loyalty_tiers'ten (panelden yönetiliyor:
  // anahtar, ad, ikon, öğrenci işareti). Mobil uygulama da aynı kaynağı okuyor.
  // ⚠️ Liste sabit 4 anahtarla kurulduğunda öğrenci seviyesi (ya da panelden
  // eklenen her yeni seviye) burada yoktu: forced_tier dolu olduğu hâlde Rol
  // kolonundaki rozet BOŞ çiziliyordu.
  const [tiers, setTiers] = useState(DEFAULT_TIERS);

  // Seçenek listesi. Aşağıdaki tüm gösterimler (tablo rozeti, rol editörü,
  // modallar) bunu kullanıyor.
  const tierOptions = useMemo(
    () => [
      { key: "", label: "Otomatik (kahveye göre)", emoji: TIER_EMOJI[""] },
      ...tiers.map((t) => ({
        key: t.key,
        label: t.name || DEFAULT_TIER_NAMES[t.key] || t.key,
        emoji: tierEmoji(t),
        discount: Number(t.discount) || 0,
        student: !!t.student,
      })),
    ],
    [tiers]
  );

  // Seviye adlarını yükle. Hata olursa sessizce varsayılanlarda kalır —
  // panelin geri kalanı bu yüzden çalışmamazlık etmemeli.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("section", "loyalty_tiers")
        .maybeSingle();
      if (cancelled || error || !Array.isArray(data?.value)) return;
      const list = data.value
        .filter((t) => t?.key)
        .map((t) => ({
          key: t.key,
          name: t.name,
          icon: t.icon,
          student: !!t.student,
          discount: t.discount,
        }));
      if (list.length) setTiers(list);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, sortCol, sortDir, roleFilter, onlyFree, statusFilter]);

  // Rolleri yükle.
  const loadRoles = useCallback(async () => {
    const { data, error } = await supabase
      .from("custom_roles")
      .select("name, default_free_coffees, color, tier")
      .order("name", { ascending: true });
    if (!error) {
      setRoles(data || []);
    } else {
      console.error(error);
      toast.error("Roller yüklenemedi: " + error.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from("profiles")
      .select(
        "id, member_code, first_name, last_name, email, phone, custom_role, forced_tier, is_active, current_stamps, total_coffees, free_coffees_earned, free_coffees_used, updated_at, created_at, admin_sort_priority",
        { count: "exact" }
      );

    if (debouncedQuery) {
      const safe = debouncedQuery.replace(/[%,()]/g, " ").trim();
      if (safe) {
        const like = `%${safe}%`;
        q = q.or(
          `first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},phone.ilike.${like},member_code.ilike.${like}`
        );
      }
    }

    if (roleFilter === "__none") q = q.is("custom_role", null);
    else if (roleFilter) q = q.eq("custom_role", roleFilter);

    if (onlyFree) q = q.gt("free_coffees_available", 0);
    if (statusFilter === "active") q = q.eq("is_active", true);
    else if (statusFilter === "passive") q = q.eq("is_active", false);

    // BİRİNCİL sıralama: test hesabı (admin_sort_priority=1) her zaman en sonda.
    q = q.order("admin_sort_priority", { ascending: true });

    const asc = sortDir === "asc";
    if (sortCol === "name") {
      q = q
        .order("first_name", { ascending: asc, nullsFirst: false })
        .order("last_name", { ascending: asc, nullsFirst: false });
    } else {
      // Kolon adı DB alanından farklıysa COLUMNS'taki sortField kullanılır
      // (ör. "free" → free_coffees_available). Eşleme yoksa kolon adı
      // doğrudan alan adıdır.
      const field =
        COLUMNS.find((c) => c.key === sortCol)?.sortField || sortCol;
      // nullsFirst: false — rolsüz kullanıcılar (custom_role = null) artan
      // sıralamada başa yığılmasın; boş değerler daima sonda.
      q = q.order(field, { ascending: asc, nullsFirst: false });
    }

    const start = page * PAGE_SIZE;
    q = q.range(start, start + PAGE_SIZE - 1);

    const { data, error, count } = await q;
    if (!error) {
      setUsers(data || []);
      setTotal(count || 0);
    } else {
      console.error(error);
      toast.error("Kullanıcılar yüklenemedi: " + error.message);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, sortCol, sortDir, roleFilter, onlyFree, statusFilter, page]);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: görünen satır güncellenirse yerinde tazele.
  useEffect(() => {
    channelRef.current = supabase
      .channel("users-profiles")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
        (payload) => {
          const u = payload.new;
          if (!u) return;
          setUsers((prev) => {
            const idx = prev.findIndex((x) => x.id === u.id);
            if (idx === -1) return prev;
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...u };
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
    onlyFree || roleFilter || debouncedQuery || statusFilter !== "all";

  // Test hesabı her zaman en sonda. Sunucu sıralaması (admin_sort_priority)
  // ana çözüm; bu client-side sıralama ek güvence — cache/eski bundle veya
  // beklenmedik order durumunda bile test hesabı listenin en altına iner.
  // Stable sort: yalnızca öncelik farkı olanları taşır, diğer sıra korunur.
  const displayUsers = [...users].sort(
    (a, b) => (a.admin_sort_priority || 0) - (b.admin_sort_priority || 0)
  );

  function toggleSort(col) {
    if (!COLUMNS.find((c) => c.key === col)?.sortable) return;
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  }

  function resetFilters() {
    setQuery("");
    setSortCol("updated_at");
    setSortDir("desc");
    setRoleFilter("");
    setOnlyFree(false);
    setStatusFilter("all");
  }

  function flash(userId) {
    setFlashId(userId);
    setTimeout(() => setFlashId(null), 1500);
  }

  // Bedava kahveyi tam değere ayarla (modal hedef bakiyeyi buraya geçirir).
  async function setFree(userId, target) {
    const { data, error } = await supabase.rpc("admin_set_free_coffees", {
      p_user_id: userId,
      p_target: target,
    });
    if (error || !data?.success) {
      toast.error("Ayarlanamadı: " + (error?.message || data?.message || "hata"));
      return false;
    }
    toast.success(data.message || "Ayarlandı");
    flash(userId);
    load();
    return true;
  }

  // Rol ata / kaldır (+ opsiyonel sabit seviye).
  // forcedTier: "" = otomatik seviye | "bronz|gumus|gold|platin" = sabit seviye.
  async function setUserRole(userId, roleName, applyDefault, forcedTier) {
    const { data, error } = await supabase.rpc("admin_set_user_role", {
      p_user_id: userId,
      p_role: roleName || null,
      p_apply_default_free: applyDefault,
      p_forced_tier: forcedTier, // "" → otomatik; RPC bunu null'a çevirir
    });
    if (error || !data?.success) {
      toast.error("Rol atanamadı: " + (error?.message || data?.message || "hata"));
      return false;
    }
    let msg = data.message;
    if (data.granted_free > 0) msg += ` (+${data.granted_free} bedava kahve)`;
    toast.success(msg);
    flash(userId);
    load();
    return true;
  }

  // Pasifleştir / aktifleştir.
  async function toggleActive(u) {
    const next = !(u.is_active !== false);
    const { data, error } = await supabase.rpc("admin_set_user_active", {
      p_user_id: u.id,
      p_active: next,
    });
    if (error || !data?.success) {
      toast.error("İşlem başarısız: " + (error?.message || data?.message || "hata"));
      return;
    }
    toast.success(data.message);
    flash(u.id);
    load();
  }

  // Kalıcı sil.
  async function deleteUser(u) {
    if (
      !window.confirm(
        `"${displayName(u)}" kalıcı olarak silinsin mi?\nBu işlem GERİ ALINAMAZ; tüm kahve geçmişi de silinir.`
      )
    )
      return;
    const { data, error } = await supabase.rpc("admin_delete_user", {
      p_user_id: u.id,
    });
    if (error || !data?.success) {
      toast.error("Silinemedi: " + (error?.message || data?.message || "hata"));
      return;
    }
    toast.success(data.message || "Kullanıcı silindi");
    load();
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Kullanıcılar</h1>
          <p className="page-sub">
            Toplam <b>{total}</b> kayıtlı müşteri. Rol ata, bedava kahve tanımla,
            hesabı pasifleştir veya sil.
          </p>
        </div>
      </div>

      {/* ============ ROLLER ============ */}
      <RolesManager
        roles={roles}
        tierOptions={tierOptions}
        onChanged={loadRoles}
        toast={toast}
      />

      {/* Filtre çubuğu */}
      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Ad, e-posta veya telefon ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <select
          className="filter-select"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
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
          onChange={(e) => setStatusFilter(e.target.value)}
          title="Durum filtresi"
        >
          <option value="all">Tüm durumlar</option>
          <option value="active">Aktif</option>
          <option value="passive">Pasif</option>
        </select>

        <button
          className={"chip" + (onlyFree ? " on" : "")}
          onClick={() => setOnlyFree((v) => !v)}
          title="Sadece ücretsiz kahve hakkı olanlar"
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
                displayUsers.map((u) => {
                  const free = freeOf(u);
                  const meta =
                    [u.email, u.phone].filter(Boolean).join("  •  ") || "—";
                  const roleDef = roles.find((r) => r.name === u.custom_role);
                  const active = u.is_active !== false;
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
                      <td className="dt-id" data-label="ID">
                        {u.member_code || "—"}
                      </td>
                      <td className="dt-primary">
                        <div className="dt-name">
                          {displayName(u)}
                          {/* Telefon (kart) düzeninde ID kolonu gizli → başlıkta */}
                          {u.member_code && <span className="dt-id-inline">{u.member_code}</span>}
                        </div>
                        {/* Uzun e-posta kolonu genişletmesin: tek satır + "…",
                            tamamı üzerine gelince (title) görünür. */}
                        <div className="dt-sub dt-ellipsis" title={meta}>{meta}</div>
                      </td>
                      <td data-label="Rol">
                        {u.custom_role ? (
                          <span
                            className="role-badge"
                            style={{ background: roleDef?.color || "#B87333" }}
                          >
                            {u.custom_role}
                          </span>
                        ) : !u.forced_tier ? (
                          <span className="dt-sub">—</span>
                        ) : null}
                        {/* Sabit seviye atanmışsa küçük rozet (rolden bağımsız) */}
                        {u.forced_tier && (
                          <span className="tier-badge" title="Atanmış sabit seviye">
                            {tierOptions.find((t) => t.key === u.forced_tier)?.emoji || "🏷️"}{" "}
                            {tierOptions.find((t) => t.key === u.forced_tier)?.label || u.forced_tier}
                          </span>
                        )}
                      </td>
                      <td className="dt-num" data-label="Toplam">
                        {u.total_coffees || 0}
                        <div className="dt-sub">
                          {u.current_stamps || 0}/{STAMP_GOAL} damga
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
                      </td>
                      <td className="dt-actions-cell">
                        {/* Butonlar EMOJİ + ETİKETLİ — salt emoji ne iş
                            yaptıklarını anlatmıyordu (kullanıcı geri bildirimi). */}
                        <div className="dt-actions">
                          <button
                            className="mini-btn"
                            onClick={() => setModal({ user: u, mode: "free" })}
                            title="Bedava kahve ekle/çıkar veya toplamı ayarla"
                          >
                            ☕ Bedava
                          </button>
                          <button
                            className="mini-btn"
                            onClick={() => setModal({ user: u, mode: "role" })}
                            title="Rol ata veya kaldır (VIP vb.)"
                          >
                            🏷️ Rol
                          </button>
                          <button
                            className="mini-btn"
                            onClick={() => toggleActive(u)}
                            title={
                              active
                                ? "Hesabı pasifleştir — QR okutamaz"
                                : "Hesabı yeniden aktifleştir"
                            }
                          >
                            {active ? "⏸ Pasifleştir" : "▶ Aktifleştir"}
                          </button>
                          <button
                            className="mini-btn danger"
                            onClick={() => deleteUser(u)}
                            title="Kullanıcıyı KALICI olarak sil (geri alınamaz)"
                          >
                            🗑 Sil
                          </button>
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

      {/* Aksiyon modalları */}
      {modal?.mode === "free" && (
        <FreeCoffeeModal
          user={users.find((x) => x.id === modal.user.id) || modal.user}
          onClose={() => setModal(null)}
          onSet={setFree}
        />
      )}
      {modal?.mode === "role" && (
        <RoleModal
          user={modal.user}
          roles={roles}
          tierOptions={tierOptions}
          onClose={() => setModal(null)}
          onSet={setUserRole}
        />
      )}
    </div>
  );
}


// =============================================================================
// Roller yönetimi — oluştur / sil / varsayılan bedava kahve
// =============================================================================
// tierOptions: seviye adları app_settings'ten geliyor (panelden yeniden
// adlandırılabiliyor), bu yüzden sabit liste yerine prop olarak alınıyor.
function RolesManager({ roles, tierOptions, onChanged, toast }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null); // düzenlenen rol adı (null = yeni)
  const [name, setName] = useState("");
  const [free, setFree] = useState(0);
  const [color, setColor] = useState("#B87333");
  const [tier, setTier] = useState(""); // "" = seviye yok | bronz|gumus|gold|platin
  const [busy, setBusy] = useState(false);

  // Yeni rol formunu aç.
  function startNew() {
    setEditing(null);
    setName("");
    setFree(0);
    setColor("#B87333");
    setTier("");
    setOpen(true);
  }

  // Mevcut rolü düzenlemeye başla (ad kilitli, sayı/renk/seviye düzenlenir).
  function startEdit(r) {
    setEditing(r.name);
    setName(r.name);
    setFree(r.default_free_coffees || 0);
    setColor(r.color || "#B87333");
    setTier(r.tier || "");
    setOpen(true);
  }

  function closeForm() {
    setOpen(false);
    setEditing(null);
  }

  async function saveRole() {
    const n = name.trim();
    if (!n) {
      toast.error("Rol adı gir");
      return;
    }
    setBusy(true);
    // name primary key → aynı isim = güncelle, yeni isim = ekle (silmeden).
    const { error } = await supabase.from("custom_roles").upsert(
      {
        name: n,
        default_free_coffees: Number(free) || 0,
        color,
        tier: tier || null, // "" → null (seviyesiz rol)
      },
      { onConflict: "name" }
    );
    setBusy(false);
    if (error) {
      toast.error("Kaydedilemedi: " + error.message);
      return;
    }
    toast.success(editing ? `Rol güncellendi: ${n}` : `Rol eklendi: ${n}`);
    closeForm();
    onChanged();
  }

  async function removeRole(n) {
    if (!window.confirm(`"${n}" rolü silinsin mi? (Kullanıcıların rolü boşalır)`))
      return;
    const { error } = await supabase.from("custom_roles").delete().eq("name", n);
    if (error) {
      toast.error("Silinemedi: " + error.message);
      return;
    }
    toast.success(`Rol silindi: ${n}`);
    if (editing === n) closeForm();
    onChanged();
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Roller</h2>
        <div className="content-actions">
          {open ? (
            <button className="btn-secondary" onClick={closeForm}>
              Kapat
            </button>
          ) : (
            <button className="btn-secondary" onClick={startNew}>
              + Yeni Rol
            </button>
          )}
        </div>
      </div>
      <p className="hint">
        Rol atanınca role tanımlı varsayılan bedava kahve otomatik eklenir.
        Role bir <b>seviye</b> bağlarsan (Seviye İndirimleri sayfasındaki
        indirim uygulanır), o rolü alan kullanıcı kahve sayısından bağımsız o
        indirimi kazanır. Mevcut rolü düzenlemek için ✎ simgesine bas.
      </p>

      {open && (
        <div className="role-form">
          <div className="field">
            <label>Rol adı</label>
            <input
              value={name}
              placeholder="VIP"
              disabled={!!editing}
              title={editing ? "Rol adı değiştirilemez" : ""}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Varsayılan bedava kahve</label>
            <input
              type="number"
              min={0}
              value={free}
              onChange={(e) => setFree(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Seviye (indirim)</label>
            <select
              className="filter-select"
              value={tier}
              onChange={(e) => setTier(e.target.value)}
            >
              {tierOptions.map((t) => (
                <option key={t.key || "none"} value={t.key}>
                  {t.emoji} {t.key ? t.label : "Seviye yok"}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Renk</label>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </div>
          <button className="btn-primary" disabled={busy} onClick={saveRole}>
            {busy ? "…" : editing ? "Güncelle" : "Kaydet"}
          </button>
        </div>
      )}

      {roles.length === 0 ? (
        <div className="empty">Henüz rol tanımlı değil.</div>
      ) : (
        <div className="role-chips">
          {roles.map((r) => (
            <span
              key={r.name}
              className={"role-chip" + (editing === r.name ? " editing" : "")}
              style={{ borderColor: r.color || "#B87333" }}
            >
              <span
                className="role-dot"
                style={{ background: r.color || "#B87333" }}
              />
              {r.name}
              {r.default_free_coffees > 0 && (
                <span className="role-free">+{r.default_free_coffees}☕</span>
              )}
              {r.tier && (
                <span className="role-tier" title="Bu role bağlı seviye">
                  {tierOptions.find((t) => t.key === r.tier)?.emoji}{" "}
                  {tierOptions.find((t) => t.key === r.tier)?.label}
                </span>
              )}
              <button
                className="role-edit"
                title="Düzenle"
                onClick={() => startEdit(r)}
              >
                ✎
              </button>
              <button
                className="role-del"
                title="Sil"
                onClick={() => removeRole(r.name)}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

// =============================================================================
// Bedava kahve modalı — HEDEF ODAKLI: "yeni bakiye kaç olsun?" tek ekran.
// Eski iki-sekmeli (delta vs set) tasarım karışıktı; ikisi de aynı sonuca
// (bakiyeyi değiştir) varıyordu. Artık admin hedef sayıyı belirler, modal
// bunu doğrudan set eder (onSet). Hızlı butonlar +/- delta uygular.
// =============================================================================
function FreeCoffeeModal({ user, onClose, onSet }) {
  const current = freeOf(user);
  const [target, setTarget] = useState(current); // hedef yeni bakiye
  const [busy, setBusy] = useState(false);
  const name = displayName(user);

  const value = Math.max(0, Number(target) || 0);
  const delta = value - current; // önizleme için fark
  const changed = value !== current;

  // Hedef bakiyeye ayarla.
  async function save() {
    setBusy(true);
    const ok = await onSet(user.id, value);
    setBusy(false);
    if (ok) onClose();
  }

  // Hızlı +/- (hedefi göreli değiştirir; alt sınır 0).
  const bump = (d) => setTarget((v) => Math.max(0, (Number(v) || 0) + d));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Bedava Kahve</h3>
          <button className="modal-x" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="modal-sub">
          <b>{name}</b> kullanıcısının bedava kahve hakkını ayarla.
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
            {changed && (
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
              disabled={value <= 0}
              aria-label="Azalt"
            >
              −
            </button>
            <input
              type="number"
              min={0}
              className="fc-step-input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <button
              type="button"
              className="fc-step-btn"
              onClick={() => bump(1)}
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
                >
                  +{n}
                </button>
              ))}
              <button
                type="button"
                className="fc-quick-btn fc-quick-zero"
                onClick={() => setTarget(0)}
                disabled={current === 0 && value === 0}
                title="Tüm bedava hakları sıfırla"
              >
                Sıfırla
              </button>
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button
            className="btn-primary"
            disabled={busy || !changed}
            onClick={save}
          >
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Rol atama modalı
// =============================================================================
function RoleModal({ user, roles, tierOptions, onClose, onSet }) {
  const [selected, setSelected] = useState(user.custom_role || "");
  const [applyDefault, setApplyDefault] = useState(true);
  // Sabit seviye — "" = otomatik. Kullanıcının mevcut forced_tier'ı ile başlar.
  const [tier, setTier] = useState(user.forced_tier || "");
  const [busy, setBusy] = useState(false);
  const name = displayName(user);
  const selectedDef = roles.find((r) => r.name === selected);
  const tierOf = (key) => tierOptions.find((t) => t.key === key);
  const currentTier = user.forced_tier ? tierOf(user.forced_tier) : null;

  // Esc ile kapat — sheet/modal alışkanlığı.
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit() {
    setBusy(true);
    const ok = await onSet(user.id, selected, applyDefault, tier);
    setBusy(false);
    if (ok) onClose();
  }

  // "Rolsüz" + tanımlı roller — hepsi aynı seçilebilir kart biçiminde.
  const roleChoices = [
    { name: "", label: "Rolsüz", color: null, meta: ["Rol atanmaz"] },
    ...roles.map((r) => ({
      name: r.name,
      label: r.name,
      color: r.color || "#B87333",
      meta: [
        r.default_free_coffees > 0 ? `+${r.default_free_coffees} bedava` : null,
        r.tier ? `${tierOf(r.tier)?.label || r.tier} seviye` : null,
      ].filter(Boolean),
    })),
  ];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal rm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rm-title"
        onClick={(e) => e.stopPropagation()}
      >
        {/* SABİT BAŞLIK — gövde kayarken yerinde kalır */}
        <div className="rm-head">
          <div className="rm-avatar" aria-hidden="true">
            {(name.trim()[0] || "?").toLocaleUpperCase("tr")}
          </div>
          <div className="rm-head-text">
            <h3 id="rm-title">Rol &amp; Seviye</h3>
            <div className="rm-user">
              <b>{name}</b>
              {user.email && name !== user.email && <span>{user.email}</span>}
            </div>
            {(user.custom_role || currentTier) && (
              <div className="rm-current">
                {user.custom_role && <span className="rm-tag">🏷️ {user.custom_role}</span>}
                {currentTier && (
                  <span className="rm-tag">
                    {currentTier.emoji} {currentTier.label}
                  </span>
                )}
              </div>
            )}
          </div>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>

        {/* KAYAN GÖVDE */}
        <div className="rm-body">
          <section className="rm-section">
            <div className="rm-section-head">
              <h4>Rol</h4>
              <span>{roles.length} rol tanımlı</span>
            </div>
            {roles.length === 0 ? (
              <div className="empty">
                Henüz rol tanımlı değil. Rol atamak için önce yukarıdaki{" "}
                <b>Roller</b> bölümünden <b>+ Yeni Rol</b> oluştur. (Seviye
                atamak için role gerek yok.)
              </div>
            ) : (
              <div className="rm-grid rm-grid-roles" role="radiogroup" aria-label="Rol">
                {roleChoices.map((r) => {
                  const on = selected === r.name;
                  return (
                    <button
                      key={r.name || "none"}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={"rm-option" + (on ? " on" : "")}
                      onClick={() => setSelected(r.name)}
                      title={r.label}
                    >
                      <span
                        className={"rm-dot" + (r.color ? "" : " rm-dot-empty")}
                        style={r.color ? { background: r.color } : undefined}
                      />
                      <span className="rm-option-text">
                        <span className="rm-option-label">{r.label}</span>
                        {r.meta.length > 0 && (
                          <span className="rm-option-meta">{r.meta.join(" · ")}</span>
                        )}
                      </span>
                      <span className="rm-check" aria-hidden="true">✓</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Seçili rolün seviyesi varsa net bir bilgilendirme kutusu */}
            {selectedDef?.tier && (
              <div className="info-box">
                <span className="info-box-ic">✨</span>
                <span>
                  Bu rol <b>{tierOf(selectedDef.tier)?.label || selectedDef.tier}</b>{" "}
                  seviyesi verir — kullanıcı her damgada bu seviyenin indirimini
                  kazanır (kahve sayısından bağımsız).
                </span>
              </div>
            )}

            {/* Rolün varsayılan bedava kahvesi varsa ekleme toggle'ı */}
            {selected && (selectedDef?.default_free_coffees || 0) > 0 && (
              <label className="toggle-row toggle-inset">
                <div className="toggle-info">
                  <span className="toggle-label">Varsayılan bedava kahveyi ekle</span>
                  <span className="toggle-desc">
                    +{selectedDef.default_free_coffees} bedava kahve hakkı
                  </span>
                </div>
                <span className="switch">
                  <input
                    type="checkbox"
                    checked={applyDefault}
                    onChange={(e) => setApplyDefault(e.target.checked)}
                  />
                  <span className="slider" />
                </span>
              </label>
            )}
          </section>

          {/* Kullanıcıya ÖZEL seviye override — rolden bağımsız. Genelde role
              seviye bağlamak yeterli; bu, tek kişiye rol dışı ekstra içindir. */}
          <section className="rm-section">
            <div className="rm-section-head">
              <h4>Kişiye Özel Seviye</h4>
              <span>İsteğe bağlı</span>
            </div>
            <div className="rm-grid rm-grid-tiers" role="radiogroup" aria-label="Kişiye özel seviye">
              {tierOptions.map((t) => {
                const on = tier === t.key;
                const sub = !t.key
                  ? "Kahve sayısına göre"
                  : t.discount > 0
                    ? `%${t.discount} indirim`
                    : "İndirim yok";
                return (
                  <button
                    key={t.key || "auto"}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={"rm-option rm-tier" + (on ? " on" : "")}
                    onClick={() => setTier(t.key)}
                    title={t.key ? t.label : "Otomatik"}
                  >
                    <span className="rm-tier-emoji">{t.emoji}</span>
                    <span className="rm-option-text">
                      <span className="rm-option-label">{t.key ? t.label : "Otomatik"}</span>
                      <span className="rm-option-meta">
                        {sub}
                        {t.student ? " · öğrenci" : ""}
                      </span>
                    </span>
                    <span className="rm-check" aria-hidden="true">✓</span>
                  </button>
                );
              })}
            </div>
            <p className="modal-note">
              Genelde <b>role seviye bağlamak yeterli</b> — bunu Otomatik bırak.
              Yalnızca bu kişiye, rolünden bağımsız ekstra seviye vermek istersen
              seç. Kullanıcı zaten daha üst seviyedeyse <b>düşürülmez</b>.
            </p>
          </section>
        </div>

        {/* SABİT ALT ÇUBUK */}
        <div className="modal-actions rm-actions">
          <button className="btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}
