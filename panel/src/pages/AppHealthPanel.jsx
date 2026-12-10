import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, RefreshCw, Sparkles } from "lucide-react";
import { can, usePanelAccess } from "../lib/panelAccess";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/Toast.jsx";
import FilterBar, { FILTER_KEYS, rangeLabel } from "../components/health/FilterBar.jsx";
import Overview from "../components/health/Overview.jsx";
import Issues from "../components/health/Issues.jsx";
import Perf from "../components/health/Perf.jsx";
import Games from "../components/health/Games.jsx";
import Ops from "../components/health/Ops.jsx";
import Api from "../components/health/Api.jsx";
import Devices from "../components/health/Devices.jsx";
import Alerts from "../components/health/Alerts.jsx";
import { buildP, dayStartMs, errText, fmt, todayYmd, trYmd, ymdAdd } from "../components/health/util";

// =============================================================================
// Uygulama Sağlığı — mobil uygulama hata, çökme ve performans merkezi
// =============================================================================
// Veri: supabase/app_health_panel.sql + app_health_alerts.sql RPC'leri. Tüm
// toplama sunucuda; panel yalnız gösterir, hiçbir sayıyı uydurmaz.
// Sekme, tarih ve filtreler URL'de (?tab=…&from=…) — sorun detayından geri
// dönünce aynı görünüm açılır, link paylaşılabilir.

const TABS = [
  { key: "overview", label: "Genel Bakış", El: Overview },
  { key: "issues", label: "Hatalar", El: Issues },
  { key: "perf", label: "Performans", El: Perf },
  { key: "games", label: "Oyunlar", El: Games },
  { key: "ops", label: "QR ve Sadakat", El: Ops },
  { key: "api", label: "API ve Supabase", El: Api },
  { key: "devices", label: "Cihazlar ve Sürümler", El: Devices },
  { key: "alerts", label: "Uyarılar", El: Alerts },
];
const DAY_MS = 24 * 60 * 60 * 1000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

// Dışa aktarma (supabase/app_health_export.sql): önce GERÇEK sorunlar (her biri
// tüm olayları, otomatik teşhisi ve bağlamıyla), sonra panel özetleri ve ham
// ölçümler + AI için okuma rehberi (meta.guide) tek JSON dosyasında.
// Ekrandaki tarih/filtrelerden BAĞIMSIZ — her zaman "şimdiden N saat geri".
// Kimlikler takma ad (install_ref / user_ref); user_id yalnız yöneticide.
function ExportButton({ hours, label, title, Icon }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const now = new Date();
      const from = new Date(now.getTime() - hours * 60 * 60 * 1000);
      const { data, error } = await supabase.rpc("app_health_export", {
        p: { from: from.toISOString(), to: now.toISOString() },
      });
      if (error) throw error;
      const text = JSON.stringify(data);
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const stamp = trYmd(now.getTime()) + "_" + now.toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).replace(":", "");
      const a = document.createElement("a");
      a.href = url;
      a.download = `serenity-uygulama-sagligi_${hours === 48 ? "son-2-gun" : "haftalik"}_${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const c = data?.meta?.counts || {};
      toast.success(
        `İndirildi: ${fmt(c.problems)} sorun (${fmt(c.problem_events)} olay), ${fmt(c.performance_events)} ölçüm (${(text.length / 1048576).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB)`,
      );
    } catch (e) {
      toast.error(`Dışa aktarma başarısız: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="btn-secondary ah-refresh" onClick={run} disabled={busy} title={title} aria-busy={busy}>
      <Icon size={15} aria-hidden="true" className={busy ? "ah-spin" : undefined} /> {busy ? "Hazırlanıyor…" : label}
    </button>
  );
}
// Sekmeye özel URL anahtarları — sekme değişince temizlenir
const TAB_KEYS = ["status", "q", "sort", "page"];

export default function AppHealthPanel() {
  const access = usePanelAccess();
  const canEdit = can(access, "app_health", true);
  const [params, setSearch] = useSearchParams();
  const [nonce, setNonce] = useState(0);

  const tab = TABS.find((t) => t.key === params.get("tab")) || TABS[0];
  const today = todayYmd();
  const pf = params.get("from");
  const pt = params.get("to");
  const range = {
    from: YMD.test(pf || "") && pf <= today ? pf : ymdAdd(today, -6),
    to: YMD.test(pt || "") && pt <= today ? pt : today,
  };
  if (range.from > range.to) range.from = range.to;

  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ""]));
  const filterKey = JSON.stringify(filters);

  // RPC `p`. Bugünü içeren aralıkta `to` gönderilmez (sunucu now() alır) —
  // aksi halde her render'da değişen "şimdi" sonsuz yeniden yükleme yapardı.
  const p = useMemo(
    () =>
      buildP({
        from: new Date(dayStartMs(range.from)).toISOString(),
        to: range.to === today ? "" : new Date(dayStartMs(range.to) + DAY_MS).toISOString(),
        ...JSON.parse(filterKey),
      }),
    [range.from, range.to, today, filterKey],
  );

  const setParams = useCallback(
    (patch) =>
      setSearch(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === "" || v == null) next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace: true },
      ),
    [setSearch],
  );

  const El = tab.El;
  return (
    <div className="wrap ah-wrap">
      <div className="page-head">
        <div>
          <h1>Uygulama Sağlığı</h1>
          <p className="page-sub">
            Mobil uygulamanın gerçek sorunları — çökme, donma, takılma, hata ve performans. Yalnız gerçek cihazlar;
            ağ kopması ve beklenen iş kuralı sonuçları (süresi dolmuş QR vb.) hata sayılmaz.
          </p>
        </div>
        <div className="ah-head-actions">
          <ExportButton
            hours={48}
            label="AI için JSON (2 gün)"
            title="Son 48 saatin gerçek sorunları (çökme, donma, hata — tüm olaylar, teşhis ve bağlamıyla) + performans, oyunlar, QR, API, cihazlar — yapay zekâya verilecek tek JSON"
            Icon={Sparkles}
          />
          <ExportButton
            hours={7 * 24}
            label="Haftalık export"
            title="Saklanan 7 günün tamamı — tüm ham kayıtlar ve panel özetleri, tek JSON"
            Icon={Download}
          />
          <button className="btn-secondary ah-refresh" onClick={() => setNonce((n) => n + 1)} title="Yenile">
            <RefreshCw size={15} aria-hidden="true" /> Yenile
          </button>
        </div>
      </div>

      {tab.key !== "alerts" && (
        <FilterBar
          range={range}
          filters={filters}
          onRange={(r) => setParams({ from: r.from, to: r.to, page: "" })}
          onFilter={(k, v) => setParams({ [k]: v, page: "" })}
          onClear={() => setParams({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, ""])), page: "" })}
        />
      )}

      <div className="rv-tabs st-tabs ah-tabs" role="tablist" aria-label="Uygulama sağlığı bölümleri">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={t.key === tab.key}
            className={"rv-tab" + (t.key === tab.key ? " active" : "")}
            onClick={() =>
              setParams({ tab: t.key === "overview" ? "" : t.key, ...Object.fromEntries(TAB_KEYS.map((k) => [k, ""])) })
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        <El
          key={nonce}
          p={p}
          canEdit={canEdit}
          params={params}
          setParams={setParams}
          rangeText={rangeLabel(range.from, range.to)}
        />
      </div>
    </div>
  );
}
