// =============================================================================
// Otomasyonlar — tetikleyiciye bağlı TÜM otomatik kampanyalar tek yerde
// =============================================================================
// Sekmeler (adres: ?sekme=akislar|hava|kurallar):
//   ⚡ Müşteri akışları   automation_flows — hoş geldin, kart dolmak üzere,
//                         geri kazanma… (automation_flow_save / _delete RPC;
//                         gönderim: automation_tick, 10 dk)
//   🌦️ Hava tetikleyicileri  micro_campaigns + app_settings smart.weather
//                         (WeatherModule). Kendi anahtarı var; sunucuda
//                         _mod_on('smart.weather') Otomasyonlar AÇIKKEN çalışır.
//   ⚙️ Genel kurallar     app_settings smart.automations (gönderim saatleri,
//                         sıklık sınırı)
// Düzen: solda liste → şablon → sade editör; sağda telefon önizlemesi.
// =============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useToast } from "../Toast.jsx";
import { NumberField, SaveBar, Toggle, fmtNum, fmtWhen } from "./common.jsx";
import { uid, useModuleSetting } from "./useModuleSetting.js";
import WeatherModule from "./WeatherModule.jsx";
import { AiBox, aiCall } from "./ai.jsx";
import { Phone, PreviewNote, PreviewLayout, PushNotice, loc, usePreviewLang } from "./PhonePreview.jsx";
import { itemText } from "../../lib/loyaltyItem";
import { ItemChips } from "../ItemPlaceholders.jsx";

// ----------------------------------------------------------------- tetikleyiciler
export const TRIGGERS = {
  welcome: {
    icon: "👋", label: "Hoş geldin serisi",
    sentence: () => "Uygulamaya yeni kaydolan kişiye",
    hint: "Yalnız akış açıldıktan SONRA kaydolanlara gider.",
  },
  first_visit: {
    icon: "🎉", label: "İlk ziyaret teşekkürü",
    sentence: () => itemText("İlk kez {urun} alan kişiye"),
    hint: "Yalnız akış açıldıktan SONRA ilk kez gelenlere gider.",
  },
  near_reward_idle: {
    icon: "🎯", label: "Kartı dolmak üzere",
    sentence: (p) => `${itemText("Ücretsiz {urun}")} hakkına ≤ ${p.stamps_left ?? 1} yaprak kalmış ve ${p.idle_days ?? 5} gündür gelmeyen müşteriye`,
    hint: "Müşteri gelirse akış biter; bir sonraki boşlukta yeniden başlar.",
    params: [
      { key: "stamps_left", label: "Ücretsize en fazla kalan yaprak", min: 1, max: 5, def: 1 },
      { key: "idle_days", label: "Kaç gündür gelmiyor", min: 1, max: 60, def: 5, suffix: "gün" },
    ],
  },
  winback: {
    icon: "💌", label: "Geri kazanma",
    sentence: (p) => `En az ${p.min_visits ?? 2} kez gelmiş ama ${p.idle_days ?? 30} gündür gelmeyen müşteriye`,
    hint: "Müşteri gelirse seri durur; tekrar uzaklaşırsa baştan başlar.",
    params: [
      { key: "idle_days", label: "Kaç gündür gelmiyor", min: 7, max: 365, def: 30, suffix: "gün" },
      { key: "min_visits", label: "En az ziyaret (farklı gün)", min: 1, max: 50, def: 2 },
    ],
  },
  unused_free: {
    icon: "🎁", label: "Ücretsiz hakkını hatırlat",
    sentence: (p) => `${itemText("Ücretsiz {urun}")} hakkı olan ve ${p.idle_days ?? 10} gündür gelmeyen müşteriye`,
    hint: "Hakkını kullanınca ya da gelince durur.",
    params: [{ key: "idle_days", label: "Kaç gündür gelmiyor", min: 1, max: 120, def: 10, suffix: "gün" }],
  },
};

