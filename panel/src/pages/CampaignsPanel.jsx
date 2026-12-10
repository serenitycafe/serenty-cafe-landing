import { useState } from "react";
import { Megaphone } from "lucide-react";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtDateTime, fromLocalInput, ID_RE, resolveId, toLocalInput } from "../lib/format";
import { imageSrc } from "../lib/images";
import CrudSection, { IdField } from "../components/CrudSection.jsx";
import { Field, GradientField, ImageField, isHex, PageHead, Pill, Switch, Tabs } from "../components/ui.jsx";
import { useTiers } from "./Customers.jsx";

export function scheduleState(c, now = Date.now()) {
  if (!c.is_active) return { key: "off", label: "Pasif", cls: "neutral" };
  const s = c.starts_at ? new Date(c.starts_at).getTime() : 0;
  const e = c.ends_at ? new Date(c.ends_at).getTime() : null;
  if (s > now) return { key: "scheduled", label: "Planlandı", cls: "info" };
  if (e !== null && e <= now) return { key: "ended", label: "Bitti", cls: "neutral" };
  return { key: "live", label: "Yayında", cls: "ok" };
}

function DateCell({ r }) {
  return (
    <span className="dt-sub">
      {r.starts_at ? fmtDateTime(r.starts_at) : "Hemen"} →<br />
      {r.ends_at ? fmtDateTime(r.ends_at) : "süresiz"}
    </span>
  );
}

function DateFields({ d, set, prefix }) {
  return (
    <>
      <Field label="Başlangıç" id={`${prefix}-start`} hint="Boş = hemen">
        <input id={`${prefix}-start`} type="datetime-local" value={toLocalInput(d.starts_at)} onChange={(e) => set({ starts_at: fromLocalInput(e.target.value) })} />
      </Field>
      <Field label="Bitiş" id={`${prefix}-end`} hint="Boş = süresiz">
        <input id={`${prefix}-end`} type="datetime-local" value={toLocalInput(d.ends_at)} onChange={(e) => set({ ends_at: fromLocalInput(e.target.value) })} />
      </Field>
    </>
  );
}

function CampaignPreview({ c }) {
  const img = imageSrc(c);
  const [a, b] = c.colors || [];
  return (
    <div className="phone-preview" aria-label="Uygulama önizlemesi">
      <div className="pp-card">
        <div
          className="pp-media"
          style={img ? { backgroundImage: `url(${img})` } : { background: `linear-gradient(135deg, ${isHex(a) ? a : "#2D5925"}, ${isHex(b) ? b : "#193B24"})` }}
        >
          {c.badge && <span className="pp-tag">{c.badge}</span>}
        </div>
        <div className="pp-body">
          {c.eyebrow && <small>{c.eyebrow}</small>}
          <b>{c.title || "Kampanya başlığı"}</b>
          {c.text && <span>{c.text}</span>}
          {c.ends_at && <small>{fmtDateTime(c.ends_at)}’e kadar</small>}
        </div>
      </div>
      <p className="field-hint">Yaklaşık görünüm</p>
    </div>
  );
}

