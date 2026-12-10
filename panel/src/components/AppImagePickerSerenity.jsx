import { APP_IMAGES, IMAGE_GROUPS } from "../lib/images";

// =============================================================================
// Uygulamaya gömülü hazır görseller (image_key) — Serenity'ye özel.
// Kayıtta image_url boşsa uygulama image_key'deki gömülü görseli çizer
// (lib/images.js ↔ serentycafe-app/src/data/photos.js). Seçim image_url'i
// temizler; yüklenen görsel her zaman önceliklidir.
// =============================================================================
export default function AppImagePicker({ value, groups, onPick, disabled }) {
  const list = IMAGE_GROUPS.filter((g) => !groups || groups.includes(g.label));
  return (
    <details className="ct-appimg">
      <summary>
        Uygulamadaki hazır görsellerden seç
        {value ? <span className="ct-appimg-on">Seçili: {value}</span> : null}
      </summary>
      {list.map((g) => (
        <div key={g.label} className="ct-appimg-group">
          {list.length > 1 ? <span className="ct-hint">{g.label}</span> : null}
          <div className="ct-appimg-grid">
            {g.keys.map((k) => (
              <button
                key={k}
                type="button"
                className={"ct-appimg-opt" + (value === k ? " on" : "")}
                title={k}
                aria-label={`Hazır görsel ${k}`}
                aria-pressed={value === k}
                disabled={disabled}
                style={{ backgroundImage: `url(${JSON.stringify(APP_IMAGES[k])})` }}
                onClick={() => onPick(value === k ? null : k)}
              />
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}
