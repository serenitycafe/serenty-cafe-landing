import { clampInt, LoadState, ReadOnlyNote, useSettingsForm } from "./shared.jsx";

// Ayarlar → Oyun & Fal → Fal & Görev (Koordinat SettingsPanel "fal" bölümü).
// Serenity app_settings anahtarları (setting_module: fal.* / quests.* → games):
//   fal.settings    { enabled, daily_free, referral_credit, types: { coffee, tarot } }
//   fal.persona     { name, title, welcome }  — uygulamadaki falcı kimliği
//   quests.settings { enabled, reward_credits }
// Sunucu: supabase/migrations/20261212100100_fal_quests.sql (fal_reserve, claim_daily_quest …)
// ve functions/fal-analyze (OpenAI). Mobil: src/app/fal/*, src/components/DailyQuests.js.

// Fal türleri — fal.settings.types anahtarları (mobil FAL_TYPES ile aynı).
const FAL_TYPE_ITEMS = [
  { key: "coffee", label: "Kahve Falı ☕", desc: "Fincan fotoğrafıyla telve yorumu" },
  { key: "tarot", label: "Tarot 🃏", desc: "3 kart açılımı (Geçmiş/Şimdi/Gelecek)" },
];

const DEFAULT_FAL_SETTINGS = {
  enabled: true,
  daily_free: 1,
  types: { coffee: true, tarot: true },
  referral_credit: 1,
};
const DEFAULT_PERSONA = {
  name: "Defne",
  title: "Serenity Falcısı",
  welcome: "Kahveni iç, fincanını kapat; telvenin anlattığını birlikte okuyalım.",
};
const DEFAULT_QUEST_SETTINGS = { enabled: true, reward_credits: 1 };

const FAL_FIELDS = [
  { key: "fal.settings", def: DEFAULT_FAL_SETTINGS, description: "Fal: modül açık/kapalı, günlük ücretsiz hak, davet başına kredi, açık fal türleri" },
  { key: "fal.persona", def: DEFAULT_PERSONA, description: "Uygulamadaki falcı kimliği (ad, unvan, karşılama metni)" },
];
const QUEST_FIELDS = [{ key: "quests.settings", def: DEFAULT_QUEST_SETTINGS, description: "Günlük görev: aktif mi, ödül (fal kredisi)" }];

const obj = (v, def) => (v && typeof v === "object" && !Array.isArray(v) ? { ...def, ...v } : { ...def });

export default function FalSettings() {
  return (
    <section className="content-section">
      <FalCard />
      <QuestCard />
    </section>
  );
}

