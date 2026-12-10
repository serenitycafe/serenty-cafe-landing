// =============================================================================
// Hava Durumuna Duyarlı Mikro Kampanyalar — sade akış + sağda canlı önizleme
// =============================================================================
// Hava: weather-sync Edge Function (Open-Meteo + MET Norway + wttr.in; uzlaşı).
// Kampanyalar: micro_campaigns (RLS: Ayarlar modülü). Kasada QR okutulunca
// sunucu tetikleyicisi ödülü verir (supabase/akilli_moduller.sql →
// _micro_campaign_on_scan). Ödül tipleri:
//   🎟️ yaprak (bonus_stamps) · ☕ ücretsiz kahve (free_coffees) · 🏷️ indirim
//   (discount_percent) · 🔔 yalnız bildirim (ödül yok; push zorunlu)
// Oluşturma: ✍️ Manuel (3 adım) ya da ✨ AI (smart-ai → weather.ts taslağı forma
// dolar). 🤖 Otomatik pilot: weather-sync kayda değer havada AI ile kendisi
// kampanya üretir (korkuluklar sunucuda: micro_autopilot_check/insert).
// =============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useToast } from "../Toast.jsx";
import { AiBox, aiCall } from "./ai.jsx";
import { DAYS, NumberField, SaveBar, Toggle, fmtNum, fmtWhen } from "./common.jsx";
import {
  Ghost, Phone, PreviewLayout, PreviewNote, PushNotice, ScanResult, SectionTitle, WeatherDeal, loc, usePreviewLang,
} from "./PhonePreview.jsx";
import { callFn } from "./useModuleSetting.js";
import { itemText } from "../../lib/loyaltyItem";
import { ItemChips } from "../ItemPlaceholders.jsx";

// ----------------------------------------------------------------------------- sabitler
const CONDITIONS = [
  { key: "rain", ic: "🌧️", label: "Yağmurlu", desc: "En az N kaynak yağış görüyorsa" },
  { key: "snow", ic: "❄️", label: "Karlı", desc: "En az N kaynak kar görüyorsa" },
  { key: "cold", ic: "🥶", label: "Soğuk", desc: "Sıcaklık eşiğin altında" },
  { key: "hot", ic: "🥵", label: "Sıcak", desc: "Sıcaklık eşiğin üstünde" },
  { key: "storm", ic: "⛈️", label: "Fırtınalı", desc: "Gök gürültülü fırtına" },
  { key: "clear", ic: "☀️", label: "Güneşli", desc: "Açık / az bulutlu, yağışsız" },
  { key: "cloudy", ic: "☁️", label: "Kapalı", desc: "Bulutlu / sisli" },
  { key: "any", ic: "⚡", label: "Hava fark etmez", desc: "Yalnız gün ve saat (happy hour)" },
];
const condOf = (k) => CONDITIONS.find((c) => c.key === k) || CONDITIONS[0];
const COND_TR = { clear: "Açık", partly: "Parçalı bulutlu", cloudy: "Kapalı", fog: "Sisli", rain: "Yağmurlu", snow: "Karlı", storm: "Fırtınalı" };
const SOURCE = {
  open_meteo: { label: "Open-Meteo", desc: "Açık kaynak, ECMWF/DWD modelleri" },
  met_no: { label: "MET Norway", desc: "Norveç Meteoroloji Enstitüsü" },
  wttr: { label: "wttr.in", desc: "WorldWeatherOnline tabanlı" },
};
const REWARDS = [
  { key: "stamps", ic: "🎟️", label: "Yaprak", desc: "Okutana bonus yaprak" },
  { key: "free_coffee", get ic() { return itemText("{urun.emoji}"); }, get label() { return itemText("Ücretsiz {urun}"); }, get desc() { return itemText("Hesabına ücretsiz {urun}"); } },
  { key: "discount", ic: "🏷️", label: "İndirim", desc: "Kasada yüzde indirim" },
  { key: "notify", ic: "🔔", label: "Sadece bildirim", desc: "Ödülsüz davet / hatırlatma" },
];
const rewardOf = (k) => REWARDS.find((r) => r.key === k) || REWARDS[0];

const EMPTY = {
  name: "", title: "", subtitle: "", title_en: "", subtitle_en: "", is_active: true, condition: "rain",
  temp_below: null, temp_above: null, days: [1, 2, 3, 4, 5, 6, 7], start_time: "15:00", end_time: "17:00",
  date_from: null, date_to: null, latch: true, bonus_stamps: 1, min_coffees: 2, bonus_repeat: false, free_coffees: 0,
  discount_percent: 0, discount_label: "", discount_label_en: "", discount_scope: "item", per_user_daily_limit: 1,
  daily_cap: null, push_enabled: false, push_title: "", push_body: "", push_title_en: "", push_body_en: "", priority: 0,
  source: "manual", ai_note: "",
};
const FIELDS = Object.keys(EMPTY);

const TEMPLATES = [
  {
    name: "Yağmurlu öğleden sonra — 2 {urun.loc} 3. yaprak",
    title: "Yağmur sürprizi: 2 {urun.loc} 3. yaprak bizden ☔", subtitle: "Bugün 15:00–17:00 arası 2 {urun} al, kartına 1 yaprak hediye.",
    title_en: "Rainy day treat: 3rd stamp on us ☔", subtitle_en: "Buy 2 coffees between 3–5 PM today and get a bonus stamp.",
    condition: "rain", start_time: "15:00", end_time: "17:00", bonus_stamps: 1, min_coffees: 2,
    push_enabled: true, push_title: "Yağmur başladı ☔ Fırsat seni bekliyor", push_body: "17:00'ye kadar 2 {urun.loc} 3. yaprak bizden!",
    push_title_en: "It's raining ☔ A treat is waiting", push_body_en: "Until 5 PM: buy 2 coffees, get a bonus stamp!",
  },
  {
    name: "Karlı gün — 2 {urun.dat} 1 {urun} bizden",
    title: "Kar yağıyor ❄️ 2 {urun} alana 1 {urun} bizden", subtitle: "Bugün kar boyunca 2 {urun} alana hesabına 1 ücretsiz {urun}.",
    title_en: "Snow day ❄️ Buy 2, get 1 on us", subtitle_en: "While it snows today: buy 2 coffees, get a free one in your account.",
    condition: "snow", start_time: "10:00", end_time: "18:00", bonus_stamps: 0, free_coffees: 1, min_coffees: 2, daily_cap: 30,
  },
  {
    name: "Soğuk sabah — sıcak içeceklerde %10",
    title: "Soğuk sabaha sıcak fırsat: %10 🥶", subtitle: "Hava 5°C altındayken 08:00–11:00 arası sıcak içeceklerde %10.",
    title_en: "Cold morning, warm deal: 10% off 🥶", subtitle_en: "Below 5°C, 8–11 AM: 10% off hot drinks.",
    condition: "cold", temp_below: 5, start_time: "08:00", end_time: "11:00", bonus_stamps: 0, discount_percent: 10,
    discount_label: "Sıcak içeceklerde", discount_label_en: "On hot drinks",
  },
  {
    name: "Yağmurda sıcak davet (yalnız bildirim)",
    title: "Dışarısı yağmurlu, içerisi sıcacık {urun.emoji}", subtitle: "Yağmurdan kaçıp bir {urun} molası vermeye ne dersin?",
    title_en: "Rainy outside, cozy inside {urun.emoji}", subtitle_en: "Escape the rain with a coffee break.",
    condition: "rain", start_time: "12:00", end_time: "18:00", bonus_stamps: 0, min_coffees: 1,
    push_enabled: true, push_title: "Yağmur başladı ☔", push_body: "İçerisi sıcacık, {urun.poss2} hazır. Uğramaya ne dersin?",
    push_title_en: "It's raining ☔", push_body_en: "It's cozy inside and your coffee is ready. Drop by?",
  },
];

