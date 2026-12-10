import { useMemo } from "react";
import { Link } from "react-router-dom";

// =============================================================================
// Blog analizi — Analiz sayfasının Blog bölümü
// =============================================================================
// Veri: analytics_blog_detail RPC (supabase/analytics_blog.sql), mobilin
// gönderdiği olaylardan (useBlogReadSession). Aynı olaylar PostHog'da da var:
// kişi bazlı akış / huni için orada blog_scroll_depth ve blog_post_exit.
//
// Sorular:
//   • Blog'a kaç kişi girdi, kaç yazı açıldı?
//   • Yazılar ne kadar okunuyor? → okunma oranı (sonuna gelen kişi / açan kişi)
//   • Yazıda ne kadar kalıyorlar? → ortalama / tipik (medyan) aktif süre
// Yazı başına "nereye kadar okundu" ve "ne kadar sonra çıktılar" detayı
// panelden kaldırıldı (2026-10); veri RPC'de durmaya devam ediyor.
// =============================================================================

const fmt = (n) => (Number(n) || 0).toLocaleString("tr-TR");

function fmtDur(s) {
  if (s == null) return "—";
  const v = Math.round(Number(s) || 0);
  if (v < 60) return `${v} sn`;
  return `${Math.floor(v / 60)} dk ${v % 60 ? `${v % 60} sn` : ""}`.trim();
}

const pct = (v) => (v == null ? "—" : `%${v}`);

const SOURCES = {
  home: "Anasayfa şeridi",
  list: "Blog listesi",
  related: "İlgili yazılar",
  link: "Yazı içi link / bildirim",
  bilinmiyor: "Diğer",
};

export default function BlogInsights({ detail, loading }) {
  const posts = useMemo(() => detail?.posts || [], [detail]);
  const t = detail?.totals || {};
  const srcTotal = (detail?.sources || []).reduce((a, b) => a + (Number(b.n) || 0), 0);

  return (
    <div className="analytics-block">
      <div className="an-block-head">
        <div className="block-title" style={{ margin: 0 }}>Blog</div>
        <Link className="an-note-link" to="/icerik?tab=blog">
          Yazıları yönet →
        </Link>
      </div>

      {loading ? (
        <div className="chart-empty">Yükleniyor…</div>
      ) : !detail ? (
        <div className="chart-empty">Blog analizi için supabase/analytics_blog.sql çalıştırılmalı.</div>
      ) : (
        <>
          <div className="gi-stats bi-stats">
            <div className="gi-stat">
              <b>{fmt(t.visitors)}</b>
              <span>{"blog'a giren kişi"}</span>
            </div>
            <div className="gi-stat">
              <b>{fmt(t.post_views)}</b>
              <span>yazı açılma · {fmt(t.readers)} kişi</span>
            </div>
            <div className="gi-stat">
              <b>{pct(t.completion_rate)}</b>
              <span>sonuna kadar okunma</span>
            </div>
            <div className="gi-stat">
              <b>{fmtDur(t.median_s)}</b>
              <span>tipik okuma (ort. {fmtDur(t.avg_s)})</span>
            </div>
            <div className="gi-stat">
              <b>{pct(t.avg_depth)}</b>
              <span>ortalama okunan kısım</span>
            </div>
          </div>

          {posts.length === 0 ? (
            <div className="chart-empty">Bu dönemde yayında yazı ya da okuma yok.</div>
          ) : (
            <>
              <div className="bi-table" role="table">
                <div className="bi-tr bi-th" role="row">
                  <span>Yazı</span>
                  <span>Açılma</span>
                  <span>Okunma</span>
                  <span>Süre</span>
                  <span>Derinlik</span>
                  <span>Yorum</span>
                </div>
                {posts.map((p) => (
                  <div key={p.post_id} role="row" className="bi-tr">
                    <span className="bi-title">
                      <i style={p.cover_image ? { backgroundImage: `url(${JSON.stringify(p.cover_image)})` } : undefined} />
                      <b>{p.title}</b>
                    </span>
                    <span>
                      {fmt(p.views)}
                      <small>{fmt(p.readers)} kişi</small>
                    </span>
                    <span>
                      <b className={p.read_rate >= 50 ? "bi-good" : p.read_rate != null && p.read_rate < 25 ? "bi-bad" : ""}>
                        {pct(p.read_rate)}
                      </b>
                    </span>
                    <span>{fmtDur(p.avg_s)}</span>
                    <span>{pct(p.avg_depth)}</span>
                    <span>{fmt(p.reactions)}</span>
                  </div>
                ))}
              </div>

              {srcTotal > 0 && (
                <div className="gi-src">
                  Yazılara nereden gelindi:{" "}
                  {detail.sources
                    .map((s) => `${SOURCES[s.source] || s.source} %${Math.round((s.n / srcTotal) * 100)}`)
                    .join(" · ")}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
