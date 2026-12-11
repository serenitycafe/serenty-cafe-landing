// =============================================================================
// İçerik Takvimi — Google Takvim benzeri: ay / hafta / gün + sağda önizleme
// =============================================================================
// Takvim TEK EKRANDA her zamanlanmış şeyi gösterir ve ekler. Her tür kendi
// doğal yerinde saklanır (ilgili sayfalarda da görünür) — Serenity karşılıkları:
//   🔔 Bildirim / duyuru → notifications (status 'scheduled') ya da tekrarlıysa
//                          content_notification_series (content_calendar_notification_save)
//   🖼️ Açılış ekranı     → content_calendar_events (content_calendar_event_save) → smart.splash_live
//   🎯 Anasayfa kartı    → offers ("Fırsatlar") + content_schedule (content_calendar_item_save)
//   📰 Afiş              → stories ("Serenity'den") + content_schedule
//   📝 Journal yazısı    → posts.published_at + content_schedule (kaldırma zamanı)
// (supabase/migrations/20261212100200_smart_modules.sql)
// Tekrar: tek sefer · her gün · her hafta · her ay · her yıl (+ bitiş tarihi).
// Okuma: content_calendar_range(from, to) — tekrarlar sunucuda açılır.
// Saatler tarayıcının yerel saati (panel Türkiye'de = Europe/Istanbul).
// =============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { uploadImage } from "../../lib/media";
import { useToast } from "../Toast.jsx";
import {
  BlogCard,
  CarouselCard,
  Ghost,
  Phone,
  PreviewLayout,
  PreviewNote,
  PromoDetail,
  PushNotice,
  SectionTitle,
  SplashScreen,
  loc,
  usePreviewLang,
} from "./PhonePreview.jsx";

// ----------------------------------------------------------------- türler
const KINDS = {
  notification: { ic: "🔔", label: "Bildirim / Duyuru", short: "Bildirim", desc: "Belirlediğin anda herkesin telefonuna bildirim gider.", window: false, repeat: true },
  splash: { ic: "🖼️", label: "Açılış ekranı", short: "Açılış", desc: "Uygulama açılırken görünen görsel, seçtiğin süre boyunca değişir.", window: true, needEnd: true, repeat: true },
  carousel: { ic: "🎯", label: "Anasayfa kartı", short: "Kart", desc: "“Fırsatlar”a görselli kart; süre bitince kendiliğinden kalkar.", window: true, repeat: true },
  posters: { ic: "📰", label: "Afiş", short: "Afiş", desc: "“Serenity'den” şeridine hikâye kartı; süre bitince kendiliğinden kalkar.", window: true, repeat: true },
  blog: { ic: "📝", label: "Journal yazısı", short: "Journal", desc: "Hazır bir yazıyı seçtiğin anda yayınla (istersen sonra kaldır).", window: true, repeat: false },
};
const EXTRA = {
  products: { ic: "☕", label: "Ürün", short: "Ürün" },
  announcements: { ic: "📣", label: "Duyuru satırı", short: "Duyuru" },
};
const kindOf = (k) => KINDS[k] || EXTRA[k] || { ic: "•", label: k, short: k };
// "blog" (Journal yazısı) uygulamadan kaldırıldı: yeni etkinlik olarak eklenemez; eski kayıtlar listede görünür.
const ADDABLE = ["notification", "splash", "carousel", "posters"];

const REPEATS = [
  ["none", "Tek sefer"],
  ["daily", "Her gün"],
  ["weekly", "Her hafta"],
  ["monthly", "Her ay"],
  ["yearly", "Her yıl"],
];
const WEEKDAYS = [
  [1, "Pzt"], [2, "Sal"], [3, "Çar"], [4, "Per"], [5, "Cum"], [6, "Cmt"], [7, "Paz"],
];
const HOUR_PX = 44;

// ----------------------------------------------------------------- tarih
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const combine = (date, time) => (date ? new Date(`${date}T${time || "00:00"}`) : null);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const weekStart = (d) => addDays(dayStart(d), -((d.getDay() + 6) % 7));
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const isoDow = (d) => ((d.getDay() + 6) % 7) + 1;
const fmtDay = (d, o = {}) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long", ...o });
const fmtTime = (d) => d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

function rangeFor(view, cursor) {
  if (view === "day") return [dayStart(cursor), addDays(dayStart(cursor), 1)];
  if (view === "week") return [weekStart(cursor), addDays(weekStart(cursor), 7)];
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const from = weekStart(first);
  return [from, addDays(from, 42)];
}

/** Formun zaman/tekrar özetini Türkçe cümleye çevirir. */
function describeWhen(f, kind) {
  const s = combine(f.date, f.time);
  if (!s || Number.isNaN(s.getTime())) return "Zaman seçilmedi";
  const e = f.hasEnd ? combine(f.endDate, f.endTime) : null;
  const span = e ? `${fmtTime(s)}–${fmtTime(e)}${sameDay(s, e) ? "" : ` (${e.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })})`}` : fmtTime(s);
  let head;
  switch (f.repeat) {
    case "daily":
      head = "Her gün";
      break;
    case "weekly": {
      const days = kind === "notification" && f.days?.length ? f.days : [isoDow(s)];
      head = "Her hafta " + days.map((d) => WEEKDAYS[d - 1][1]).join(", ");
      break;
    }
    case "monthly":
      head = `Her ayın ${s.getDate()}. günü${s.getDate() > 28 ? " (yoksa ayın son günü)" : ""}`;
      break;
    case "yearly":
      head = `Her yıl ${s.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}`;
      break;
    default:
      head = fmtDay(s);
  }
  let out = `${head} · ${span}`;
  if (f.repeat !== "none") {
    out += ` · ${s.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} itibarıyla`;
    if (f.until) out += ` · ${new Date(f.until + "T12:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })} tarihine kadar`;
  }
  if (KINDS[kind]?.window && !e && kind !== "notification") out += " · süresiz yayında";
  return out;
}

// ------------------------------------------------------------- formlar
function emptyWhen(at, kind) {
  const s = at || (() => {
    const n = new Date();
    n.setMinutes(0, 0, 0);
    n.setHours(n.getHours() + 1);
    return n;
  })();
  const e = new Date(s.getTime() + (kind === "splash" ? 24 : 2) * 3600e3);
  return {
    date: ymd(s), time: hhmm(s),
    hasEnd: !!KINDS[kind]?.window && kind !== "blog",
    endDate: ymd(e), endTime: hhmm(e),
    repeat: "none", until: "", days: [isoDow(s)],
  };
}