// ----------------------------------------------------------------------------- yardımcılar
const hm = (t) => (t || "").slice(0, 5);
const todayTR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const nowHM = () => new Date().toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" });

function rewardTypeOf(c) {
  if ((c?.free_coffees || 0) > 0) return "free_coffee";
  if ((c?.bonus_stamps || 0) > 0) return "stamps";
  if ((c?.discount_percent || 0) > 0) return "discount";
  return "notify";
}

/** Ödül satırı — TR (panel) ya da EN (önizleme). Uygulamadaki rewardText ile aynı mantık. */
function rewardLine(c, lang = "tr") {
  const en = lang === "en";
  const p = [];
  if (c.bonus_stamps > 0) {
    p.push(c.min_coffees > 1
      ? en ? `Buy ${c.min_coffees} coffees, get +${c.bonus_stamps} stamps` : itemText(`${c.min_coffees} {urun.loc} +${c.bonus_stamps} yaprak bizden`)
      : en ? `+${c.bonus_stamps} stamps on every scan` : `Her okutmada +${c.bonus_stamps} yaprak`);
  }
  if (c.free_coffees > 0) {
    p.push(c.min_coffees > 1
      ? en ? `Buy ${c.min_coffees} coffees, get ${c.free_coffees} on us` : itemText(`${c.min_coffees} {urun} alana ${c.free_coffees} {urun} bizden`)
      : en ? `${c.free_coffees} free coffee when you scan` : itemText(`Okutana ${c.free_coffees} ücretsiz {urun}`));
  }
  if (c.discount_percent > 0) {
    const label = loc(c, "discount_label", lang);
    p.push(label ? `${label} %${c.discount_percent} ${en ? "off" : "indirim"}` : en ? `${c.discount_percent}% off` : `%${c.discount_percent} indirim`);
  }
  return p.join(" · ");
}
function rewardShort(c) {
  return rewardLine(c) || "🔔 yalnız bildirim";
}
function whenLine(c) {
  const d = c.days?.length === 7 ? "Her gün" : (c.days || []).map((x) => DAYS.find((y) => y.v === x)?.s).join(", ");
  const cond = condOf(c.condition);
  const temp = c.condition === "cold" ? ` (≤ ${c.temp_below ?? 10}°C)` : c.condition === "hot" ? ` (≥ ${c.temp_above ?? 28}°C)` : "";
  const dates = c.date_from && c.date_from === c.date_to ? ` · ${c.date_from}` : "";
  return `${cond.ic} ${cond.label}${temp} · ${d} ${hm(c.start_time)}–${hm(c.end_time)}${dates}`;
}
/** Otomatik pilot taslağının penceresi geçti mi? */
function expired(c) {
  if (!c.date_to) return false;
  const t = todayTR();
  if (c.date_to < t) return true;
  return c.date_to === t && hm(c.end_time) > hm(c.start_time) && hm(c.end_time) <= nowHM();
}

// ----------------------------------------------------------------------------- önizleme
function DealPreview({ c, weather, highlight }) {
  const lang = usePreviewLang();
  return (
    <WeatherDeal
      condition={c.condition === "any" ? weather?.condition : c.condition}
      temp={typeof weather?.temp === "number" ? weather.temp : c.condition === "cold" ? (c.temp_below ?? 10) - 2 : undefined}
      title={loc(c, "title", lang)}
      subtitle={loc(c, "subtitle", lang)}
      rewardLine={rewardLine(c, lang)}
      until={hm(c.end_time)}
      highlight={highlight}
    />
  );
}
function PushPreview({ c }) {
  const lang = usePreviewLang();
  return <PushNotice title={loc(c, "push_title", lang)} body={loc(c, "push_body", lang) || loc(c, "subtitle", lang)} />;
}
function ScanPreview({ c }) {
  const lang = usePreviewLang();
  const rt = rewardTypeOf(c);
  if (rt === "notify") return <ScanResult stamps={3} total={5} added={1} />;
  return (
    <ScanResult
      stamps={Math.min(5, 3 + (c.bonus_stamps || 0))}
      total={5}
      added={1 + (c.bonus_stamps || 0)}
      promoTitle={loc(c, "title", lang)}
      promoSub={[
        c.bonus_stamps > 0 ? (lang === "en" ? `+${c.bonus_stamps} bonus stamps` : `+${c.bonus_stamps} bonus yaprak`) : null,
        c.free_coffees > 0 ? (lang === "en" ? `+${c.free_coffees} free coffee added to your account` : itemText(`+${c.free_coffees} ücretsiz {urun} hesabına eklendi`)) : null,
        c.discount_percent > 0 ? rewardLine({ discount_percent: c.discount_percent, discount_label: c.discount_label, discount_label_en: c.discount_label_en }, lang) : null,
      ].filter(Boolean).join(" · ")}
      promoHint={c.discount_percent > 0 ? (lang === "en" ? "Your discount is applied at the counter" : "İndirimin kasada uygulanır") : null}
    />
  );
}

