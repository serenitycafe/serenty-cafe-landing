import { LoadState, ReadOnlyNote, SaveButton, useSettingsForm } from "./shared.jsx";

// Ayarlar → Sürüm. Serenity: app.min_version { ios, android } ve
// app.store_urls { ios, android }. Koordinat'taki "Kritik OTA Güncellemesi"
// kartı Serenity'de karşılığı olmadığı için yok.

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
