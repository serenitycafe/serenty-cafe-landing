import { useEffect, useMemo, useState } from "react";
import { Lock, Plus, RotateCcw, Save, Search, Settings } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errText, saveRow, unwrap } from "../lib/api";
import { useAsync } from "../lib/hooks";
import { can, canEditSetting, settingModule, usePanelAccess } from "../lib/panelAccess";
import SettingsForm from "../components/SettingsForm.jsx";
import { fmtRel } from "../lib/format";
import { useToast } from "../components/Toast.jsx";
import { Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Section, Switch } from "../components/ui.jsx";

const GROUPS = {
  app: "Uygulama",
  business: "İşletme",
  home: "Ana sayfa",
  loyalty: "Sadakat & QR",
  referral: "Davet",
  gift: "Hediye",
  wheel: "Günün Çarkı",
  games: "Oyunlar",
  legal: "Yasal",
};
const MODULE_LABEL = { loyalty: "Sadakat", wheel: "Günün Çarkı", games: "Oyunlar", content: "İçerik", legal: "Yasal metinler", settings: "Ayarlar" };
const SEMVER = /^\d+\.\d+\.\d+$/;

function PlatformPair({ value, onChange, disabled, kind }) {
  const v = value && typeof value === "object" ? value : {};
  const ph = kind === "version" ? { ios: "1.0.0", android: "1.0.0" } : { ios: "https://apps.apple.com/…", android: "https://play.google.com/store/apps/details?id=…" };
  return (
    <div className="form-grid">
      {["ios", "android"].map((k) => (
        <Field key={k} label={k === "ios" ? "iOS" : "Android"} id={`pp-${kind}-${k}`}>
          <input
            id={`pp-${kind}-${k}`}
            value={v[k] || ""}
            placeholder={ph[k]}
            maxLength={kind === "version" ? 20 : 300}
            disabled={disabled}
            onChange={(e) => onChange({ ...v, [k]: e.target.value.trim() || null })}
          />
        </Field>
      ))}
    </div>
  );
}

function NewSetting({ onClose, onCreate }) {
  const toast = useToast();
  const [key, setKey] = useState("");
  const [raw, setRaw] = useState("");
  const [isPublic, setPublic] = useState(true);
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    const k = key.trim();
    if (!/^[a-z][a-z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(k)) return toast.error("Anahtar “modul.ad” biçiminde olmalı (ör. app.maintenance).");
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return toast.error("Değer geçerli JSON olmalı (metin için tırnak kullan: \"merhaba\").");
    }
    setBusy(true);
    try {
      await onCreate({ key: k, value, is_public: isPublic, description: desc.trim() || null });
    } catch (e) {
      toast.error(errText(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Yeni ayar"
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
            Ekle
          </button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Anahtar" id="ns-key" required hint={key ? `Modül: ${MODULE_LABEL[settingModule(key)]}` : "Ör. app.maintenance"}>
          <input id="ns-key" value={key} maxLength={80} onChange={(e) => setKey(e.target.value)} />
        </Field>
        <Field label="Değer (JSON)" id="ns-val" required hint='Ör. true, 7, "metin", {"a":1}'>
          <textarea id="ns-val" className="mono" rows={4} value={raw} onChange={(e) => setRaw(e.target.value)} spellCheck={false} />
        </Field>
        <Field label="Açıklama" id="ns-desc">
          <input id="ns-desc" value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Switch label="Uygulamaya açık" desc="Kapalıysa yalnız sunucu fonksiyonları okur." checked={isPublic} onChange={setPublic} />
      </div>
    </Modal>
  );
}

const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

function ValueInput({ id, value, onChange, onValidity, disabled }) {
  const kind = kindOf(value);
  const [text, setText] = useState(() => (kind === "object" || kind === "array" || kind === "null" ? JSON.stringify(value, null, 2) : ""));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (kind === "object" || kind === "array" || kind === "null") {
      setText(JSON.stringify(value, null, 2));
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value)]);

  if (kind === "boolean") return <Switch checked={value} onChange={onChange} disabled={disabled} label={value ? "Açık" : "Kapalı"} />;
  if (kind === "number")
    return <input id={id} type="number" step="any" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />;
  if (kind === "string") return <input id={id} value={value} disabled={disabled} maxLength={500} onChange={(e) => onChange(e.target.value)} />;
  // nesne / dizi / null: JSON düzenleyici
  return (
    <div className="json-input">
      <textarea
        id={id}
        rows={Math.min(14, Math.max(3, text.split("\n").length))}
        className={"mono" + (bad ? " invalid" : "")}
        value={text}
        disabled={disabled}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          try {
            onChange(JSON.parse(e.target.value));
            setBad(false);
            onValidity?.(true);
          } catch {
            setBad(true);
            onValidity?.(false);
          }
        }}
      />
      {bad && <span className="field-error">Geçersiz JSON — düzeltilene kadar kaydedilmez.</span>}
    </div>
  );
}

