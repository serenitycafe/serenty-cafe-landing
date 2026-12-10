import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "../lib/supabase";
import { rpc, errText } from "../lib/api";
import { useStampGoal } from "../lib/useStampGoal";
import { useToast } from "../components/Toast.jsx";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";

const PAGE_SIZE = 12;

// Sıralanabilir kolonlar (başlığa tıklayınca sıralama).
//
// Serenity: liste admin_customers RPC'sinden gelir (profiles + loyalty_accounts).
// Sıralama SUNUCUDA yapılır (tablo sayfalanmış). `sort`: RPC'nin p_sort değeri,
// `nativeDir`: RPC'nin o anahtar için sıraladığı yön. Ters yön istenirse aynı
// sıralamanın SONUNDAN sayfa okunup ters çevrilir (bkz. fetchCustomers).
// Ücretsiz kahve için RPC'de sıralama yok → sıralanamaz.
const COLUMNS = [
  { key: "name", label: "Müşteri", sortable: true, sort: "name", nativeDir: "asc" },
  // Yaprak hücresi karttaki yaprak kadar noktayı dolduruyor → o alanla sıralanır.
  { key: "stamps", label: "Yaprak", sortable: true, sort: "stamps", nativeDir: "desc" },
  { key: "total_coffee", label: "Toplam", sortable: true, sort: "coffee", nativeDir: "desc" },
  { key: "free", label: "Ücretsiz", sortable: false },
  { key: "last_purchase_at", label: "Son aktivite", sortable: true, sort: "last_purchase", nativeDir: "desc" },
];

// admin_customers'tan bir sayfa getirir. Ters yönde: önce toplam alınır, sonra
// sıralamanın sonundan ilgili dilim okunup ters çevrilir (sayfalama doğru kalır).
export async function fetchCustomers({ search, filter, sort, reverse, page, pageSize }) {
  const base = { p_search: search || null, p_filter: filter || "all", p_sort: sort };
  if (!reverse) {
    const d = await rpc("admin_customers", { ...base, p_limit: pageSize, p_offset: page * pageSize });
    return { rows: d?.rows || [], total: d?.total || 0 };
  }
  const head = await rpc("admin_customers", { ...base, p_limit: 1, p_offset: 0 });
  const total = head?.total || 0;
  const end = total - page * pageSize;
  if (end <= 0) return { rows: [], total };
  const start = Math.max(0, end - pageSize);
  const d = await rpc("admin_customers", { ...base, p_limit: end - start, p_offset: start });
  return { rows: [...(d?.rows || [])].reverse(), total: d?.total ?? total };
}

function displayName(u) {
  const n = `${u.first_name || ""} ${u.last_name || ""}`.trim();
  return n || u.email || "İsimsiz";
}
function shortName(u) {
  const f = (u.first_name || "").trim();
  const l = (u.last_name || "").trim();
  if (f && l) return `${f} ${l.charAt(0).toUpperCase()}.`;
  return displayName(u);
}
function freeOf(u) {
  return Math.max(0, u.rewards || 0);
}