function FalCard() {
  const f = useSettingsForm(FAL_FIELDS);
  if (f.loading || f.error) return <LoadState form={f} height={320} />;

  const fal = obj(f.draft["fal.settings"], DEFAULT_FAL_SETTINGS);
  fal.types = { ...DEFAULT_FAL_SETTINGS.types, ...(fal.types || {}) };
  const persona = obj(f.draft["fal.persona"], DEFAULT_PERSONA);
  const setFal = (p) => f.set("fal.settings", { ...fal, ...p });
  const setPersona = (p) => f.set("fal.persona", { ...persona, ...p });
  const lock = !f.editable("fal.settings") || f.saving;
  const lockP = !f.editable("fal.persona") || f.saving;

  // Sayılar onBlur'da aralığa sabitlenir (panelden saçma değer girilmesin); kayıtta da kontrol edilir.
  const save = () =>
    f.save("Fal ayarları", {
      validate: (d) => {
        const v = d["fal.settings"] || {};
        if (clampInt(v.daily_free, 0, 10, -1) !== Number(v.daily_free)) return "Günlük ücretsiz fal 0–10 arasında olmalı.";
        if (clampInt(v.referral_credit, 0, 10, -1) !== Number(v.referral_credit)) return "Davet başına kredi 0–10 arasında olmalı.";
        return !String(d["fal.persona"]?.name || "").trim() ? "Falcı adı boş olamaz." : null;
      },
    });

  return (
    <>
      {/* ⚠️ TEK KART, TEK KAYDET (Koordinat): günlük hak, davet kredisi ve açık fal türleri
          aynı blokta ve tek butonla kaydedilir. */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Fal</h3>
            <p className="settings-card-sub">Günlük ücretsiz hak, davet kredisi ve açık fal türleri.</p>
          </div>
          {f.canEdit && (
            <button className="btn-primary" disabled={f.saving} onClick={save}>
              {f.saving ? "Kaydediliyor…" : "Kaydet"}
            </button>
          )}
        </div>
        {!f.canEdit && <ReadOnlyNote keys={FAL_FIELDS.map((x) => x.key)} />}

        <label className="toggle-row">
          <div className="toggle-info">
            <span className="toggle-label">Falcı {persona.name ? `“${persona.name}”` : ""}</span>
            <span className="toggle-desc">Uygulamadaki kahve falı ve tarot modülü (Oyunlar sekmesi ve ana sayfa girişi)</span>
          </div>
          <span className="switch">
            <input type="checkbox" checked={fal.enabled !== false} disabled={lock} onChange={(e) => setFal({ enabled: e.target.checked })} />
            <span className="slider" />
          </span>
        </label>

        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="fal-daily">Günlük ücretsiz fal</label>
            <input
              id="fal-daily"
              type="number"
              min={0}
              max={10}
              value={fal.daily_free}
              disabled={lock}
              onChange={(e) => setFal({ daily_free: e.target.value })}
              onBlur={(e) => setFal({ daily_free: clampInt(e.target.value, 0, 10, 1) })}
            />
            <span className="field-hint">0–10</span>
          </div>
          <div className="field">
            <label htmlFor="fal-ref">Davet başına kredi</label>
            <input
              id="fal-ref"
              type="number"
              min={0}
              max={10}
              value={fal.referral_credit}
              disabled={lock}
              onChange={(e) => setFal({ referral_credit: e.target.value })}
              onBlur={(e) => setFal({ referral_credit: clampInt(e.target.value, 0, 10, 1) })}
            />
            <span className="field-hint">0–10 · davet eden ve edilen ikisi de kazanır</span>
          </div>
        </div>

        {/* Fal türleri aynı kartın içinde: aynı Kaydet'e bağlılar. */}
        <div className="settings-subhead">Açık fal türleri</div>
        <div className="toggle-list">
          {FAL_TYPE_ITEMS.map((it) => (
            <label className="toggle-row" key={it.key}>
              <div className="toggle-info">
                <span className="toggle-label">{it.label}</span>
                <span className="toggle-desc">{it.desc}</span>
              </div>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={fal.types?.[it.key] !== false}
                  disabled={lock}
                  onChange={(e) => setFal({ types: { ...fal.types, [it.key]: e.target.checked } })}
                />
                <span className="slider" />
              </span>
            </label>
          ))}
        </div>

        {/* Falcı kimliği (Koordinat'taki "Falcı Papağan" maskotunun Serenity karşılığı). */}
        <div className="settings-subhead">Falcı kimliği</div>
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="fal-name">Falcı adı</label>
            <input id="fal-name" value={persona.name} maxLength={30} disabled={lockP} onChange={(e) => setPersona({ name: e.target.value })} />
            <span className="field-hint">Yorumda falcı kendini bu adla anar</span>
          </div>
          <div className="field">
            <label htmlFor="fal-title">Unvan</label>
            <input id="fal-title" value={persona.title} maxLength={40} disabled={lockP} onChange={(e) => setPersona({ title: e.target.value })} />
            <span className="field-hint">Fal ekranının üst satırı</span>
          </div>
          <div className="field st-span-2">
            <label htmlFor="fal-welcome">Karşılama metni ({String(persona.welcome || "").length}/200)</label>
            <textarea
              id="fal-welcome"
              rows={2}
              value={persona.welcome}
              maxLength={200}
              disabled={lockP}
              onChange={(e) => setPersona({ welcome: e.target.value })}
            />
          </div>
        </div>
      </div>
    </>
  );
}

// Günlük görev — ayrı app_settings anahtarı olduğu için kendi kartı ve kendi Kaydet'i var.
function QuestCard() {
  const f = useSettingsForm(QUEST_FIELDS);
  if (f.loading || f.error) return <LoadState form={f} height={180} />;
  const q = obj(f.draft["quests.settings"], DEFAULT_QUEST_SETTINGS);
  const setQ = (p) => f.set("quests.settings", { ...q, ...p });
  const lock = !f.editable("quests.settings") || f.saving;

  const save = () =>
    f.save("Günlük görev", {
      validate: (d) =>
        clampInt(d["quests.settings"]?.reward_credits, 0, 10, -1) !== Number(d["quests.settings"]?.reward_credits)
          ? "Ödül 0–10 arasında olmalı."
          : null,
    });

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Günlük Görev</h3>
          <p className="settings-card-sub">Aynı gün 1 fal + 1 damga + 1 oyun → fal kredisi.</p>
        </div>
        {f.canEdit && (
          <button className="btn-primary" disabled={f.saving} onClick={save}>
            {f.saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
        )}
      </div>
      {!f.canEdit && <ReadOnlyNote keys={QUEST_FIELDS.map((x) => x.key)} />}

      <label className="toggle-row">
        <div className="toggle-info">
          <span className="toggle-label">Görev aktif</span>
          <span className="toggle-desc">Kapalıyken ana sayfadaki görev kartı gizlenir</span>
        </div>
        <span className="switch">
          <input type="checkbox" checked={q.enabled !== false} disabled={lock} onChange={(e) => setQ({ enabled: e.target.checked })} />
          <span className="slider" />
        </span>
      </label>

      <div className="field" style={{ maxWidth: 200 }}>
        <label htmlFor="quest-reward">Ödül — fal kredisi</label>
        <input
          id="quest-reward"
          type="number"
          min={0}
          max={10}
          value={q.reward_credits}
          disabled={lock}
          onChange={(e) => setQ({ reward_credits: e.target.value })}
          onBlur={(e) => setQ({ reward_credits: clampInt(e.target.value, 0, 10, 1) })}
        />
        <span className="field-hint">0–10</span>
      </div>
    </div>
  );
}