export default function SettingsPanel() {
  const access = usePanelAccess();
  const isSettingsEditor = can(access, "settings", true);
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState({});
  const [busyKey, setBusyKey] = useState(null);
  const [invalid, setInvalid] = useState({});
  const q = useAsync(async () => unwrap(await supabase.from("app_settings").select("key, value, is_public, description, updated_at").order("key")) || [], []);

  const groups = useMemo(() => {
    const s = search.trim().toLowerCase();
    const out = {};
    for (const r of q.data || []) {
      if (s && !r.key.toLowerCase().includes(s) && !(r.description || "").toLowerCase().includes(s)) continue;
      const g = r.key.split(".")[0];
      (out[g] = out[g] || []).push(r);
    }
    return out;
  }, [q.data, search]);

  async function save(row) {
    const value = drafts[row.key];
    setBusyKey(row.key);
    try {
      const saved = await saveRow("app_settings", { value }, { key: "key", original: row.key });
      q.setData((list) => list.map((r) => (r.key === row.key ? { ...r, ...saved } : r)));
      setDrafts((d) => {
        const n = { ...d };
        delete n[row.key];
        return n;
      });
      toast.success(`${row.key} kaydedildi.`);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="wrap wide">
      <PageHead
        icon={Settings}
        title="Ayarlar"
        sub="Uygulamanın tüm yapılandırma değerleri. Çoğu ayar ilgili modül sayfasında daha rahat düzenlenir; burası gelişmiş görünümdür. Bir ayarı, ait olduğu modülde düzenleme yetkin varsa değiştirebilirsin."
        actions={
          isSettingsEditor && (
            <button type="button" className="btn-secondary" onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden="true" /> Yeni ayar
            </button>
          )
        }
      />
      <SettingsForm
        title="Uygulama sürümü ve mağazalar"
        sub="Uygulamanın sürümü en düşük sürümün altındaysa kullanıcı güncellemeye yönlendirilir."
        fields={[
          {
            key: "app.min_version",
            label: "Zorunlu güncelleme için en düşük sürüm",
            wide: true,
            validate: (v) => (["ios", "android"].every((k) => !v?.[k] || SEMVER.test(v[k])) ? null : "Sürüm 1.2.3 biçiminde olmalı."),
            render: (v, set, { disabled }) => (
              <div className="field">
                <span className="field-label">Zorunlu güncelleme için en düşük sürüm</span>
                <PlatformPair kind="version" value={v} onChange={set} disabled={disabled} />
              </div>
            ),
          },
          {
            key: "app.store_urls",
            label: "Mağaza bağlantıları",
            wide: true,
            validate: (v) => (["ios", "android"].every((k) => !v?.[k] || /^https:\/\//.test(v[k])) ? null : "Mağaza bağlantıları https:// ile başlamalı."),
            render: (v, set, { disabled }) => (
              <div className="field">
                <span className="field-label">Mağaza bağlantıları</span>
                <PlatformPair kind="url" value={v} onChange={set} disabled={disabled} />
              </div>
            ),
          },
        ]}
      />
      {creating && (
        <NewSetting
          onClose={() => setCreating(false)}
          onCreate={async (row) => {
            const saved = await saveRow("app_settings", row);
            q.setData((list) => [...(list || []), saved].sort((a, b) => a.key.localeCompare(b.key)));
            setCreating(false);
            toast.success(`${row.key} eklendi.`);
          }}
        />
      )}
      <div className="filter-bar">
        <div className="search-box">
          <Search size={16} aria-hidden="true" />
          <input className="search" type="search" placeholder="Anahtar ya da açıklama ara…" aria-label="Ayar ara" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <ErrorBox error={q.error} onRetry={q.reload} />
      {q.loading && !q.data ? (
        <Loading />
      ) : !Object.keys(groups).length ? (
        <Empty>Ayar bulunamadı.</Empty>
      ) : (
        Object.entries(groups).map(([g, rows]) => (
          <Section key={g} title={GROUPS[g] || g}>
            <div className="settings-list">
              {rows.map((r) => {
                const has = Object.prototype.hasOwnProperty.call(drafts, r.key);
                const v = has ? drafts[r.key] : r.value;
                const dirty = has && JSON.stringify(drafts[r.key]) !== JSON.stringify(r.value);
                const id = "st-" + r.key.replace(/\W/g, "-");
                const canEdit = canEditSetting(access, r.key, true);
                return (
                  <div key={r.key} className={"setting-row" + (dirty ? " dirty" : "")}>
                    <div className="setting-info">
                      <label htmlFor={id}>
                        <code>{r.key}</code>
                      </label>
                      <span className="field-hint">{r.description || "Açıklama yok"}</span>
                      <span className="pill-row">
                        <Pill cls="neutral">{MODULE_LABEL[settingModule(r.key)]}</Pill>
                        {r.is_public ? <Pill cls="neutral">Uygulamaya açık</Pill> : <Pill cls="info"><Lock size={11} aria-hidden="true" /> Yalnız sunucu</Pill>}
                        <small className="dim">Güncelleme {fmtRel(r.updated_at)}</small>
                      </span>
                    </div>
                    <div className="setting-value">
                      <ValueInput
                        id={id}
                        value={v}
                        disabled={!canEdit || busyKey === r.key}
                        onChange={(nv) => setDrafts((d) => ({ ...d, [r.key]: nv }))}
                        onValidity={(ok) => setInvalid((m) => ({ ...m, [r.key]: !ok }))}
                      />
                      {canEdit && dirty && (
                        <div className="setting-actions">
                          <button type="button" className="mini-btn" onClick={() => {
                              setDrafts((d) => { const n = { ...d }; delete n[r.key]; return n; });
                              setInvalid((m) => ({ ...m, [r.key]: false }));
                            }}>
                            <RotateCcw size={13} aria-hidden="true" /> Geri al
                          </button>
                          <button type="button" className="btn-primary btn-sm" onClick={() => save(r)} disabled={busyKey === r.key || invalid[r.key]}>
                            <Save size={13} aria-hidden="true" /> Kaydet
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        ))
      )}
    </div>
  );
}
