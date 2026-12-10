import { Info } from "lucide-react";
import { SEVERITY, STATUS, crashFreeState, fmtPct } from "./util";

// Uygulama Sağlığı — küçük ortak parçalar. Durum her zaman METİNLE yazılır;
// renk yalnız destekler.

export function SeverityPill({ severity }) {
  const s = SEVERITY[severity] || { label: severity || "—", cls: "ah-neutral" };
  return <span className={"pill " + s.cls}>{s.label}</span>;
}

export function StatusPill({ status }) {
  const s = STATUS[status] || { label: status || "—", cls: "ah-neutral" };
  return <span className={"pill " + s.cls}>{s.label}</span>;
}

/** Crash-free oranı + durum hapı. Örneklem yetersizse yüzde yerine uyarı. */
export function CrashFree({ rate, sampleOk, n, compact }) {
  const st = crashFreeState(rate, sampleOk, n);
  if (rate == null) return <span className="ah-muted">—</span>;
  if (sampleOk === false) return <span className={"pill " + st.cls}>{st.label}</span>;
  return (
    <span className="ah-cf">
      <b>{fmtPct(rate)}</b>
      {!compact && <span className={"pill " + st.cls}>{st.label}</span>}
    </span>
  );
}

export function Section({ title, right, children, className = "" }) {
  return (
    <section className={"analytics-block ah-section " + className}>
      {(title || right) && (
        <div className="an-block-head">
          {title && <div className="block-title" style={{ margin: 0 }}>{title}</div>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Note({ children }) {
  return (
    <p className="ah-note">
      <Info size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function Loading() {
  return <div className="chart-empty">Yükleniyor…</div>;
}

export function Empty({ children = "Bu aralıkta kayıt yok" }) {
  return <div className="chart-empty">{children}</div>;
}

/** Fonksiyon yok / yetki yok / yükleniyor durumlarını tek yerde ele alır. */
export function RpcState({ q, children, missingText = "Bu bölümün veritabanı fonksiyonu henüz kurulmamış." }) {
  if (q.loading && !q.data) return <Loading />;
  if (q.missing) return <Empty>{missingText}</Empty>;
  if (q.error && !q.data) return <Empty>Veri yüklenemedi.</Empty>;
  if (!q.data) return <Empty />;
  return children(q.data);
}

/** Basit tablo kabuğu (mevcut .table-wrap > .table-scroll > table.dtable). */
export function Table({ head, children, minWidth }) {
  return (
    <div className="table-wrap">
      <div className="table-scroll">
        <table className="dtable" style={minWidth ? { minWidth } : undefined}>
          <thead>
            <tr>{head}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}
