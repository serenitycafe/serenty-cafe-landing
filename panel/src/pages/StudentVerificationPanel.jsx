// =============================================================================
// Öğrenci Doğrulama — yüklenen PDF'leri incele, onayla / reddet
// =============================================================================
// Belgeler (PDF ya da fotoğraf) Cloudflare R2'de PRIVATE bucket'ta; panel dosyaya DOĞRUDAN
// erişmez. "Belgeyi Aç" Edge Function'dan 5 dk geçerli imzalı bir URL alır
// (bekleyen liste yüklenince hepsi önceden alınır — bkz. prefetchUrls).
// PDF'in kendisi de fare butonda durunca indirilir (bkz. prefetchDoc).
//
// ⚠️ KARAR = SİLME: onay da red de PDF'i R2'den KALICI olarak siler.
// Karar YALNIZ onay modalından verilir; modal silmeyi açıkça söyler ve
// "anladım" işaretlenmeden buton açılmaz. Edge Function önce siler, HEAD ile
// yokluğunu doğrular, SONRA kaydı kapatır. "R2 Denetimi" bucket'ta karar
// verilmiş başvuruya ait belge kalmadığını ayrıca kanıtlar.
//
// Sunucu (serentycafe-app): supabase/functions/student-verification +
// migrations/20261212100500_students_roles_discounts.sql. Yetki: students modülü
// (belge görmek "görüntüle", karar ve R2 denetimi "düzenle").
// =============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { invokeFn, rpc, errText } from "../lib/api";
import { useCan } from "../lib/panelAccess";
import { useToast } from "../components/Toast.jsx";
import { refreshNavBadges } from "../lib/navBadges";

const FILTERS = [
  { key: "pending", label: "Bekleyen" },
  { key: "approved", label: "Onaylanan" },
  { key: "rejected", label: "Reddedilen" },
];

const REASONS = [
  "Belge okunmuyor veya eksik",
  "Belge güncel değil",
  "Öğrenci belgesi değil",
  "Belgedeki ad hesapla uyuşmuyor",
];

