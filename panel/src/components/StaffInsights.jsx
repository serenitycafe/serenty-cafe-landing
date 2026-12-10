import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { itemText } from "../lib/loyaltyItem";

// =============================================================================
// Personel — seçili dönemde hangi personel kaç QR okuttu
// =============================================================================
// Kaynak: analytics_staff RPC (serentycafe-app migrations/20261212100600_staff_goals.sql).
// Her kasa işlemi loyalty_events'e personeliyle yazılır (QR'da qr_tokens.created_by,
// üye numarasıyla işlemde işlemi yapan hesap). Dönem seçimi Analiz sayfasının seçicisi.
//
//   Okutma       : yaprak + ücretsiz kahve + kupon işlemleri
//   Yaprak       : verilen yaprak adedi (çoklu okutma adet kadar sayılır)
//   Ücretsiz     : kullanılan ücretsiz kahve adedi
//   Kupon        : kullanılan çark kuponu (yalnız dönemde varsa sütun çıkar)
//   Yeni müşteri : ilk yaprağı bu personelden + üyeliği işlemden ≤ N dk önce açılmış
//                  (kasada uygulamayı indirtip kaydettirdiği müşteri)

const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

/**
 * Seçili dönemin ve önceki dönemin personel özeti (Analiz sayfası dönemi
 * değiştikçe yeniden yüklenir). range: AnalyticsPanel resolveRange çıktısı
 * ({ from, to, prev: { from, to } } — ms). null → yükleme yok.
 */
