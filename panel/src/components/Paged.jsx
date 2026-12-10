import { useEffect, useMemo, useState } from "react";

/**
 * Paged — uzun listeleri sayfalara böler (varsayılan 5 satır).
 *
 * NEDEN VAR: analiz sayfasındaki listeler tüm satırları birden çiziyordu;
 * ekran uzayıp okunaksız hâle geliyordu. Sunucu tarafı sayfalama GEREKMİYOR
 * çünkü bu listeler zaten sınırlı (aylık top N, oyun listeleri) ve tek
 * sorguda geliyor — burada yapılan iş yalnızca GÖRÜNTÜLEME dilimlemesi.
 *
 * Kullanım (render-prop):
 *   <Paged items={rows} size={5}>
 *     {(slice) => slice.map((r) => <Row key={r.id} {...r} />)}
 *   </Paged>
 *
 * Tek satır kalan bir sayfada silme/filtre olursa sayfa numarası listenin
 * dışına düşebilir; aşağıdaki useEffect bunu düzeltir (aksi hâlde boş liste
 * görünürdü).
 */
export default function Paged({ items, size = 5, children, className }) {
  const [page, setPage] = useState(0);
  const rows = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const pages = Math.max(1, Math.ceil(rows.length / size));

  // Liste kısalınca (filtre değişti, veri yenilendi) son sayfada kalmayalım.
  useEffect(() => {
    if (page > pages - 1) setPage(0);
  }, [page, pages]);

  const safePage = Math.min(page, pages - 1);
  const slice = rows.slice(safePage * size, safePage * size + size);

  return (
    <>
      <div className={className}>{children(slice)}</div>

      {/* Tek sayfaya sığıyorsa kontrolleri hiç çizme — gereksiz gürültü. */}
      {rows.length > size && (
        <div className="pagination">
          {/* Sınıflar mevcut sayfalama desenidir (.page-btn/.page-info,
              bkz. styles.css) — yeni stil eklemiyoruz ki panelin her yerinde
              sayfalama aynı görünsün. */}
          <button
            type="button"
            className="page-btn"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ‹ Geri
          </button>
          <span className="page-info">
            {safePage + 1} / {pages}
          </span>
          <button
            type="button"
            className="page-btn"
            disabled={safePage >= pages - 1}
            onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
          >
            İleri ›
          </button>
        </div>
      )}
    </>
  );
}
