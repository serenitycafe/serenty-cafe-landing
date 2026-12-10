import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_ITEM, ITEM_FORMS, ITEM_FORM_LABELS, ITEM_KEY, ITEM_PLACEHOLDERS, capTr, deriveForms, deriveItem, fillItem,
  lowerTr, setLoyaltyItem,
} from "../../lib/loyaltyItem";
import { useStampGoal } from "../../lib/useStampGoal";
import { LoadState, ReadOnlyNote, SaveButton, useSettingsForm } from "./shared.jsx";
import "../../styles/loyalty-item.css";

// Ayarlar → Sadakat & Kampanya › Sadakat › "Ödül ürünü".
// app_settings 'loyalty.item' (is_public: mobil publicSettings üzerinden okur).
// Formlar addan otomatik türetilir; elle değiştirilen form "manuel" olarak saklanır
// ve ad değişse de korunur. Kayıt TÜM formları yazar (mobil/SQL hazır okur).

const FIELDS = [{ key: ITEM_KEY, def: null, is_public: true, description: "Sadakat ödül ürünü (ad + Türkçe çekimler + emoji)" }];

const PREVIEWS = [
  "{damga} yaprak topla, 1 {urun} bedava",
  "{Urun.poss2_acc} kasada al {urun.emoji}",
  "{damga+1}. {urun} bizden",
  "Doğum gününde {urun} hediye",
  "Ücretsiz {urun.plural} · {Urun.gen} tadı",
];

/** Kayıtlı değer → taslak: ad, emoji ve yalnız ELLE değiştirilmiş formlar. */
function toDraft(raw) {
  const it = deriveItem(raw);
  const auto = deriveForms(it.name);
  const overrides = {};
  for (const k of ITEM_FORMS) if (it[k] !== auto[k]) overrides[k] = it[k];
  return { name: it.name, emoji: it.emoji, overrides };
}