function WeatherPreview({ campaign, liveCampaigns, weather, tab, setTab }) {
  const c = campaign;
  const tabs = [
    ["home", "🏠 Anasayfa"],
    ["push", "🔔 Bildirim"],
    ["scan", "📷 QR sonucu"],
  ];
  let body;
  if (tab === "push") {
    body = (
      <Phone screen="lock" caption={c ? (c.push_enabled ? "Koşul o gün ilk sağlandığında, kampanya bildirimine izin verenlere 1 kez gider." : "Bu kampanyada bildirim kapalı.") : "Kampanya seç ya da oluştur."}>
        {c?.push_enabled ? <PushPreview c={c} /> : <Ghost h={64} label="Bildirim yok" />}
      </Phone>
    );
  } else if (tab === "scan") {
    body = (
      <Phone caption={c ? (rewardTypeOf(c) === "notify" ? "Yalnız bildirim: okutmada ek ödül verilmez, normal yaprak eklenir." : "Pencerede kasada QR okutan müşteri bu sonucu görür; ödül otomatik eklenir.") : "Kampanya seç ya da oluştur."}>
        <SectionTitle tr="QR okut" en="Scan QR" />
        {c ? <ScanPreview c={c} /> : <ScanResult />}
      </Phone>
    );
  } else {
    const list = c ? [c] : liveCampaigns;
    body = (
      <Phone caption={c ? `Kampanya canlıyken anasayfanın en üstünde görünür · ${whenLine(c)}` : list.length ? "Şu an canlı kampanyalar" : "Şu an canlı kampanya yok — fırsat kartı burada görünür."}>
        {list.length ? list.map((x, i) => <DealPreview key={x.id || i} c={x} weather={weather} highlight={!!c} />) : <Ghost h={110} label="Hava fırsatı kartı" />}
        <SectionTitle tr="Sana Özel Fırsatlar" en="Offers for you" />
        <Ghost h={150} />
        <Ghost h={90} />
      </Phone>
    );
  }
  return (
    <>
      <div className="wx-seg" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {body}
      {c && rewardTypeOf(c) !== "notify" ? <PreviewNote>Ödül: <b>{rewardShort(c)}</b> · kişi başı günde {c.per_user_daily_limit || 1}</PreviewNote> : null}
    </>
  );
}

// ----------------------------------------------------------------------------- konum
function LocationPicker({ value, onChange }) {
  const toast = useToast();
  const [q, setQ] = useState(value?.name || "");
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    try {
      // Open-Meteo Geocoding: ücretsiz, anahtarsız (GeoNames verisi).
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=6&language=tr&format=json`);
      const j = await r.json();
      setResults(j?.results || []);
      if (!j?.results?.length) toast.info("Sonuç yok — enlem/boylamı elle girebilirsin.");
    } catch {
      toast.error("Konum araması yapılamadı");
    } finally {
      setBusy(false);
    }
  };
  const useMine = () => {
    if (!navigator.geolocation) return toast.error("Tarayıcı konum desteklemiyor");
    navigator.geolocation.getCurrentPosition(
      (p) => onChange({ ...value, lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5), name: value?.name || "İşletme" }),
      () => toast.error("Konum izni verilmedi"),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  const has = value?.lat != null && value?.lon != null && Number.isFinite(Number(value.lat)) && Number.isFinite(Number(value.lon));
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <input className="wx-input" style={{ flex: "1 1 220px" }} placeholder="İlçe / mahalle / şehir ara (ör. Kadıköy)" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
        <button className="btn-secondary" onClick={search} disabled={busy}>{busy ? "Aranıyor…" : "Ara"}</button>
        <button className="btn-secondary" onClick={useMine}>📍 Bulunduğum konum</button>
      </div>
      {results.length > 0 && (
        <div className="sm-chips" style={{ marginBottom: 10 }}>
          {results.map((r) => (
            <button key={r.id} className="chip" onClick={() => {
              onChange({ name: [r.name, r.admin2, r.admin1].filter(Boolean).join(", "), lat: +r.latitude.toFixed(5), lon: +r.longitude.toFixed(5) });
              setResults([]);
            }}>
              {r.name}{r.admin2 ? `, ${r.admin2}` : ""}{r.admin1 ? `, ${r.admin1}` : ""} {r.country_code ? `(${r.country_code})` : ""}
            </button>
          ))}
        </div>
      )}
      <div className="sm-grid-3">
        <div className="field"><label>Konum adı</label><input value={value?.name || ""} onChange={(e) => onChange({ ...value, name: e.target.value })} /></div>
        <NumberField label="Enlem" value={value?.lat} min={-90} max={90} step={0.00001} onChange={(n) => onChange({ ...value, lat: n })} />
        <NumberField label="Boylam" value={value?.lon} min={-180} max={180} step={0.00001} onChange={(n) => onChange({ ...value, lon: n })} />
      </div>
      {has ? (
        <p className="field-hint" style={{ marginTop: 8 }}>
          <a href={`https://www.openstreetmap.org/?mlat=${value.lat}&mlon=${value.lon}#map=16/${value.lat}/${value.lon}`} target="_blank" rel="noreferrer">Haritada kontrol et ↗</a>
          {" "}— işletmenin tam üstünde olmalı (birkaç yüz metre fark sorun değil).
        </p>
      ) : (
        <p className="field-hint" style={{ marginTop: 8, color: "var(--danger)" }}>Konum girilmeden hava verisi alınamaz.</p>
      )}
    </>
  );
}

