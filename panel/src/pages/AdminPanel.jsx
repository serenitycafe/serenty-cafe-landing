import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "../lib/supabase";
import { useStampGoal } from "../lib/useStampGoal";
import { useToast } from "../components/Toast.jsx";

const PAGE_SIZE = 12;

// Sıralanabilir kolonlar (başlığa tıklayınca sıralama).
//
// `sortField`: kolon adı DB alanından farklıysa eşleme. Sıralama SUNUCUDA
// yapılıyor (Supabase .order) çünkü tablo sayfalanmış — istemcide sıralamak
// yalnızca görünen sayfayı sıralar ve yanlış sonuç verir.
const COLUMNS = [
  { key: "name", label: "Müşteri", sortable: true },
  // Damga hücresi current_stamps kadar noktayı dolduruyor → o alanla sıralanır.
  { key: "stamps", label: "Damga", sortable: true, sortField: "current_stamps" },
  { key: "total_coffees", label: "Toplam", sortable: true },
  // Ücretsiz = earned - used. DB'de free_coffees_available generated column'u
  // aynı formülü tutuyor ve indeksli (supabase/migrations_admin_panel.sql).
  { key: "free", label: "Ücretsiz", sortable: true, sortField: "free_coffees_available" },
  { key: "updated_at", label: "Son aktivite", sortable: true },
];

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
  return Math.max(0, (u.free_coffees_earned || 0) - (u.free_coffees_used || 0));
}

export default function AdminPanel() {
  // Damga eşiği panel ayarından (5 | 10) — sabit değil, bkz. useStampGoal.
  const STAMP_GOAL = useStampGoal();
  // ⚠️ REALTIME CALLBACK İÇİN REF GEREKLİ.
  // Aşağıdaki abonelik effect'i `[loadToday]` ile kurulu ve eşiği closure'dan
  // okuyor. Eşik ayar yüklendikten SONRA (5 → 10) değiştiği için, doğrudan
  // değişkeni kullanmak canlı okutma şeridinde ESKİ değeri (5) dondururdu.
  // Effect'i eşiğe bağlamak ise her ayar yüklemesinde Realtime kanalını
  // yeniden kurardı — gereksiz ve okutma bildirimini kaçırma riski.
  const stampGoalRef = useRef(STAMP_GOAL);
  stampGoalRef.current = STAMP_GOAL;
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sortCol, setSortCol] = useState("updated_at");
  const [sortDir, setSortDir] = useState("desc");
  const [onlyFree, setOnlyFree] = useState(false);
  const [page, setPage] = useState(0);

  const [live, setLive] = useState(null);
  const [flashId, setFlashId] = useState(null);
  // Bugünün özet şeridi (kasa personeli için hızlı bakış) — analytics_summary.
  const [today, setToday] = useState(null);
  const channelRef = useRef(null);
  const liveTimer = useRef(null);
  const toast = useToast();

  // Bugünün özetini yükle. Gün başlangıcı Türkiye saatine (UTC+3, DST yok)
  // göre hesaplanır — kasa bilgisayarı farklı saat dilimindeyse bile "bugün"
  // TR takvim günüyle aynı olsun (analiz sayfasıyla tutarlı).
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
    let q = supabase
      .from("profiles")
      .select(
        "id, first_name, last_name, email, phone, current_stamps, total_coffees, free_coffees_earned, free_coffees_used, updated_at, created_at, admin_sort_priority",
        { count: "exact" }
      );

    if (debouncedQuery) {
      const safe = debouncedQuery.replace(/[%,()]/g, " ").trim();
      if (safe) {
        const like = `%${safe}%`;
        q = q.or(
          `first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`
        );
      }
    }

    if (onlyFree) q = q.gt("free_coffees_available", 0);

    // BİRİNCİL sıralama: test hesabı (admin_sort_priority=1) her zaman en sonda.
    // Diğer herkes (0) önce gelir; sonra seçili sütuna göre sıralanır.
    q = q.order("admin_sort_priority", { ascending: true });

    const asc = sortDir === "asc";
    if (sortCol === "name") {
      q = q
        .order("first_name", { ascending: asc, nullsFirst: false })
        .order("last_name", { ascending: asc, nullsFirst: false });
    } else {
      // Kolon adı DB alanından farklıysa COLUMNS'taki sortField kullanılır
      // (ör. "stamps" → current_stamps, "free" → free_coffees_available).
      const field =
        COLUMNS.find((c) => c.key === sortCol)?.sortField || sortCol;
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
  }, [debouncedQuery, sortCol, sortDir, onlyFree, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: görünen satır güncellenirse yerinde tazele + flash + canlı bildirim.
  useEffect(() => {
    channelRef.current = supabase
      .channel("admin-profiles")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
        (payload) => {
          const u = payload.new;
          const old = payload.old || {};
          if (!u) return;
          // Kasa dışı hareket (ör. uygulamadan ücretsiz kahve hediyesi)
          // updated_at'i değiştirmez (bkz. supabase/free_coffee_gift.sql) →
          // satır tazelenir ama okutma bildirimi/flash gösterilmez.
          const isKasa = !old.updated_at || u.updated_at !== old.updated_at;
          const wasEarn =
            isKasa && (u.total_coffees || 0) > (old.total_coffees || 0);
          const wasRedeem =
            isKasa && (u.free_coffees_used || 0) > (old.free_coffees_used || 0);

          setUsers((prev) => {
            const idx = prev.findIndex((x) => x.id === u.id);
            if (idx === -1) return prev;
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...u };
            return copy;
          });

          if (wasEarn || wasRedeem) {
            const free = freeOf(u);
            const detail =
              u.current_stamps === 0 && wasEarn
                ? `Kart doldu! ${free} ücretsiz kahve hakkı`
                : `${u.current_stamps || 0}/${stampGoalRef.current} damga • toplam ${
                    u.total_coffees || 0
                  }`;
            setLive({ name: `${shortName(u)} ☕`, detail });
            setFlashId(u.id);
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

  // Test hesabı her zaman en sonda (sunucu sıralamasına ek client-side güvence).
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
    setOnlyFree(false);
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Kahve Dostları</h1>
          <p className="page-sub">
            Toplam <b>{total}</b> müdavim. Damga ve kahve hareketleri canlı yansır.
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
            ▦ <b>{today.scans ?? 0}</b> okutma
          </span>
          <span className="today-item">
            🎁 <b>{today.free_given ?? 0}</b> ücretsiz
          </span>
          <span className="today-item">
            🎉 <b>{today.cards_completed ?? 0}</b> dolan kart
          </span>
          <span className="today-item">
            ☕ <b>{today.unique_users ?? 0}</b> müdavim
          </span>
          <span className="today-label">bugün</span>
        </div>
      )}

      {/* Filtre çubuğu */}
      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Ad, e-posta veya telefon ara…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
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
                      <td data-label="Damga">
                        <div className="stamps">
                          {Array.from({ length: STAMP_GOAL }).map((_, i) => (
                            <span
                              key={i}
                              className={
                                "dot" + (i < (u.current_stamps || 0) ? " on" : "")
                              }
                            />
                          ))}
                        </div>
                      </td>
                      <td className="dt-num" data-label="Toplam">
                        {u.total_coffees || 0}
                      </td>
                      <td data-label="Ücretsiz">
                        {free > 0 ? (
                          <span className="pill free">{free}</span>
                        ) : (
                          <span className="dt-sub">—</span>
                        )}
                      </td>
                      <td className="dt-sub" data-label="Son aktivite">
                        {u.updated_at
                          ? new Date(u.updated_at).toLocaleString("tr-TR", {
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