const S = (o) => ({ id: uid(), reward_type: "none", only_if_no_visit: false, ...o });
export const TEMPLATES = [
  {
    trigger: "welcome", name: "Hoş geldin serisi",
    desc: "Kayıt → hemen karşılama · 2. gün hatırlatma · 7. gün 1 yaprak hediye (hâlâ gelmediyse)",
    steps: [
      S({ delay_hours: 0, title: "Hoş geldin {ad}! {urun.emoji}", body: "Kasada QR kodunu okut, ilk yaprağını hemen kazan.", title_en: "Welcome {ad}! {urun.emoji}", body_en: "Scan your QR code at the till and earn your first stamp." }),
      S({ delay_hours: 48, only_if_no_visit: true, title: "İlk {urun.poss2} seni bekliyor", body: "Her {urun.loc} bir yaprak, kart dolunca bir {urun} bizden.", title_en: "Your first coffee awaits", body_en: "A stamp with every coffee — fill the card and one's on us." }),
      S({ delay_hours: 168, only_if_no_visit: true, reward_type: "stamps", reward_amount: 1, title: "Kartına 1 yaprak ekledik 🎁", body: "Hoş geldin hediyesi kartında. İlk {urun.loc} görüşelim!", title_en: "We added 1 stamp to your card 🎁", body_en: "Your welcome gift is on your card. See you for your first coffee!" }),
    ],
  },
  {
    trigger: "first_visit", name: "İlk ziyaret teşekkürü",
    get desc() { return itemText("İlk {urun.abl} 2 saat sonra teşekkür · 5. gün ikinci ziyaret daveti"); },
    steps: [
      S({ delay_hours: 2, title: "İlk yaprağın hayırlı olsun! 🎉", body: "Bizi tercih ettiğin için teşekkürler. Kartın dolunca {urun} bizden.", title_en: "Your first stamp! 🎉", body_en: "Thanks for choosing us. Fill your card and the coffee's on us." }),
      S({ delay_hours: 120, only_if_no_visit: true, title: "Bir {urun} daha?", body: "Kartında {damga} yaprak var — bir sonrakini birlikte ekleyelim.", title_en: "Another coffee?", body_en: "You have {damga} stamps — let's add the next one together." }),
    ],
  },
  {
    trigger: "near_reward_idle", name: "Kartın dolmak üzere", params: { stamps_left: 1, idle_days: 5 },
    desc: "1 yaprak kalmış + 5 gündür yok → hatırlatma · 3 gün sonra ikinci dokunuş",
    steps: [
      S({ delay_hours: 0, title: "{ad}, ücretsize {kalan} yaprak kaldı!", body: "Bir {urun} daha ve sonraki bizden. Seni bekliyoruz {urun.emoji}", title_en: "{ad}, just {kalan} stamp to go!", body_en: "One more coffee and the next is on us {urun.emoji}" }),
      S({ delay_hours: 72, title: "Kartın tamamlanmayı bekliyor", body: "Ücretsiz {urun.dat} çok az kaldı — bugün uğramaya ne dersin?", title_en: "Your card is almost full", body_en: "Your free coffee is so close — drop by today?" }),
    ],
  },
  {
    trigger: "winback", name: "Geri kazanma", params: { idle_days: 30, min_visits: 3 },
    desc: "30 gündür yok → “Seni özledik” · 7 gün sonra 1 yaprak · 21 gün sonra %20 indirim",
    steps: [
      S({ delay_hours: 0, title: "Seni özledik {urun.emoji}", body: "Bir süredir görüşemedik. {Urun.poss2} hazır.", title_en: "We miss you {urun.emoji}", body_en: "It's been a while. Your favourite coffee is ready." }),
      S({ delay_hours: 168, only_if_no_visit: true, reward_type: "stamps", reward_amount: 1, title: "Kartına 1 yaprak ekledik", body: "Dönüşün için küçük bir hediye — kartında seni bekliyor.", title_en: "We added a stamp to your card", body_en: "A little gift for your return — it's waiting on your card." }),
      S({ delay_hours: 504, only_if_no_visit: true, reward_type: "discount", reward_amount: 20, reward_valid_days: 7, title: "Sana özel %20 indirim", body: "7 gün geçerli; kasada QR'ını okutman yeterli.", title_en: "20% off, just for you", body_en: "Valid for 7 days — just scan your QR at the till." }),
    ],
  },
  {
    trigger: "unused_free", name: "Ücretsiz hakkını unutma", params: { idle_days: 10 },
    desc: "Ücretsiz hakkı var + 10 gündür yok → hatırlatma",
    steps: [
      S({ delay_hours: 0, title: "{bedava} ücretsiz {urun.poss2} seni bekliyor 🎁", body: "Hakkın hesabında duruyor; kasada QR'ını okutman yeterli.", title_en: "{bedava} free coffee waiting for you 🎁", body_en: "It's in your account — just scan your QR at the till." }),
    ],
  },
];

