import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { deleteRow, errText, saveRow, unwrap } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { can, canEditSetting, settingModule, usePanelAccess } from "../../lib/panelAccess";
import { fmtRel } from "../../lib/format";
import { useToast } from "../../components/Toast.jsx";
import { MODULE_LABEL, ToggleRow } from "./shared.jsx";

// Ayarlar → Gelişmiş (Serenity ek modülü: settings). Tüm app_settings
// anahtarlarının ham görünümü: değer düzenleme, ekleme, silme.
// Var olan anahtar, ait olduğu modülde düzenleme yetkisiyle değiştirilebilir;
// ekleme / silme yalnız "settings" düzenleme yetkisiyle (RLS ile aynı).

const GROUPS = {
  app: "Uygulama",
  business: "İşletme",
  home: "Ana sayfa",
  company: "Şirket",
  loyalty: "Sadakat & QR",
  referral: "Davet",
  gift: "Hediye",
  wheel: "Günün Çarkı",
  games: "Oyunlar",
  legal: "Yasal",
};

const kindOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

function ValueInput({ id, value, onChange, onValidity, disabled }) {
  const kind = kindOf(value);
  const isJson = kind === "object" || kind === "array" || kind === "null";
  const [text, setText] = useState(() => (isJson ? JSON.stringify(value, null, 2) : ""));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (isJson) {
      setText(JSON.stringify(value, null, 2));
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(value)]);

  if (kind === "boolean") {
    return (
      <span className="switch">
        <input id={id} type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </span>
    );
  }
  if (kind === "number") {
    return (
      <input
        id={id}
        type="number"
        step="any"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
    );
  }
  if (kind === "string") {
    return <input id={id} value={value} disabled={disabled} maxLength={500} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <>
      <textarea
        id={id}
        rows={Math.min(14, Math.max(3, text.split("\n").length))}
        className={"st-mono" + (bad ? " st-invalid" : "")}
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
      {bad && <span className="field-hint st-err">Geçersiz JSON — düzeltilene kadar kaydedilmez.</span>}
    </>
  );
}

