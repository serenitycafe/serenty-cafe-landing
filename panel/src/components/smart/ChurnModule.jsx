// =============================================================================
// Müşteri Kaybı Tahmini (Churn) — risk puanları + "Seni özledik" kampanyası
// =============================================================================
// Puanlama her gece (03:30 TR) sunucuda: churn_recompute (serentycafe-app/supabase/migrations/
// 20261212100200_smart_modules.sql). Kampanyalar smart_campaigns tablosunda.
// Kampanya: smart-ai Edge Function'ı — AI yalnız METİN yazar (kişi sayısı +
// segment açıklamasıyla); alıcıları SQL seçer ("churn_risk" segmenti), gönderim
// ve hediye panelde onayla, atomik (campaign_execute). Mevcut AI Kampanyalar
// editörü (Analiz sayfası) aynen kullanılır.
// =============================================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useToast } from "../Toast.jsx";
import { CampaignEditor } from "./CampaignEditor.jsx";
import { NumberField, SaveBar, Toggle, fmtNum, fmtWhen } from "./common.jsx";
import { callFn } from "./useModuleSetting.js";
import { Ghost, Phone, PreviewLayout, PreviewNote, PushNotice, SectionTitle, WelcomeBack } from "./PhonePreview.jsx";
import { itemText } from "../../lib/loyaltyItem";

// Sağdaki önizleme: anasayfadaki "Seni özledik!" kartı ya da kampanya bildirimi.
function ChurnPreview({ v, campaign }) {
  const [screen, setScreen] = useState("home");
  const [variant, setVariant] = useState(0);
  const type = campaign?.reward_type || v.reward_type;
  const amount = campaign?.reward_amount ?? v.reward_amount;
  const days = campaign?.reward_valid_days ?? v.reward_valid_days ?? 10;
  const exp = new Date(Date.now() + days * 864e5).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
  const variants = (campaign?.variants || []).filter((x) => x.title || x.message);
  const cur = variants[variant] || variants[0];
  return (
    <>
      <div className="pv-lang" role="group" aria-label="Önizleme ekranı">
        <button type="button" className={screen === "home" ? "on" : ""} onClick={() => setScreen("home")}>Anasayfa kartı</button>
        <button type="button" className={screen === "push" ? "on" : ""} onClick={() => setScreen("push")}>Bildirim</button>
      </div>
      {screen === "home" ? (
        <Phone screen="home" caption={v.welcome_card ? "Hediyeyi alan müşteri bu kartı, gelene kadar anasayfasında görür." : "“Seni özledik!” kartı kapalı — müşteri yalnız bildirimi görür."}>
          <Ghost h={34} label="Yaprak kartı" />
          {v.welcome_card ? <WelcomeBack rewardType={type === "none" ? null : type} amount={amount} expires={type === "none" ? null : exp} highlight /> : <Ghost h={64} label="(kart kapalı)" />}
          <SectionTitle tr="Sana Özel Fırsatlar" en="Offers for you" />
          <Ghost h={150} label="Kartlar" />
          <Ghost h={110} label="Serenity'den" />
        </Phone>
      ) : (
        <>
          {variants.length > 1 ? (
            <div className="pv-lang" role="group" aria-label="Metin varyantı">
              {variants.map((x, i) => (
                <button key={x.key || i} type="button" className={variant === i ? "on" : ""} onClick={() => setVariant(i)}>Metin {x.key || i + 1}</button>
              ))}
            </div>
          ) : null}
          <Phone screen="lock" langToggle={false} caption={cur ? "Son kampanyanın AI metni (düzenlemek için kampanyayı aç)." : "Örnek metin — “Kampanya oluştur” ile AI gerçek metni yazar."}>
            <PushNotice
              title={cur?.title || itemText("Seni özledik {urun.emoji}")}
              body={cur?.message || itemText(type === "free_coffee" ? "Hesabına bir ücretsiz {urun} bıraktık, seni bekliyor!" : type === "stamps" ? "Kartına hediye yaprak ekledik — bir {urun.dat} ne dersin?" : type === "discount" ? `Sana özel %${amount} indirim seni bekliyor.` : "Bir süredir görüşemedik, {urun.poss2} hazır!")}
            />
          </Phone>
        </>
      )}
    </>
  );
}