const REWARDS = [
  { key: "none", label: "Hediyesiz" },
  { key: "stamps", label: "Yaprak", min: 1, max: 5, unit: "yaprak" },
  { key: "free_coffee", get label() { return itemText("Ücretsiz {urun}"); }, min: 1, max: 2, unit: "adet" },
  { key: "discount", label: "İndirim", min: 5, max: 50, unit: "%" },
];
const rewardLabel = (s) =>
  s.reward_type === "stamps" ? `+${s.reward_amount} yaprak` : s.reward_type === "free_coffee" ? `${s.reward_amount} ${itemText("ücretsiz {urun}")}`
    : s.reward_type === "discount" ? `%${s.reward_amount} indirim` : "";

const SAMPLE = { ad: "Ayşe", damga: "4", kalan: "1", bedava: "1", gun: "6" };
const SAMPLE_EN = { ...SAMPLE };
const fill = (t, lang) => itemText(String(t || "").replace(/\{(ad|damga|kalan|bedava|gun)\}/g, (_, k) => (lang === "en" ? SAMPLE_EN : SAMPLE)[k]));
// Ödül ürünü yer tutucuları ({urun}, {urun.poss2} …) kayıt / test anında o anki ürünle
// doldurulur; {ad}, {damga}, {kalan}, {bedava} sunucuda (automation_tick) doldurulmaya devam eder.
const bakeItem = (s) => ({
  ...s,
  title: itemText(s.title || ""),
  body: itemText(s.body || ""),
  ...(s.title_en != null ? { title_en: itemText(s.title_en) } : {}),
  ...(s.body_en != null ? { body_en: itemText(s.body_en) } : {}),
});

function delayParts(h) {
  const d = Math.floor((h || 0) / 24);
  return { d, h: (h || 0) - d * 24 };
}
const delayText = (h) => {
  if (!h) return "Hemen";
  const { d, h: hh } = delayParts(h);
  return [d ? `${d}. gün` : null, hh ? `${hh} saat` : null].filter(Boolean).join(" ") + (d ? "" : " sonra");
};

// ----------------------------------------------------------------- önizleme
function StepPush({ s, focused }) {
  const lang = usePreviewLang();
  return (
    <div style={{ borderRadius: 18, outline: focused ? "2.5px solid #FF6D0D" : "none", outlineOffset: 2 }}>
      <PushNotice title={fill(loc(s, "title", lang), lang)} body={fill(loc(s, "body", lang), lang)} when={delayText(s.delay_hours)} />
    </div>
  );
}
function FlowPreview({ flow, focusStep }) {
  const steps = flow?.steps || [];
  return (
    <>
      <Phone screen="lock" caption={flow ? "Adımlar sırasıyla; “Ayşe, 4 yaprak” örnek verisiyle doldurulmuş. Turuncu: seçili adım." : "Bir akış seç ya da oluştur."}>
        {steps.length ? steps.map((s, i) => <StepPush key={s.id || i} s={s} focused={focusStep === i} />) : null}
      </Phone>
      {flow && steps.some((s) => s.reward_type !== "none") ? (
        <PreviewNote>🎁 Hediyeli adımlarda hediye bildirimle aynı anda hesaba tanımlanır; uygulamanın Bildirimler ekranında da görünür.</PreviewNote>
      ) : null}
    </>
  );
}