function Readings({ data }) {
  if (!data) return null;
  const c = data.consensus || {};
  return (
    <>
      <div className="sm-consensus">
        <span className="big">{c.temp != null ? `${c.temp}°C` : "–"}</span>
        <div>
          <b>Uzlaşı: {COND_TR[c.condition] || "belirsiz"}</b>
          <div className="field-hint" style={{ margin: 0 }}>
            Yağmur oyu {c.rain_votes}/{c.sources_ok} · kar oyu {c.snow_votes}/{c.sources_ok} · gereken {c.min_agreement} · güven{" "}
            <b>{{ high: "yüksek", medium: "orta", low: "düşük", none: "yok" }[c.confidence] || "–"}</b>
            {c.temp_spread > 0 ? ` · sıcaklık farkı ${c.temp_spread}°C` : ""}
          </div>
        </div>
      </div>
      <div className="sm-src" style={{ marginTop: 10 }}>
        {(data.sources || []).map((r) => (
          <div key={r.source} className={"sm-src-card" + (r.ok ? "" : " err")}>
            <b>{SOURCE[r.source]?.label || r.source}</b>
            {r.ok ? (
              <>
                <span className="big">{r.temp != null ? `${r.temp}°C` : "–"}</span> <span>{COND_TR[r.condition] || r.condition}</span>
                <div className="field-hint" style={{ margin: "4px 0 0" }}>yağış {r.precip_mm ?? 0} mm · {r.ms} ms</div>
              </>
            ) : (
              <div className="field-hint" style={{ color: "var(--danger)", margin: 0 }}>Hata: {r.error}</div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// ----------------------------------------------------------------------------- şimdi kartı
function NowCard({ status, staleMin, onSync, busy, onSettings, settingsOpen }) {
  const last = status?.last;
  const c = last?.consensus || {};
  const stale = last?.fetched_at && Date.now() - Date.parse(last.fetched_at) > (staleMin || 40) * 60000;
  const cond = c.is_snowing ? "snow" : c.is_raining ? "rain" : c.condition;
  const ic = { rain: "🌧️", snow: "❄️", storm: "⛈️", clear: "☀️", partly: "⛅", cloudy: "☁️", fog: "🌫️" }[cond] || "🌡️";
  return (
    <section className="content-section wx-now">
      {status === null ? (
        <div className="skeleton-block" style={{ height: 90 }} />
      ) : (
        <div className="wx-now-row">
          <span className="wx-now-ic" aria-hidden>{ic}</span>
          <div className="wx-now-main">
            <b>{last ? `${c.temp ?? "–"}°C · ${COND_TR[cond] || "belirsiz"}` : "Henüz ölçüm yok"}</b>
            <span>
              {last ? (
                <>
                  {(last.sources || []).map((r) => `${SOURCE[r.source]?.label || r.source}: ${r.ok ? `${r.temp ?? "–"}° ${COND_TR[r.condition] || ""}` : "hata"}`).join(" · ")}
                  {" "}· {fmtWhen(last.fetched_at)}
                  {stale ? <b style={{ color: "var(--danger)" }}> · BAYAT (hava şartlı kampanyalar duraklar)</b> : null}
                </>
              ) : "Konumu girip “Şimdi güncelle”ye bas."}
            </span>
          </div>
          <div className="wx-now-act">
            <button className="btn-secondary" onClick={onSync} disabled={busy}>{busy ? "Alınıyor…" : "↻ Şimdi güncelle"}</button>
            <button className={"btn-secondary" + (settingsOpen ? " on" : "")} onClick={onSettings}>⚙️ Konum & kaynaklar</button>
          </div>
        </div>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------- kampanya editörü
function CampaignEditor({ draft, setDraft, via, onCancel, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [aiDone, setAiDone] = useState(via !== "ai");
  const c = draft;
  const set = (p) => setDraft((x) => ({ ...x, ...p }));
  const isNew = !c.id;
  const rt = rewardTypeOf(c);

  const pickReward = (k) => {
    const base = { bonus_stamps: 0, free_coffees: 0, discount_percent: 0 };
    if (k === "stamps") set({ ...base, bonus_stamps: Math.max(1, c.bonus_stamps || 1), min_coffees: c.min_coffees || 1 });
    else if (k === "free_coffee") set({ ...base, free_coffees: Math.max(1, c.free_coffees || 1), min_coffees: Math.max(2, c.min_coffees || 2), daily_cap: c.daily_cap ?? 30 });
    else if (k === "discount") set({ ...base, discount_percent: Math.max(5, c.discount_percent || 10) });
    else set({ ...base, push_enabled: true });
  };

  const generate = async (brief) => {
    try {
      const { campaign } = await aiCall("weather_campaign", { brief, reward_type: c._want || undefined, condition: c._cond || undefined });
      setDraft((x) => ({ ...EMPTY, ...campaign, id: x.id, is_active: true }));
      setAiDone(true);
      toast.success("AI taslağı hazır — kontrol edip kaydet");
    } catch (e) {
      toast.error("AI: " + e.message);
    }
  };

  const save = async () => {
    if (!c.title?.trim()) return toast.error("Başlık zorunlu");
    if (!c.days?.length) return toast.error("En az bir gün seç");
    if (hm(c.start_time) === hm(c.end_time)) return toast.error("Başlangıç ve bitiş saati aynı olamaz");
    if ((rt === "notify" || c.push_enabled) && !c.push_title?.trim()) return toast.error("Bildirim başlığı yaz");
    const row = {};
    for (const k of FIELDS) row[k] = c[k] === "" ? null : c[k];
    // Ödül ürünü yer tutucuları ({urun} …) kayıt anında o anki ürünle doldurulur.
    for (const k of ["title", "subtitle", "title_en", "subtitle_en", "push_title", "push_body", "push_title_en", "push_body_en"]) {
      if (typeof row[k] === "string") row[k] = itemText(row[k]);
    }
    row.name = itemText(c.name || c.title).trim().slice(0, 80);
    row.title = itemText(c.title.trim());
    row.source = c.source || "manual";
    if (rt === "notify") row.push_enabled = true;
    if (c.is_active) row.needs_review = false;
    setBusy(true);
    const q = isNew
      ? supabase.from("micro_campaigns").insert({ ...row, created_by: (await supabase.auth.getUser()).data?.user?.id }).select().single()
      : supabase.from("micro_campaigns").update(row).eq("id", c.id).select().single();
    const { error } = await q;
    setBusy(false);
    if (error) return toast.error("Kaydedilemedi: " + error.message);
    toast.success(isNew ? "Kampanya oluşturuldu" : "Kampanya güncellendi");
    onSaved();
  };

  const cond = condOf(c.condition);
  return (
    <section className="content-section">
      <button className="sm-back" onClick={onCancel}>← Kampanyalara dön</button>
      <div className="content-head">
        <h2>{isNew ? (via === "ai" ? "✨ AI ile yeni kampanya" : "✍️ Yeni kampanya") : "Kampanyayı düzenle"}</h2>
        {c.source && c.source !== "manual" ? <span className="sm-pill warn">🤖 AI</span> : null}
      </div>

      {via === "ai" && isNew ? (
        <>
          <div className="sm-chips" style={{ marginBottom: 8 }}>
            <span className="field-hint" style={{ margin: "0 6px 0 0" }}>Ödül tercihi:</span>
            {[{ key: "", ic: "🤖", label: "AI seçsin" }, ...REWARDS].map((r) => (
              <button key={r.key} type="button" className={"chip" + ((c._want || "") === r.key ? " on" : "")} onClick={() => set({ _want: r.key })}>{r.ic} {r.label}</button>
            ))}
          </div>
          <AiBox
            title="✨ Kampanyayı AI hazırlasın"
            hint="Anlık hava, önümüzdeki saatlerin tahmini ve konumun AI'ye verilir. Taslak aşağıdaki forma dolar; kaydetmeden önce her şeyi değiştirebilirsin."
            placeholder="Ör. Yağmurlu öğleden sonralar için öğrencilere uygun bir fırsat"
            examples={[itemText("Yağmurda öğleden sonra 2 {urun.loc} 1 yaprak"), "Soğuk sabahlara sıcak içecek indirimi", itemText("Kar yağınca 2 {urun.dat} 1 {urun} bizden"), "Sadece bildirim: yağmurda içerisi sıcacık"]}
            onGenerate={(brief) => generate(brief)}
          />
          {!aiDone ? (
            <button type="button" className="sm-back" onClick={() => setAiDone(true)}>AI kullanmadan elle doldur →</button>
          ) : null}
        </>
      ) : null}

      {isNew && via !== "ai" ? (
        <div className="field" style={{ marginBottom: 12 }}>
          <label>Hazır şablonla başla</label>
          <div className="sm-chips">
            {TEMPLATES.map((t) => (
              <button key={t.name} className="chip" onClick={() => setDraft({ ...EMPTY, ...t })}>{itemText(t.name)}</button>
            ))}
          </div>
        </div>
      ) : null}

      {c.ai_note ? <div className="wx-ai-note">🤖 <b>AI gerekçesi:</b> {c.ai_note}</div> : null}

      {aiDone ? (
        <>
          <div className="sm-extra">
            <div className="sm-extra-head"><b><span className="sm-step">1</span>Ne zaman?</b></div>
            <div className="sm-chips" style={{ marginBottom: 6 }}>
              {CONDITIONS.map((k) => (
                <button key={k.key} className={"chip" + (c.condition === k.key ? " on" : "")} title={k.desc} onClick={() => set({ condition: k.key })}>{k.ic} {k.label}</button>
              ))}
            </div>
            <span className="field-hint">{cond.desc}</span>
            {c.condition === "cold" || c.condition === "hot" ? (
              <div style={{ maxWidth: 220, marginTop: 8 }}>
                {c.condition === "cold" ? (
                  <NumberField label="Sıcaklık en fazla" suffix="°C" value={c.temp_below ?? 10} min={-30} max={40} onChange={(n) => set({ temp_below: n })} />
                ) : (
                  <NumberField label="Sıcaklık en az" suffix="°C" value={c.temp_above ?? 28} min={-10} max={50} onChange={(n) => set({ temp_above: n })} />
                )}
              </div>
            ) : null}
            <div className="wx-when">
              <div className="sm-days">
                {DAYS.map((d) => (
                  <button key={d.v} className={c.days.includes(d.v) ? "on" : ""}
                    onClick={() => set({ days: c.days.includes(d.v) ? c.days.filter((x) => x !== d.v) : [...c.days, d.v].sort((a, b) => a - b) })}>{d.s}</button>
                ))}
              </div>
              <input type="time" value={hm(c.start_time)} onChange={(e) => set({ start_time: e.target.value })} aria-label="Başlangıç" />
              <span>–</span>
              <input type="time" value={hm(c.end_time)} onChange={(e) => set({ end_time: e.target.value })} aria-label="Bitiş" />
            </div>
            <details className="wx-more">
              <summary>Gelişmiş: tarih aralığı, pencere boyunca açık kalma</summary>
              <div className="sm-grid-2" style={{ marginTop: 8 }}>
                <div className="field"><label>İlk gün</label><input type="date" value={c.date_from || ""} onChange={(e) => set({ date_from: e.target.value || null })} /></div>
                <div className="field"><label>Son gün</label><input type="date" value={c.date_to || ""} min={c.date_from || undefined} onChange={(e) => set({ date_to: e.target.value || null })} /></div>
              </div>
              {c.condition !== "any" ? (
                <Toggle label="Pencere boyunca açık kalsın (önerilir)" desc="Koşul bir kez sağlanınca fırsat o günün penceresi bitene kadar sürer." checked={c.latch} onChange={(on) => set({ latch: on })} />
              ) : null}
            </details>
          </div>

          <div className="sm-extra">
            <div className="sm-extra-head"><b><span className="sm-step">2</span>Ne verilsin?</b></div>
            <div className="wx-rewards">
              {REWARDS.map((r) => (
                <button key={r.key} type="button" className={"wx-reward" + (rt === r.key ? " on" : "")} onClick={() => pickReward(r.key)}>
                  <span>{r.ic}</span><b>{r.label}</b><small>{r.desc}</small>
                </button>
              ))}
            </div>
            {rt === "stamps" ? (
              <div className="sm-grid-3" style={{ marginTop: 10 }}>
                <NumberField label="Bonus yaprak" value={c.bonus_stamps} min={1} max={5} onChange={(n) => set({ bonus_stamps: n ?? 1 })} />
                <NumberField label={itemText("En az kaç {urun.loc}")} value={c.min_coffees} min={1} max={10} onChange={(n) => set({ min_coffees: n ?? 1 })} hint={itemText("“2 {urun.loc} 3. yaprak bizden” = 2")} />
                <Toggle label="Tekrarlansın" desc={itemText(`Her ${c.min_coffees} {urun.loc} bir (en fazla 5)`)} checked={c.bonus_repeat} onChange={(on) => set({ bonus_repeat: on })} />
              </div>
            ) : null}
            {rt === "free_coffee" ? (
              <>
                <div className="sm-grid-3" style={{ marginTop: 10 }}>
                  <NumberField label={itemText("Ücretsiz {urun}")} value={c.free_coffees} min={1} max={3} onChange={(n) => set({ free_coffees: n ?? 1 })} />
                  <NumberField label={itemText("En az kaç {urun} alana")} value={c.min_coffees} min={1} max={10} onChange={(n) => set({ min_coffees: n ?? 2 })} hint={itemText("“2 {urun} alana 1 {urun} bizden” = 2")} />
                  <NumberField label="Günlük toplam tavan" value={c.daily_cap} min={1} max={10000} onChange={(n) => set({ daily_cap: n })} hint="Bu kampanyadan günde en fazla kaç kişi" />
                </div>
                <p className="field-hint">{itemText("{Urun}")}, okutma anında müşterinin hesabına “ücretsiz hak” olarak eklenir (satış/ziyaret sayılmaz). Modül geneli günlük ücretsiz tavanı ayarlardadır.</p>
              </>
            ) : null}
            {rt === "discount" ? (
              <>
                <div className="sm-grid-3" style={{ marginTop: 10 }}>
                  <NumberField label="İndirim" suffix="%" value={c.discount_percent} min={5} max={50} onChange={(n) => set({ discount_percent: n ?? 10 })} />
                  <div className="field"><label>Nerede?</label><input value={c.discount_label || ""} placeholder="Seçili tatlılarda" onChange={(e) => set({ discount_label: e.target.value })} /></div>
                  <div className="field"><label>Nerede? (EN)</label><input value={c.discount_label_en || ""} placeholder="On selected desserts" onChange={(e) => set({ discount_label_en: e.target.value })} /></div>
                </div>
                <div className="sm-chips" style={{ marginTop: 8 }}>
                  <button className={"chip" + (c.discount_scope !== "order" ? " on" : "")} onClick={() => set({ discount_scope: "item" })}>Seçili ürünlerde (kasada elle)</button>
                  <button className={"chip" + (c.discount_scope === "order" ? " on" : "")} onClick={() => set({ discount_scope: "order" })}>Tüm siparişte (kasa indirimine eklenir)</button>
                </div>
              </>
            ) : null}
            {rt === "notify" ? (
              <p className="field-hint" style={{ marginTop: 10 }}>Ödül yok: koşul sağlanınca bildirim gider ve pencere boyunca anasayfada kart görünür. Okutmada ek bir şey verilmez.</p>
            ) : null}
            {rt !== "notify" ? (
              <div style={{ maxWidth: 260, marginTop: 6 }}>
                <NumberField label="Kişi başı günde en fazla" value={c.per_user_daily_limit} min={1} max={10} onChange={(n) => set({ per_user_daily_limit: n ?? 1 })} />
              </div>
            ) : null}
          </div>

          <div className="sm-extra">
            <div className="sm-extra-head"><b><span className="sm-step">3</span>Ne yazsın?</b><span className="field-hint">Sağdaki önizlemede Türkçe/English arasında geçebilirsin.</span></div>
            <div className="sm-grid-2">
              <div className="field"><label>Başlık *</label><input maxLength={80} value={c.title} onChange={(e) => set({ title: e.target.value })} /></div>
              <div className="field"><label>Başlık (EN)</label><input maxLength={80} value={c.title_en || ""} onChange={(e) => set({ title_en: e.target.value })} /></div>
              <div className="field"><label>Açıklama</label><textarea rows={2} maxLength={160} value={c.subtitle || ""} onChange={(e) => set({ subtitle: e.target.value })} /></div>
              <div className="field"><label>Açıklama (EN)</label><textarea rows={2} maxLength={160} value={c.subtitle_en || ""} onChange={(e) => set({ subtitle_en: e.target.value })} /></div>
            </div>
            <ItemChips />
            <Toggle
              label="🔔 Fırsat başlayınca bildirim gönder"
              desc={rt === "notify" ? "Sadece bildirim kampanyasında zorunlu." : "Günde en fazla 1 kez, koşul ilk sağlandığında; kampanya bildirimine izin verenlere."}
              checked={rt === "notify" || c.push_enabled}
              disabled={rt === "notify"}
              onChange={(on) => set({ push_enabled: on })}
            />
            {rt === "notify" || c.push_enabled ? (
              <div className="sm-grid-2">
                <div className="field"><label>Bildirim başlığı *</label><input maxLength={60} value={c.push_title || ""} onChange={(e) => set({ push_title: e.target.value })} /></div>
                <div className="field"><label>Bildirim başlığı (EN)</label><input maxLength={60} value={c.push_title_en || ""} onChange={(e) => set({ push_title_en: e.target.value })} /></div>
                <div className="field"><label>Bildirim metni</label><input maxLength={180} value={c.push_body || ""} onChange={(e) => set({ push_body: e.target.value })} /></div>
                <div className="field"><label>Bildirim metni (EN)</label><input maxLength={180} value={c.push_body_en || ""} onChange={(e) => set({ push_body_en: e.target.value })} /></div>
              </div>
            ) : null}
          </div>

          <div className="wx-savebar">
            <Toggle label="Kampanya aktif" desc={c.needs_review ? "AI taslağı — açıp kaydedersen onaylanır ve yayına girer." : "Kapalıyken hiç tetiklenmez."} checked={c.is_active} onChange={(on) => set({ is_active: on })} />
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn-secondary" onClick={onCancel}>Vazgeç</button>
              <button className="btn-primary" onClick={save} disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
            </div>
          </div>
          <p className="field-hint">Özet: <b>{whenLine(c)}</b> → <b>{rewardShort(c)}</b></p>
        </>
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------------------------- otomatik pilot
function AutopilotSection({ setting }) {
  const toast = useToast();
  const ap = setting.value.autopilot || {};
  const setAp = (p) => setting.setValue((x) => ({ ...x, autopilot: { ...(x.autopilot || {}), ...p } }));
  const toggleIn = (arr, k) => (arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k]);
  const conds = ap.conditions || ["rain", "snow", "cold", "hot"];
  const allowed = ap.allowed || ["stamps", "notify"];
  const save = async () => {
    if (ap.enabled && !conds.length) return toast.error("En az bir hava koşulu seç");
    if (ap.enabled && !allowed.length) return toast.error("En az bir ödül tipi seç");
    try {
      await setting.save();
      toast.success("Otomatik pilot ayarları kaydedildi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    }
  };
  return (
    <section className="content-section">
      <div className="content-head"><h2>🤖 Otomatik pilot (AI)</h2>{ap.enabled ? <span className="sm-pill ok">Açık</span> : <span className="sm-pill">Kapalı</span>}</div>
      <p className="hint">
        Açıkken sistem her ölçümde havaya bakar; kayda değer bir durum (yüksek güvenle yağmur/kar ya da eşik aşan soğuk/sıcak) olursa ve o an canlı kampanya yoksa,
        AI aşağıdaki sınırlar içinde <b>bugün için</b> bir kampanya hazırlar. Sınırlar sunucuda da uygulanır; AI bunları aşamaz.
      </p>
      <Toggle label="Otomatik pilotu aç" checked={ap.enabled === true} onChange={(on) => setAp({ enabled: on })} />
      {ap.enabled ? (
        <>
          <div className="field" style={{ margin: "10px 0" }}>
            <label>AI kampanya hazırlayınca</label>
            <div className="sm-chips">
              <button className={"chip" + (ap.mode !== "publish" ? " on" : "")} onClick={() => setAp({ mode: "review" })}>✋ Onayımı beklesin (önerilir)</button>
              <button className={"chip" + (ap.mode === "publish" ? " on" : "")} onClick={() => setAp({ mode: "publish" })}>🚀 Direkt yayınlasın</button>
            </div>
          </div>
          <div className="field" style={{ marginBottom: 10 }}>
            <label>Hangi havalarda?</label>
            <div className="sm-chips">
              {CONDITIONS.filter((x) => ["rain", "snow", "cold", "hot"].includes(x.key)).map((k) => (
                <button key={k.key} className={"chip" + (conds.includes(k.key) ? " on" : "")} onClick={() => setAp({ conditions: toggleIn(conds, k.key) })}>{k.ic} {k.label}</button>
              ))}
            </div>
          </div>
          <div className="sm-grid-3">
            <NumberField label="Soğuk: en fazla" suffix="°C" value={ap.cold_below ?? 8} min={-30} max={25} onChange={(n) => setAp({ cold_below: n ?? 8 })} />
            <NumberField label="Sıcak: en az" suffix="°C" value={ap.hot_above ?? 30} min={15} max={50} onChange={(n) => setAp({ hot_above: n ?? 30 })} />
            <NumberField label="Kampanya süresi" suffix="saat" value={ap.window_hours ?? 3} min={1} max={6} onChange={(n) => setAp({ window_hours: n ?? 3 })} />
          </div>
          <div className="sm-grid-2" style={{ marginTop: 10 }}>
            <div className="field"><label>Çalışma saatleri başı</label><input type="time" value={ap.start_time || "08:00"} onChange={(e) => setAp({ start_time: e.target.value })} /></div>
            <div className="field"><label>Çalışma saatleri sonu</label><input type="time" value={ap.end_time || "20:00"} onChange={(e) => setAp({ end_time: e.target.value })} /></div>
          </div>
          <div className="field" style={{ margin: "10px 0" }}>
            <label>AI hangi ödülleri verebilir?</label>
            <div className="sm-chips">
              {REWARDS.map((r) => (
                <button key={r.key} className={"chip" + (allowed.includes(r.key) ? " on" : "")} onClick={() => setAp({ allowed: toggleIn(allowed, r.key) })}>{r.ic} {r.label}</button>
              ))}
            </div>
          </div>
          <div className="sm-grid-3">
            {allowed.includes("stamps") ? <NumberField label="En fazla yaprak" value={ap.max_stamps ?? 1} min={1} max={5} onChange={(n) => setAp({ max_stamps: n ?? 1 })} /> : null}
            {allowed.includes("free_coffee") ? <NumberField label={itemText("En fazla ücretsiz {urun}")} value={ap.max_free ?? 1} min={1} max={3} onChange={(n) => setAp({ max_free: n ?? 1 })} /> : null}
            {allowed.includes("free_coffee") ? <NumberField label={itemText("Ücretsiz için en az {urun}")} value={ap.free_min_coffees ?? 2} min={1} max={10} onChange={(n) => setAp({ free_min_coffees: n ?? 2 })} /> : null}
            {allowed.includes("discount") ? <NumberField label="En fazla indirim" suffix="%" value={ap.max_discount ?? 15} min={5} max={50} onChange={(n) => setAp({ max_discount: n ?? 15 })} /> : null}
            <NumberField label="Günde en fazla" suffix="kampanya" value={ap.per_day ?? 1} min={1} max={5} onChange={(n) => setAp({ per_day: n ?? 1 })} />
            <NumberField label="Haftada en fazla" suffix="kampanya" value={ap.per_week ?? 3} min={1} max={21} onChange={(n) => setAp({ per_week: n ?? 3 })} />
          </div>
          <Toggle label="Kampanyayla birlikte bildirim gönder" checked={ap.push !== false} onChange={(on) => setAp({ push: on })} />
          <div className="field">
            <label>AI’ye ek talimat (isteğe bağlı)</label>
            <textarea rows={2} maxLength={500} value={ap.brief || ""} placeholder="Ör. Öğrencilere sıcak bir dil kullan; indirimleri tatlılarda ver." onChange={(e) => setAp({ brief: e.target.value })} />
          </div>
        </>
      ) : null}
      <SaveBar setting={setting} onSave={save} />
    </section>
  );
}

// ----------------------------------------------------------------------------- ana bileşen
/**
 * Otomasyonlar > Hava tetikleyicileri sekmesinde çizilir (2026-12-01: ayrı
 * modül değil). `openEditor`: "manual" | "ai" verilirse açılışta yeni
 * kampanya editörü açılır (şablon galerisinden gelince).
 */
export default function WeatherModule({ setting, openEditor: openOnMount = null }) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const v = setting.value;
  const set = (p) => setting.setValue((x) => ({ ...x, ...p }));
  const [status, setStatus] = useState(null);
  const [campaigns, setCampaigns] = useState(null);
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(null);
  const [editor, setEditor] = useState(null); // { via: "manual"|"ai" }
  const [draft, setDraft] = useState(null);
  const [hover, setHover] = useState(null);
  const [pvTab, setPvTab] = useState("home");
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(async () => {
    const [st, cs] = await Promise.all([
      supabase.rpc("weather_panel_status"),
      supabase.from("micro_campaigns").select("*").order("priority", { ascending: false }).order("created_at", { ascending: false }),
    ]);
    if (st.error) toastRef.current.error("Durum alınamadı: " + st.error.message);
    setStatus(st.data || {});
    setCampaigns(cs.data || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const hasLoc = v.location?.lat != null && v.location?.lon != null;
  const saveCfg = async () => {
    if (!hasLoc) return toast.error("Önce işletme konumunu gir");
    if (!Object.values(v.sources || {}).some(Boolean)) return toast.error("En az bir hava kaynağı açık olmalı");
    try {
      await setting.save();
      toast.success("Hava ayarları kaydedildi");
    } catch (e) {
      toast.error("Kaydedilemedi: " + e.message);
    }
  };
  const runTest = async () => {
    if (!hasLoc) return toast.error("Önce konumu gir");
    setBusy("test");
    try {
      setTest(await callFn("weather-sync", { test: { lat: v.location.lat, lon: v.location.lon } }));
    } catch (e) {
      toast.error("Test başarısız: " + e.message);
    } finally {
      setBusy(null);
    }
  };
  const syncNow = async () => {
    if (setting.dirty) return toast.error("Önce ayarları kaydet");
    if (!hasLoc) {
      setShowSettings(true);
      return toast.error("Önce işletme konumunu gir");
    }
    setBusy("sync");
    try {
      const r = await callFn("weather-sync", { trigger: "manual" });
      if (r.skipped) toast.info("Modül kapalı");
      else {
        const ap = r.autopilot?.created ? " · 🤖 AI kampanya hazırladı" : "";
        toast.success(`Güncellendi${r.activated?.length ? ` · ${r.activated.length} kampanya başladı` : ""}${ap}`);
      }
      load();
    } catch (e) {
      toast.error("Güncellenemedi: " + e.message);
    } finally {
      setBusy(null);
    }
  };
  const update = async (c, patch, msg) => {
    const { error } = await supabase.from("micro_campaigns").update(patch).eq("id", c.id);
    if (error) return toast.error(error.message);
    if (msg) toast.success(msg);
    load();
  };
  const remove = async (c) => {
    if (!window.confirm(`"${c.name}" silinsin mi? Geçmiş kazanım kayıtları korunur.`)) return;
    const { error } = await supabase.from("micro_campaigns").delete().eq("id", c.id);
    if (error) return toast.error(error.message);
    load();
  };
  const openEditor = (via, c) => {
    setDraft(c ? { ...EMPTY, ...c, subtitle: c.subtitle || "", title_en: c.title_en || "", subtitle_en: c.subtitle_en || "" } : { ...EMPTY });
    setEditor({ via });
    setPvTab("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // Şablon galerisinden "Hava kampanyası" seçildiyse editör açık başlar.
  useEffect(() => {
    if (openOnMount) {
      setDraft({ ...EMPTY });
      setEditor({ via: openOnMount });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const closeEditor = () => {
    setEditor(null);
    setDraft(null);
  };

  const live = useMemo(() => new Set(status?.live || []), [status]);
  const pending = (campaigns || []).filter((c) => c.needs_review);
  const regular = (campaigns || []).filter((c) => !c.needs_review);
  const liveCampaigns = (campaigns || []).filter((c) => live.has(c.id));
  const previewCampaign = draft || (campaigns || []).find((c) => c.id === hover) || null;

  const preview = (
    <WeatherPreview campaign={previewCampaign} liveCampaigns={liveCampaigns} weather={status?.weather || status?.last?.consensus} tab={pvTab} setTab={setPvTab} />
  );

  if (editor && draft) {
    return (
      <PreviewLayout preview={preview}>
        <CampaignEditor draft={draft} setDraft={setDraft} via={editor.via} onCancel={closeEditor} onSaved={() => { closeEditor(); load(); }} />
      </PreviewLayout>
    );
  }

  return (
    <PreviewLayout preview={preview}>
      <NowCard status={status} staleMin={v.stale_minutes} onSync={syncNow} busy={busy === "sync"} onSettings={() => setShowSettings((s) => !s)} settingsOpen={showSettings || !hasLoc} />

      {showSettings || !hasLoc ? (
        <section className="content-section">
          <div className="content-head"><h2>📍 İşletme konumu ve hava kaynakları</h2></div>
          <LocationPicker value={v.location} onChange={(l) => set({ location: l })} />
          <div className="field" style={{ marginTop: 16 }}><label>Ücretsiz hava kaynakları (karşılaştırılır)</label></div>
          {Object.entries(SOURCE).map(([k, s]) => (
            <Toggle key={k} label={s.label} desc={s.desc} checked={v.sources?.[k] !== false} onChange={(on) => set({ sources: { ...(v.sources || {}), [k]: on } })} />
          ))}
          <div className="sm-grid-3">
            <NumberField label="Uzlaşı: en az kaç kaynak" value={v.min_agreement} min={1} max={3} onChange={(n) => set({ min_agreement: n ?? 2 })} hint="2 önerilir" />
            <NumberField label="Yenileme aralığı" suffix="dk" value={v.refresh_minutes} min={5} max={60} onChange={(n) => set({ refresh_minutes: n ?? 10 })} />
            <NumberField label="Veri bayatlama süresi" suffix="dk" value={v.stale_minutes} min={10} max={180} onChange={(n) => set({ stale_minutes: n ?? 40 })} />
          </div>
          <div style={{ maxWidth: 320, marginTop: 10 }}>
            <NumberField label={itemText("Günlük ücretsiz {urun} tavanı (tüm hava kampanyaları)")} value={v.free_coffee_daily_max ?? 30} min={0} max={1000}
              onChange={(n) => set({ free_coffee_daily_max: n ?? 30 })} hint={itemText("Bu sayıya ulaşınca o gün ücretsiz {urun} ödülü verilmez")} />
          </div>
          <SaveBar setting={setting} onSave={saveCfg} extra={
            <button className="btn-secondary" onClick={runTest} disabled={busy === "test"}>{busy === "test" ? "Test ediliyor…" : "Kaynakları test et (kaydetmeden)"}</button>
          } />
          {test ? <div style={{ marginTop: 14 }}><p className="field-hint">Test sonucu (kaydedilmedi):</p><Readings data={test} /></div> : null}
          {status?.last ? (
            <details className="wx-more" style={{ marginTop: 14 }}>
              <summary>Son kayıtlı ölçümün ayrıntısı</summary>
              <div style={{ marginTop: 8 }}><Readings data={status.last} /></div>
            </details>
          ) : null}
        </section>
      ) : null}

      {pending.length ? (
        <section className="content-section wx-pending">
          <div className="content-head"><h2>✋ Onay bekleyen AI kampanyaları</h2></div>
          {pending.map((c) => {
            const old = expired(c);
            return (
              <div key={c.id} className="wx-pend-card" onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)}>
                <div className="sm-item-main">
                  <b>{c.title}</b>
                  <span>{whenLine(c)} → {rewardShort(c)}</span>
                  {c.ai_note ? <span>🤖 {c.ai_note}</span> : null}
                  {old ? <span style={{ color: "var(--danger)" }}>Penceresi geçti — onaylansa da çalışmaz.</span> : null}
                </div>
                <div className="wx-pend-act">
                  {!old ? <button className="btn-primary" onClick={() => update(c, { needs_review: false, is_active: true }, "Onaylandı — kampanya yayında")}>Onayla ve yayınla</button> : null}
                  <button className="btn-secondary" onClick={() => openEditor("manual", c)}>Düzenle</button>
                  <button className="btn-secondary" style={{ color: "var(--danger)" }} onClick={() => update(c, { needs_review: false, is_active: false }, "Reddedildi")}>Reddet</button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <section className="content-section">
        <div className="content-head">
          <h2>⚡ Kampanyalar</h2>
          <div className="content-actions">
            <button className="btn-secondary" onClick={() => openEditor("manual")}>✍️ Manuel oluştur</button>
            <button className="btn-primary" onClick={() => openEditor("ai")}>✨ AI ile oluştur</button>
          </div>
        </div>
        <p className="hint">Hava ve saat uyunca kampanya <b>canlı</b> olur: anasayfada kart çıkar, istersen bildirim gider, kasada QR okutan ödülü otomatik alır. Bir kampanyanın üstüne gelince sağda önizlenir.</p>
        {campaigns === null ? (
          <div className="skeleton-block" style={{ height: 120 }} />
        ) : regular.length === 0 ? (
          <div className="empty">Henüz kampanya yok — “✨ AI ile oluştur” ya da hazır şablonla başla.</div>
        ) : (
          <div className="sm-list">
            {regular.map((c) => {
              const st = status?.stats?.[c.id];
              const isLive = live.has(c.id);
              const rt = rewardOf(rewardTypeOf(c));
              return (
                <div key={c.id} className={"sm-item" + (c.is_active ? "" : " off") + (hover === c.id ? " wx-hover" : "")}
                  onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} onClick={() => openEditor("manual", c)}>
                  <span className="sm-item-ic" title={rt.label}>{rt.ic}</span>
                  <span className="sm-item-main">
                    <b>{c.title}</b>
                    <span>{whenLine(c)} → {rewardShort(c)}</span>
                    <span>
                      Bugün {fmtNum(st?.today || 0)} · 30 gün {fmtNum(st?.last30 || 0)} okutma · {fmtNum(st?.users || 0)} kişi
                      {st?.free_coffees ? ` · ${fmtNum(st.free_coffees)} ${itemText("ücretsiz {urun}")}` : ""}
                      {c.push_enabled ? " · 🔔" : ""}
                    </span>
                  </span>
                  {c.source !== "manual" ? <span className="sm-pill warn" title={c.source === "autopilot" ? "Otomatik pilot üretti" : "AI taslağından"}>🤖 AI</span> : null}
                  {isLive ? <span className="sm-pill warn">● CANLI</span> : null}
                  <button className="btn-secondary" onClick={(e) => { e.stopPropagation(); update(c, { is_active: !c.is_active }); }}>{c.is_active ? "Durdur" : "Başlat"}</button>
                  <button className="btn-secondary" style={{ color: "var(--danger)" }} onClick={(e) => { e.stopPropagation(); remove(c); }}>Sil</button>
                </div>
              );
            })}
          </div>
        )}
        {(status?.activations || []).length > 0 ? (
          <details className="wx-more" style={{ marginTop: 14 }}>
            <summary>Son tetiklenmeler ({status.activations.length})</summary>
            <div className="sm-table-wrap" style={{ marginTop: 8 }}>
              <table className="sm-table">
                <thead><tr><th>Kampanya</th><th>Gün</th><th>Başladı</th><th>Bildirim</th></tr></thead>
                <tbody>
                  {status.activations.map((a, i) => {
                    const c = campaigns?.find((x) => x.id === a.campaign_id);
                    const users = a.push ? Object.values(a.push).reduce((s, x) => s + (x?.users || 0), 0) : 0;
                    return (
                      <tr key={i}>
                        <td>{c?.title || "silinmiş"}</td><td className="num">{a.day}</td><td className="num">{fmtWhen(a.at)}</td>
                        <td>{a.pushed_at ? `${fmtNum(users)} kişi` : "–"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
      </section>

      <AutopilotSection setting={setting} />
    </PreviewLayout>
  );
}
