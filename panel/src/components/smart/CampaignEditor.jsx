// =============================================================================
// CampaignEditor (Akıllı Modüller) — Kayıp Tahmini'nin "Seni özledik" kampanya editörü
// =============================================================================
// Koordinat'ta ChurnModule, AiCampaigns.jsx'teki CampaignEditor'ü kullanır (aynı campaigns
// tablosu). Serenity'de AI Kampanyalar ai_campaigns'ta; churn_risk segmenti ve kayıp
// kampanyaları ise smart_campaigns'ta (supabase/migrations/20261212100200_smart_modules.sql).
// Bu dosya Serenity AiCampaigns CampaignEditor'ünün BİREBİR kopyasıdır; yalnız veri katmanı
// (call) smart_campaign_* RPC'lerine + smart-ai edge function'ına bağlanır.
// =============================================================================
import { useCallback, useState } from "react";
import { supabase } from "../../lib/supabase";
import { can, usePanelAccess } from "../../lib/panelAccess";
import { useToast } from "../Toast.jsx";
import { callFn } from "./useModuleSetting.js";
import { itemText } from "../../lib/loyaltyItem";
import { ItemChips } from "../ItemPlaceholders.jsx";

const TITLE_MAX = 60;
const MESSAGE_MAX = 180;
const REWARDS = [
  { key: "none", label: "Hediye yok", hint: "Yalnızca bildirim" },
  { key: "stamps", label: "Yaprak", hint: "1–5 yaprak, hemen karta eklenir", min: 1, max: 5 },
  { key: "free_coffee", get label() { return itemText("Ücretsiz {urun}"); }, get hint() { return itemText("1–3 {urun}, hemen tanımlanır"); }, min: 1, max: 3 },
  { key: "discount", label: "İndirim kuponu", hint: "%5–50, kasada tek kullanımlık", min: 5, max: 50 },
];
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("tr-TR"));

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

// AiCampaigns'taki ai-campaigns eylemlerinin smart_campaigns karşılıkları.
async function call({ action, ...b }) {
  switch (action) {
    case "update":
      return { campaign: await rpc("smart_campaign_update", { p: b }) };
    case "preview":
      return { audience: await rpc("smart_segment_count", { p_segment: b.segment, p_params: b.segment_params || {} }) };
    case "regenerate":
      return callFn("smart-ai", { action: "campaign_regenerate", campaign_id: b.campaign_id, note: b.note });
    case "test_send":
      return rpc("smart_campaign_test_send", { p_id: b.campaign_id, p_variant: b.variant });
    case "send":
      return rpc("smart_campaign_send", { p_id: b.campaign_id });
    default:
      throw new Error("Geçersiz işlem");
  }
}

