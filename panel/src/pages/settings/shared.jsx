import { useEffect, useMemo, useState } from "react";
import { errText } from "../../lib/api";
import { useSettings } from "../../lib/hooks";
import { canEditSetting, settingModule, usePanelAccess } from "../../lib/panelAccess";
import { useToast } from "../../components/Toast.jsx";

// Ayarlar sekmelerinin ortak parçaları (Serenity app_settings: key → value jsonb).

// Sayısal ayarları güvenli aralığa sabitle (panelden saçma değer girilmesin).
export const clampInt = (v, min, max, fallback) => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

export const MODULE_LABEL = {
  loyalty: "Sadakat",
  wheel: "Günün Çarkı",
  games: "Oyunlar",
  content: "İçerik",
  legal: "Yasal",
  settings: "Ayarlar",
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * app_settings anahtarları için taslak + kaydet.
 *
 * fields: [{ key, def, int?: {min, max}, is_public?, description? }]
 *   def → sunucuda kayıt yoksa gösterilecek değer (sunucu varsayılanıyla aynı).
 *   int → kaydederken aralığa sabitlenir.
 *
 * Yetki (RLS — public.setting_module): var olan anahtar, anahtarın modülünde ya da
 * "settings" modülünde düzenleme yetkisiyle güncellenir; olmayan anahtarı oluşturmak
 * yalnız "settings" düzenleme yetkisiyle mümkündür.
 */
export function useSettingsForm(fields) {
  const toast = useToast();
  const access = usePanelAccess();
  const s = useSettings(fields.map((f) => f.key));
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);

  const saved = useMemo(
    () => Object.fromEntries(fields.map((f) => [f.key, s.values[f.key] !== undefined ? s.values[f.key] : f.def])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(s.values)],
  );

  useEffect(() => {
    if (!s.loading) setDraft(saved);
  }, [s.loading, saved]);

  const editable = (key) => canEditSetting(access, key, !!s.rows[key]);
  const canEdit = !s.loading && fields.some((f) => editable(f.key));
  const set = (key, v) => setDraft((d) => ({ ...d, [key]: v }));

  const normalize = (f, v) => (f.int ? clampInt(v, f.int.min, f.int.max, f.def) : v);
  const dirtyFields = fields.filter((f) => !same(normalize(f, draft[f.key]), s.values[f.key]) && !(s.values[f.key] === undefined && same(normalize(f, draft[f.key]), f.def)));

  /** keys verilmezse tüm alanlar. validate(draft) → hata metni | null. */
  async function save(label, { keys, validate } = {}) {
    const list = dirtyFields.filter((f) => !keys || keys.includes(f.key));
    const err = validate?.(draft);
    if (err) return toast.error(err), false;
    if (!list.length) return toast.success(`${label} kaydedildi`), true;
    const locked = list.find((f) => !editable(f.key));
    if (locked) return toast.error(`Bu ayarı değiştirme yetkin yok (${locked.key}).`), false;
    setSaving(true);
    try {
      for (const f of list) {
        const v = normalize(f, draft[f.key]);
        await s.save(f.key, v ?? null, { is_public: f.is_public ?? true, description: f.description ?? null });
      }
      setDraft((d) => ({ ...d, ...Object.fromEntries(list.map((f) => [f.key, normalize(f, d[f.key])])) }));
      toast.success(`${label} kaydedildi`);
      return true;
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    loading: s.loading,
    error: s.error,
    reload: s.reload,
    rows: s.rows,
    saved,
    draft,
    set,
    save,
    saving,
    editable,
    canEdit,
    dirty: dirtyFields.length > 0,
  };
}

/** Düzenleme yetkisi yokken kartın altına düşülen not. */
export function ReadOnlyNote({ keys }) {
  const mods = [...new Set(keys.map(settingModule))].map((m) => MODULE_LABEL[m] || m);
  return (
    <p className="hint st-readonly">
      🔒 Yalnız görüntüleme — değiştirmek için <b>{mods.join(" / ")}</b> modülünde düzenleme yetkisi gerekir.
    </p>
  );
}

/** Yükleme / hata durumu (Koordinat ayar sayfasının iskelet bloğu). */
export function LoadState({ form, height = 220 }) {
  if (form.error) {
    return (
      <div className="settings-card">
        <p className="hint">Ayarlar yüklenemedi: {form.error}</p>
        <button className="btn-secondary" onClick={() => form.reload()}>
          Tekrar dene
        </button>
      </div>
    );
  }
  return <div className="skeleton-block" style={{ height }} />;
}

export function SaveButton({ saving, onClick, disabled }) {
  return (
    <button className="btn-primary" disabled={saving || disabled} onClick={onClick}>
      {saving ? "Kaydediliyor…" : "Kaydet"}
    </button>
  );
}

/** Koordinat'ın aç/kapa satırı. */
export function ToggleRow({ label, desc, checked, onChange, disabled }) {
  return (
    <label className="toggle-row">
      <div className="toggle-info">
        <span className="toggle-label">{label}</span>
        {desc && <span className="toggle-desc">{desc}</span>}
      </div>
      <span className="switch">
        <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </span>
    </label>
  );
}

/** Koordinat'ın büyük sayı kutusu (.lnum) — onBlur'da aralığa sabitlenir. */
export function NumBox({ label, hint, value, onChange, min, max, fallback, disabled }) {
  return (
    <label className="lnum">
      <span className="lnum-label">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onChange(clampInt(e.target.value, min, max, fallback))}
      />
      {hint && <span className="lnum-hint">{hint}</span>}
    </label>
  );
}
