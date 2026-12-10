import { useState } from "react";
import { errText } from "../../lib/api";
import { useSettings } from "../../lib/hooks";
import { canEditSetting, usePanelAccess } from "../../lib/panelAccess";
import { useToast } from "../../components/Toast.jsx";
import { LoadState, ReadOnlyNote, SaveButton, useSettingsForm } from "./shared.jsx";

// Ayarlar → Sürüm. Serenity: app.min_version { ios, android }, app.store_urls { ios, android }
// ve app.ota { critical_after } (Kritik OTA — mobil src/lib/ota.js okur).

export const SEMVER = /^\d+\.\d+\.\d+$/;

const FIELDS = [
  { key: "app.min_version", def: {}, description: "Zorunlu güncelleme için en düşük sürüm" },
  { key: "app.store_urls", def: {}, description: "Mağaza bağlantıları" },
];

const obj = (v) => (v && typeof v === "object" ? v : {});

function validate(d) {
  const mv = obj(d["app.min_version"]);
  if (!["ios", "android"].every((k) => !mv[k] || SEMVER.test(mv[k]))) return "Sürüm 1.2.3 biçiminde olmalı.";
  const su = obj(d["app.store_urls"]);
  if (!["ios", "android"].every((k) => !su[k] || /^https:\/\//.test(su[k]))) return "Mağaza bağlantıları https:// ile başlamalı.";
  return null;
}

export default function VersionSettings() {
  const f = useSettingsForm(FIELDS);
  if (f.loading || f.error) return <LoadState form={f} />;
  const mv = obj(f.draft["app.min_version"]);
  const su = obj(f.draft["app.store_urls"]);
  const setPair = (key, cur, k, v) => f.set(key, { ...cur, [k]: v.trim() || null });
  const lockV = !f.editable("app.min_version") || f.saving;
  const lockS = !f.editable("app.store_urls") || f.saving;

  return (
    <section className="content-section">
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Zorunlu Güncelleme</h3>
            <p className="settings-card-sub">
              Belirlenen minimum sürümün <b>altındaki</b> uygulamalar açılışta kapatılamayan bir &quot;Güncelleme
              Gerekli&quot; ekranı görür ve mağazaya yönlendirilir. Yeni sürümü zorunlu kılmak için minimum sürümü yeni
              sürüme yükselt (ör. <b>1.2.0</b>).
            </p>
          </div>
          {f.canEdit && <SaveButton saving={f.saving} onClick={() => f.save("Sürüm ayarları", { validate })} />}
        </div>
        {!f.canEdit && <ReadOnlyNote keys={FIELDS.map((x) => x.key)} />}

        <div className="info-box" style={{ marginBottom: 4 }}>
          <span className="info-box-ic">⚠️</span>
          <span>
            Buraya, mağazadaki (App Store / Play Store) yeni sürümden <b>daha yüksek</b> bir değer yazma — kimse
            güncelleyemez ve herkes kilitlenir. Değeri, mağazada <b>yayında olan</b> sürümle aynı yap.
          </span>
        </div>

        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="st-min-ios">Minimum iOS sürümü</label>
            <input
              id="st-min-ios"
              type="text"
              placeholder="ör. 1.2.0"
              maxLength={20}
              value={mv.ios || ""}
              disabled={lockV}
              onChange={(e) => setPair("app.min_version", mv, "ios", e.target.value)}
            />
            <span className="field-hint">Boş = iOS için zorunlu yok</span>
          </div>
          <div className="field">
            <label htmlFor="st-min-android">Minimum Android sürümü</label>
            <input
              id="st-min-android"
              type="text"
              placeholder="ör. 1.2.0"
              maxLength={20}
              value={mv.android || ""}
              disabled={lockV}
              onChange={(e) => setPair("app.min_version", mv, "android", e.target.value)}
            />
            <span className="field-hint">Boş = Android için zorunlu yok</span>
          </div>
        </div>
      </div>

      <OtaCard />

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Mağaza Bağlantıları</h3>
            <p className="settings-card-sub">
              &quot;Güncelle&quot; butonunun yönlendireceği mağaza adresleri. Genelde değiştirmene gerek yok; yukarıdaki
              Kaydet ile birlikte kaydedilir.
            </p>
          </div>
        </div>
        <div className="field">
          <label htmlFor="st-url-ios">App Store bağlantısı (iOS)</label>
          <input
            id="st-url-ios"
            type="text"
            placeholder="https://apps.apple.com/…"
            maxLength={300}
            value={su.ios || ""}
            disabled={lockS}
            onChange={(e) => setPair("app.store_urls", su, "ios", e.target.value)}
          />
        </div>
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="st-url-android">Play Store bağlantısı (Android)</label>
          <input
            id="st-url-android"
            type="text"
            placeholder="https://play.google.com/store/apps/details?id=…"
            maxLength={300}
            value={su.android || ""}
            disabled={lockS}
            onChange={(e) => setPair("app.store_urls", su, "android", e.target.value)}
          />
        </div>
      </div>
    </section>
  );
}

// Kritik OTA — app.ota.critical_after. Paketi bu andan eski cihazlar güncellemeyi
// indirir indirmez yeniden başlar (mobil: src/lib/ota.js → useOtaUpdates).
function OtaCard() {
  const toast = useToast();
  const access = usePanelAccess();
  const s = useSettings(["app.ota"]);
  const [saving, setSaving] = useState(false);
  if (s.loading) return <div className="skeleton-block" style={{ height: 160 }} />;
  const criticalAfter = s.values["app.ota"]?.critical_after || null;
  const editable = canEditSetting(access, "app.ota", !!s.rows["app.ota"]);

  async function save(next) {
    setSaving(true);
    try {
      await s.save("app.ota", next, { is_public: true, description: "Kritik OTA güncellemesi" });
      toast.success("Kritik güncelleme ayarı kaydedildi");
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Kritik OTA Güncellemesi</h3>
          <p className="settings-card-sub">
            Mağazaya gitmeden yayınlanan (EAS Update) bir düzeltmeyi <b>hemen</b> dağıtır. Açıkken, bu andan önceki
            pakette kalan uygulamalar yeni güncellemeyi indirir indirmez kendini yeniden başlatır (normalde 10 dk arka
            planda kalmayı bekler). Önce düzeltmeyi <b>eas update</b> ile yayınla, sonra bu butona bas.
          </p>
        </div>
      </div>
      <div className="info-box" style={{ marginBottom: 12 }}>
        <span className="info-box-ic">{criticalAfter ? "🔴" : "⚪"}</span>
        <span>
          {criticalAfter ? (
            <>
              Açık — <b>{new Date(criticalAfter).toLocaleString("tr-TR")}</b> öncesindeki paketler zorla güncelleniyor.
              Düzeltme yayıldıktan sonra (genelde 1 gün) kapat.
            </>
          ) : (
            "Kapalı — güncellemeler sessizce, kullanıcıyı bölmeden uygulanır."
          )}
        </span>
      </div>
      {editable ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            className="btn-primary"
            disabled={saving}
            onClick={() => {
              if (!window.confirm("Eski paketteki tüm uygulamalar güncellemeyi alınca yeniden başlayacak. Devam edilsin mi?"))
                return;
              save({ critical_after: new Date().toISOString() });
            }}
          >
            {criticalAfter ? "Şimdiye taşı" : "Kritik güncellemeyi zorla"}
          </button>
          {criticalAfter && (
            <button className="btn-secondary" disabled={saving} onClick={() => save({ critical_after: null })}>
              Kapat
            </button>
          )}
        </div>
      ) : (
        <ReadOnlyNote keys={["app.ota"]} />
      )}
    </div>
  );
}
