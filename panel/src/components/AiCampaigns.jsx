// =============================================================================
// AiCampaigns — Analiz sayfasının en altındaki "AI Analiz & Kampanyalar" alanı
// =============================================================================
// Akış: aylık rapor (otomatik, her ayın 1'i) → öneri → "Kampanya oluştur" →
// AI 2 bildirim taslağı yazar → admin hedef kitleyi, hediyeyi ve metni düzenler
// → kendine test gönderir → onaylayıp gönderir → dönüşüm otomatik ölçülür.
//
// ⚠️ Alıcıları AI SEÇMEZ: segment kuralları sunucuda (campaign_segment_users).
// AI'a yalnızca toplu sayılar gider. Gönderim/hediye yalnızca "Gönder"
// onayından sonra, sunucuda tek işlemde yapılır (serentycafe-app/supabase/migrations/
// 20261212100700_content_analytics_parity_2.sql · functions/ai-campaigns). Serenity'de
// tablolar ai_reports / ai_campaigns; yazma işlemleri Analiz düzenleme yetkisi ister.
// =============================================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { invokeFn } from "../lib/api";
import { can, usePanelAccess } from "../lib/panelAccess";
import { useToast } from "./Toast.jsx";
import { itemText } from "../lib/loyaltyItem";
import { ItemChips } from "./ItemPlaceholders.jsx";

const TITLE_MAX = 60;
const MESSAGE_MAX = 180;
const DAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Pazartesiden başla
const REWARDS = [
  { key: "none", label: "Hediye yok", hint: "Yalnızca bildirim" },
  { key: "stamps", label: "Yaprak", hint: "1–5 yaprak, hemen karta eklenir", min: 1, max: 5 },
  { key: "free_coffee", get label() { return itemText("Ücretsiz {urun}"); }, get hint() { return itemText("1–3 {urun}, hemen tanımlanır"); }, min: 1, max: 3 },
  { key: "discount", label: "İndirim kuponu", hint: "%5–50, kasada tek kullanımlık", min: 5, max: 50 },
];
const IMPACT = { high: "Yüksek etki", medium: "Orta etki", low: "Düşük etki" };
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("tr-TR"));
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : "–";

function rewardLabel(c) {
  switch (c.reward_type) {
    case "stamps":
      return `${c.reward_amount} yaprak`;
    case "free_coffee":
      return `${c.reward_amount} ${itemText("ücretsiz {urun}")}`;
    case "discount":
      return `%${c.reward_amount} indirim · ${c.reward_valid_days} gün`;
    default:
      return "Hediyesiz bildirim";
  }
}

// Edge function: { ok:false, code, message } → ApiError (Türkçe mesaj).
const call = (body) => invokeFn("ai-campaigns", body);