export default function AdvancedSettings() {
  const toast = useToast();
  const access = usePanelAccess();
  const isSettingsEditor = can(access, "settings", true);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState({});
  const [busyKey, setBusyKey] = useState(null);
  const [invalid, setInvalid] = useState({});
  const q = useAsync(
    async () =>
      unwrap(await supabase.from("app_settings").select("key, value, is_public, description, updated_at").order("key")) || [],
    [],
  );

  const groups = useMemo(() => {
    const s = search.trim().toLocaleLowerCase("tr-TR");
    const out = {};
    for (const r of q.data || []) {
      if (s && !r.key.toLowerCase().includes(s) && !(r.description || "").toLocaleLowerCase("tr-TR").includes(s)) continue;
      const g = r.key.split(".")[0];
      (out[g] = out[g] || []).push(r);
    }
    return out;
  }, [q.data, search]);

  const dropDraft = (key) => {
    setDrafts((d) => {
      const n = { ...d };
      delete n[key];
      return n;
    });
    setInvalid((m) => ({ ...m, [key]: false }));
  };

  async function save(row) {
    setBusyKey(row.key);
    try {
      const saved = await saveRow("app_settings", { value: drafts[row.key] }, { key: "key", original: row.key });
      q.setData((list) => list.map((r) => (r.key === row.key ? { ...r, ...saved } : r)));
      dropDraft(row.key);
      toast.success(`${row.key} kaydedildi`);
    } catch (e) {
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setBusyKey(null);
    }
  }

  async function remove(row) {
    if (
      !window.confirm(
        `“${row.key}” ayarı silinsin mi?\n\nUygulama ve sunucu bu anahtar için varsayılan değere döner. Bu işlem geri alınamaz.`,
      )
    )
      return;
    setBusyKey(row.key);
    try {
      await deleteRow("app_settings", row.key, "key");
      q.setData((list) => list.filter((r) => r.key !== row.key));
      dropDraft(row.key);
      toast.success(`${row.key} silindi`);
    } catch (e) {
      toast.error("Silinemedi: " + errText(e));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Gelişmiş Ayarlar</h2>
        <div className="content-actions">
          {isSettingsEditor && (
            <button className="btn-primary" onClick={() => setCreating(true)}>
              + Yeni Ayar
            </button>
          )}
        </div>
      </div>
      <p className="hint">
        Uygulamanın tüm yapılandırma değerleri (ham görünüm). Çoğu ayar ilgili sekmede daha rahat düzenlenir. Bir ayarı,
        ait olduğu modülde düzenleme yetkin varsa değiştirebilirsin; ekleme ve silme <b>Ayarlar</b> düzenleme yetkisi
        ister.
      </p>

      <div className="filter-bar">
        <input
          className="search"
          placeholder="🔍 Anahtar ya da açıklama ara…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {q.error ? (
        <div className="settings-card">
          <p className="hint">Ayarlar yüklenemedi: {q.error}</p>
          <button className="btn-secondary" onClick={() => q.reload()}>
            Tekrar dene
          </button>
        </div>
      ) : q.loading && !q.data ? (
        <div className="skeleton-block" style={{ height: 320 }} />
      ) : !Object.keys(groups).length ? (
        <p className="hint">Ayar bulunamadı.</p>
      ) : (
        Object.entries(groups).map(([g, rows]) => (
          <div key={g} className="settings-card">
            <div className="settings-card-head">
              <div>
                <h3>{GROUPS[g] || g}</h3>
                <p className="settings-card-sub">{rows.length} ayar</p>
              </div>
            </div>
            <div className="st-adv-list">
              {rows.map((r) => {
                const has = Object.prototype.hasOwnProperty.call(drafts, r.key);
                const v = has ? drafts[r.key] : r.value;
                const dirty = has && JSON.stringify(drafts[r.key]) !== JSON.stringify(r.value);
                const id = "st-" + r.key.replace(/\W/g, "-");
                const canEdit = canEditSetting(access, r.key, true);
                const busy = busyKey === r.key;
                return (
                  <div key={r.key} className={"st-adv-row" + (dirty ? " dirty" : "")}>
                    <div className="st-adv-info">
                      <label htmlFor={id}>
                        <code className="st-code">{r.key}</code>
                      </label>
                      <span className="dt-sub">{r.description || "Açıklama yok"}</span>
                      <span className="st-adv-meta">
                        <span className="pill pu-staff">{MODULE_LABEL[settingModule(r.key)]}</span>
                        <span className={"pill " + (r.is_public ? "active" : "paused")}>
                          {r.is_public ? "Uygulamaya açık" : "🔒 Yalnız sunucu"}
                        </span>
                        <span className="dt-sub">Güncelleme {fmtRel(r.updated_at)}</span>
                      </span>
                    </div>
                    <div className="st-adv-value field">
                      <ValueInput
                        id={id}
                        value={v}
                        disabled={!canEdit || busy}
                        onChange={(nv) => setDrafts((d) => ({ ...d, [r.key]: nv }))}
                        onValidity={(ok) => setInvalid((m) => ({ ...m, [r.key]: !ok }))}
                      />
                      {(dirty || isSettingsEditor) && (
                        <div className="st-adv-actions">
                          {isSettingsEditor && !dirty && (
                            <button className="mini-btn danger" disabled={busy} onClick={() => remove(r)}>
                              🗑 Sil
                            </button>
                          )}
                          {canEdit && dirty && (
                            <>
                              <button className="mini-btn" disabled={busy} onClick={() => dropDraft(r.key)}>
                                ↺ Geri al
                              </button>
                              <button className="btn-primary" disabled={busy || invalid[r.key]} onClick={() => save(r)}>
                                {busy ? "Kaydediliyor…" : "Kaydet"}
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}

      {creating && (
        <NewSettingModal
          onClose={() => setCreating(false)}
          onCreate={async (row) => {
            const saved = await saveRow("app_settings", row);
            q.setData((list) => [...(list || []), saved].sort((a, b) => a.key.localeCompare(b.key)));
            setCreating(false);
            toast.success(`${row.key} eklendi`);
          }}
        />
      )}
    </section>
  );
}

function NewSettingModal({ onClose, onCreate }) {
  const toast = useToast();
  const [key, setKey] = useState("");
  const [raw, setRaw] = useState("");
  const [isPublic, setPublic] = useState(true);
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit() {
    const k = key.trim();
    if (!/^[a-z][a-z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(k)) return toast.error("Anahtar “modul.ad” biçiminde olmalı (ör. app.maintenance)");
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      return toast.error('Değer geçerli JSON olmalı (metin için tırnak kullan: "merhaba")');
    }
    setBusy(true);
    try {
      await onCreate({ key: k, value, is_public: isPublic, description: desc.trim() || null });
    } catch (e) {
      toast.error("Eklenemedi: " + errText(e));
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal st-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Yeni Ayar</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">Uygulamanın okuyacağı yeni bir yapılandırma anahtarı.</p>
        <div className="modal-body">
          <div className="field">
            <label htmlFor="ns-key">Anahtar</label>
            <input id="ns-key" value={key} maxLength={80} placeholder="app.maintenance" onChange={(e) => setKey(e.target.value)} autoFocus />
            <span className="field-hint">{key ? `Modül: ${MODULE_LABEL[settingModule(key.trim())]}` : "modul.ad biçiminde"}</span>
          </div>
          <div className="field">
            <label htmlFor="ns-val">Değer (JSON)</label>
            <textarea id="ns-val" className="st-mono" rows={4} value={raw} spellCheck={false} onChange={(e) => setRaw(e.target.value)} />
            <span className="field-hint">Ör. true, 7, &quot;metin&quot;, {'{"a":1}'}</span>
          </div>
          <div className="field">
            <label htmlFor="ns-desc">Açıklama</label>
            <input id="ns-desc" value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <ToggleRow label="Uygulamaya açık" desc="Kapalıysa yalnız sunucu fonksiyonları okur" checked={isPublic} onChange={setPublic} />
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? "Ekleniyor…" : "Ekle"}
          </button>
        </div>
      </div>
    </div>
  );
}