function whenFromWindow(start, end, repeat) {
  const s = new Date(start);
  const e = end ? new Date(end) : null;
  return {
    date: ymd(s), time: hhmm(s),
    hasEnd: !!e, endDate: e ? ymd(e) : ymd(s), endTime: e ? hhmm(e) : hhmm(s),
    repeat: repeat?.freq || "none", until: repeat?.until || "", days: [isoDow(s)],
  };
}

function whenFromPlan(plan) {
  const r = plan.recurrence;
  if (!r) return { ...whenFromWindow(plan.send_at, null, null), hasEnd: false };
  const base = r.start ? new Date(`${r.start}T${r.time}`) : new Date(plan.send_at);
  return {
    date: ymd(base), time: r.time, hasEnd: false, endDate: ymd(base), endTime: r.time,
    repeat: r.freq, until: r.until || "", days: r.days?.length ? r.days : [isoDow(base)],
  };
}

function validateWhen(w, kind) {
  const s = combine(w.date, w.time);
  if (!s || Number.isNaN(s.getTime())) return "Başlangıç tarihi ve saati seç";
  if (w.hasEnd || KINDS[kind].needEnd) {
    const e = combine(w.endDate, w.endTime);
    if (!e || Number.isNaN(e.getTime())) return "Bitiş tarihi ve saati seç";
    if (e <= s) return "Bitiş, başlangıçtan sonra olmalı";
    const max = { daily: 1, weekly: 7, monthly: 28, yearly: 365 }[w.repeat];
    if (max && e - s > max * 864e5) return "Süre, tekrar aralığından uzun olamaz (tekrarlar üst üste biner)";
  }
  if (w.repeat !== "none" && kind !== "notification" && kind !== "splash" && !w.hasEnd) {
    return "Tekrarlı yayında bitiş saati gerekli (her tekrarda ne zaman kalkacağı)";
  }
  if (w.until && w.until < w.date) return "Tekrar bitişi başlangıçtan önce olamaz";
  if (kind === "notification" && w.repeat === "none" && s.getTime() < Date.now() + 60e3) return "Bildirim için ileri bir zaman seç";
  if (kind === "notification" && w.repeat === "none" && s.getTime() > Date.now() + 90 * 864e5) return "Tek seferlik bildirim en fazla 90 gün sonrasına zamanlanabilir";
  if (kind === "notification" && w.repeat === "weekly" && !w.days?.length) return "Haftalık bildirim için en az bir gün seç";
  return null;
}

// ------------------------------------------------------------ küçük parçalar
function Field({ label, hint, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

function ImagePick({ value, onChange, folder, aspect = "16 / 9", label = "Görsel" }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadImage(file, folder));
    } catch (e) {
      toast.error("Görsel yüklenemedi: " + e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field">
      <label>{label}</label>
      <div className="cal-img" style={{ aspectRatio: aspect, ...(aspect === "9 / 16" ? { width: 170, maxHeight: "none" } : {}), ...(value ? { backgroundImage: `url(${JSON.stringify(value)})` } : {}) }}>
        {!value ? <span>{busy ? "Yükleniyor…" : "Görsel seç"}</span> : null}
      </div>
      <label className="btn-secondary upload-btn" style={{ marginTop: 8, alignSelf: "flex-start" }}>
        {busy ? "Yükleniyor…" : value ? "Görseli değiştir" : "Görsel yükle"}
        <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
      </label>
    </div>
  );
}

function WhenEditor({ kind, when, setWhen }) {
  const k = KINDS[kind];
  const set = (patch) => setWhen((w) => ({ ...w, ...patch }));
  const s = combine(when.date, when.time);
  const quickEnd = (hours) => {
    if (!s) return;
    const e = hours === "eod" ? new Date(s.getFullYear(), s.getMonth(), s.getDate(), 23, 59) : new Date(s.getTime() + hours * 3600e3);
    set({ hasEnd: true, endDate: ymd(e), endTime: hhmm(e) });
  };
  return (
    <div className="cal-when">
      <div className="cal-when-row">
        <Field label={kind === "notification" ? "Gönderim günü" : "Başlangıç"}>
          <input
            type="date"
            value={when.date}
            onChange={(e) => {
              const v = e.target.value;
              // Haftalık tek gün seçiliyse gün, yeni tarihin gününe kayar.
              set({ date: v, ...(v && (when.days?.length || 0) <= 1 ? { days: [isoDow(new Date(`${v}T12:00`))] } : {}) });
            }}
          />
        </Field>
        <Field label="Saat">
          <input type="time" value={when.time} onChange={(e) => set({ time: e.target.value })} />
        </Field>
      </div>

      {k.window ? (
        <>
          {!k.needEnd ? (
            <label className="cal-check">
              <input type="checkbox" checked={when.hasEnd} onChange={(e) => set({ hasEnd: e.target.checked })} />
              <span>{kind === "blog" ? "Belirli bir zamanda yayından kaldır" : "Belirli bir zamanda kalksın"}</span>
            </label>
          ) : null}
          {when.hasEnd || k.needEnd ? (
            <>
              <div className="cal-when-row">
                <Field label="Bitiş">
                  <input type="date" value={when.endDate} min={when.date} onChange={(e) => set({ endDate: e.target.value, hasEnd: true })} />
                </Field>
                <Field label="Saat">
                  <input type="time" value={when.endTime} onChange={(e) => set({ endTime: e.target.value, hasEnd: true })} />
                </Field>
              </div>
              <div className="sm-chips cal-quick">
                {[[1, "1 saat"], [2, "2 saat"], ["eod", "Gün sonuna kadar"], [24, "1 gün"], [168, "1 hafta"]].map(([h, l]) => (
                  <button key={l} type="button" className="chip" onClick={() => quickEnd(h)}>{l}</button>
                ))}
              </div>
            </>
          ) : null}
        </>
      ) : null}

      <Field label="Tekrar">
        <div className="cal-seg" role="radiogroup" aria-label="Tekrar">
          {REPEATS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={when.repeat === key}
              className={when.repeat === key ? "on" : ""}
              disabled={!k.repeat && key !== "none"}
              onClick={() => set({ repeat: key, ...(key !== "none" && k.window && !when.hasEnd ? (() => {
                const e = new Date((s?.getTime() || Date.now()) + 2 * 3600e3);
                return { hasEnd: true, endDate: ymd(e), endTime: hhmm(e) };
              })() : {}) })}
            >
              {label}
            </button>
          ))}
        </div>
      </Field>
      {!k.repeat ? (
        <p className="field-hint" style={{ marginTop: -6 }}>
          Blog yazısı tek seferlik yayınlanır — aynı yazıyı tekrar tekrar “yeni” göstermek okuyucu için anlamlı değil.
        </p>
      ) : null}

      {kind === "notification" && when.repeat === "weekly" ? (
        <Field label="Hangi günler?">
          <div className="sm-days">
            {WEEKDAYS.map(([d, l]) => (
              <button
                key={d}
                type="button"
                className={when.days?.includes(d) ? "on" : ""}
                onClick={() => set({ days: when.days?.includes(d) ? when.days.filter((x) => x !== d) : [...(when.days || []), d].sort() })}
              >
                {l}
              </button>
            ))}
          </div>
        </Field>
      ) : null}

      {when.repeat !== "none" ? (
        <Field label="Tekrar ne zamana kadar?" hint="Boş bırakırsan süresiz tekrar eder.">
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="date" value={when.until} min={when.date} onChange={(e) => set({ until: e.target.value })} />
            {when.until ? <button type="button" className="btn-secondary" onClick={() => set({ until: "" })}>Süresiz</button> : null}
          </div>
        </Field>
      ) : null}

      <div className="cal-summary">🗓️ {describeWhen(when, kind)}</div>
    </div>
  );
}