// ----------------------------------------------------------------------------- ısı haritası
function Heatmap({ cells }) {
  const { grid, max } = useMemo(() => {
    const g = {};
    let m = 0;
    for (const c of cells || []) {
      g[`${c.dow}-${c.hour}`] = c.visits;
      m = Math.max(m, c.visits);
    }
    return { grid: g, max: m };
  }, [cells]);
  if (!cells?.length) return null;
  const hours = Array.from({ length: 16 }, (_, i) => i + 7); // 07–22
  return (
    <div className="ai-heat">
      <div className="ai-heat-row ai-heat-hours">
        <span />
        {hours.map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      {DOW_ORDER.map((d) => (
        <div className="ai-heat-row" key={d}>
          <span className="ai-heat-day">{DAYS[d]}</span>
          {hours.map((h) => {
            const v = grid[`${d}-${h}`] || 0;
            const a = max ? v / max : 0;
            return (
              <span
                key={h}
                className="ai-heat-cell"
                title={`${DAYS[d]} ${h}:00 — ${v} ziyaret`}
                style={{ background: `rgba(var(--accent-rgb), ${0.06 + a * 0.9})` }}
              />
            );
          })}
        </div>
      ))}
      <div className="ai-heat-legend">Son 90 gün · QR ziyaretleri · Türkiye saati</div>
    </div>
  );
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

// ----------------------------------------------------------------------------- ana bileşen
export default function AiCampaigns() {
  const toast = useToast();
  // Rapor üretme / kampanya yazma Analiz DÜZENLEME yetkisi ister; görüntüleme yetkisi yalnız okur.
  const canEdit = can(usePanelAccess(), "analytics", true);
  const [report, setReport] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    const reportQ = supabase.from("ai_reports").select("*").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const campaignsQ = supabase.from("ai_campaigns").select("*").neq("status", "cancelled").order("created_at", { ascending: false }).limit(30);
    const [r, c, cat] = await Promise.all([reportQ, campaignsQ, supabase.rpc("ai_campaign_segment_catalog")]);
    setReport(r.data || null);
    setCampaigns(c.data || []);
    setCatalog(cat.data || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    if (!window.confirm("Yeni AI analizi başlatılsın mı? (Toplu, anonim istatistikler OpenAI'a gönderilir.)")) return;
    setBusy("report");
    try {
      await call({ action: "generate_report" });
      toast.success("Analiz hazır");
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function draftFrom(rec) {
    setBusy(rec?.key || "custom");
    try {
      const base = rec || { segment: "never_scanned", segment_params: {}, reward_type: "none", reward_amount: 0, reward_valid_days: 14 };
      const { campaign } = await call({
        action: "draft",
        report_id: rec ? report?.id : null,
        recommendation_key: rec?.key || null,
        name: rec?.title,
        goal: rec ? `${rec.title}. ${rec.why}` : "",
        segment: base.segment,
        segment_params: base.segment_params,
        reward_type: base.reward_type,
        reward_amount: base.reward_amount,
        reward_valid_days: base.reward_valid_days,
        ab_test: !!rec?.ab_test,
      });
      setEditing(campaign);
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function refresh(c) {
    setBusy(c.id);
    try {
      await call({ action: "refresh", campaign_id: c.id });
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function cancel(c) {
    if (!window.confirm(`"${c.name}" taslağı silinsin mi?`)) return;
    try {
      await call({ action: "cancel", campaign_id: c.id });
      load();
    } catch (e) {
      toast.error(e.message);
    }
  }

  const rep = report?.report;

  return (
    <div className="analytics-block ai-block">
      <div className="an-block-head">
        <div>
          <h3>🤖 AI Analiz &amp; Kampanyalar</h3>
          <p className="field-hint">
            Her ayın 1’inde otomatik analiz edilir. AI’a yalnızca toplu, anonim sayılar gider; bildirim alacak kişileri
            sunucu kurallarla seçer, hiçbir şey onayın olmadan gönderilmez.
          </p>
        </div>
        {canEdit && (
          <button className="btn-secondary" onClick={generate} disabled={!!busy}>
            {busy === "report" ? "Analiz ediliyor…" : "Şimdi analiz et"}
          </button>
        )}
      </div>

      {loading ? (
        <div className="empty">Yükleniyor…</div>
      ) : !rep ? (
        <div className="empty">Henüz rapor yok. “Şimdi analiz et” ile ilk raporu oluştur.</div>
      ) : (
        <>
          <div className="ai-report">
            <div className="ai-report-meta">
              {fmtDate(report.created_at)} · {report.trigger === "cron" ? "otomatik" : "elle"} · {report.model}
            </div>
            <p className="ai-summary">{rep.summary}</p>
            {!!rep.highlights?.length && (
              <div className="ai-highlights">
                {rep.highlights.map((h, i) => (
                  <div className="ai-hl" key={i}>
                    <b>{h.value}</b>
                    <span>{h.label}</span>
                    {h.note && <em>{h.note}</em>}
                  </div>
                ))}
              </div>
            )}
            {!!rep.insights?.length && (
              <div className="ai-insights">
                {rep.insights.map((it, i) => (
                  <div className="ai-insight" key={i}>
                    <span className={`ai-impact ai-impact-${it.impact}`}>{IMPACT[it.impact] || "Etki"}</span>
                    <b>{it.title}</b>
                    <p>{it.detail}</p>
                  </div>
                ))}
              </div>
            )}
            <h4 className="ai-sub">Ziyaret yoğunluğu (gün × saat)</h4>
            <Heatmap cells={report.metrics?.heatmap_90d} />
            {rep.notes && <p className="field-hint">⚠️ {rep.notes}</p>}
          </div>

          <h4 className="ai-sub">Öneriler</h4>
          <div className="ai-recs">
            {(rep.recommendations || []).map((r) => (
              <div className="ai-rec" key={r.key}>
                <div className="ai-rec-head">
                  <b>{r.title}</b>
                  <span className="an-pill">{fmt(r.audience)} kişi</span>
                </div>
                <div className="ai-rec-tags">
                  <span>👥 {r.segment_title}</span>
                  <span>🎁 {rewardLabel(r)}</span>
                  {r.timing && <span>🕒 {r.timing}</span>}
                  {r.ab_test && <span>🧪 A/B önerilir</span>}
                </div>
                <p>{r.why}</p>
                {r.expected && <p className="field-hint">Beklenen: {r.expected}</p>}
                {canEdit && <div className="ai-rec-actions">
                  <button className="btn-primary" disabled={!!busy || !r.audience} onClick={() => draftFrom(r)}>
                    {busy === r.key ? "Taslaklar yazılıyor…" : "Kampanya oluştur"}
                  </button>
                  <button
                    className="btn-secondary"
                    disabled={!!busy || !r.audience}
                    onClick={() => draftFrom({ ...r, reward_type: "none", reward_amount: 0 })}
                  >
                    Yalnızca bildirim
                  </button>
                </div>}
              </div>
            ))}
            {!rep.recommendations?.length && <div className="empty">Bu raporda öneri yok.</div>}
          </div>
        </>
      )}

      <div className="an-block-head ai-camp-head">
        <h4 className="ai-sub">Kampanyalar</h4>
        {canEdit && (
          <button className="btn-secondary" disabled={!!busy || !catalog.length} onClick={() => draftFrom(null)}>
            {busy === "custom" ? "Hazırlanıyor…" : "+ Kendi kampanyanı oluştur"}
          </button>
        )}
      </div>
      {campaigns.length === 0 ? (
        <div className="empty">Henüz kampanya yok.</div>
      ) : (
        <div className="ai-camps">
          {campaigns.map((c) => {
            const res = c.results?.variants || {};
            const variantKeys = Object.keys(res).filter((k) => k !== "holdout");
            return (
              <div className="ai-camp" key={c.id}>
                <div className="ai-camp-main">
                  <b>{c.name}</b>
                  <span className="field-hint">
                    {c.status === "draft" ? "Taslak" : `Gönderildi · ${fmtDate(c.sent_at)}`} ·{" "}
                    {catalog.find((s) => s.key === c.segment)?.title || c.segment} · {rewardLabel(c)} · {fmt(c.audience_count)} kişi
                  </span>
                  {c.status === "sent" && (
                    <div className="ai-camp-res">
                      {variantKeys.map((k) => (
                        <span key={k}>
                          {k}: <b>%{res[k].rate}</b> geldi ({fmt(res[k].converted)}/{fmt(res[k].recipients)})
                        </span>
                      ))}
                      {res.holdout && (
                        <span>
                          Kontrol: <b>%{res.holdout.rate}</b> ({fmt(res.holdout.converted)}/{fmt(res.holdout.recipients)})
                        </span>
                      )}
                      {c.reward_type === "discount" && <span>Kupon kullanan: {fmt(c.results?.perks_used)}</span>}
                      {!variantKeys.length && <span>Sonuçlar ölçülüyor…</span>}
                      {c.results?.final && <span className="an-pill">kesin</span>}
                    </div>
                  )}
                </div>
                <div className="ai-camp-actions">
                  {c.status === "draft" ? (
                    <>
                      <button className="btn-primary" onClick={() => setEditing(c)}>
                        {canEdit ? "Düzenle" : "Görüntüle"}
                      </button>
                      {canEdit && (
                        <button className="btn-secondary" onClick={() => cancel(c)}>
                          Sil
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button className="btn-secondary" onClick={() => setEditing(c)}>
                        Görüntüle
                      </button>
                      {canEdit && (
                        <button className="btn-secondary" disabled={busy === c.id} onClick={() => refresh(c)}>
                          {busy === c.id ? "…" : "Sonuçları yenile"}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <CampaignEditor
          campaign={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onChanged={load}
        />
      )}
    </div>
  );
}