// ----------------------------------------------------------------- editör
function StepCard({ s, i, onChange, onRemove, onFocus, onTest, canRemove, trigger }) {
  const set = (k, v) => onChange({ ...s, [k]: v });
  const { d, h } = delayParts(s.delay_hours);
  const rw = REWARDS.find((r) => r.key === s.reward_type) || REWARDS[0];
  return (
    <div className="au-step" onFocusCapture={onFocus} onMouseEnter={onFocus}>
      <div className="au-step-dot">{i + 1}</div>
      <div className="au-step-body">
        <div className="au-step-head">
          <b>{i === 0 && !s.delay_hours ? "Tetiklenince hemen" : "Bekle"}</b>
          <input type="number" min={0} max={90} value={d} onChange={(e) => set("delay_hours", Math.max(0, Math.min(90, Number(e.target.value) || 0)) * 24 + h)} aria-label="gün" />
          <span>gün</span>
          <input type="number" min={0} max={23} value={h} onChange={(e) => set("delay_hours", d * 24 + Math.max(0, Math.min(23, Number(e.target.value) || 0)))} aria-label="saat" />
          <span>saat sonra</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn-secondary au-mini" onClick={onTest} title="Kendi telefonuna test bildirimi">📲 Test</button>
          {canRemove ? <button type="button" className="btn-secondary au-mini" onClick={onRemove} aria-label="Adımı sil">✕</button> : null}
        </div>
        <div className="field" style={{ marginTop: 8 }}>
          <input value={s.title || ""} maxLength={60} placeholder="Bildirim başlığı" onChange={(e) => set("title", e.target.value)} />
        </div>
        <div className="field">
          <textarea rows={2} value={s.body || ""} maxLength={180} placeholder="Mesaj" onChange={(e) => set("body", e.target.value)} />
          <ItemChips extra={["{ad}", "{damga}", "{kalan}", "{bedava}"]} />
        </div>
        <details className="sm-en">
          <summary>🇬🇧 English {s.title_en ? "✓" : "(boşsa Türkçe gider)"}</summary>
          <div className="field"><input value={s.title_en || ""} maxLength={60} placeholder="Title" onChange={(e) => set("title_en", e.target.value)} /></div>
          <div className="field"><textarea rows={2} value={s.body_en || ""} maxLength={180} placeholder="Message" onChange={(e) => set("body_en", e.target.value)} /></div>
        </details>
        <div className="au-step-foot">
          <div className="sm-chips">
            {REWARDS.map((r) => (
              <button key={r.key} type="button" className={"chip" + (s.reward_type === r.key ? " on" : "")}
                onClick={() => onChange({ ...s, reward_type: r.key, reward_amount: r.key === "none" ? undefined : Math.max(r.min, Math.min(r.max, s.reward_amount || r.min)), reward_valid_days: r.key === "discount" ? s.reward_valid_days || 7 : undefined })}>
                {r.key === "none" ? "🔕" : r.key === "stamps" ? "⭐" : r.key === "free_coffee" ? itemText("{urun.emoji}") : "%"} {r.label}
              </button>
            ))}
          </div>
          {rw.key !== "none" ? (
            <div className="au-inline">
              <input type="number" min={rw.min} max={rw.max} value={s.reward_amount ?? rw.min}
                onChange={(e) => set("reward_amount", Math.max(rw.min, Math.min(rw.max, Number(e.target.value) || rw.min)))} />
              <span>{rw.unit}</span>
              {rw.key === "discount" ? (
                <>
                  <input type="number" min={1} max={60} value={s.reward_valid_days ?? 7} onChange={(e) => set("reward_valid_days", Math.max(1, Math.min(60, Number(e.target.value) || 7)))} />
                  <span>gün geçerli</span>
                </>
              ) : null}
            </div>
          ) : null}
          {i > 0 || trigger === "welcome" || trigger === "first_visit" ? (
            <label className="au-check">
              <input type="checkbox" checked={!!s.only_if_no_visit} onChange={(e) => set("only_if_no_visit", e.target.checked)} />
              Yalnız müşteri hâlâ gelmediyse gönder
            </label>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FlowEditor({ initial, onClose, onSaved, onFocusStep, onChange }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [est, setEst] = useState(null);
  const T = TRIGGERS[f.trigger];
  const upd = (patch) => {
    const n = { ...f, ...patch };
    setF(n);
    onChange(n);
  };
  const setStep = (i, s) => upd({ steps: f.steps.map((x, k) => (k === i ? s : x)) });

  // Kitle tahmini (tetikleyici/parametre değişince, 600 ms sonra)
  const key = JSON.stringify([f.trigger, f.params, f.steps.map((s) => s.delay_hours)]);
  useEffect(() => {
    const id = setTimeout(async () => {
      const { data } = await supabase.rpc("automation_estimate", { p: { trigger: f.trigger, params: f.params || {}, steps: f.steps } });
      setEst(data || null);
    }, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const save = async (activate) => {
    setBusy(true);
    const payload = { ...f, steps: (f.steps || []).map(bakeItem), is_active: activate ?? f.is_active };
    const { data, error } = await supabase.rpc("automation_flow_save", { p: payload });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(payload.is_active ? "Akış kaydedildi ve AÇIK — koşulu sağlayanlara otomatik gidecek" : "Akış kaydedildi (kapalı)");
    onSaved(data);
  };
  const remove = async () => {
    if (!f.id || !window.confirm("Akış silinsin mi? Gönderim geçmişi de silinir.")) return;
    const { error } = await supabase.rpc("automation_flow_delete", { p_id: f.id });
    if (error) return toast.error(error.message);
    toast.success("Akış silindi");
    onSaved(null);
  };
  const test = async (s) => {
    const { data, error } = await supabase.rpc("automation_test_send", { p_step: bakeItem(s) });
    if (error) return toast.error(error.message);
    toast.success(data?.devices ? `Test gönderildi: “${data.title}”` : "Test kaydedildi ama bu hesapta kayıtlı cihaz yok");
  };
  const aiCopy = async (brief) => {
    try {
      const r = await aiCall("automation_copy", { trigger: f.trigger, params: f.params, steps: f.steps, brief });
      upd({ name: f.name || r.name, steps: f.steps.map((s, i) => ({ ...s, ...r.steps[i] })), source: f.source === "manual" ? "ai" : f.source });
      toast.success("Metinler AI ile yazıldı — kontrol edip kaydet");
    } catch (e) {
      toast.error("AI: " + e.message);
    }
  };

  return (
    <section className="content-section">
      <button className="sm-back" onClick={onClose}>← Akışlara dön (kaydedilmemiş değişiklikleri at)</button>
      <div className="field">
        <label>Akış adı</label>
        <input value={f.name} maxLength={80} onChange={(e) => upd({ name: e.target.value })} />
      </div>

      <div className="au-trigger">
        <span className="au-trigger-ic">{T.icon}</span>
        <div style={{ flex: 1 }}>
          <b>Ne zaman başlar?</b>
          <p>{T.sentence(f.params || {})}</p>
          {T.params ? (
            <div className="sm-grid-2">
              {T.params.map((p) => (
                <NumberField key={p.key} label={p.label} suffix={p.suffix} min={p.min} max={p.max}
                  value={f.params?.[p.key] ?? p.def} onChange={(v) => upd({ params: { ...(f.params || {}), [p.key]: v ?? p.def } })} />
              ))}
            </div>
          ) : null}
          <span className="field-hint">{T.hint}</span>
        </div>
      </div>
      {est ? (
        <p className="hint" style={{ margin: "10px 0 0" }}>
          👥 Şu an bu koşulu sağlayan: <b>{fmtNum(est.matching_now)}</b> kişi
          {est.per_step_last7?.length ? <> · geçen 7 günün hızıyla 1. adımı ~<b>{fmtNum(est.per_step_last7[0])}</b> kişi alırdı</> : null}
        </p>
      ) : null}

      <AiBox
        title="✨ Metinleri AI yazsın"
        hint="Adım sayısı, zamanlar ve hediyeler aynı kalır; AI her adımın TR + EN metnini seri hâlinde yazar."
        examples={["Daha samimi ve esprili", "Kısa ve net", "Öğrencilere uygun dil", "Sonbahar havası kat"]}
        onGenerate={(brief) => aiCopy(brief)}
        busyLabel="Yazılıyor…"
      />

      <div className="au-steps">
        {f.steps.map((s, i) => (
          <StepCard
            key={s.id}
            s={s}
            i={i}
            trigger={f.trigger}
            canRemove={f.steps.length > 1}
            onFocus={() => onFocusStep(i)}
            onChange={(n) => setStep(i, n)}
            onRemove={() => upd({ steps: f.steps.filter((_, k) => k !== i) })}
            onTest={() => test(s)}
          />
        ))}
        {f.steps.length < 6 ? (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => upd({ steps: [...f.steps, S({ delay_hours: (f.steps.at(-1)?.delay_hours || 0) + 72, only_if_no_visit: true, title: "", body: "" })] })}
          >
            + Adım ekle
          </button>
        ) : null}
      </div>

      <div className="sm-grid-2" style={{ marginTop: 14 }}>
        <NumberField label="Kontrol grubu" suffix="%" min={0} max={30} value={f.holdout_pct ?? 0}
          hint="Bu kadar kişiye mesaj GİTMEZ; geri gelme farkıyla akışın gerçek etkisi ölçülür."
          onChange={(v) => upd({ holdout_pct: v ?? 0 })} />
      </div>

      <div className="sm-savebar">
        {f.id ? <button className="btn-secondary" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={remove} disabled={busy}>Sil</button> : null}
        <button className="btn-secondary" onClick={() => save(false)} disabled={busy}>{f.is_active ? "Kaydet ve durdur" : "Taslak olarak kaydet"}</button>
        <button className="btn-primary" onClick={() => save(true)} disabled={busy}>{busy ? "Kaydediliyor…" : f.is_active ? "Kaydet" : "Kaydet ve başlat"}</button>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------- hava sekmesi
const WX_LABEL = { rain: "🌧️ Yağmurlu", snow: "❄️ Karlı", storm: "⛈️ Fırtınalı", clear: "☀️ Açık", partly: "🌤️ Parçalı bulutlu", cloudy: "☁️ Bulutlu", fog: "🌫️ Sisli" };

function WeatherTab({ wx, openEditor, onToggle, busy }) {
  const on = wx.saved.enabled === true;
  return (
    <>
      <section className="content-section au-wx-gate">
        <div className="sm-hero-row">
          <div className="sm-hero-ic" aria-hidden>🌦️</div>
          <div className="sm-hero-text">
            <h2>Hava tetikleyicileri</h2>
            <p>
              Yağmur, kar, soğuk ya da sıcak havada seçtiğin saatlerde anlık kampanya: bonus yaprak, {itemText("ücretsiz {urun}")}, indirim ya da
              yalnız bildirim. Hava üç ücretsiz servisle karşılaştırılarak doğrulanır; istersen AI havaya göre kendisi kampanya hazırlar.
            </p>
          </div>
          <label className="sm-hero-toggle" title={on ? "Açık" : "Kapalı"}>
            <span className={"sm-state " + (on ? "on" : "off")}>{on ? "AÇIK" : "KAPALI"}</span>
            <span className="switch">
              <input type="checkbox" checked={on} disabled={busy} onChange={(e) => onToggle(e.target.checked)} aria-label="Hava tetikleyicileri" />
              <span className="slider" />
            </span>
          </label>
        </div>
        {!on ? <p className="sm-off-note">Kapalı — hava ölçülmez, kampanya çalışmaz. Açınca işletme konumunu girip kampanya oluşturabilirsin.</p> : null}
      </section>
      {on ? <WeatherModule setting={wx} openEditor={openEditor} /> : null}
    </>
  );
}

/** Akış listesinin üstünde hava özeti (yalnız hava tetikleyicileri açıkken). */
function WeatherSummary({ onOpen }) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.rpc("weather_panel_status"),
      supabase.from("micro_campaigns").select("id, is_active, needs_review"),
    ]).then(([a, b]) => live && setSt({ status: a.data || {}, campaigns: b.data || [] }));
    return () => {
      live = false;
    };
  }, []);
  if (!st) return null;
  const w = st.status.weather || st.status.last?.consensus;
  const active = st.campaigns.filter((c) => c.is_active).length;
  const pending = st.campaigns.filter((c) => c.needs_review).length;
  const liveN = (st.status.live || []).length;
  return (
    <div className="sm-item au-flow au-wx-row" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <span className="sm-item-ic">🌦️</span>
      <span className="sm-item-main">
        <b>Hava tetikleyicileri</b>
        <span>
          {w ? <>Şu an {WX_LABEL[w.condition] || w.condition}{typeof w.temp === "number" ? ` · ${Math.round(w.temp)}°C` : ""} · </> : "Hava verisi yok · "}
          {active} aktif kampanya{liveN ? <> · <b>{liveN} canlı</b></> : null}{pending ? <> · ✋ {pending} onay bekliyor</> : null}
        </span>
      </span>
      {liveN ? <span className="sm-pill warn">● CANLI</span> : null}
      <span className="pv-chev" style={{ color: "var(--dim)" }}>›</span>
    </div>
  );
}

const TABS = [
  { key: "akislar", label: "⚡ Müşteri akışları" },
  { key: "hava", label: "🌦️ Hava tetikleyicileri" },
  { key: "kurallar", label: "⚙️ Genel kurallar" },
];

// ----------------------------------------------------------------- ana bileşen
export default function AutomationsModule({ setting, states, onStateChange }) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [ov, setOv] = useState(null);
  const [view, setView] = useState("list"); // list | templates | edit
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get("sekme")) ? params.get("sekme") : "akislar";
  const goTab = (k, openWx = null) => {
    setWxOpen(openWx);
    const next = new URLSearchParams(params);
    next.set("sekme", k);
    setParams(next, { replace: true });
    setView("list");
    setEditing(null);
  };
  // Hava tetikleyicileri: kendi ayar bölümü (smart.weather), aynı sayfada.
  const wx = useModuleSetting("smart.weather", states?.["smart.weather"]);
  const [wxBusy, setWxBusy] = useState(false);
  const [wxOpen, setWxOpen] = useState(null); // şablondan gelince "manual" | "ai"
  const toggleWeather = async (on) => {
    if (!on && !window.confirm("Hava tetikleyicileri kapatılsın mı? Kampanyalar durur; ayarlar ve kampanyalar silinmez.")) return;
    setWxBusy(true);
    try {
      const v = await wx.save({ ...wx.saved, enabled: on });
      onStateChange?.("smart.weather", v);
      toast.success(on ? "Hava tetikleyicileri açıldı" : "Hava tetikleyicileri kapatıldı");
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    } finally {
      setWxBusy(false);
    }
  };
  const weatherOn = wx.saved.enabled === true;
  const [editing, setEditing] = useState(null);
  const [focus, setFocus] = useState({ flow: null, step: 0 });

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("automation_overview");
    if (error) {
      toastRef.current.error("Akışlar yüklenemedi: " + error.message);
      setOv({ flows: [], stats: {} });
    } else setOv(data || { flows: [], stats: {} });
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const flows = useMemo(() => ov?.flows || [], [ov]);
  const startNew = (tpl) => {
    const f = {
      name: tpl.name, trigger: tpl.trigger, params: { ...(tpl.params || {}) }, holdout_pct: 10, is_active: false, source: "template",
      steps: tpl.steps.map((s) => ({ ...s, id: uid() })),
    };
    setEditing(f);
    setFocus({ flow: f, step: 0 });
    setView("edit");
  };
  const toggle = async (f, on) => {
    const { error } = await supabase.rpc("automation_flow_save", { p: { ...f, steps: (f.steps || []).map(bakeItem), is_active: on } });
    if (error) return toast.error(error.message);
    toast.success(on ? `“${f.name}” başladı` : `“${f.name}” durduruldu`);
    load();
  };
  const saveCfg = async () => {
    try {
      await setting.save();
      toast.success("Genel kurallar kaydedildi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    }
  };
  const v = setting.value;

  let left;
  if (view === "edit" && editing) {
    left = (
      <FlowEditor
        initial={editing}
        onClose={() => { setView("list"); setEditing(null); }}
        onFocusStep={(i) => setFocus((x) => ({ ...x, step: i }))}
        onChange={(n) => setFocus((x) => ({ ...x, flow: n }))}
        onSaved={() => { setView("list"); setEditing(null); load(); }}
      />
    );
  } else if (view === "templates") {
    left = (
      <section className="content-section">
        <button className="sm-back" onClick={() => setView("list")}>← Geri</button>
        <h2 style={{ marginTop: 0 }}>Hangi otomasyonu kuralım?</h2>
        <p className="hint">Hazır bir şablonla başla; zamanları, metinleri ve hediyeleri sonra değiştirebilirsin.</p>
        <h3 className="au-tpl-group">Müşteri davranışına göre</h3>
        <div className="au-tpls">
          {TEMPLATES.map((t) => (
            <button key={t.trigger} type="button" className="au-tpl" onClick={() => startNew(t)}
              onMouseEnter={() => setFocus({ flow: t, step: 0 })}>
              <span className="au-tpl-ic">{TRIGGERS[t.trigger].icon}</span>
              <b>{t.name}</b>
              <span>{t.desc}</span>
            </button>
          ))}
        </div>
        <h3 className="au-tpl-group">Hava durumuna göre</h3>
        <div className="au-tpls">
          <button type="button" className="au-tpl" onClick={() => goTab("hava", "manual")}>
            <span className="au-tpl-ic">🌧️</span>
            <b>Hava kampanyası</b>
            <span>{itemText("Yağmur / kar / soğuk / sıcakta seçtiğin saatlerde: yaprak, ücretsiz {urun}, indirim ya da yalnız bildirim")}</span>
          </button>
          <button type="button" className="au-tpl" onClick={() => goTab("hava", "ai")}>
            <span className="au-tpl-ic">✨</span>
            <b>AI ile hava kampanyası</b>
            <span>Anlık hava ve 18 saatlik tahmine göre AI kampanyayı hazırlar; düzenleyip yayınlarsın</span>
          </button>
        </div>
      </section>
    );
  } else if (tab === "kurallar") {
    left = (
      <section className="content-section">
        <h2 style={{ marginTop: 0 }}>Genel kurallar (müşteri akışları)</h2>
        <div className="sm-grid-2">
          <div className="field"><label>Gönderim başlangıcı</label><input type="time" value={v.send_start || "10:00"} onChange={(e) => setting.setValue((x) => ({ ...x, send_start: e.target.value }))} /></div>
          <div className="field"><label>Gönderim bitişi</label><input type="time" value={v.send_end || "21:00"} onChange={(e) => setting.setValue((x) => ({ ...x, send_end: e.target.value }))} />
            <span className="field-hint">Bu saatler dışında mesajlar bekler (Türkiye saati).</span></div>
        </div>
        <div className="sm-grid-2">
          <NumberField label="Bir kişiye iki mesaj arası en az" suffix="saat" min={0} max={168} value={v.min_gap_hours}
            hint="Birden çok akış aynı kişiye denk gelirse bıktırmasın." onChange={(n) => setting.setValue((x) => ({ ...x, min_gap_hours: n ?? 20 }))} />
          <NumberField label="Geç kalan adımı en fazla bekle" suffix="saat" min={6} max={168} value={v.catchup_hours}
            hint="Bu süreyi aşan adım atlanır (eski tetiklemelere toplu mesaj gitmez)." onChange={(n) => setting.setValue((x) => ({ ...x, catchup_hours: n ?? 48 }))} />
        </div>
        <SaveBar setting={setting} onSave={saveCfg} />
      </section>
    );
  } else {
    left = (
      <section className="content-section">
        <div className="content-head">
          <h2>Otomasyonlar</h2>
          <div className="content-actions">
            <button className="btn-primary" onClick={() => setView("templates")}>+ Yeni otomasyon</button>
          </div>
        </div>
        <p className="hint">
          Mesajlar her 10 dakikada bir, {v.send_start || "10:00"}–{v.send_end || "21:00"} arasında, kampanya bildirimine izin veren
          müşterilere gider. Push + uygulama içi bildirim; İngilizce telefonlarda EN metin.
        </p>
        {ov === null ? <div className="skeleton-block" style={{ height: 160 }} /> : null}
        {ov && !flows.length && !weatherOn ? (
          <div className="empty">Henüz otomasyon yok. “+ Yeni otomasyon” ile hazır şablonlardan birini seç.</div>
        ) : null}
        <div className="sm-list">
          {weatherOn ? <WeatherSummary onOpen={() => goTab("hava")} /> : null}
          {flows.map((f) => {
            const st = ov.stats?.[f.id] || {};
            const rate = st.sent ? Math.round((st.converted * 100) / st.sent) : null;
            const hrate = st.holdout ? Math.round((st.holdout_converted * 100) / st.holdout) : null;
            return (
              <div key={f.id} className={"sm-item au-flow" + (f.is_active ? "" : " off")}
                onMouseEnter={() => setFocus({ flow: f, step: 0 })}
                onClick={() => { setEditing(f); setFocus({ flow: f, step: 0 }); setView("edit"); }}>
                <span className="sm-item-ic">{TRIGGERS[f.trigger]?.icon}</span>
                <span className="sm-item-main">
                  <b>{f.name}</b>
                  <span>{TRIGGERS[f.trigger]?.sentence(f.params || {})} · {f.steps.length} adım{f.steps.some((s) => s.reward_type !== "none") ? " · 🎁 " + f.steps.map(rewardLabel).filter(Boolean).join(", ") : ""}</span>
                  <span>
                    {st.sent ? <>Gönderilen <b>{fmtNum(st.sent)}</b> · 7 günde geri gelen <b>%{rate}</b>{hrate != null ? <> (kontrol grubu %{hrate})</> : null} · son {fmtWhen(st.last_at)}</> : "Henüz gönderim yok"}
                  </span>
                </span>
                <span onClick={(e) => e.stopPropagation()}>
                  <Toggle label={f.is_active ? "Açık" : "Kapalı"} checked={f.is_active} onChange={(on) => toggle(f, on)} />
                </span>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  const tabs = view === "edit" ? null : (
    <div className="rv-tabs st-tabs" role="tablist" style={{ marginBottom: 12 }}>
      {TABS.map((t) => (
        <button key={t.key} role="tab" aria-selected={tab === t.key} className={"rv-tab" + (tab === t.key ? " active" : "")} onClick={() => goTab(t.key)}>
          {t.label}
          {t.key === "hava" ? <span className={"sm-dot " + (weatherOn ? "on" : "off")} title={weatherOn ? "Açık" : "Kapalı"} /> : null}
        </button>
      ))}
    </div>
  );

  if (tab === "hava") {
    return (
      <>
        {tabs}
        <WeatherTab key={String(weatherOn)} wx={wx} openEditor={wxOpen} onToggle={toggleWeather} busy={wxBusy} />
      </>
    );
  }

  return (
    <>
      {tabs}
      <PreviewLayout preview={<FlowPreview flow={focus.flow} focusStep={focus.step} />}>
        {left}
      </PreviewLayout>
    </>
  );
}