function EnToggle({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cal-en">
      <button type="button" className="cal-en-btn" onClick={() => setOpen((o) => !o)}>
        🇬🇧 İngilizce metin {open ? "▾" : "▸"} <span className="field-hint" style={{ margin: 0 }}>(boşsa İngilizce kullanıcılar Türkçesini görür)</span>
      </button>
      {open ? <div className="cal-en-body">{children}</div> : null}
    </div>
  );
}

// ------------------------------------------------------------- önizlemeler
function NotifPreview({ data, when }) {
  const lang = usePreviewLang();
  const s = combine(when.date, when.time);
  return (
    <PushNotice
      title={loc(data, "title", lang)}
      body={loc(data, "message", lang)}
      when={s ? s.toLocaleDateString(lang === "en" ? "en-GB" : "tr-TR", { day: "numeric", month: "short" }) + " " + fmtTime(s) : null}
    />
  );
}

function HomeItemPreview({ kind, item }) {
  const lang = usePreviewLang();
  const detail = kind === "posters" ? { ...item, text: item.post_title || "", subtitle: item.subtitle } : item;
  const hasDetail = !!(loc(item, "title", lang) || loc(detail, "text", lang));
  return (
    <>
      {kind === "posters" ? <Ghost h={90} label="Fırsatlar" /> : null}
      <SectionTitle tr={kind === "posters" ? "Serenity'den" : "Fırsatlar"} en={kind === "posters" ? "From Serenity" : "Offers"} />
      <CarouselCard item={item} highlight />
      {kind === "carousel" ? <Ghost h={70} label="Serenity'den" /> : null}
      {hasDetail ? (
        <>
          <div className="cal-pv-sep">{lang === "en" ? "Tapping opens" : "Dokununca açılan sayfa"}</div>
          <PromoDetail item={detail} />
        </>
      ) : (
        <PreviewNote>Başlık/metin boş: kart yalnız görsel, dokunulmaz.</PreviewNote>
      )}
    </>
  );
}

function EditorPreview({ ed }) {
  const { kind, data, when } = ed;
  if (kind === "notification") {
    return (
      <Phone screen="lock" caption="Kilit ekranında böyle görünür. Uygulama içi Bildirimler listesine de düşer.">
        <NotifPreview data={data} when={when} />
      </Phone>
    );
  }
  if (kind === "splash") {
    return (
      <Phone screen="bare" langToggle={false} caption={`Açılışta ${((data.duration_ms || 5000) / 1000).toFixed(1).replace(".0", "")} sn görünür. Uygulama görseli önceden indirir: değişiklik telefonda bir sonraki açılışta görünür.`}>
        <SplashScreen image={data.image_url} background={data.background_color} />
      </Phone>
    );
  }
  if (kind === "blog") {
    return (
      <Phone caption="Anasayfadaki “Serenity Journal” şeridi ve Journal listesi.">
        <Ghost h={110} label="Fırsatlar" />
        <SectionTitle tr="Serenity Journal" en="Serenity Journal" />
        {data.post ? <BlogCard title={data.post.title} excerpt={data.post.excerpt} cover={data.post.image_url} highlight /> : <Ghost h={92} label="Yazı seç" />}
      </Phone>
    );
  }
  return (
    <Phone caption="Anasayfada yayında olduğu sürece böyle görünür.">
      <HomeItemPreview kind={kind} item={data} />
    </Phone>
  );
}