const REWARDS = [
  { key: "discount", label: "İndirim", min: 5, max: 50, unit: "%", hint: "Kupon · kasada tek kullanımlık" },
  { key: "free_coffee", get label() { return itemText("Ücretsiz {urun}"); }, min: 1, max: 3, unit: "adet", hint: "Hemen tanımlanır" },
  { key: "stamps", label: "Yaprak", min: 1, max: 5, unit: "yaprak", hint: "Hemen karta eklenir" },
  { key: "none", label: "Hediyesiz", min: 0, max: 0, unit: "", hint: "Yalnız bildirim" },
];
const STATUS = { draft: ["Taslak", "warn"], sending: ["Gönderiliyor", "warn"], sent: ["Gönderildi", "ok"], cancelled: ["İptal", ""] };

function rewardText(c) {
  switch (c.reward_type) {
    case "discount": return `%${c.reward_amount} indirim · ${c.reward_valid_days} gün`;
    case "free_coffee": return `${c.reward_amount} ${itemText("ücretsiz {urun}")}`;
    case "stamps": return `${c.reward_amount} yaprak`;
    default: return "Hediyesiz";
  }
}

export default function ChurnModule({ setting }) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const v = setting.value;
  const set = (p) => setting.setValue((x) => ({ ...x, ...p }));
  const [ov, setOv] = useState(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [pvCampaign, setPvCampaign] = useState(null);

  const load = useCallback(async () => {
    const [o, cat] = await Promise.all([
      supabase.rpc("churn_overview", { p_limit: 100 }),
      supabase.rpc("smart_segment_catalog"),
    ]);
    if (o.error) {
      if (/Yetkisiz/.test(o.error.message)) setDenied(true);
      else toastRef.current.error("Churn verisi alınamadı: " + o.error.message);
      setOv({});
    } else setOv(o.data || {});
    setCatalog(cat.data || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const saveCfg = async () => {
    try {
      await setting.save();
      toast.success("Churn ayarları kaydedildi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    }
  };

  const recompute = async () => {
    setBusy("recompute");
    const { data, error } = await supabase.rpc("churn_recompute");
    setBusy(null);
    if (error) return toast.error(/Yetkisiz/.test(error.message) ? "Analiz modülünde düzenleme yetkisi gerekli" : error.message);
    toast.success(`${data?.scored ?? 0} müşteri puanlandı · ${data?.high ?? 0} yüksek risk`);
    load();
  };

  const createCampaign = async () => {
    if (setting.dirty) return toast.error("Önce ayarları kaydet.");
    setBusy("draft");
    try {
      const r = await callFn("smart-ai", {
        action: "campaign_draft",
        name: "Seni özledik",
        segment: "churn_risk",
        segment_params: { min_score: v.risk_threshold },
        reward_type: v.reward_type,
        reward_amount: v.reward_type === "none" ? 0 : v.reward_amount,
        reward_valid_days: v.reward_valid_days,
        goal: 'Ziyaret sıklığı düşen müdavimlere "Seni özledik" mesajı: sıcak, kısa, hediyeyi öne çıkar; suçlayıcı olma.',
      });
      setEditing(r.campaign);
      load();
    } catch (e) {
      toast.error("Taslak oluşturulamadı: " + e.message);
    } finally {
      setBusy(null);
    }
  };

  const openCampaign = async (id) => {
    const { data, error } = await supabase.from("smart_campaigns").select("*").eq("id", id).single();
    if (error) return toast.error(error.message);
    setEditing(data);
  };

  const rw = REWARDS.find((r) => r.key === v.reward_type) || REWARDS[0];
  const counts = ov?.counts || {};
  const draft = (ov?.campaigns || []).find((c) => c.status === "draft");
  // Önizleme için en güncel kampanyanın metinleri (taslak öncelikli).
  const pvId = (draft || (ov?.campaigns || [])[0])?.id;
  useEffect(() => {
    if (!pvId) return setPvCampaign(null);
    let live = true;
    supabase.from("smart_campaigns").select("variants, reward_type, reward_amount, reward_valid_days").eq("id", pvId).maybeSingle()
      .then(({ data }) => live && setPvCampaign(data || null));
    return () => {
      live = false;
    };
  }, [pvId]);

  return (
    <PreviewLayout
      preview={
        <>
          <ChurnPreview v={v} campaign={setting.dirty ? null : pvCampaign} />
          {setting.dirty ? <PreviewNote>● Kaydedilmemiş hediye ayarı önizlemede görünür.</PreviewNote> : null}
        </>
      }
    >
      <section className="content-section">
        <div className="content-head">
          <h2>📉 Risk durumu</h2>
          <div className="content-actions">
            <button className="btn-secondary" onClick={recompute} disabled={busy === "recompute" || denied}>
              {busy === "recompute" ? "Hesaplanıyor…" : "Şimdi yeniden hesapla"}
            </button>
          </div>
        </div>
        {denied ? (
          <p className="hint">Risk listesini görmek için <b>Analiz</b> modülü yetkisi gerekir.</p>
        ) : ov === null ? (
          <div className="skeleton-block" style={{ height: 120 }} />
        ) : (
          <>
            <p className="hint">
              Son hesaplama: <b>{fmtWhen(ov.last_run?.ran_at)}</b>
              {ov.last_run?.suggested ? " · otomatik kampanya önerisi hazırlandı" : ""}. Her gece 03:30’da otomatik yenilenir.
            </p>
            <div className="stat-cards">
              <div className="stat-card"><span className="stat-card-ic">🔴</span><span className="stat-card-val">{fmtNum(counts.high)}</span><span className="stat-card-lbl">Yüksek risk (≥ {v.risk_threshold})</span></div>
              <div className="stat-card"><span className="stat-card-ic">🟠</span><span className="stat-card-val">{fmtNum(counts.medium)}</span><span className="stat-card-lbl">Orta risk</span></div>
              <div className="stat-card"><span className="stat-card-ic">🟢</span><span className="stat-card-val">{fmtNum(counts.low)}</span><span className="stat-card-lbl">Düşük risk</span></div>
              <div className="stat-card"><span className="stat-card-ic">👥</span><span className="stat-card-val">{fmtNum(counts.total)}</span><span className="stat-card-lbl">Puanlanan düzenli müşteri</span></div>
            </div>
            {draft ? (
              <div className="sm-consensus">
                <span>💡</span>
                <div style={{ flex: 1 }}>
                  <b>Bekleyen “Seni özledik” taslağı var:</b> {draft.name} · {fmtNum(draft.audience_count)} kişi · {rewardText(draft)}
                </div>
                <button className="btn-primary" onClick={() => openCampaign(draft.id)}>İncele ve gönder</button>
              </div>
            ) : null}
            {(ov.top || []).length > 0 ? (
              <div className="sm-table-wrap">
                <table className="sm-table">
                  <thead>
                    <tr>
                      <th>Müşteri</th><th>Risk</th><th>Son 30 gün</th><th>Beklenen</th>
                      <th>Son ziyaret</th><th>Tipik aralık</th><th>{itemText("Toplam {urun}")}</th><th>Kampanya izni</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ov.top.map((r) => (
                      <tr key={r.user_id}>
                        <td>{r.name}</td>
                        <td>
                          <span className={"sm-score " + r.level}>
                            {r.score}<i><b style={{ width: `${r.score}%` }} /></i>
                          </span>
                        </td>
                        <td className="num">{r.recent} gün</td>
                        <td className="num">{Number(r.expected).toFixed(1)}</td>
                        <td className="num">{r.days_since} gün önce</td>
                        <td className="num">{r.typical_gap} gün</td>
                        <td className="num">{fmtNum(r.total_coffees)}</td>
                        <td>{r.campaign_ok ? <span className="sm-pill ok">var</span> : <span className="sm-pill">kapalı</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">Henüz puan yok — “Şimdi yeniden hesapla”ya bas ya da gece hesaplamasını bekle.</div>
            )}
          </>
        )}
      </section>

      <section className="content-section">
        <div className="content-head">
          <h2>💌 “Seni özledik” kampanyası</h2>
          <button className="btn-primary" onClick={createCampaign} disabled={busy === "draft" || denied}>
            {busy === "draft" ? "AI metin yazıyor…" : "Kampanya oluştur"}
          </button>
        </div>
        <p className="hint">
          Risk puanı ≥ {v.risk_threshold} olan müşterilere AI iki farklı bildirim metni yazar; sen düzenler, kendine test
          gönderir ve onaylarsın. Hediye ({rewardText(v)}) yalnız gönderimde verilir, sonuç (geri dönen müşteri) otomatik ölçülür.
          Uygulamada hediyeyi alan müşterinin anasayfasında “Seni özledik!” kartı çıkar.
        </p>
        {(ov?.campaigns || []).length > 0 ? (
          <div className="sm-list">
            {ov.campaigns.map((c) => {
              const [label, tone] = STATUS[c.status] || [c.status, ""];
              const conv = c.results?.variants
                ? Object.entries(c.results.variants).filter(([k]) => k !== "holdout")
                    .reduce((a, [, x]) => ({ n: a.n + (x.recipients || 0), c: a.c + (x.converted || 0) }), { n: 0, c: 0 })
                : null;
              return (
                <div key={c.id} className="sm-item" onClick={() => openCampaign(c.id)}>
                  <span className="sm-item-ic">{c.created_by ? "💌" : "🤖"}</span>
                  <span className="sm-item-main">
                    <b>{c.name}</b>
                    <span>
                      {fmtWhen(c.sent_at || c.created_at)} · {fmtNum(c.audience_count)} kişi · {rewardText(c)}
                      {conv && conv.n ? ` · geri dönüş %${Math.round((conv.c * 100) / conv.n)}` : ""}
                    </span>
                  </span>
                  <span className={"sm-pill " + tone}>{label}</span>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="content-section">
        <div className="content-head"><h2>⚙️ Model ve öneri ayarları</h2></div>
        <div className="sm-grid-3">
          <NumberField label="İzleme penceresi" suffix="gün" value={v.window_days} min={7} max={90} onChange={(n) => set({ window_days: n ?? 30 })}
            hint="Son kaç günün ziyareti kişinin alışkanlığıyla karşılaştırılır" />
          <NumberField label="Alışkanlık dönemi" suffix="gün" value={v.baseline_days} min={30} max={365} onChange={(n) => set({ baseline_days: n ?? 90 })}
            hint="Pencereden önceki dönem (kişinin normal sıklığı)" />
          <NumberField label="Düzenli müşteri eşiği" suffix="ziyaret" value={v.min_baseline_visits} min={2} max={30} onChange={(n) => set({ min_baseline_visits: n ?? 3 })}
            hint="Alışkanlık döneminde en az bu kadar farklı gün gelen" />
          <NumberField label="Yüksek risk eşiği" suffix="/ 100" value={v.risk_threshold} min={30} max={100} onChange={(n) => set({ risk_threshold: n ?? 60 })} />
        </div>
        <p className="hint" style={{ marginTop: 12 }}>
          <b>Puan</b> = %50 ziyaret düşüşü (son pencere / alışkanlıktan beklenen) + %50 gecikme (son ziyaretten beri geçen gün / kişinin tipik
          ziyaret aralığı). Tipik aralığın 3 katı gecikme ve hiç ziyaret olmaması = 100.
        </p>
        <Toggle label="Otomatik kampanya önerisi" desc="Gece hesaplamasında yeterli riskli müşteri varsa AI taslağı hazırlar (gönderim yine senin onayınla)."
          checked={v.auto_suggest} onChange={(on) => set({ auto_suggest: on })} />
        {v.auto_suggest ? (
          <div className="sm-grid-2">
            <NumberField label="En az riskli müşteri" value={v.suggest_min_users} min={1} max={1000} onChange={(n) => set({ suggest_min_users: n ?? 5 })} />
            <NumberField label="İki öneri arası en az" suffix="gün" value={v.cooldown_days} min={1} max={90} onChange={(n) => set({ cooldown_days: n ?? 21 })} />
          </div>
        ) : null}
        <div className="field" style={{ marginTop: 12 }}>
          <label>Varsayılan hediye</label>
          <div className="sm-chips">
            {REWARDS.map((r) => (
              <button key={r.key} className={"chip" + (v.reward_type === r.key ? " on" : "")}
                onClick={() => set({ reward_type: r.key, reward_amount: r.key === "none" ? 0 : Math.max(r.min, Math.min(r.max, v.reward_amount || r.min)) })}>
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {rw.key !== "none" ? (
          <div className="sm-grid-2" style={{ marginTop: 10 }}>
            <NumberField label={`Miktar (${rw.unit})`} hint={rw.hint} value={v.reward_amount} min={rw.min} max={rw.max} onChange={(n) => set({ reward_amount: n ?? rw.min })} />
            <NumberField label="Geçerlilik" suffix="gün" value={v.reward_valid_days} min={1} max={60} onChange={(n) => set({ reward_valid_days: n ?? 10 })} />
          </div>
        ) : null}
        <Toggle label="Uygulamada “Seni özledik!” kartı" desc="Hediyeyi alan müşteri anasayfasında hediyesini ve son geçerlilik tarihini görür (gelene kadar)."
          checked={v.welcome_card} onChange={(on) => set({ welcome_card: on })} />
        <SaveBar setting={setting} onSave={saveCfg} />
      </section>

      {editing && (
        <CampaignEditor
          campaign={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onChanged={(c) => {
            if (c) setEditing(c);
            load();
          }}
        />
      )}
    </PreviewLayout>
  );
}