export default function CampaignsPanel() {
  const canEdit = useCan("campaigns", true);
  const campaigns = useCrud("campaigns", { order: [["sort", true]] });
  const offers = useCrud("offers", { order: [["sort", true]] });
  const tiers = useTiers();
  const [tab, setTab] = useState("campaigns");
  const now = Date.now();
  const campaignTitle = (id) => campaigns.rows.find((c) => c.id === id)?.title || id;
  const tierName = (id) => tiers.find((t) => t.id === id)?.name || id;

  return (
    <div className="wrap wide">
      <PageHead
        icon={Megaphone}
        title="Kampanyalar"
        sub="Kampanyalar uygulamanın vitrininde, fırsatlar ana sayfadaki “Sana özel” alanında görünür. Tarih aralığı dışındaki kayıtlar uygulamada gösterilmez."
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "campaigns", label: `Kampanyalar (${campaigns.rows.length})` },
          { key: "offers", label: `Fırsatlar (${offers.rows.length})` },
        ]}
      />

      {tab === "campaigns" && (
        <CrudSection
          title="Kampanya listesi"
          crud={campaigns}
          canEdit={canEdit}
          newLabel="Yeni kampanya"
          allowDuplicate
          rowLabel={(c) => c.title}
          deleteHint="Kampanyaya bağlı fırsatlar da silinir. Yalnız gizlemek için “Aktif”i kapat."
          columns={[
            {
              label: "Kampanya",
              render: (c) => (
                <span className="row-media">
                  {imageSrc(c) ? (
                    <img src={imageSrc(c)} alt="" />
                  ) : (
                    <span className="row-media-none" style={{ background: `linear-gradient(135deg, ${c.colors?.[0]}, ${c.colors?.[1]})` }} aria-hidden="true" />
                  )}
                  <span>
                    <b>{c.title}</b>
                    <span className="dt-sub">{c.eyebrow || c.text}</span>
                  </span>
                </span>
              ),
            },
            { label: "Tarih", render: (c) => <DateCell r={c} /> },
            {
              label: "Durum",
              render: (c) => {
                const s = scheduleState(c, now);
                return (
                  <span className="pill-row">
                    <Pill cls={s.cls}>{s.label}</Pill>
                    {c.badge && <Pill cls="accent">{c.badge}</Pill>}
                  </span>
                );
              },
            },
          ]}
          blank={() => ({
            id: "",
            eyebrow: "",
            title: "",
            text: "",
            detail: "",
            colors: ["#2D5925", "#193B24"],
            icon: "ticket-percent",
            badge: "",
            image_key: null,
            image_url: null,
            starts_at: null,
            ends_at: null,
            sort: (campaigns.rows.length + 1) * 10,
            is_active: true,
          })}
          validate={(d, { isNew }) => {
            if (!d.title.trim()) return "Başlık zorunlu.";
            if (isNew && !ID_RE(60).test(resolveId(d.id, d.title))) return "Kimlik 2–60 karakter; küçük harf, rakam ve tire.";
            if (!isHex(d.colors?.[0]) || !isHex(d.colors?.[1])) return "Renkler #RRGGBB biçiminde olmalı.";
            if (d.starts_at && d.ends_at && new Date(d.ends_at) <= new Date(d.starts_at)) return "Bitiş, başlangıçtan sonra olmalı.";
            return null;
          }}
          toDb={(d, { isNew }) => ({
            ...(isNew ? { id: resolveId(d.id, d.title) } : {}),
            eyebrow: d.eyebrow?.trim() || null,
            title: d.title.trim(),
            text: d.text || "",
            detail: d.detail || "",
            colors: d.colors.map((c) => c.toUpperCase()),
            icon: d.icon?.trim() || "ticket-percent",
            badge: d.badge?.trim() || null,
            image_key: d.image_key || null,
            image_url: d.image_url || null,
            starts_at: d.starts_at || null,
            ends_at: d.ends_at || null,
            sort: Number(d.sort) || 0,
            is_active: !!d.is_active,
          })}
          renderForm={(d, set, { isNew, readOnly }) => (
            <div className="form-with-preview">
              <div className="form-grid">
                <Field label="Üst satır" id="cp-eyebrow" hint={`Ör. “Bu hafta” (${(d.eyebrow || "").length}/48)`}>
                  <input id="cp-eyebrow" value={d.eyebrow || ""} maxLength={48} onChange={(e) => set({ eyebrow: e.target.value })} />
                </Field>
                <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} placeholder="ör. sabah-kahvesi" />
                <Field label="Başlık" id="cp-title" required className="span-2" hint={`${d.title.length}/60`}>
                  <input id="cp-title" value={d.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="Kısa metin" id="cp-text" className="span-2" hint={`Kartta görünür (${(d.text || "").length}/160)`}>
                  <textarea id="cp-text" rows={2} maxLength={160} value={d.text || ""} onChange={(e) => set({ text: e.target.value })} />
                </Field>
                <Field label="Detay" id="cp-detail" className="span-2" hint={`Kampanya sayfasında görünür (${(d.detail || "").length}/1200)`}>
                  <textarea id="cp-detail" rows={4} maxLength={1200} value={d.detail || ""} onChange={(e) => set({ detail: e.target.value })} />
                </Field>
                <div className="span-2">
                  <ImageField
                    url={d.image_url}
                    imageKey={d.image_key}
                    onUrl={(u) => set({ image_url: u })}
                    onKey={(k) => set({ image_key: k })}
                    module="campaigns"
                    recordId={d.id || resolveId("", d.title)}
                    disabled={readOnly}
                  />
                </div>
                <div className="field span-2">
                  <span className="field-label">Kart renkleri (görsel yoksa degrade)</span>
                  <GradientField idPrefix="cp-col" value={d.colors} onChange={(v) => set({ colors: v })} disabled={readOnly} />
                </div>
                <Field label="Rozet" id="cp-badge" hint="Ör. %15, YENİ (en fazla 12)">
                  <input id="cp-badge" value={d.badge || ""} maxLength={12} onChange={(e) => set({ badge: e.target.value })} />
                </Field>
                <Field label="İkon" id="cp-icon" hint="Uygulamadaki ikon adı (ör. ticket-percent, coffee)">
                  <input id="cp-icon" value={d.icon || ""} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
                </Field>
                <DateFields d={d} set={set} prefix="cp" />
                <Field label="Sıra" id="cp-sort">
                  <input id="cp-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
                </Field>
                <div className="align-end">
                  <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
                </div>
              </div>
              <CampaignPreview c={d} />
            </div>
          )}
        />
      )}

      {tab === "offers" && (
        <CrudSection
          title="Fırsatlar"
          sub="Başlıkta {ad} yazarsan uygulama müşterinin adını koyar (ör. “{ad}, sabah kahven %15 indirimli”)."
          crud={offers}
          canEdit={canEdit}
          newLabel="Yeni fırsat"
          allowDuplicate
          rowLabel={(o) => o.title}
          columns={[
            {
              label: "Fırsat",
              render: (o) => (
                <span className="row-media">
                  {imageSrc(o) ? <img src={imageSrc(o)} alt="" /> : <span className="row-media-none" aria-hidden="true" />}
                  <span>
                    <b>{o.title}</b>
                    <span className="dt-sub">{o.text}</span>
                  </span>
                </span>
              ),
            },
            { label: "Kampanya", render: (o) => (o.campaign_id ? campaignTitle(o.campaign_id) : "—") },
            { label: "Seviye", render: (o) => (o.min_tier ? `${tierName(o.min_tier)} ve üstü` : "Herkes") },
            { label: "Tarih", render: (o) => <DateCell r={o} /> },
            {
              label: "Durum",
              render: (o) => {
                const s = scheduleState(o, now);
                return (
                  <span className="pill-row">
                    <Pill cls={s.cls}>{s.label}</Pill>
                    {o.highlight && <Pill cls="accent">Sana özel</Pill>}
                  </span>
                );
              },
            },
          ]}
          blank={() => ({
            id: "",
            campaign_id: null,
            eyebrow: "",
            title: "",
            text: "",
            expires_label: "",
            highlight: false,
            min_tier: null,
            image_key: null,
            image_url: null,
            starts_at: null,
            ends_at: null,
            sort: (offers.rows.length + 1) * 10,
            is_active: true,
          })}
          validate={(d, { isNew }) => {
            if (!d.title.trim()) return "Başlık zorunlu.";
            if (isNew && !ID_RE(60).test(resolveId(d.id, d.title.replace(/\{ad\}/g, "")))) return "Kimlik 2–60 karakter; küçük harf, rakam ve tire.";
            if (d.starts_at && d.ends_at && new Date(d.ends_at) <= new Date(d.starts_at)) return "Bitiş, başlangıçtan sonra olmalı.";
            return null;
          }}
          toDb={(d, { isNew }) => ({
            ...(isNew ? { id: resolveId(d.id, d.title.replace(/\{ad\}/g, "")) } : {}),
            campaign_id: d.campaign_id || null,
            eyebrow: d.eyebrow?.trim() || null,
            title: d.title.trim(),
            text: d.text || "",
            expires_label: d.expires_label?.trim() || null,
            highlight: !!d.highlight,
            min_tier: d.min_tier || null,
            image_key: d.image_key || null,
            image_url: d.image_url || null,
            starts_at: d.starts_at || null,
            ends_at: d.ends_at || null,
            sort: Number(d.sort) || 0,
            is_active: !!d.is_active,
          })}
          renderForm={(d, set, { isNew, readOnly }) => (
            <div className="form-grid">
              <Field label="Üst satır" id="of-eyebrow" hint={`${(d.eyebrow || "").length}/48`}>
                <input id="of-eyebrow" value={d.eyebrow || ""} maxLength={48} onChange={(e) => set({ eyebrow: e.target.value })} />
              </Field>
              <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} placeholder="ör. sabah-indirimi" />
              <Field label="Başlık" id="of-title" required className="span-2" hint={`{ad} = müşterinin adı (${d.title.length}/80)`}>
                <input id="of-title" value={d.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="{ad}, sabah kahven %15 indirimli" />
              </Field>
              <Field label="Metin" id="of-text" className="span-2" hint={`${(d.text || "").length}/120`}>
                <textarea id="of-text" rows={2} maxLength={120} value={d.text || ""} onChange={(e) => set({ text: e.target.value })} />
              </Field>
              <Field label="Süre etiketi" id="of-exp" hint="Ör. “Bugün 11:00’e kadar” (en fazla 40)">
                <input id="of-exp" value={d.expires_label || ""} maxLength={40} onChange={(e) => set({ expires_label: e.target.value })} />
              </Field>
              <Field label="Bağlı kampanya" id="of-camp" hint="Dokununca açılacak kampanya">
                <select id="of-camp" value={d.campaign_id || ""} onChange={(e) => set({ campaign_id: e.target.value || null })}>
                  <option value="">Yok</option>
                  {campaigns.rows.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="En düşük seviye" id="of-tier" hint="Bu seviye ve üstündekiler görür">
                <select id="of-tier" value={d.min_tier || ""} onChange={(e) => set({ min_tier: e.target.value || null })}>
                  <option value="">Herkes</option>
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.min_coffee}+ kahve)
                    </option>
                  ))}
                </select>
              </Field>
              <div className="align-end">
                <Switch label="“Sana özel” vurgusu" desc="Kartı altın çerçeveyle öne çıkarır" checked={d.highlight} onChange={(v) => set({ highlight: v })} />
              </div>
              <div className="span-2">
                <ImageField
                  url={d.image_url}
                  imageKey={d.image_key}
                  onUrl={(u) => set({ image_url: u })}
                  onKey={(k) => set({ image_key: k })}
                  module="campaigns"
                  recordId={d.id || resolveId("", d.title.replace(/\{ad\}/g, ""))}
                  disabled={readOnly}
                />
              </div>
              <DateFields d={d} set={set} prefix="of" />
              <Field label="Sıra" id="of-sort">
                <input id="of-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
              </Field>
              <div className="align-end">
                <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
              </div>
            </div>
          )}
        />
      )}
    </div>
  );
}