function TodayPreview({ events, live }) {
  const [tab, setTab] = useState("home");
  const now = new Date();
  const todays = (events || [])
    .filter((e) => (e.kind === "notification") && sameDay(new Date(e.start), now))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  return (
    <>
      <div className="cal-seg sm" role="tablist">
        {[["home", "Anasayfa"], ["splash", "Açılış"], ["push", `Bildirimler (${todays.length})`]].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === "home" ? (
        <Phone caption="Şu an anasayfadaki fırsat kartları ve hikâyeler (yayındakiler).">
          <SectionTitle tr="Fırsatlar" en="Offers" />
          {live?.carousel?.length ? (
            <div className="pv-hscroll">{live.carousel.map((it) => <CarouselCard key={it.id} item={it} />)}</div>
          ) : <Ghost h={120} label="Kişisel/statik kart yok" />}
          <SectionTitle tr="Serenity'den" en="From Serenity" />
          {live?.posters?.length ? (
            <div className="pv-hscroll">{live.posters.map((it) => <CarouselCard key={it.id} item={it} />)}</div>
          ) : <Ghost h={120} label="Afiş yok" />}
        </Phone>
      ) : null}
      {tab === "splash" ? (
        <Phone screen="bare" langToggle={false} caption="Şu anki açılış ekranı.">
          <SplashScreen image={live?.splash?.image_url} background={live?.splash?.background_color} />
        </Phone>
      ) : null}
      {tab === "push" ? (
        <Phone screen="lock" caption={todays.length ? "Bugün gidecek / giden bildirimler." : "Bugün bildirim yok."}>
          {todays.map((e, i) => (
            <PushNotice key={i} title={e.title} body={e.plan?.payload?.body || e.message} when={fmtTime(new Date(e.start))} />
          ))}
        </Phone>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------- takvim görünümleri
function EventChip({ e, onClick, compact }) {
  const k = kindOf(e.kind);
  const s = new Date(e.start);
  const past = (e.end ? new Date(e.end) : s) < new Date();
  return (
    <button
      type="button"
      className={`cal-chip cal-k-${e.kind}${past ? " past" : ""}${e.live ? " live" : ""}${e.enabled === false ? " off" : ""}`}
      onClick={(ev) => {
        ev.stopPropagation();
        onClick(e);
      }}
      title={`${k.label}: ${e.title || ""}`}
    >
      <span className="cal-chip-t">{e.cont ? "↳" : `${e.point === "unpublish" ? "⤓" : ""}${fmtTime(s)}`}</span>
      <span aria-hidden>{k.ic}</span>
      {!compact ? <span className="cal-chip-n">{e.title || k.short}</span> : null}
      {e.repeat ? <span aria-label="tekrarlı">🔁</span> : null}
    </button>
  );
}

function MonthGrid({ cursor, from, events, onPickDay, onOpen }) {
  const today = new Date();
  const byDay = useMemo(() => {
    const m = new Map();
    for (const e of events) {
      // Çok günlü pencere (ör. 3 günlük açılış ekranı) kapsadığı her günde görünür.
      const s = new Date(e.start);
      const en = e.end ? new Date(new Date(e.end).getTime() - 1) : s;
      for (let d = dayStart(s), n = 0; d <= en && n < 42; d = addDays(d, 1), n++) {
        const k = ymd(d);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(n === 0 ? e : { ...e, cont: true });
      }
    }
    for (const l of m.values()) l.sort((a, b) => new Date(a.start) - new Date(b.start));
    return m;
  }, [events]);
  return (
    <div className="cal-month">
      {WEEKDAYS.map(([, l]) => <div key={l} className="cal-dow">{l}</div>)}
      {Array.from({ length: 42 }, (_, i) => {
        const d = addDays(from, i);
        const list = byDay.get(ymd(d)) || [];
        const out = d.getMonth() !== cursor.getMonth();
        return (
          <div
            key={i}
            role="button"
            tabIndex={0}
            className={"cal-cell" + (out ? " out" : "") + (sameDay(d, today) ? " today" : "")}
            onClick={() => onPickDay(d)}
            onKeyDown={(e) => e.key === "Enter" && onPickDay(d)}
            aria-label={`${fmtDay(d)} — ${list.length} etkinlik. Eklemek için tıkla.`}
          >
            <span className="cal-num">{d.getDate()}</span>
            {list.slice(0, 3).map((e, j) => <EventChip key={j} e={e} onClick={onOpen} />)}
            {list.length > 3 ? <span className="cal-more">+{list.length - 3} daha</span> : null}
          </div>
        );
      })}
    </div>
  );
}

const isLong = (e) => e.end && new Date(e.end) - new Date(e.start) >= 20 * 3600e3;

function TimeGrid({ days, events: all, onPickSlot, onOpen }) {
  const ref = useRef(null);
  // 20 saatten uzun pencereler (ör. günlerce süren açılış ekranı) saat
  // ızgarasını kaplamasın: üstte "tüm gün" şeridinde gösterilir.
  const events = all.filter((e) => !isLong(e));
  const long = all.filter(isLong);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 7 * HOUR_PX;
  }, []);
  const today = new Date();
  const now = new Date();
  return (
    <div className="cal-tg-wrap">
      <div className="cal-tg-head" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
        <span />
        {days.map((d) => (
          <div key={+d} className={"cal-tg-day" + (sameDay(d, today) ? " today" : "")}>
            <small>{d.toLocaleDateString("tr-TR", { weekday: "short" })}</small>
            <b>{d.getDate()}</b>
          </div>
        ))}
      </div>
      {long.length ? (
        <div className="cal-tg-allday" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)` }}>
          <span className="cal-tg-allday-l">gün boyu</span>
          {days.map((d) => {
            const s0 = dayStart(d);
            const s1 = addDays(s0, 1);
            const list = long.filter((e) => new Date(e.start) < s1 && new Date(e.end) > s0);
            return (
              <div key={+d} className="cal-tg-allday-c">
                {list.map((e, j) => <EventChip key={j} e={new Date(e.start) < s0 ? { ...e, cont: true } : e} onClick={onOpen} />)}
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="cal-tg" ref={ref}>
        <div className="cal-tg-grid" style={{ gridTemplateColumns: `52px repeat(${days.length}, 1fr)`, height: 24 * HOUR_PX }}>
          <div className="cal-tg-hours">
            {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ top: h * HOUR_PX }}>{pad(h)}:00</span>)}
          </div>
          {days.map((d) => {
            const s0 = dayStart(d);
            const s1 = addDays(s0, 1);
            const list = events.filter((e) => {
              const s = new Date(e.start);
              const en = e.end ? new Date(e.end) : s;
              return s < s1 && (en > s0 || (s >= s0 && s < s1));
            });
            return (
              <div
                key={+d}
                className="cal-tg-col"
                onClick={(ev) => {
                  const y = ev.clientY - ev.currentTarget.getBoundingClientRect().top;
                  const mins = Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR_PX * 2) * 30));
                  onPickSlot(new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(mins / 60), mins % 60));
                }}
              >
                {Array.from({ length: 24 }, (_, h) => <div key={h} className="cal-tg-slot" style={{ top: h * HOUR_PX, height: HOUR_PX }} />)}
                {sameDay(d, now) ? <div className="cal-now" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR_PX }} /> : null}
                {list.map((e, j) => {
                  const s = new Date(Math.max(new Date(e.start), s0));
                  const en = e.end ? new Date(Math.min(new Date(e.end), s1)) : null;
                  const top = ((s - s0) / 3600e3) * HOUR_PX;
                  const h = en ? Math.max(22, ((en - s) / 3600e3) * HOUR_PX) : 22;
                  return (
                    <div key={j} className="cal-tg-ev" style={{ top, height: h, left: `${(j % 3) * 6}px` }}>
                      <EventChip e={e} onClick={onOpen} />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- tür seçici
function KindPicker({ at, onPick, onCancel }) {
  return (
    <section className="content-section">
      <button type="button" className="sm-back" onClick={onCancel}>← Takvime dön</button>
      <h2 style={{ margin: "0 0 4px" }}>Ne eklemek istiyorsun?</h2>
      {at ? <p className="hint" style={{ marginTop: 0 }}>📅 {fmtDay(at)} · {fmtTime(at)}</p> : null}
      <div className="cal-kinds">
        {ADDABLE.map((k) => (
          <button key={k} type="button" className={`cal-kind cal-k-${k}`} onClick={() => onPick(k)}>
            <span className="cal-kind-ic">{KINDS[k].ic}</span>
            <b>{KINDS[k].label}</b>
            <span>{KINDS[k].desc}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------- düzenleyici
function Editor({ ed, setEd, onClose, onSaved, blogPosts }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { kind, data, when, isNew } = ed;
  const k = KINDS[kind];
  const setData = (patch) => setEd((e) => ({ ...e, data: { ...e.data, ...patch } }));
  const setWhen = (fn) => setEd((e) => ({ ...e, when: typeof fn === "function" ? fn(e.when) : fn }));
  const readOnly = ed.readOnly;

  const save = async () => {
    const err = validateWhen(when, kind);
    if (err) return toast.error(err);
    setBusy(true);
    try {
      if (kind === "notification") await saveNotification(ed);
      else if (kind === "splash") await saveSplash(ed);
      else if (kind === "blog") await saveBlog(ed);
      else await saveHomeItem(ed);
      toast.success(isNew ? "Takvime eklendi ✓" : "Güncellendi ✓");
      onSaved();
    } catch (e) {
      toast.error(e.message || "Kaydedilemedi");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const q = {
      notification: ed.data.recurrence ? "Tekrarlayan bildirim planı sonlandırılsın mı? (Gönderilmişler geçmişte kalır)" : "Zamanlanmış bildirim iptal edilsin mi?",
      splash: "Açılış ekranı etkinliği silinsin mi? Şu an yayındaysa eski açılış ekranı hemen geri gelir.",
      carousel: "Bu fırsat kartı TAMAMEN silinsin mi? (İçerik › Fırsatlar'dan da kalkar)",
      posters: "Bu hikâye kartı TAMAMEN silinsin mi? (İçerik › Hikâyeler'den de kalkar)",
      blog: "Yazı yayından alınıp pasife çevrilsin mi? (Yazı silinmez)",
    }[kind];
    if (!window.confirm(q)) return;
    setBusy(true);
    try {
      if (kind === "notification") {
        const { error } = await supabase.rpc("content_calendar_notification_cancel", ed.isSeries ? { p_id: null, p_series: ed.id } : { p_id: ed.id, p_series: null });
        if (error) throw error;
      } else if (kind === "splash") {
        const { error } = await supabase.rpc("content_calendar_event_delete", { p_id: ed.id });
        if (error) throw error;
      } else if (kind === "blog") {
        const { error } = await supabase.rpc("content_calendar_post_unpublish", { p_post: data.post_id });
        if (error) throw error;
      } else {
        const { error } = await supabase.rpc("content_calendar_item_delete", { p_kind: kind, p_id: data.id });
        if (error) throw error;
      }
      toast.success("Kaldırıldı");
      onSaved();
    } catch (e) {
      toast.error(e.message || "Kaldırılamadı");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="content-section">
      <button type="button" className="sm-back" onClick={onClose}>← Takvime dön</button>
      <div className="cal-ed-head">
        <span className={`cal-kind-ic cal-k-${kind}`}>{k.ic}</span>
        <div>
          <h2 style={{ margin: 0 }}>{readOnly ? k.label : isNew ? `Yeni ${k.label.toLowerCase()}` : `${k.label} düzenle`}</h2>
          {!isNew && ed.isSeries ? <span className="field-hint">🔁 Tekrarlayan seri — değişiklik TÜM tekrarlara uygulanır.</span> : null}
        </div>
      </div>

      {readOnly ? (
        <div className="cal-ro">
          <p><b>{data.title}</b></p>
          {data.message ? <p>{data.message}</p> : null}
          <p className="field-hint">{fmtDay(new Date(ed.at))} · {fmtTime(new Date(ed.at))} — gönderildi.</p>
          <Link className="btn-secondary" to="/bildirim-gonder">Bildirim geçmişi →</Link>
        </div>
      ) : (
        <>
          <div className="cal-step"><span className="sm-step">1</span>İçerik</div>
          {kind === "notification" ? (
            <>
              <Field label="Başlık *"><input value={data.title || ""} maxLength={65} onChange={(e) => setData({ title: e.target.value })} placeholder="Yılbaşı menüsü yayında ☕" /></Field>
              <Field label="Mesaj *"><textarea rows={3} value={data.message || ""} maxLength={240} onChange={(e) => setData({ message: e.target.value })} /></Field>
              <ImagePick value={data.image} onChange={(v) => setData({ image: v })} folder="notifications" label="Görsel (isteğe bağlı)" aspect="2 / 1" />
              {data.image ? <button type="button" className="btn-secondary" style={{ alignSelf: "flex-start", marginTop: -6, marginBottom: 10 }} onClick={() => setData({ image: "" })}>Görseli kaldır</button> : null}
              <p className="field-hint">
                Kitle: <b>{!data.segment || data.segment === "all" ? "Herkes" : `Segment: ${data.segment}`}</b>. Hedefli kitle için{" "}
                <Link to="/bildirim-gonder">Bildirim Gönder</Link> sayfasını kullan; orada zamanladığın bildirimler de bu takvimde görünür.
              </p>
              <EnToggle>
                <Field label="Başlık (EN)"><input value={data.title_en || ""} maxLength={65} onChange={(e) => setData({ title_en: e.target.value })} /></Field>
                <Field label="Mesaj (EN)" hint="İngilizce push ancak başlık VE mesaj birlikte doluysa gider (yalnız tekrarlayan planlarda; tek seferlik bildirim herkese Türkçe gider)."><textarea rows={2} value={data.message_en || ""} maxLength={240} onChange={(e) => setData({ message_en: e.target.value })} /></Field>
              </EnToggle>
            </>
          ) : null}

          {kind === "splash" ? (
            <>
              <ImagePick value={data.image_url} onChange={(v) => setData({ image_url: v })} folder="home" aspect="9 / 16" label="Açılış görseli *" />
              <div className="cal-when-row">
                <Field label="Zemin rengi">
                  <input type="color" value={data.background_color || "#FFFFFF"} onChange={(e) => setData({ background_color: e.target.value.toUpperCase() })} style={{ height: 40, padding: 2 }} />
                </Field>
                <Field label="Süre (sn)">
                  <input type="number" min={1} max={10} step={0.5} value={(data.duration_ms || 5000) / 1000} onChange={(e) => setData({ duration_ms: Math.round(Math.max(1, Math.min(10, Number(e.target.value) || 5)) * 1000) })} />
                </Field>
              </div>
              <Field label="Etiket (yalnız panelde)"><input value={data.title || ""} maxLength={120} onChange={(e) => setData({ title: e.target.value })} placeholder="Yılbaşı açılışı" /></Field>
              <p className="field-hint">Süre bitince açılış ekranı kendiliğinden eski hâline döner. Çakışan etkinliklerde en son kaydedilen geçerli olur.</p>
            </>
          ) : null}

          {kind === "carousel" || kind === "posters" ? (
            <>
              <ImagePick value={data.image} onChange={(v) => setData({ image: v })} folder={kind === "carousel" ? "offers" : "stories"} label="Görsel * (16:9 — kartın kendisi)" />
              {/* Serenity: offers/stories tek dillidir (EN alanı yok); başlık zorunlu. */}
              <Field label="Başlık *"><input value={data.title || ""} maxLength={kind === "carousel" ? 80 : 60} onChange={(e) => setData({ title: e.target.value })} /></Field>
              {kind === "carousel" ? (
                <>
                  <Field label="Rozet"><input value={data.subtitle || ""} maxLength={48} onChange={(e) => setData({ subtitle: e.target.value })} placeholder="%20 indirim" /></Field>
                  <Field label="Detay metni"><textarea rows={3} value={data.text || ""} maxLength={120} onChange={(e) => setData({ text: e.target.value })} /></Field>
                </>
              ) : (
                <>
                  <Field label="Üst etiket"><input value={data.subtitle || ""} maxLength={30} onChange={(e) => setData({ subtitle: e.target.value })} placeholder="Yeni" /></Field>
                  <Field label="Dokununca açılan Journal yazısı" hint="Boşsa hikâye kartı yalnız görseldir.">
                    <select
                      className="filter-select"
                      value={data.post_id || ""}
                      onChange={(e) => {
                        const p = blogPosts.find((x) => x.id === e.target.value);
                        setData({ post_id: e.target.value, post_title: p?.title || "" });
                      }}
                    >
                      <option value="">— Yazı yok —</option>
                      {blogPosts.map((p) => (
                        <option key={p.id} value={p.id}>{p.title}</option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
            </>
          ) : null}

          {kind === "blog" ? (
            <>
              <Field label="Yazı *" hint="Önce İçerik › Journal'da yazıyı hazırla (pasif olarak kaydet), sonra burada yayın zamanını seç.">
                <select
                  className="filter-select"
                  value={data.post_id || ""}
                  onChange={(e) => {
                    const p = blogPosts.find((x) => x.id === e.target.value);
                    setData({ post_id: e.target.value, post: p || null });
                  }}
                >
                  <option value="">— Yazı seç —</option>
                  {blogPosts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} · {p.is_active ? (p.published_at && Date.parse(p.published_at) > Date.now() ? "zamanlı" : "yayında") : "taslak"}
                    </option>
                  ))}
                </select>
              </Field>
              <Link to="/icerik?tab=journal" className="field-hint">+ Yeni yazı yaz (Journal sekmesi) →</Link>
            </>
          ) : null}

          <div className="cal-step" style={{ marginTop: 16 }}><span className="sm-step">2</span>Ne zaman?</div>
          <WhenEditor kind={kind} when={when} setWhen={setWhen} />

          <div className="sm-savebar">
            {!isNew ? (
              <button type="button" className="btn-secondary" style={{ marginRight: "auto", color: "var(--danger)" }} onClick={remove} disabled={busy}>
                {kind === "blog" ? "Yayından al" : kind === "notification" ? "İptal et" : "Sil"}
              </button>
            ) : null}
            <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Vazgeç</button>
            <button type="button" className="btn-primary" onClick={save} disabled={busy}>
              {busy ? "Kaydediliyor…" : isNew ? "Takvime ekle" : "Kaydet"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------- kaydetme
// Serenity: her tür kendi RPC'siyle (yetki + doğrulama sunucuda, _need()).
async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

async function saveNotification(ed) {
  const { data, when } = ed;
  if (!data.title?.trim() || !data.message?.trim()) throw new Error("Başlık ve mesaj zorunlu");
  const start = combine(when.date, when.time);
  let recurrence = null;
  if (when.repeat !== "none") {
    recurrence = { freq: when.repeat, time: when.time, start: when.date };
    if (when.repeat === "weekly") recurrence.days = when.days?.length ? when.days : [isoDow(start)];
    if (when.repeat === "monthly") recurrence.day = start.getDate();
    if (when.repeat === "yearly") Object.assign(recurrence, { month: start.getMonth() + 1, day: start.getDate() });
    if (when.until) recurrence.until = when.until;
    if (ed.data.recurrence?.count) recurrence.count = ed.data.recurrence.count;
  }
  // Tek seferlik: notifications satırı (Bildirim Gönder'de kurulmuş hedef kitle korunur).
  // Tekrarlı: content_notification_series (sıradaki tur ~10 dk önce zamanlanmış bildirime döner).
  await rpc("content_calendar_notification_save", {
    p: {
      id: ed.isNew || ed.isSeries ? null : ed.id,
      series_id: !ed.isNew && ed.isSeries ? ed.id : null,
      title: data.title.trim(),
      body: data.message.trim(),
      image_url: data.image || null,
      title_en: data.title_en?.trim() || null,
      body_en: data.message_en?.trim() || null,
      send_at: recurrence ? null : start.toISOString(),
      recurrence,
    },
  });
}

async function saveSplash(ed) {
  const { data, when } = ed;
  if (!data.image_url) throw new Error("Açılış görseli seç");
  const { error } = await supabase.rpc("content_calendar_event_save", {
    p_event: {
      id: ed.isNew ? null : ed.id,
      kind: "splash",
      title: data.title || "",
      starts_at: combine(when.date, when.time).toISOString(),
      ends_at: combine(when.endDate, when.endTime).toISOString(),
      repeat: when.repeat === "none" ? null : { freq: when.repeat, until: when.until || null },
      payload: { image_url: data.image_url, background_color: data.background_color || null, duration_ms: data.duration_ms || null },
    },
  });
  if (error) throw error;
}

// Editör verisi (Koordinat biçimi: image / subtitle / text) ↔ Serenity offers / stories satırı.
const fromRow = (it) => ({ id: it.id, image: it.image_url || "", title: it.title || "", subtitle: it.eyebrow || "", text: it.text || "", post_id: it.post_id || "", highlight: !!it.highlight });

async function saveHomeItem(ed) {
  const { kind, data, when } = ed;
  if (!data.image) throw new Error("Görsel zorunlu");
  if (!data.title?.trim()) throw new Error("Başlık zorunlu");
  await rpc("content_calendar_item_save", {
    p: {
      kind,
      id: ed.isNew ? null : data.id,
      data: {
        image_url: data.image,
        title: data.title.trim(),
        eyebrow: data.subtitle?.trim() || null,
        text: kind === "carousel" ? data.text?.trim() || "" : undefined,
        post_id: kind === "posters" ? data.post_id || null : undefined,
        highlight: kind === "carousel" ? !!data.highlight : undefined,
      },
      starts_at: combine(when.date, when.time).toISOString(),
      ends_at: when.hasEnd ? combine(when.endDate, when.endTime).toISOString() : null,
      repeat: when.repeat !== "none" ? (when.until ? { freq: when.repeat, until: when.until } : { freq: when.repeat }) : null,
    },
  });
}

async function saveBlog(ed) {
  const { data, when } = ed;
  if (!data.post_id) throw new Error("Bir yazı seç");
  await rpc("content_calendar_post_schedule", {
    p_post: data.post_id,
    p_publish: combine(when.date, when.time).toISOString(),
    p_unpublish: when.hasEnd ? combine(when.endDate, when.endTime).toISOString() : null,
  });
}

function newEditor(kind, at) {
  const data =
    kind === "notification" ? { title: "", message: "" }
      : kind === "splash" ? { image_url: "", background_color: "#FFFFFF", duration_ms: 5000, title: "" }
        : kind === "carousel" ? { id: null, image: "", title: "", subtitle: "", text: "" }
          : kind === "posters" ? { id: null, image: "", title: "", subtitle: "", post_id: "" }
            : { post_id: "", post: null };
  return { kind, isNew: true, data, when: emptyWhen(at, kind) };
}

// ------------------------------------------------------------- ana bileşen
export default function ContentCalendarModule() {
  const toast = useToast();
  const [view, setView] = useState("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [events, setEvents] = useState(null);
  const [denied, setDenied] = useState(false);
  const [hidden, setHidden] = useState(() => new Set());
  const [picker, setPicker] = useState(null); // { at }
  const [ed, setEd] = useState(null);
  const [blogPosts, setBlogPosts] = useState([]);
  const [live, setLive] = useState(null);

  const [from, to] = useMemo(() => rangeFor(view, cursor), [view, cursor]);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("content_calendar_range", { p_from: from.toISOString(), p_to: to.toISOString() });
    if (error) {
      if (/Yetkisiz/.test(error.message)) setDenied(true);
      else toastRef.current.error("Takvim yüklenemedi: " + error.message);
      setEvents([]);
      return;
    }
    setEvents(Array.isArray(data) ? data : []);
  }, [from, to]);

  // Şu an yayında olanlar: aktif + penceresi açık fırsatlar, aktif hikâyeler; açılış ekranı
  // takvim etkinliği varsa smart.splash_live, yoksa Ayarlar › Açılış (splash).
  const loadLive = useCallback(async () => {
    const now = new Date().toISOString();
    const offersQ = supabase.from("offers").select("id, title, eyebrow, text, image_url, highlight")
      .eq("is_active", true).or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gt.${now}`)
      .order("sort").limit(20);
    const storiesQ = supabase.from("stories").select("id, title, eyebrow, image_url, post_id").eq("is_active", true).order("sort").limit(20);
    const splashQ = supabase.from("app_settings").select("key, value").in("key", ["smart.splash_live", "splash.config"]);
    const [{ data: of }, { data: st }, { data: sp }] = await Promise.all([offersQ, storiesQ, splashQ]);
    const sv = (k) => (sp || []).find((r) => r.key === k)?.value || null;
    const splash = sv("smart.splash_live") || sv("splash.config");
    setLive({ carousel: (of || []).map(fromRow), posters: (st || []).map(fromRow), splash });
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    loadLive();
  }, [loadLive]);

  const loadBlog = useCallback(async () => {
    const { data } = await supabase
      .from("posts")
      .select("id, title, excerpt, image_url, is_active, published_at")
      .order("updated_at", { ascending: false })
      .limit(100);
    setBlogPosts(data || []);
  }, []);
  useEffect(() => {
    if (ed?.kind === "blog" || ed?.kind === "posters") loadBlog();
  }, [ed?.kind, loadBlog]);

  const visible = useMemo(() => (events || []).filter((e) => !hidden.has(e.kind === "notification" ? "notification" : e.kind)), [events, hidden]);

  const step = (dir) =>
    setCursor((c) =>
      view === "month" ? new Date(c.getFullYear(), c.getMonth() + dir, 1) : addDays(c, dir * (view === "week" ? 7 : 1)),
    );
  const title =
    view === "month"
      ? cursor.toLocaleDateString("tr-TR", { month: "long", year: "numeric" })
      : view === "week"
        ? `${from.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} – ${addDays(to, -1).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" })}`
        : fmtDay(cursor, { year: "numeric" });

  const openEvent = async (e) => {
    setPicker(null);
    if (e.src === "notification_sent") {
      setEd({ kind: "notification", readOnly: true, at: e.start, data: { title: e.title, message: e.message, image: e.image }, when: whenFromWindow(e.start, null, null) });
      return;
    }
    if (e.src === "notification") {
      const p = e.plan?.payload || {};
      setEd({
        kind: "notification", id: e.id, isSeries: !!e.series,
        data: { title: p.title || "", message: p.body || "", image: p.image_url || "", title_en: p.title_en || "", message_en: p.body_en || "", segment: !p.target || p.target === "all" ? "all" : "hedefli kitle", payload: p, recurrence: e.plan?.recurrence },
        when: whenFromPlan(e.plan),
      });
      return;
    }
    if (e.src === "splash") {
      const ev = e.event;
      setEd({ kind: "splash", id: ev.id, isSeries: !!ev.repeat, data: { ...ev.payload, title: ev.title }, when: whenFromWindow(ev.starts_at, ev.ends_at, ev.repeat) });
      return;
    }
    if (e.src === "blog") {
      await loadBlog();
      const { data: post } = await supabase.from("posts").select("id, title, excerpt, image_url, is_active, published_at").eq("id", e.id).maybeSingle();
      setEd({ kind: "blog", id: e.id, data: { post_id: e.id, post }, when: { ...whenFromWindow(post?.published_at || e.start, e.end || null, null) } });
      return;
    }
    if (e.src === "home") {
      if (!KINDS[e.kind]) {
        toast.info("Bu öğe Anasayfa İçeriği sayfasında düzenlenir.");
        return;
      }
      const it = e.item || {};
      if (e.kind === "posters") await loadBlog();
      const data = fromRow(it);
      // Tekrarlı öğede tıklanan turun penceresi; yalnız kaldırma zamanı olan öğe (şu an yayında) → başlangıç "şimdi".
      const start = e.point === "unpublish" ? new Date(Math.floor(Date.now() / 60e3) * 60e3).toISOString() : e.start;
      const end = e.point === "unpublish" ? e.start : e.end || null;
      setEd({ kind: e.kind, id: it.id, isSeries: !!e.repeat, data, when: whenFromWindow(start, end, e.repeat) });
    }
  };

  const afterSave = () => {
    setEd(null);
    load();
    loadLive();
  };

  const preview = ed ? <EditorPreview ed={ed} /> : <TodayPreview events={events} live={live} />;

  let main;
  if (ed) {
    main = <Editor ed={ed} setEd={setEd} onClose={() => setEd(null)} onSaved={afterSave} blogPosts={blogPosts} />;
  } else if (picker) {
    main = (
      <KindPicker
        at={picker.at}
        onCancel={() => setPicker(null)}
        onPick={(k) => {
          setEd(newEditor(k, picker.at));
          setPicker(null);
        }}
      />
    );
  } else {
    const days = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [dayStart(cursor)];
    const counts = (events || []).reduce((m, e) => ((m[e.kind] = (m[e.kind] || 0) + 1), m), {});
    main = (
      <section className="content-section cal-section">
        <div className="cal-toolbar">
          <div className="cal-nav">
            <button type="button" className="btn-secondary" onClick={() => setCursor(new Date())}>Bugün</button>
            <button type="button" className="cal-arrow" onClick={() => step(-1)} aria-label="Önceki">‹</button>
            <button type="button" className="cal-arrow" onClick={() => step(1)} aria-label="Sonraki">›</button>
            <h2 className="cal-title">{title}</h2>
          </div>
          <div className="cal-nav">
            <div className="cal-seg" role="tablist" aria-label="Görünüm">
              {[["month", "Ay"], ["week", "Hafta"], ["day", "Gün"]].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{l}</button>
              ))}
            </div>
            <button type="button" className="btn-primary" onClick={() => setPicker({ at: null })}>+ Ekle</button>
          </div>
        </div>

        <div className="cal-legend">
          {[...ADDABLE, ...Object.keys(EXTRA)].filter((k) => ADDABLE.includes(k) || counts[k]).map((k) => (
            <button
              key={k}
              type="button"
              className={`cal-leg cal-k-${k}` + (hidden.has(k) ? " hide" : "")}
              onClick={() => setHidden((h) => {
                const n = new Set(h);
                if (n.has(k)) n.delete(k);
                else n.add(k);
                return n;
              })}
              title={hidden.has(k) ? "Göster" : "Gizle"}
            >
              <i />{kindOf(k).ic} {kindOf(k).short}{counts[k] ? ` · ${counts[k]}` : ""}
            </button>
          ))}
        </div>

        {denied ? (
          <p className="hint">Takvimi görmek için “İçerik” ya da “Kampanyalar” yetkisi gerekir.</p>
        ) : events === null ? (
          <div className="skeleton-block" style={{ height: 420 }} />
        ) : view === "month" ? (
          <MonthGrid
            cursor={cursor}
            from={from}
            events={visible}
            onOpen={openEvent}
            onPickDay={(d) => {
              let at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0);
              if (at < new Date()) {
                // Bugün 10:00 geçtiyse bir sonraki tam saat.
                at = new Date();
                at.setMinutes(0, 0, 0);
                at.setHours(at.getHours() + 1);
              }
              setPicker({ at });
            }}
          />
        ) : (
          <TimeGrid days={days} events={visible} onOpen={openEvent} onPickSlot={(at) => setPicker({ at })} />
        )}
        <p className="field-hint" style={{ marginTop: 10 }}>
          Boş bir güne ya da saate tıkla → ne ekleyeceğini seç. Etkinliğe tıkla → düzenle. 🔁 tekrarlayan, ⤓ yayından kalkış.
          Zamanlama sunucuda dakikada bir uygulanır; uygulamanın eski sürümleri de doğru içeriği görür.
        </p>
      </section>
    );
  }

  return <PreviewLayout preview={preview}>{main}</PreviewLayout>;
}
