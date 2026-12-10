import { clampInt, LoadState, ReadOnlyNote, SaveButton, ToggleRow, useSettingsForm } from "./shared.jsx";
import { ItemChips } from "../../components/ItemPlaceholders.jsx";

// Ayarlar → Sadakat & Kampanya › Kampanya (Koordinat "Saatli Kampanya" birebir).
// app_settings campaign.timed — mobil uygulamada ana sayfadaki kampanya kartı bunu okur
// (src/components/TimedCampaignCard.js). Saat aralığı dışındayken kart kendiliğinden
// kaybolur; kimsenin panele girip kapatması gerekmez.
//
// SINIR: bu yalnızca bir DUYURU aracıdır — kasa "2 al 1 öde" hakkının kullanıldığını takip
// etmez; kampanyayı kasiyer elle uygular.
//
// Alan sözleşmesi (uygulama isCampaignLive() ile birebir okur):
//   active, title, text, emoji, startHour (0–24), endHour (> startHour), days [1=Pzt … 7=Paz] (boş = her gün)

const DEFAULT_CAMPAIGN = {
  active: false,
  title: "",
  text: "",
  emoji: "☕",
  startHour: 8,
  endHour: 12,
  days: [],
};

const WEEKDAYS = [
  { v: 1, label: "Pzt" },
  { v: 2, label: "Sal" },
  { v: 3, label: "Çar" },
  { v: 4, label: "Per" },
  { v: 5, label: "Cum" },
  { v: 6, label: "Cmt" },
  { v: 7, label: "Paz" },
];

const FIELDS = [{ key: "campaign.timed", def: DEFAULT_CAMPAIGN, description: "Saatli kampanya (ana sayfa kartı)" }];

export default function CampaignSettings() {
  const f = useSettingsForm(FIELDS);
  if (f.loading || f.error) return <LoadState form={f} />;
  const campaign = { ...DEFAULT_CAMPAIGN, ...(f.draft["campaign.timed"] || {}) };
  const setCampaign = (fn) => f.set("campaign.timed", fn(campaign));
  const locked = !f.editable("campaign.timed") || f.saving;

  return (
    <section className="content-section">
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Saatli Kampanya</h3>
            <p className="settings-card-sub">Anasayfada belirli saatlerde otomatik görünen kampanya kartı</p>
          </div>
          {f.canEdit && <SaveButton saving={f.saving} onClick={() => f.save("Kampanya")} />}
        </div>
        {!f.canEdit && <ReadOnlyNote keys={["campaign.timed"]} />}

        <ToggleRow
          label="Kampanya aktif"
          desc="Kapalıyken kart hiç gösterilmez"
          checked={campaign.active === true}
          onChange={(v) => setCampaign((c) => ({ ...c, active: v }))}
          disabled={locked}
        />

        <div className="field">
          <label>Başlık</label>
          <input
            type="text"
            value={campaign.title || ""}
            placeholder="Sabah Kahvesi Fırsatı"
            maxLength={60}
            disabled={locked}
            onChange={(e) => setCampaign((c) => ({ ...c, title: e.target.value }))}
          />
        </div>

        <div className="field">
          <label>Metin</label>
          <input
            type="text"
            value={campaign.text || ""}
            placeholder="08.00–12.00 arası 2 al 1 öde"
            maxLength={140}
            disabled={locked}
            onChange={(e) => setCampaign((c) => ({ ...c, text: e.target.value }))}
          />
          {!locked && <ItemChips />}
        </div>

        <div className="field">
          <label>Emoji</label>
          <input
            type="text"
            value={campaign.emoji || ""}
            placeholder="☕"
            maxLength={4}
            disabled={locked}
            onChange={(e) => setCampaign((c) => ({ ...c, emoji: e.target.value }))}
          />
        </div>

        <div className="settings-grid-2">
          <div className="field">
            <label>Başlangıç saati</label>
            <input
              type="number"
              min={0}
              max={24}
              value={campaign.startHour}
              disabled={locked}
              onChange={(e) => setCampaign((c) => ({ ...c, startHour: clampInt(e.target.value, 0, 24, 8) }))}
            />
            <span className="field-hint">0–24 arası (yerel saat)</span>
          </div>
          <div className="field">
            <label>Bitiş saati</label>
            <input
              type="number"
              min={0}
              max={24}
              value={campaign.endHour}
              disabled={locked}
              onChange={(e) => setCampaign((c) => ({ ...c, endHour: clampInt(e.target.value, 0, 24, 12) }))}
            />
            <span className="field-hint">Başlangıçtan büyük olmalı</span>
          </div>
        </div>

        {Number(campaign.endHour) <= Number(campaign.startHour) && (
          <p className="hint" style={{ color: "var(--danger)" }}>
            ⚠️ Bitiş saati başlangıçtan büyük olmalı — aksi hâlde kampanya hiç görünmez.
          </p>
        )}

        <div className="field">
          <label>Günler (hiçbiri seçili değilse her gün)</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {WEEKDAYS.map((d) => {
              const days = Array.isArray(campaign.days) ? campaign.days : [];
              const on = days.includes(d.v);
              return (
                <button
                  key={d.v}
                  type="button"
                  className="btn-primary"
                  disabled={locked}
                  // Seçili olmayan günler soluk.
                  style={{ padding: "6px 12px", opacity: on ? 1 : 0.35 }}
                  onClick={() =>
                    setCampaign((c) => {
                      const cur = Array.isArray(c.days) ? c.days : [];
                      return { ...c, days: on ? cur.filter((x) => x !== d.v) : [...cur, d.v].sort() };
                    })
                  }
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="hint">
          Kampanya yalnızca seçilen gün ve saat aralığında görünür; dışında kalan zamanlarda anasayfada hiç çizilmez.
        </p>
      </div>
    </section>
  );
}