export default function AdminPanel() {
  const item = useLoyaltyItem();
  // Yaprak hedefi panel ayarından (loyalty.stamp_goal) — sabit değil, bkz. useStampGoal.
  const STAMP_GOAL = useStampGoal();
  // ⚠️ REALTIME CALLBACK İÇİN REF GEREKLİ.
  // Aşağıdaki abonelik effect'i `[loadToday]` ile kurulu ve hedefi closure'dan
  // okuyor. Hedef ayar yüklendikten SONRA değişebildiği için, doğrudan
  // değişkeni kullanmak canlı okutma şeridinde ESKİ değeri dondururdu.
  const stampGoalRef = useRef(STAMP_GOAL);
  stampGoalRef.current = STAMP_GOAL;
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortCol, setSortCol] = useState("last_purchase_at");
  const [sortDir, setSortDir] = useState("desc");
  const [onlyFree, setOnlyFree] = useState(false);
  const [page, setPage] = useState(0);

  const [live, setLive] = useState(null);
  const [flashId, setFlashId] = useState(null);
  // Bugünün özet şeridi (kasa personeli için hızlı bakış) — analytics_summary.
  const [today, setToday] = useState(null);
  const channelRef = useRef(null);
  const liveTimer = useRef(null);
  // Realtime karşılaştırması için son bilinen hesap değerleri (user_id → hesap).
  // loyalty_accounts yayınında payload.old yalnız anahtarı taşır; artışı
  // (okutma / ücretsiz kullanım) buradaki önceki değerle anlarız.
  const seenRef = useRef(new Map());
  const usersRef = useRef([]);
  usersRef.current = users;
  const toast = useToast();

  // Bugünün özetini yükle. Gün başlangıcı Türkiye saatine (UTC+3, DST yok)
  // göre hesaplanır — kasa bilgisayarı farklı saat dilimindeyse bile "bugün"
  // TR takvim günüyle aynı olsun (analiz sayfasıyla tutarlı).
  // analytics yetkisi olmayan personelde RPC 'forbidden' döner → şerit gizli kalır.
  const loadToday = useCallback(async () => {
    const TR_OFFSET_MS = 3 * 60 * 60 * 1000;
    const trNow = new Date(Date.now() + TR_OFFSET_MS);
    trNow.setUTCHours(0, 0, 0, 0); // TR gece yarısı (UTC alanlarında)
    const from = new Date(trNow.getTime() - TR_OFFSET_MS); // gerçek UTC
    const { data, error } = await supabase.rpc("analytics_summary", {
      p_from: from.toISOString(),
      p_to: new Date().toISOString(),
    });
    if (!error && data && !data.error) setToday(data);
  }, []);

  useEffect(() => {
    loadToday();
  }, [loadToday]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setPage(0);
  }, [debouncedQuery, sortCol, sortDir, onlyFree]);

  const load = useCallback(async () => {
    setLoading(true);
    const col = COLUMNS.find((c) => c.key === sortCol);
    try {
      const { rows, total: t } = await fetchCustomers({
        search: debouncedQuery,
        filter: onlyFree ? "reward" : "all",
        sort: col?.sort || "last_purchase",
        reverse: !!col && sortDir !== col.nativeDir,
        page,
        pageSize: PAGE_SIZE,
      });
      setUsers(rows);
      setTotal(t);
      for (const r of rows) {
        seenRef.current.set(r.id, {
          stamps: r.stamps,
          rewards: r.rewards,
          total_coffee: r.total_coffee,
          rewards_redeemed: r.rewards_redeemed,
        });
      }
    } catch (error) {
      console.error(error);
      toast.error("Kullanıcılar yüklenemedi: " + errText(error));
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, sortCol, sortDir, onlyFree, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: kasada okutma / ücretsiz kahve kullanımı loyalty_accounts'u günceller.
  // Görünen satır yerinde tazelenir + flash + canlı bildirim.
  useEffect(() => {
    channelRef.current = supabase
      .channel("admin-loyalty")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "loyalty_accounts" },
        async (payload) => {
          const a = payload.new;
          if (!a?.user_id) return;
          const prev = seenRef.current.get(a.user_id) || null;
          seenRef.current.set(a.user_id, {
            stamps: a.stamps,
            rewards: a.rewards,
            total_coffee: a.total_coffee,
            rewards_redeemed: a.rewards_redeemed,
          });
          // Önceki değer bilinmiyorsa (görünmeyen müşteri) son alışverişin
          // tazeliğine bakılır: kasada okutma last_purchase_at'i şimdiye çeker.
          const wasEarn = prev
            ? (a.total_coffee || 0) > (prev.total_coffee || 0)
            : !!a.last_purchase_at && Date.now() - new Date(a.last_purchase_at).getTime() < 60000;
          const wasRedeem = prev
            ? (a.rewards_redeemed || 0) > (prev.rewards_redeemed || 0)
            : false;
          const cardFilled = wasEarn && (prev ? (a.rewards || 0) > (prev.rewards || 0) : a.stamps === 0);

          setUsers((list) => {
            const idx = list.findIndex((x) => x.id === a.user_id);
            if (idx === -1) return list;
            const copy = [...list];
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

          if (wasEarn || wasRedeem) {
            let name = null;
            const row = usersRef.current.find((x) => x.id === a.user_id);
            if (row) name = shortName(row);
            else {
              const { data } = await supabase.rpc("panel_profile_names", { p_ids: [a.user_id] });
              name = (Array.isArray(data) && data[0]?.name) || "Müşteri";
            }
            const detail = cardFilled
              ? itemText(`Kart doldu! ${a.rewards || 0} ücretsiz {urun} hakkı`)
              : `${a.stamps || 0}/${stampGoalRef.current} yaprak • toplam ${a.total_coffee || 0}`;
            setLive({ name: `${name} ${itemText("{urun.emoji}")}`, detail });
            setFlashId(a.user_id);
            if (liveTimer.current) clearTimeout(liveTimer.current);
            liveTimer.current = setTimeout(() => setLive(null), 6000);
            // Yeni okutma geldi → bugünün şeridini tazele.
            loadToday();
          }
          // loadToday useCallback([]) ile sabittir — deps'e eklemek güvenli.
        }
      )
      .subscribe();

    return () => {
      if (channelRef.current) supabase.removeChannel(channelRef.current);
      if (liveTimer.current) clearTimeout(liveTimer.current);
    };
  }, [loadToday]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, (page + 1) * PAGE_SIZE);
  const hasActiveFilters = onlyFree || debouncedQuery;

  const displayUsers = users;

  function toggleSort(col) {
    if (!COLUMNS.find((c) => c.key === col)?.sortable) return;
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir(COLUMNS.find((c) => c.key === col)?.nativeDir || "desc");
    }
  }

  function resetFilters() {
    setQuery("");
    setSortCol("last_purchase_at");
    setSortDir("desc");
    setOnlyFree(false);
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>{item.Name} Dostları</h1>
          <p className="page-sub">
            Toplam <b>{total}</b> müdavim. Yaprak ve {item.name} hareketleri canlı yansır.
          </p>
        </div>
      </div>

      <div className={"live" + (live ? " show" : "")}>
        <div className="ic">🎉</div>
        <div className="txt">
          <b>{live?.name || ""}</b>
          <span>{live?.detail || ""}</span>
        </div>
      </div>

      {/* Bugünün özeti — kasa personeli için tek bakışta gün durumu.
          Canlı okutma geldikçe otomatik tazelenir. */}
      {today && (
        <div className="today-strip">
          <span className="today-item">
            🍃 <b>{today.stamps ?? 0}</b> yaprak
          </span>
          <span className="today-item">
            🎁 <b>{today.rewards_redeemed ?? 0}</b> ücretsiz
          </span>
          <span className="today-item">
            🎉 <b>{today.rewards_earned ?? 0}</b> dolan kart
          </span>
          <span className="today-item">
            {item.emoji} <b>{today.buyers ?? 0}</b> müdavim
          </span>
          <span className="today-label">bugün</span>
        </div>
      )}

      {/* Filtre çubuğu */}
      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Ad, e-posta, telefon veya üye no ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          className={"chip" + (onlyFree ? " on" : "")}
          onClick={() => setOnlyFree((v) => !v)}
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
            {onlyFree && " (ücretsiz hakkı olanlar)"}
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
                  <th
                    key={c.key}
                    className={c.sortable ? "sortable" : ""}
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
                      : "Henüz müdavim yok."}
                  </td>
                </tr>
              ) : (
                displayUsers.map((u) => {
                  const free = freeOf(u);
                  const meta =
                    [u.email, u.phone].filter(Boolean).join("  •  ") || "—";
                  return (
                    <tr key={u.id} className={flashId === u.id ? "flash" : ""}>
                      {/* data-label: telefonda tablo KART düzenine döner ve her
                          hücrenin başına kolon adı yazılır (bkz. styles.css
                          "TABLO → KART" bölümü). İlk hücre kart başlığıdır,
                          etiket almaz. */}
                      <td className="dt-primary">
                        <div className="dt-name">{displayName(u)}</div>
                        <div className="dt-sub">{meta}</div>
                      </td>
                      <td data-label="Yaprak">
                        <div className="stamps">
                          {Array.from({ length: STAMP_GOAL }).map((_, i) => (
                            <span
                              key={i}
                              className={
                                "dot" + (i < (u.stamps || 0) ? " on" : "")
                              }
                            />
                          ))}
                        </div>
                      </td>
                      <td className="dt-num" data-label="Toplam">
                        {u.total_coffee || 0}
                      </td>
                      <td data-label="Ücretsiz">
                        {free > 0 ? (
                          <span className="pill free">{free}</span>
                        ) : (
                          <span className="dt-sub">—</span>
                        )}
                      </td>
                      <td className="dt-sub" data-label="Son aktivite">
                        {u.last_purchase_at
                          ? new Date(u.last_purchase_at).toLocaleString("tr-TR", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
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
    </div>
  );
}
