import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { errText } from "../lib/api";
import { useSettings } from "../lib/hooks";
import { canEditSetting, settingModule, usePanelAccess } from "../lib/panelAccess";
import { useToast } from "./Toast.jsx";
import { ErrorBox, Field, Loading, Section, Switch } from "./ui.jsx";

/**
 * app_settings anahtarları için küçük form.
 * fields: [{ key, label, type: 'int'|'bool'|'text'|'select', min, max, options:[{value,label}], hint, render? }]
 * Yetki (RLS, bkz. public.setting_module): var olan anahtar, anahtarın modülünde (sadakat, çark,
 * içerik…) ya da "settings" modülünde düzenleme yetkisiyle GÜNCELLENEBİLİR. Olmayan anahtarı
 * oluşturmak yalnız "settings" düzenleme yetkisiyle mümkündür.
 */
export default function SettingsForm({ title, sub, fields }) {
  const toast = useToast();
  const access = usePanelAccess();
  const s = useSettings(fields.map((f) => f.key));
  const editable = (key) => canEditSetting(access, key, !!s.rows[key]);
  const canEdit = !s.loading && fields.some((f) => editable(f.key));
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!s.loading) setDraft(Object.fromEntries(fields.map((f) => [f.key, s.values[f.key]])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.loading, JSON.stringify(s.values)]);

  const dirty = fields.filter((f) => JSON.stringify(draft[f.key]) !== JSON.stringify(s.values[f.key]));

  async function save() {
    for (const f of dirty) {
      if (!editable(f.key)) return toast.error(`${f.label || f.key}: bu ayarı değiştirme yetkin yok.`);
      const v = draft[f.key];
      if (f.type === "int" && (!Number.isInteger(v) || (f.min != null && v < f.min) || (f.max != null && v > f.max))) {
        return toast.error(`${f.label}: ${f.min ?? "-∞"}–${f.max ?? "∞"} arası tam sayı olmalı.`);
      }
      if (f.validate) {
        const err = f.validate(v);
        if (err) return toast.error(err);
      }
    }
    setBusy(true);
    try {
      for (const f of dirty) await s.save(f.key, draft[f.key] ?? null, { is_public: f.is_public ?? true, description: f.label });
      toast.success("Ayarlar kaydedildi.");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <Section
      title={title}
      sub={sub}
      actions={
        canEdit && (
          <button type="button" className="btn-primary" onClick={save} disabled={busy || !dirty.length}>
            <Save size={15} aria-hidden="true" /> {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        )
      }
    >
      <ErrorBox error={s.error} onRetry={s.reload} />
      {!s.loading && !canEdit && (
        <p className="note-box">
          Bu ayarları değiştirmek için <b>{[...new Set(fields.map((f) => settingModule(f.key)))].join(" / ")}</b> ya da <b>settings</b> modülünde düzenleme yetkisi gerekir.
        </p>
      )}
      {s.loading ? (
        <Loading />
      ) : (
        <fieldset className="plain-fieldset form-grid" disabled={!canEdit || busy}>
          {fields.map((f) => {
            const v = draft[f.key];
            const fieldLocked = !editable(f.key) || busy;
            const id = "set-" + f.key.replace(/\W/g, "-");
            if (f.render) return <div key={f.key} className={f.wide ? "span-2" : ""}>{f.render(v, (nv) => set(f.key, nv), { disabled: fieldLocked, id })}</div>;
            if (f.type === "bool")
              return (
                <div key={f.key} className={f.wide ? "span-2" : ""}>
                  <Switch label={f.label} desc={f.hint} checked={!!v} onChange={(nv) => set(f.key, nv)} disabled={fieldLocked} />
                </div>
              );
            return (
              <Field key={f.key} label={f.label} id={id} hint={!s.rows[f.key] && !fieldLocked ? `${f.hint ? f.hint + " · " : ""}Henüz kayıtlı değil; kaydedince oluşturulur.` : f.hint} className={f.wide ? "span-2" : ""}>
                {f.type === "select" ? (
                  <select id={id} disabled={fieldLocked} value={v ?? ""} onChange={(e) => set(f.key, e.target.value || null)}>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === "int" ? (
                  <input id={id} disabled={fieldLocked} type="number" min={f.min} max={f.max} step={1} value={v ?? ""} onChange={(e) => set(f.key, e.target.value === "" ? null : Math.round(Number(e.target.value)))} />
                ) : (
                  <input id={id} disabled={fieldLocked} value={v ?? ""} maxLength={f.maxLength || 200} onChange={(e) => set(f.key, e.target.value)} />
                )}
              </Field>
            );
          })}
        </fieldset>
      )}
    </Section>
  );
}