export function useStaffAnalytics(range) {
  const [state, setState] = useState({ data: null, prev: null, loading: true });
  const key = range ? `${range.from}|${range.to}|${range.prev?.from}|${range.prev?.to}` : "";
  useEffect(() => {
    if (!range) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const iso = (ms) => new Date(ms).toISOString();
    const call = (from, to) => supabase.rpc("analytics_staff", { p_from: iso(from), p_to: iso(to) });
    Promise.all([
      call(range.from, range.to),
      range.prev ? call(range.prev.from, range.prev.to) : Promise.resolve({ data: null }),
    ]).then(([cur, prev]) => {
      if (!alive) return;
      if (cur.error) console.warn("analytics_staff:", cur.error.message);
      const ok = (r) => (r?.error || r?.data?.ok === false ? null : r?.data ?? null);
      setState({ data: ok(cur), prev: ok(prev), loading: false });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function Trend({ cur, prev }) {
  if (prev == null) return null;
  const c = Number(cur) || 0;
  const p = Number(prev) || 0;
  if (p === 0 && c === 0) return null;
  if (p === 0) return <span className="trend up">yeni</span>;
  const pct = Math.round(((c - p) / p) * 100);
  if (pct === 0) return <span className="trend flat">±0%</span>;
  return (
    <span className={"trend " + (pct > 0 ? "up" : "down")}>
      {pct > 0 ? "▲" : "▼"} {Math.abs(pct)}%
    </span>
  );
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toLocaleUpperCase("tr-TR") || "?";
}

function lastScan(iso) {
  if (!iso) return "Bu dönemde okutma yok";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return (
    "Son okutma: " +
    (sameDay
      ? d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))
  );
}

const ROLE_LABEL = { staff: null, admin: "Yönetici", deleted: "Silinmiş hesap" };

export default function StaffInsights({ data, prev, loading, periodVs }) {
  const rows = data?.staff || [];
  const prevById = new Map((prev?.staff || []).map((r) => [r.staff_id, r]));
  const maxScans = rows.reduce((m, r) => Math.max(m, Number(r.scans) || 0), 0);
  const total = rows.reduce(
    (t, r) => ({
      scans: t.scans + (Number(r.scans) || 0),
      stamp: t.stamp + (Number(r.stamp_coffees) || 0),
      free: t.free + (Number(r.free_coffees) || 0),
      fresh: t.fresh + (Number(r.new_customers) || 0),
    }),
    { scans: 0, stamp: 0, free: 0, fresh: 0 },
  );
  // Koordinat'taki "Doğum g." sütununun yerinde: kupon (yalnız dönemde varsa)
  const showBirthday = rows.some((r) => Number(r.coupons) > 0);
  const unassigned = Number(data?.unassigned?.scans) || 0;
  const windowMin = data?.window_min || 10;

  return (
    <div className="analytics-block">
      <div className="an-block-head">
        <div className="block-title" style={{ margin: 0 }}>Personel</div>
        <span className="an-pill" title="Müşterinin ilk yaprağı ve üyeliği işlemden kısa süre önce açılmış">
          Yeni müşteri: kayıttan ≤ {windowMin} dk sonra ilk yaprak
        </span>
      </div>

      {loading ? (
        <div className="chart-empty">Yükleniyor…</div>
      ) : !data ? (
        <div className="chart-empty">Personel verisi alınamadı.</div>
      ) : rows.length === 0 ? (
        <div className="chart-empty">
          Henüz personel yok. <Link className="an-note-link" to="/ayarlar?sekme=panel_users">Panel Kullanıcıları →</Link>
        </div>
      ) : (
        <>
          <div className="sf-totals">
            <div><b>{fmt(total.scans)}</b><span>QR okutma</span></div>
            <div><b>{fmt(total.stamp)}</b><span>yaprak</span></div>
            <div><b>{fmt(total.free)}</b><span>{itemText("ücretsiz {urun}")}</span></div>
            <div className="sf-accent"><b>{fmt(total.fresh)}</b><span>yeni müşteri</span></div>
          </div>

          <div className="an-list sf-list">
            <div className={"sf-row sf-head" + (showBirthday ? " with-bday" : "")}>
              <span />
              <span>Personel</span>
              <span>Okutma</span>
              <span>Yaprak</span>
              <span>Ücretsiz</span>
              {showBirthday && <span>Kupon</span>}
              <span>Yeni müşteri</span>
            </div>
            {rows.map((r, i) => {
              const p = prevById.get(r.staff_id);
              const tag = ROLE_LABEL[r.role];
              const scans = Number(r.scans) || 0;
              return (
                <div className={"sf-row" + (showBirthday ? " with-bday" : "") + (scans ? "" : " idle")} key={r.staff_id}>
                  <span className="sf-avatar" aria-hidden="true">{initials(r.name)}</span>
                  <div className="sf-main">
                    <div className="sf-name">
                      <span className="sf-name-txt">{r.name}</span>
                      {tag && <span className="sf-tag">{tag}</span>}
                      {i === 0 && scans > 0 && rows.length > 1 && <span className="an-badge">en çok okutan</span>}
                    </div>
                    <div className="sf-sub">{lastScan(r.last_scan_at)}</div>
                    <div className="an-game-bar">
                      <div className="an-game-fill" style={{ width: `${maxScans ? (scans / maxScans) * 100 : 0}%` }} />
                    </div>
                  </div>
                  <div className="sf-num" data-label="Okutma">
                    <b>{fmt(scans)}</b>
                    <Trend cur={scans} prev={prev ? Number(p?.scans) || 0 : null} />
                  </div>
                  <div className="sf-num" data-label="Yaprak"><b>{fmt(r.stamp_coffees)}</b></div>
                  <div className="sf-num" data-label="Ücretsiz"><b>{fmt(r.free_coffees)}</b></div>
                  {showBirthday && (
                    <div className="sf-num" data-label="Kupon"><b>{fmt(r.coupons)}</b></div>
                  )}
                  <div className="sf-num sf-accent" data-label="Yeni müşteri">
                    <b>{fmt(r.new_customers)}</b>
                    <span>{fmt(r.customers)} müşteriden</span>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="sf-note">
            Okutma trendi {periodVs}. {itemText("Ücretsiz {urun}")} ve kupon kullanımı yeni müşteri sayılmaz.
            {unassigned > 0 && (
              <> {fmt(unassigned)} işlem personel bilgisi olmadan kaydedildi (personel hesabı silinmiş).</>
            )}
          </p>
        </>
      )}
    </div>
  );
}