// ----------------------------------------------------------------------------- editör
export function CampaignEditor({ campaign, catalog, onClose, onChanged }) {
  const toast = useToast();
  const canEdit = can(usePanelAccess(), "analytics", true);
  const [c, setC] = useState(campaign);
  const [busy, setBusy] = useState(null); // "save" | "regen" | "test" | "send" | "count"
  const [dirty, setDirty] = useState(false);
  const [regenNote, setRegenNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [agree, setAgree] = useState(false);
  const seg = catalog.find((s) => s.key === c.segment);
  const reward = REWARDS.find((r) => r.key === c.reward_type) || REWARDS[0];
  const locked = c.status !== "draft" || !canEdit;

  const patch = (p) => {
    setC((prev) => ({ ...prev, ...p }));
    setDirty(true);
  };
  const setVariant = (key, field, value) =>
    patch({ variants: c.variants.map((v) => (v.key === key ? { ...v, [field]: value } : v)) });

  const save = useCallback(
    async (quiet = false) => {
      setBusy("save");
      try {
        const { campaign: saved } = await call({
          action: "update",
          campaign_id: c.id,
          name: c.name,
          segment: c.segment,
          segment_params: c.segment_params,
          reward_type: c.reward_type,
          reward_amount: Number(c.reward_amount),
          reward_valid_days: Number(c.reward_valid_days),
          // Ödül ürünü yer tutucuları ({urun} …) kayıt anında o anki ürünle doldurulur.
          variants: c.variants.map((v) => ({ ...v, title: itemText(v.title || ""), message: itemText(v.message || "") })),
          chosen_variant: c.chosen_variant,
          ab_test: c.ab_test,
          holdout_pct: Number(c.holdout_pct),
          measure_days: Number(c.measure_days),
        });
        setC(saved);
        setDirty(false);
        onChanged?.();
        if (!quiet) toast.success("Taslak kaydedildi");
        return saved;
      } catch (e) {
        toast.error(e.message);
        return null;
      } finally {
        setBusy(null);
      }
    },
    [c, onChanged, toast],
  );

  async function refreshCount() {
    setBusy("count");
    try {
      const r = await call({ action: "preview", segment: c.segment, segment_params: c.segment_params });
      setC((prev) => ({ ...prev, audience_count: r.audience }));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function regenerate() {
    if (dirty && !(await save(true))) return;
    setBusy("regen");
    try {
      const { campaign: saved } = await call({ action: "regenerate", campaign_id: c.id, note: regenNote });
      setC(saved);
      toast.success("Yeni taslaklar yazıldı");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function testSend(variant) {
    if (dirty && !(await save(true))) return;
    setBusy("test");
    try {
      const r = await call({ action: "test_send", campaign_id: c.id, variant });
      toast.success(
        r?.push?.sent ? `Test bildirimi (${variant}) telefonuna gönderildi` : `Test (${variant}) uygulama içi bildirim olarak eklendi`,
      );
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (dirty && !(await save(true))) return;
    setBusy("send");
    try {
      const r = await call({ action: "send", campaign_id: c.id });
      toast.success(`Kampanya gönderildi: ${fmt(r.audience)} kişi${r.holdout ? ` (${fmt(r.holdout)} kontrol grubu)` : ""}`);
      onChanged?.();
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
      setConfirm(false);
    }
  }

  const audience = c.audience_count ?? 0;
  const holdout = Math.floor((audience * Number(c.holdout_pct || 0)) / 100);
  const receivers = audience - holdout;
  const cost =
    c.reward_type === "stamps"
      ? `${fmt(receivers)} kişiye ${c.reward_amount} yaprak (toplam ${fmt(receivers * c.reward_amount)} yaprak)`
      : c.reward_type === "free_coffee"
        ? `${fmt(receivers)} kişiye ${c.reward_amount} ${itemText("ücretsiz {urun}")} (en fazla ${fmt(receivers * c.reward_amount)} ${itemText("{urun}")})`
        : c.reward_type === "discount"
          ? `${fmt(receivers)} kişiye %${c.reward_amount} indirim kuponu (${c.reward_valid_days} gün, kullanan kadar)`
          : "Hediye yok";
  const variantsOk = c.variants.every((v) => v.title?.trim() && v.message?.trim());

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal ai-editor" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{locked ? "Kampanya" : "Kampanyayı düzenle"}</h3>
          <button className="modal-x" onClick={onClose} disabled={!!busy} aria-label="Kapat">
            ✕
          </button>
        </div>

        <div className="ai-editor-body">
          <div className="field">
            <label>Kampanya adı (yalnızca panelde görünür)</label>
            <input value={c.name} disabled={locked} onChange={(e) => patch({ name: e.target.value })} />
          </div>

          {/* 1) Hedef kitle */}
          <section className="ai-sec">
            <h4>1 · Hedef kitle</h4>
            <div className="ai-row">
              <div className="field" style={{ flex: 2 }}>
                <label>Segment</label>
                <select
                  className="filter-select"
                  value={c.segment}
                  disabled={locked}
                  onChange={(e) => {
                    const s = catalog.find((x) => x.key === e.target.value);
                    const params = { exclude_recent_days: c.segment_params?.exclude_recent_days ?? 14 };
                    for (const p of s?.params || []) params[p.key] = p.default;
                    patch({ segment: e.target.value, segment_params: params });
                  }}
                >
                  {catalog.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              {(seg?.params || []).map((p) => (
                <div className="field" key={p.key} style={{ flex: 1 }}>
                  <label>{p.label}</label>
                  <input
                    type="number"
                    min={p.min}
                    max={p.max}
                    disabled={locked}
                    value={c.segment_params?.[p.key] ?? p.default}
                    onChange={(e) => patch({ segment_params: { ...c.segment_params, [p.key]: e.target.value } })}
                  />
                </div>
              ))}
            </div>
            <p className="field-hint">{seg?.description}</p>
            <div className="ai-row ai-row-center">
              <div className="field" style={{ flex: 1 }}>
                <label>Son kaç günde hediyeli kampanya alanları hariç tut</label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  disabled={locked}
                  value={c.segment_params?.exclude_recent_days ?? 14}
                  onChange={(e) => patch({ segment_params: { ...c.segment_params, exclude_recent_days: e.target.value } })}
                />
              </div>
              <div className="ai-audience">
                <b>{busy === "count" ? "…" : fmt(audience)}</b>
                <span>kişi</span>
                {!locked && (
                  <button className="chip" onClick={refreshCount} disabled={!!busy}>
                    Yeniden say
                  </button>
                )}
              </div>
            </div>
            <p className="field-hint">
              Ticari ileti izni vermeyen ya da kampanya bildirimlerini kapatan müşteriler ve panel kullanıcıları her zaman hariçtir.
            </p>
          </section>

          {/* 2) Hediye */}
          <section className="ai-sec">
            <h4>2 · Hediye</h4>
            <div className="ai-reward-opts">
              {REWARDS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  disabled={locked}
                  className={"ai-reward" + (c.reward_type === r.key ? " on" : "")}
                  onClick={() =>
                    patch({
                      reward_type: r.key,
                      reward_amount: r.key === "none" ? 0 : Math.max(r.min, Math.min(r.max, Number(c.reward_amount) || r.min)),
                    })
                  }
                >
                  <b>{r.label}</b>
                  <span>{r.hint}</span>
                </button>
              ))}
            </div>
            {c.reward_type !== "none" && (
              <div className="ai-row">
                <div className="field" style={{ flex: 1 }}>
                  <label>{c.reward_type === "discount" ? "İndirim (%)" : "Adet"}</label>
                  <input
                    type="number"
                    min={reward.min}
                    max={reward.max}
                    disabled={locked}
                    value={c.reward_amount}
                    onChange={(e) => patch({ reward_amount: e.target.value })}
                  />
                </div>
                {c.reward_type === "discount" && (
                  <div className="field" style={{ flex: 1 }}>
                    <label>Geçerlilik (gün)</label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      disabled={locked}
                      value={c.reward_valid_days}
                      onChange={(e) => patch({ reward_valid_days: e.target.value })}
                    />
                  </div>
                )}
              </div>
            )}
            <p className="field-hint">
              <b>Maliyet:</b> {cost}.
              {c.reward_type === "discount" && " Kupon müşterinin Kuponlarım listesine düşer; kasada QR okuturken “kupon kullan” ile tek seferde uygulanır."}
            </p>
          </section>

          {/* 3) Metin */}
          <section className="ai-sec">
            <h4>3 · Bildirim metni</h4>
            <div className="ai-variants">
              {c.variants.map((v) => {
                const chosen = c.ab_test || c.chosen_variant === v.key;
                return (
                  <div key={v.key} className={"ai-variant" + (chosen ? " on" : "")}>
                    <div className="ai-variant-head">
                      <label className="ai-radio">
                        <input
                          type="radio"
                          name="variant"
                          disabled={locked || c.ab_test}
                          checked={!c.ab_test && c.chosen_variant === v.key}
                          onChange={() => patch({ chosen_variant: v.key })}
                        />
                        <b>Taslak {v.key}</b>
                      </label>
                      {v.angle && <span className="an-pill">{v.angle}</span>}
                    </div>
                    <div className="field">
                      <label>
                        Başlık <em>{(v.title || "").length}/{TITLE_MAX}</em>
                      </label>
                      <input
                        maxLength={TITLE_MAX}
                        disabled={locked}
                        value={v.title}
                        onChange={(e) => setVariant(v.key, "title", e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>
                        Mesaj <em>{(v.message || "").length}/{MESSAGE_MAX}</em>
                      </label>
                      <textarea
                        rows={3}
                        maxLength={MESSAGE_MAX}
                        disabled={locked}
                        value={v.message}
                        onChange={(e) => setVariant(v.key, "message", e.target.value)}
                      />
                      {!locked && <ItemChips />}
                    </div>
                    {/* Telefon önizlemesi */}
                    <div className="ai-push-preview">
                      <span className="ai-push-app">🍃 Serenity Cafe</span>
                      <b>{itemText(v.title || "Başlık")}</b>
                      <span>{itemText(v.message || "Mesaj")}</span>
                    </div>
                    {!locked && (
                      <button className="btn-secondary" disabled={!!busy || !v.title || !v.message} onClick={() => testSend(v.key)}>
                        {busy === "test" ? "Gönderiliyor…" : `Kendime test gönder (${v.key})`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {!locked && (
              <>
                <label className="ai-check">
                  <input type="checkbox" checked={c.ab_test} onChange={(e) => patch({ ab_test: e.target.checked })} />
                  <span>
                    <b>A/B testi:</b> ikisini de gönder — kitle rastgele ikiye bölünür, hangisinin daha çok kişi getirdiği ölçülür.
                  </span>
                </label>
                <div className="ai-row ai-row-center">
                  <div className="field" style={{ flex: 1 }}>
                    <label>AI’a not (isteğe bağlı): ör. “daha kısa”, “hafta sonuna vurgu”</label>
                    <input value={regenNote} onChange={(e) => setRegenNote(e.target.value)} maxLength={300} />
                  </div>
                  <button className="btn-secondary" disabled={!!busy} onClick={regenerate}>
                    {busy === "regen" ? "Yazılıyor…" : "✨ AI ile yeniden yaz"}
                  </button>
                </div>
              </>
            )}
          </section>

          {/* 4) Ölçüm */}
          <section className="ai-sec">
            <h4>4 · Ölçüm</h4>
            <div className="ai-row">
              <div className="field" style={{ flex: 1 }}>
                <label>Kaç gün içinde gelenler “dönüşüm” sayılsın</label>
                <input
                  type="number"
                  min={3}
                  max={60}
                  disabled={locked}
                  value={c.measure_days}
                  onChange={(e) => patch({ measure_days: e.target.value })}
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Kontrol grubu (bildirim gitmez)</label>
                <select
                  className="filter-select"
                  disabled={locked}
                  value={c.holdout_pct}
                  onChange={(e) => patch({ holdout_pct: Number(e.target.value) })}
                >
                  <option value={0}>Yok</option>
                  <option value={10}>%10 (önerilen)</option>
                  <option value={20}>%20</option>
                </select>
              </div>
            </div>
            <p className="field-hint">
              Kontrol grubu, bildirim almayan küçük bir grubu da ölçer; böylece “bu kişiler zaten gelecek miydi?”
              sorusu cevaplanır ve AI sonraki ay kendi önerisinin gerçek etkisini görür.
            </p>
          </section>
        </div>

        {!locked && (
          <div className="modal-actions">
            <button className="btn-secondary" disabled={!!busy || !dirty} onClick={() => save()}>
              {busy === "save" ? "Kaydediliyor…" : "Taslağı kaydet"}
            </button>
            <button
              className="btn-primary"
              disabled={!!busy || !variantsOk || audience === 0}
              onClick={() => {
                setAgree(false);
                setConfirm(true);
              }}
            >
              Gönder…
            </button>
          </div>
        )}

        {confirm && (
          <div className="ai-confirm">
            <h4>Gönderimi onayla</h4>
            <ul>
              <li>
                <b>{fmt(receivers)}</b> kişiye bildirim gidecek{holdout ? ` (${fmt(holdout)} kişi kontrol grubunda)` : ""}.
              </li>
              <li>Metin: {c.ab_test ? "A/B testi (A ve B yarı yarıya)" : `Taslak ${c.chosen_variant}`}</li>
              <li>Hediye: {cost}</li>
              <li>Kişi sayısı gönderim anında yeniden hesaplanır; küçük farklar olabilir.</li>
            </ul>
            <label className="ai-check">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>Metni ve hediyeyi kontrol ettim; gönderim geri alınamaz.</span>
            </label>
            <div className="modal-actions">
              <button className="btn-secondary" disabled={busy === "send"} onClick={() => setConfirm(false)}>
                Vazgeç
              </button>
              <button className="btn-primary" disabled={!agree || busy === "send"} onClick={send}>
                {busy === "send" ? "Gönderiliyor…" : "Evet, gönder"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