// İndirim süresi: belgedeki başlangıç yılı + bölümün süresi (+ hazırlık) = mezuniyet yılı.
// İndirim mezuniyet yılının GRAD_DAY gününe kadar geçerli (yaz dönemi ve bütünlemeler dahil).
const PROGRAMS = [
  { years: 2, label: "2 yıl", hint: "Önlisans · Yüksek lisans" },
  { years: 4, label: "4 yıl", hint: "Lisans · Mühendislik" },
  { years: 5, label: "5 yıl", hint: "Diş · Eczacılık · Veteriner" },
  { years: 6, label: "6 yıl", hint: "Tıp" },
];
const GRAD_DAY = "09-30";
const thisYear = () => new Date().getFullYear();
const isoToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const fmtDay = (iso) =>
  iso ? new Date(iso + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : "—";

const fmt = (d) =>
  d
    ? new Date(d).toLocaleString("tr-TR", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

// Edge Function hatasında sunucunun Türkçe mesajı ApiError olarak gelir (lib/api invokeFn).
function callFn(body) {
  return invokeFn("student-verification", body);
}

export default function StudentVerificationPanel() {
  const toast = useToast();
  const canEdit = useCan("students", true);
  const [filter, setFilter] = useState("pending");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  // Karar modalı: { row, approve } | null. Karar YALNIZ bu modaldan verilir.
  const [confirm, setConfirm] = useState(null);
  const [reason, setReason] = useState(REASONS[0]);
  const [customReason, setCustomReason] = useState("");
  // "Belgenin silineceğini anladım" — işaretlenmeden karar butonu açılmaz.
  const [ack, setAck] = useState(false);
  // Onayda indirim süresi
  const [startYear, setStartYear] = useState(thisYear());
  const [programYears, setProgramYears] = useState(4);
  const [prep, setPrep] = useState(false);
  const [untilOverride, setUntilOverride] = useState("");
  const [audit, setAudit] = useState(null);
  const [auditing, setAuditing] = useState(false);

  function openConfirm(row, approve) {
    setReason(REASONS[0]);
    setCustomReason("");
    setAck(false);
    setStartYear(thisYear());
    setProgramYears(4);
    setPrep(false);
    setUntilOverride("");
    setConfirm({ row, approve });
  }

  // Esc ile kapanır (işlem sürerken değil).
  useEffect(() => {
    if (!confirm) return;
    const onKey = (e) => e.key === "Escape" && !busyId && setConfirm(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, busyId]);

  async function runAudit() {
    if (auditing) return;
    setAuditing(true);
    try {
      const res = await callFn({ action: "audit" });
      setAudit(res);
      if (res.removed > 0) toast.success(`${res.removed} yetim belge R2'den silindi`);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setAuditing(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await rpc("admin_list_student_verifications", {
        p_status: filter,
        p_limit: 200,
      });
      setRows(data || []);
    } catch (e) {
      toast.error("Başvurular yüklenemedi: " + errText(e));
      setRows([]);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  // İmzalı belge URL'leri önbelleği: id → { url, exp }. Bekleyen liste
  // yüklenince hepsi TEK istekte alınır; "Belgeyi Aç" ağ beklemeden açılır.
  // Eskiden her tıklama Edge Function'a gidip (soğuk başlatma + oturum +
  // admin + kayıt sorgusu) URL bekliyordu.
  const urlCache = useRef(new Map());
  const prefetchUrls = useCallback(async (list) => {
    const ids = list.map((r) => r.id);
    if (!ids.length) return;
    try {
      const res = await callFn({ action: "view_many", ids });
      // Süre dolmadan 30 sn önce bayat say: açılırken geçersizleşmesin.
      const exp = Date.now() + ((res.expires_in || 300) - 30) * 1000;
      for (const [id, url] of Object.entries(res.urls || {})) {
        urlCache.current.set(id, { url, exp });
      }
    } catch {
      /* önceden alma isteğe bağlı; tıklamada tek tek alınır */
    }
  }, []);

  useEffect(() => {
    if (filter === "pending" && rows.length) prefetchUrls(rows);
  }, [filter, rows, prefetchUrls]);

  // ---------------------------------------------------------------------------
  // BELGENİN KENDİSİNİ ÖNCEDEN İNDİR (fare "Belgeyi Aç" üstünde durunca)
  // ---------------------------------------------------------------------------
  // Link önceden alınsa da tıklayınca PDF yine ağdan iniyordu. Fare butonun
  // üstünde DURUNCA PDF arka planda indirilir; tıklama anında açılır.
  //   • Aynı belge BİR kez iner — tekrar üstüne gelmek yeni istek atmaz;
  //     inerken gelinirse süren indirmeye katılır.
  //   • Gelip geçen fare tetiklemez: HOVER_MS durmadan indirme başlamaz.
  //   • Aynı anda en fazla MAX_PARALLEL indirme (kuyruk) — panel ve kafe
  //     ağı boğulmaz.
  //   • Bellekte en fazla DOC_CACHE_MAX belge (en eski atılır); karar
  //     verilen başvurunun belgesi hemen bellekten de silinir.
  //   • Dokunmatik kasada (hover yok) liste açılınca ilk 2 belge iner.
  //   • R2'de CORS izni yoksa fetch düşer → bu oturumda önceden indirme
  //     kapanır, "Belgeyi Aç" eskisi gibi imzalı linki açar.
  // Görüntüleme kaydı tutulmadığı için önceden indirme sahte "görüldü" üretmez.
  const HOVER_MS = 150;
  const MAX_PARALLEL = 2;
  const DOC_CACHE_MAX = 5;
  const docCache = useRef(new Map()); // id → { promise, objectUrl } (ekleme sırası = LRU)
  const docQueue = useRef([]);
  const docActive = useRef(0);
  const prefetchOff = useRef(false);
  const hoverTimers = useRef(new Map());

  const signedUrlFor = useCallback(async (id) => {
    const c = urlCache.current.get(id);
    if (c && c.exp > Date.now()) return c.url;
    const { url, expires_in } = await callFn({ action: "view", id });
    urlCache.current.set(id, { url, exp: Date.now() + ((expires_in || 300) - 30) * 1000 });
    return url;
  }, []);

  const pumpDocs = useCallback(() => {
    while (docActive.current < MAX_PARALLEL && docQueue.current.length) {
      const job = docQueue.current.shift();
      docActive.current++;
      job().finally(() => {
        docActive.current--;
        pumpDocs();
      });
    }
  }, []);

  const forgetDoc = useCallback((id) => {
    const e = docCache.current.get(id);
    if (e?.objectUrl) URL.revokeObjectURL(e.objectUrl);
    docCache.current.delete(id);
  }, []);

  const prefetchDoc = useCallback(
    (id) => {
      if (prefetchOff.current) return null;
      const cache = docCache.current;
      const hit = cache.get(id);
      if (hit) {
        // LRU: son kullanılanı sona taşı.
        cache.delete(id);
        cache.set(id, hit);
        return hit.promise;
      }
      const entry = { objectUrl: null, promise: null };
      entry.promise = new Promise((resolve) => {
        docQueue.current.push(async () => {
          try {
            const res = await fetch(await signedUrlFor(id));
            if (!res.ok) throw new Error("http " + res.status);
            const raw = await res.blob();
            const type = rows.find((r) => r.id === id)?.file_type || "application/pdf";
            const blob = raw.type ? raw : new Blob([raw], { type });
            // Beklerken bellekten atıldıysa (LRU / karar) URL hiç oluşturulmaz.
            if (cache.get(id) !== entry) return resolve(null);
            entry.objectUrl = URL.createObjectURL(blob);
            resolve(entry.objectUrl);
          } catch (e) {
            // TypeError = CORS / ağ: bu oturumda bir daha deneme.
            if (e instanceof TypeError) prefetchOff.current = true;
            if (cache.get(id) === entry) cache.delete(id);
            resolve(null);
          }
        });
        pumpDocs();
      });
      cache.set(id, entry);
      while (cache.size > DOC_CACHE_MAX) forgetDoc(cache.keys().next().value);
      return entry.promise;
    },
    [signedUrlFor, pumpDocs, forgetDoc, rows],
  );

  const hoverStart = useCallback(
    (id) => {
      if (prefetchOff.current || docCache.current.has(id) || hoverTimers.current.has(id)) return;
      hoverTimers.current.set(
        id,
        setTimeout(() => {
          hoverTimers.current.delete(id);
          prefetchDoc(id);
        }, HOVER_MS),
      );
    },
    [prefetchDoc],
  );
  const hoverEnd = useCallback((id) => {
    clearTimeout(hoverTimers.current.get(id));
    hoverTimers.current.delete(id);
  }, []);

  // Dokunmatik (hover yok): liste gelince ilk 2 bekleyen belge.
  useEffect(() => {
    if (filter !== "pending" || !rows.length) return;
    if (!window.matchMedia?.("(hover: none)").matches) return;
    rows.slice(0, 2).forEach((r) => prefetchDoc(r.id));
  }, [filter, rows, prefetchDoc]);

  // Sayfadan çıkınca tüm bellek URL'leri ve bekleyen zamanlayıcılar bırakılır.
  useEffect(() => {
    const cache = docCache.current;
    const timers = hoverTimers.current;
    return () => {
      timers.forEach(clearTimeout);
      cache.forEach((e) => e.objectUrl && URL.revokeObjectURL(e.objectUrl));
      cache.clear();
    };
  }, []);

  async function openDoc(row) {
    if (busyId) return;
    hoverEnd(row.id);
    const entry = docCache.current.get(row.id);
    // 1) PDF zaten bellekte → ağ yok, anında.
    // ⚠️ "noopener" ile blob: açılmaz (bazı Chrome sürümleri yeni bağlamda
    // blob URL'yi bulamıyor) — boş pencere açılıp adres sonra verilir.
    if (entry?.objectUrl) {
      const bw = window.open("", "_blank");
      if (bw) {
        bw.opener = null;
        bw.location.href = entry.objectUrl;
        return;
      }
    }
    // 2) İniyor → pencere tıklama anında açılır (açılır-pencere engelleyici),
    //    indirme bitince içine yüklenir. Düşerse AYNI pencere link yoluna geçer
    //    (await sonrası yeni pencere açmak engelleyiciye takılırdı).
    let w = null;
    if (entry?.promise) {
      w = window.open("", "_blank");
      const blobUrl = await entry.promise;
      if (blobUrl && w) {
        w.opener = null;
        w.location.href = blobUrl;
        return;
      }
    }
    const cached = urlCache.current.get(row.id);
    if (cached && cached.exp > Date.now()) {
      if (w) {
        w.opener = null;
        w.location.href = cached.url;
      } else {
        window.open(cached.url, "_blank", "noopener");
      }
      return;
    }
    // Pencere TIKLAMA ANINDA açılır: await sonrası window.open açılır-pencere
    // engelleyicisine takılıyordu. URL gelince yönlendirilir.
    if (!w) w = window.open("", "_blank");
    setBusyId(row.id);
    try {
      const { url } = await callFn({ action: "view", id: row.id });
      // Önbellek bayatlamış demek: kalanları da arkadan tazele.
      prefetchUrls(rows);
      if (w) {
        w.opener = null;
        w.location.href = url;
      } else {
        window.location.assign(url);
      }
    } catch (e) {
      w?.close();
      toast.error(errText(e));
    } finally {
      setBusyId(null);
    }
  }

  const gradYear = Number(startYear) + programYears + (prep ? 1 : 0);
  const computedUntil = Number.isInteger(Number(startYear)) && Number(startYear) >= 1990 ? `${gradYear}-${GRAD_DAY}` : "";
  const validUntil = untilOverride || computedUntil;
  const today = isoToday();
  const maxUntil = `${thisYear() + 10}-12-31`;
  const untilError = !validUntil
    ? "Başlangıç yılını gir"
    : validUntil <= today
    ? "Bu tarih geçmişte kalıyor: öğrenci zaten mezun olmuş görünüyor"
    : validUntil > maxUntil
    ? "En fazla 10 yıl sonrası seçilebilir"
    : "";

  async function decide() {
    if (!confirm || busyId) return;
    const { row, approve } = confirm;
    const why = approve ? null : (reason === "other" ? customReason : reason).trim();
    if (!approve && !why) {
      toast.error("Red sebebi yaz");
      return;
    }
    if (!ack) return;
    if (approve && untilError) {
      toast.error(untilError);
      return;
    }
    setBusyId(row.id);
    try {
      // Sunucu belgeyi siler, HEAD ile yokluğunu DOĞRULAR, ancak sonra kararı
      // kaydeder — file_deleted: true bu doğrulamanın sonucudur.
      const res = await callFn({
        action: "review",
        id: row.id,
        approve,
        reason: why,
        valid_until: approve ? validUntil : undefined,
      });
      toast.success(
        (approve ? `Onaylandı · indirim ${fmtDay(validUntil)} tarihine kadar` : "Reddedildi") +
          (res.file_deleted ? " · belge R2'den silindi (doğrulandı)" : ""),
      );
      setConfirm(null);
      setRows((rs) => rs.filter((r) => r.id !== row.id));
      // Belge sunucudan silindi — bellekteki kopyası da gitsin.
      forgetDoc(row.id);
      urlCache.current.delete(row.id);
      refreshNavBadges();
    } catch (e) {
      toast.error(errText(e));
      load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1>Öğrenci Doğrulama</h1>
          <p className="page-sub">
            Kullanıcıların yüklediği öğrenci belgeleri (PDF ya da fotoğraf). Onay veya red sonrası belge sunucudan{" "}
            <b>kalıcı olarak silinir</b>; reddedilen kullanıcı yeni belge yükleyebilir.
            Reddedilen kullanıcının "İşletmeyle iletişime geç" mesajları{" "}
            <b>Öneri &amp; Şikayet</b> sayfasında 🎓 Öğrenci Doğrulama etiketiyle sohbet olarak
            görünür; oradan yanıtlayabilirsin.
          </p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={"chip" + (filter === f.key ? " on" : "")}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
        <button className="chip refresh" onClick={load} disabled={loading}>
          ↻ Yenile
        </button>
        <button className="chip" onClick={runAudit} disabled={auditing || !canEdit} title="Bucket'taki her belgenin bekleyen bir başvuruya ait olduğunu doğrular; ait olmayanları siler">
          {auditing ? "Denetleniyor…" : "🛡 R2 Denetimi"}
        </button>
      </div>

      {audit && (
        <p className="hint" style={{ marginTop: -4, marginBottom: 16 }}>
          R2'de <b>{audit.objects}</b> belge var, <b>{audit.pending}</b> bekleyen başvuru.{" "}
          {audit.orphans === 0
            ? "Karar verilmiş hiçbir başvurunun belgesi sunucuda değil ✓"
            : `${audit.orphans} yetim belge bulundu, ${audit.removed} tanesi silindi.`}
        </p>
      )}

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="dtable">
            <thead>
              <tr>
                <th>Kullanıcı</th>
                <th>Yüklenme</th>
                <th>Belge</th>
                {filter === "pending" ? <th>Geçmiş</th> : <th>Karar</th>}
                <th style={{ textAlign: "right" }}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Yükleniyor…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty">
                    {filter === "pending" ? "Bekleyen başvuru yok 🎉" : "Kayıt yok"}
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const name =
                    [r.first_name, r.last_name].filter(Boolean).join(" ") ||
                    (r.user_id ? "İsimsiz" : "Silinmiş hesap");
                  const busy = busyId === r.id;
                  return (
                    <tr key={r.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{name}</div>
                        <div className="hint" style={{ margin: 0 }}>
                          {r.email || "—"}
                          {r.member_code ? ` · No ${r.member_code}` : ""}
                        </div>
                      </td>
                      <td>{fmt(r.created_at)}</td>
                      <td>
                        {r.file_type === "application/pdf" ? "PDF" : "Fotoğraf"} · {kb(r.file_size)}
                      </td>
                      {filter === "pending" ? (
                        <td>
                          {r.prior_rejections > 0 ? `${r.prior_rejections} önceki red` : "İlk başvuru"}
                        </td>
                      ) : (
                        <td>
                          {fmt(r.reviewed_at)}
                          {r.status === "approved" && (
                            <div className="hint" style={{ margin: 0 }}>
                              {r.valid_until ? `İndirim: ${fmtDay(r.valid_until)} tarihine kadar` : "İndirim: süresiz"}
                              {r.user_id && r.is_student === false ? " · süresi doldu" : ""}
                            </div>
                          )}
                          {r.reject_reason && (
                            <div className="hint" style={{ margin: 0 }}>
                              {r.reject_reason}
                            </div>
                          )}
                        </td>
                      )}
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {filter === "pending" && (
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <button
                              className="mini-btn"
                              disabled={!!busyId}
                              onClick={() => openDoc(r)}
                              onMouseEnter={() => hoverStart(r.id)}
                              onMouseLeave={() => hoverEnd(r.id)}
                              onFocus={() => hoverStart(r.id)}
                              onBlur={() => hoverEnd(r.id)}
                            >
                              {busy ? "…" : "📄 Belgeyi Aç"}
                            </button>
                            <button className="btn-primary" disabled={!!busyId || !canEdit} onClick={() => openConfirm(r, true)}>
                              Onayla
                            </button>
                            <button
                              className="mini-btn danger"
                              disabled={!!busyId || !canEdit}
                              onClick={() => openConfirm(r, false)}
                            >
                              Reddet
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {confirm && (
        <div className="modal-overlay" onClick={() => !busyId && setConfirm(null)}>
          <div
            className="modal modal-lg"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sv-confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <h3 id="sv-confirm-title">{confirm.approve ? "Öğrenci olarak onayla" : "Başvuruyu reddet"}</h3>
              <button className="modal-x" onClick={() => setConfirm(null)} disabled={!!busyId} aria-label="Kapat">
                ✕
              </button>
            </div>
            <p className="modal-sub">
              <b>
                {[confirm.row.first_name, confirm.row.last_name].filter(Boolean).join(" ") ||
                  "Bu kullanıcı"}
              </b>{" "}
              {confirm.approve
                ? "öğrenci olarak işaretlenecek ve bildirim alacak. İndirim seçtiğin tarihte kendiliğinden biter; müşteriye 14 gün önce hatırlatılır."
                : "reddedildiğine dair bildirim alacak; dilerse yeni belge yükleyebilir."}
            </p>

            {confirm.approve && (
              <div className="field sv-validity">
                <label>Öğrenci indirimi ne zamana kadar?</label>
                <p className="hint" style={{ margin: "0 0 10px" }}>
                  Belgedeki başlangıç yılına ve bölümün süresine göre hesaplanır; tarihi elle de değiştirebilirsin.
                </p>
                <div className="sv-validity-row">
                  <div className="sv-validity-year">
                    <span className="sv-validity-cap">Başlangıç yılı</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1990}
                      max={thisYear() + 1}
                      value={startYear}
                      onChange={(e) => {
                        setStartYear(e.target.value);
                        setUntilOverride("");
                      }}
                    />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span className="sv-validity-cap">Bölümün süresi</span>
                    <div className="sv-validity-chips">
                      {PROGRAMS.map((p) => (
                        <button
                          key={p.years}
                          type="button"
                          className={"chip" + (programYears === p.years ? " on" : "")}
                          title={p.hint}
                          onClick={() => {
                            setProgramYears(p.years);
                            setUntilOverride("");
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <span className="field-hint">{PROGRAMS.find((p) => p.years === programYears)?.hint}</span>
                  </div>
                </div>
                <label className="sv-ack" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={prep}
                    onChange={(e) => {
                      setPrep(e.target.checked);
                      setUntilOverride("");
                    }}
                  />
                  Hazırlık sınıfı var (+1 yıl)
                </label>
                <div className="sv-validity-result">
                  <div>
                    <span className="sv-validity-cap">İndirim bitişi</span>
                    <input
                      type="date"
                      value={validUntil}
                      min={today}
                      max={maxUntil}
                      onChange={(e) => setUntilOverride(e.target.value)}
                    />
                  </div>
                  <p className={untilError ? "sv-validity-msg err" : "sv-validity-msg"}>
                    {untilError ||
                      (untilOverride
                        ? `Elle girildi · ${fmtDay(validUntil)} tarihine kadar`
                        : `${startYear} + ${programYears}${prep ? " + 1" : ""} yıl → ${gradYear} mezuniyeti · ${fmtDay(validUntil)} tarihine kadar`)}
                  </p>
                </div>
              </div>
            )}

            {!confirm.approve && (
              <div className="field">
                <label>Red sebebi (kullanıcıya gösterilir)</label>
                <select className="filter-select" value={reason} onChange={(e) => setReason(e.target.value)}>
                  {REASONS.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                  <option value="other">Diğer…</option>
                </select>
                {reason === "other" && (
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Sebebi yaz"
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    style={{ marginTop: 8 }}
                    autoFocus
                  />
                )}
              </div>
            )}

            <div className="modal-note sv-delete-note">
              ⚠️ <b>Öğrenci belgesi Cloudflare R2'den kalıcı olarak silinecek.</b> Silme işlemi
              sunucuda doğrulanmadan karar kaydedilmez. Bu işlemden sonra belge bir daha açılamaz ve
              geri getirilemez.
            </div>

            <label className="sv-ack">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              Belgenin kalıcı olarak silineceğini anladım
            </label>

            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setConfirm(null)} disabled={!!busyId}>
                Vazgeç
              </button>
              <button
                className={confirm.approve ? "btn-primary" : "btn-primary sv-danger"}
                onClick={decide}
                disabled={
                  !ack ||
                  !!busyId ||
                  (confirm.approve && !!untilError) ||
                  (!confirm.approve && reason === "other" && !customReason.trim())
                }
              >
                {busyId
                  ? "Belge siliniyor…"
                  : confirm.approve
                  ? "Onayla ve Belgeyi Sil"
                  : "Reddet ve Belgeyi Sil"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