export function LoyaltyItemSection() {
  const f = useSettingsForm(FIELDS);
  const goal = useStampGoal();
  const [d, setD] = useState(null);

  const savedRaw = f.saved[ITEM_KEY];
  // Sunucudan gelince (ve kayıttan sonra) taslağı yeniden kur.
  useEffect(() => {
    if (!f.loading && !f.error) setD(toDraft(savedRaw));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.loading, f.error, JSON.stringify(savedRaw)]);

  const name = d?.name ?? "";
  const auto = useMemo(() => deriveForms(name || DEFAULT_ITEM.name), [name]);

  if (f.loading || f.error || !d) return <LoadState form={f} height={360} />;

  const lock = !f.editable(ITEM_KEY) || f.saving;
  const value = (k) => d.overrides[k] ?? auto[k];
  const manualCount = Object.keys(d.overrides).length;

  // Taslağı useSettingsForm'a da yansıt (kaydet onu yazar).
  const commit = (next) => {
    setD(next);
    const a = deriveForms(next.name || DEFAULT_ITEM.name);
    const out = { name: lowerTr(next.name.trim()) || DEFAULT_ITEM.name };
    for (const k of ITEM_FORMS) out[k] = (next.overrides[k] ?? "").trim() || a[k];
    out.emoji = next.emoji.trim() || DEFAULT_ITEM.emoji;
    f.set(ITEM_KEY, out);
  };

  const setForm = (k, v) => {
    const overrides = { ...d.overrides };
    if (!v.trim() || v.trim() === auto[k]) delete overrides[k];
    else overrides[k] = v;
    commit({ ...d, overrides });
  };

  const item = deriveItem(f.draft[ITEM_KEY] ?? { name: d.name, emoji: d.emoji, ...d.overrides });
  const sample = (t) =>
    fillItem(t, item)
      .replace(/\{damga\+1\}/g, String(goal + 1))
      .replace(/\{damga\}/g, String(goal));

  async function save() {
    // Boş ad kaydedilmez: commit() boş adı varsayılana ("kahve") çevirir.
    const ok = await f.save("Ödül ürünü");
    if (ok) setLoyaltyItem(f.draft[ITEM_KEY] ?? null);
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Ödül ürünü</h2>
        <div className="content-actions">{f.canEdit && <SaveButton saving={f.saving} onClick={save} />}</div>
      </div>
      <p className="hint">
        Kart dolunca müşterinin kazandığı ürün. Uygulamadaki tüm metinler, bildirimler ve otomatik mesajlar bu adı
        doğru Türkçe ekle kullanır (ör. <b>kahveni al</b> → <b>{item.poss2_acc} al</b>). Değişiklik <b>anında</b>{" "}
        geçerli olur.
      </p>
      {!f.canEdit && <ReadOnlyNote keys={[ITEM_KEY]} />}

      <div className="li-top">
        <div className="field">
          <label htmlFor="li-name">Ürün adı (yalın, küçük harf)</label>
          <input
            id="li-name"
            value={d.name}
            maxLength={40}
            placeholder="kahve"
            disabled={lock}
            onChange={(e) => commit({ ...d, name: e.target.value })}
          />
          <span className="field-hint">Ör. kahve, bira, çay, tatlı, dondurma, filtre kahve</span>
        </div>
        <div className="field li-emoji">
          <label htmlFor="li-emoji">Emoji</label>
          <input
            id="li-emoji"
            value={d.emoji}
            maxLength={8}
            placeholder="☕"
            disabled={lock}
            onChange={(e) => commit({ ...d, emoji: e.target.value })}
          />
        </div>
      </div>

      <div className="settings-subhead li-subrow">
        <span>
          Ekli hâller{" "}
          <span className="hint" style={{ fontWeight: 500 }}>
            — addan otomatik çıkar; yanlışsa elle düzelt (ör. simit → simidi)
          </span>
        </span>
        <button
          type="button"
          className="btn-secondary"
          disabled={lock || manualCount === 0}
          onClick={() => commit({ ...d, overrides: {} })}
          title="Elle değiştirilen tüm hâlleri addan yeniden türet"
        >
          Otomatik doldur
        </button>
      </div>
      <div className="li-forms">
        {ITEM_FORMS.map((k) => {
          const manual = d.overrides[k] != null;
          return (
            <label key={k} className={"li-form" + (manual ? " manual" : "")}>
              <span className="li-form-label">
                <span>
                  {ITEM_FORM_LABELS[k].label} {manual && <span className="li-form-tag">elle</span>}
                </span>
                {manual ? (
                  <button
                    type="button"
                    className="li-form-reset"
                    title={`Otomatik: ${auto[k]}`}
                    disabled={lock}
                    onClick={(e) => {
                      e.preventDefault();
                      setForm(k, "");
                    }}
                  >
                    ↺
                  </button>
                ) : (
                  <code>{`{urun.${k}}`}</code>
                )}
              </span>
              <input value={value(k)} disabled={lock} maxLength={50} onChange={(e) => setForm(k, e.target.value)} />
            </label>
          );
        })}
      </div>

      <div className="settings-subhead">Önizleme</div>
      <div className="li-previews">
        {PREVIEWS.map((t) => (
          <div key={t} className="loyalty-preview">
            <span className="lp-badge">Metin</span>
            <b>{capTr(sample(t))}</b>
          </div>
        ))}
      </div>

      <p className="hint" style={{ marginTop: 14 }}>
        <b>Serbest metinlerde yer tutucular</b> (bildirim, anasayfa kartı, duyuru, “nasıl çalışır”, kampanya):{" "}
        {ITEM_PLACEHOLDERS.map((t, i) => (
          <span key={t}>
            {i > 0 && ", "}
            <code>{t}</code>
          </span>
        ))}
        . Büyük harfle yazılan <code>{"{Urun}"}</code>, <code>{"{Urun.acc}"}</code> … aynı kelimeyi büyük harfle
        başlatır. <code>{"{damga}"}</code>, <code>{"{damga+1}"}</code>, <code>{"{bedava}"}</code> ve{" "}
        <code>{"{ad}"}</code> da çalışmaya devam eder.
      </p>
    </section>
  );
}
