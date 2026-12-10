import { ArrowDown, ArrowUp, Heading2, Pilcrow, Plus, Quote, Trash2 } from "lucide-react";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtDate, fromLocalInput, ID_RE, resolveId, toLocalInput } from "../lib/format";
import { imageSrc } from "../lib/images";
import CrudSection, { ActivePill, IdField } from "../components/CrudSection.jsx";
import { Field, ImageField, PageHead, Pill, Switch } from "../components/ui.jsx";

/* ---------- Yazı gövdesi: ["paragraf", {h:"ara başlık"}, {quote:"alıntı"}] ---------- */

const blockType = (b) => (typeof b === "string" ? "p" : b && typeof b === "object" && "h" in b ? "h" : b && typeof b === "object" && "quote" in b ? "quote" : "p");
const blockText = (b) => (typeof b === "string" ? b : b?.h ?? b?.quote ?? "");
const makeBlock = (type, text) => (type === "h" ? { h: text } : type === "quote" ? { quote: text } : text);
const BLOCK_META = {
  p: { label: "Paragraf", icon: Pilcrow, rows: 4 },
  h: { label: "Ara başlık", icon: Heading2, rows: 1 },
  quote: { label: "Alıntı", icon: Quote, rows: 2 },
};

function BodyEditor({ value, onChange, disabled }) {
  const blocks = Array.isArray(value) ? value : [];
  const update = (i, b) => onChange(blocks.map((x, j) => (j === i ? b : x)));
  const remove = (i) => onChange(blocks.filter((_, j) => j !== i));
  const move = (i, d) => {
    const n = [...blocks];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x);
    onChange(n);
  };
  const add = (type) => onChange([...blocks, makeBlock(type, "")]);

  return (
    <div className="block-editor">
      {!blocks.length && <p className="field-hint">Henüz içerik yok. Aşağıdan paragraf, ara başlık ya da alıntı ekle.</p>}
      {blocks.map((b, i) => {
        const t = blockType(b);
        const M = BLOCK_META[t];
        const id = `blk-${i}`;
        return (
          <div key={i} className={`block-row block-${t}`}>
            <div className="block-head">
              <label htmlFor={id} className="block-kind">
                <M.icon size={14} aria-hidden="true" /> {M.label}
              </label>
              <select aria-label="Blok türü" value={t} disabled={disabled} onChange={(e) => update(i, makeBlock(e.target.value, blockText(b)))}>
                {Object.entries(BLOCK_META).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
              <span className="push-right" />
              <button type="button" className="icon-btn" aria-label="Yukarı taşı" disabled={disabled || i === 0} onClick={() => move(i, -1)}>
                <ArrowUp size={14} />
              </button>
              <button type="button" className="icon-btn" aria-label="Aşağı taşı" disabled={disabled || i === blocks.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown size={14} />
              </button>
              <button type="button" className="icon-btn danger" aria-label="Bloğu sil" disabled={disabled} onClick={() => remove(i)}>
                <Trash2 size={14} />
              </button>
            </div>
            {t === "h" ? (
              <input id={id} value={blockText(b)} maxLength={120} disabled={disabled} onChange={(e) => update(i, makeBlock(t, e.target.value))} />
            ) : (
              <textarea id={id} rows={M.rows} value={blockText(b)} disabled={disabled} onChange={(e) => update(i, makeBlock(t, e.target.value))} />
            )}
          </div>
        );
      })}
      {!disabled && (
        <div className="block-add">
          {Object.entries(BLOCK_META).map(([k, m]) => (
            <button key={k} type="button" className="mini-btn" onClick={() => add(k)}>
              <Plus size={13} aria-hidden="true" /> {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const estimateMinutes = (blocks) => {
  const words = (blocks || []).map(blockText).join(" ").split(/\s+/).filter(Boolean).length;
  return Math.min(60, Math.max(1, Math.round(words / 200)));
};

/* ---------- Sayfa ---------- */

export default function ContentPanel({ section = "posts" }) {
  const canEdit = useCan("content", true);
  const posts = useCrud("posts", { order: [["sort", true], ["published_at", false]] });
  const stories = useCrud("stories", { order: [["sort", true]] });
  const tab = section;
  const postTitle = (id) => posts.rows.find((p) => p.id === id)?.title || id;

  return (
    <div className="wrap wide">
      <PageHead
        title={tab === "posts" ? "Serenity Journal" : "Hikâyeler"}
        sub={tab === "posts" ? "Uygulamadaki Journal yazıları." : "Ana sayfanın üstündeki hikâye halkaları; bir yazıya bağlanabilir."}
      />
      {tab === "posts" && (
        <CrudSection
          title="Journal yazıları"
          crud={posts}
          canEdit={canEdit}
          newLabel="Yeni yazı"
          allowDuplicate
          modalSize="xl"
          rowLabel={(p) => p.title}
          deleteHint="Bu yazıya bağlı hikâyelerin bağlantısı kaldırılır."
          columns={[
            {
              label: "Yazı",
              render: (p) => (
                <span className="row-media">
                  {imageSrc(p) ? <img src={imageSrc(p)} alt="" /> : <span className="row-media-none" aria-hidden="true" />}
                  <span>
                    <b>{p.title}</b>
                    <span className="dt-sub clamp-2">{p.excerpt}</span>
                  </span>
                </span>
              ),
            },
            { label: "Kategori", render: (p) => p.category },
            { label: "Yazar", render: (p) => <span className="dt-sub">{p.author}{p.author_role ? ` · ${p.author_role}` : ""}</span> },
            { label: "Yayın", className: "nowrap", render: (p) => fmtDate(p.published_at) },
            {
              label: "Durum",
              render: (p) => (
                <span className="pill-row">
                  <ActivePill active={p.is_active} />
                  {p.featured && <Pill cls="accent">Öne çıkan</Pill>}
                  {new Date(p.published_at) > new Date() && <Pill cls="info">Planlandı</Pill>}
                </span>
              ),
            },
          ]}
          blank={() => ({
            id: "",
            category: "Serenity",
            title: "",
            excerpt: "",
            author: "Serenity Mutfağı",
            author_role: "",
            minutes: 3,
            body: [""],
            image_key: null,
            image_url: null,
            featured: false,
            published_at: new Date().toISOString(),
            sort: (posts.rows.length + 1) * 10,
            is_active: true,
          })}
          validate={(d, { isNew }) => {
            if (!d.title.trim()) return "Başlık zorunlu.";
            if (isNew && !ID_RE(60).test(resolveId(d.id, d.title))) return "Kimlik 2–60 karakter; küçük harf, rakam ve tire.";
            if (!(Number(d.minutes) >= 1 && Number(d.minutes) <= 60)) return "Okuma süresi 1–60 dakika olmalı.";
            if (!d.published_at) return "Yayın tarihi zorunlu.";
            return null;
          }}
          toDb={(d, { isNew }) => ({
            ...(isNew ? { id: resolveId(d.id, d.title) } : {}),
            category: d.category?.trim() || "Serenity",
            title: d.title.trim(),
            excerpt: d.excerpt || "",
            author: d.author?.trim() || "Serenity Mutfağı",
            author_role: d.author_role?.trim() || null,
            minutes: Math.round(Number(d.minutes)),
            body: (d.body || []).filter((b) => blockText(b).trim()).map((b) => makeBlock(blockType(b), blockText(b).trim())),
            image_key: d.image_key || null,
            image_url: d.image_url || null,
            featured: !!d.featured,
            published_at: d.published_at,
            sort: Number(d.sort) || 0,
            is_active: !!d.is_active,
          })}
          renderForm={(d, set, { isNew, readOnly }) => (
            <div className="form-grid">
              <Field label="Başlık" id="po-title" required className="span-2" hint={`${d.title.length}/120`}>
                <input id="po-title" value={d.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} placeholder="ör. evde-v60" />
              <Field label="Kategori" id="po-cat" hint="Ör. Demleme, Barista notları, Etkinlik">
                <input id="po-cat" value={d.category} maxLength={30} onChange={(e) => set({ category: e.target.value })} />
              </Field>
              <Field label="Özet" id="po-exc" className="span-2" hint={`${(d.excerpt || "").length}/240`}>
                <textarea id="po-exc" rows={2} maxLength={240} value={d.excerpt} onChange={(e) => set({ excerpt: e.target.value })} />
              </Field>
              <Field label="Yazar" id="po-author">
                <input id="po-author" value={d.author} maxLength={60} onChange={(e) => set({ author: e.target.value })} />
              </Field>
              <Field label="Yazarın unvanı" id="po-role">
                <input id="po-role" value={d.author_role || ""} maxLength={60} onChange={(e) => set({ author_role: e.target.value })} placeholder="Baş barista" />
              </Field>
              <div className="span-2">
                <ImageField
                  url={d.image_url}
                  imageKey={d.image_key}
                  onUrl={(u) => set({ image_url: u })}
                  onKey={(k) => set({ image_key: k })}
                  module="content"
                  recordId={d.id || resolveId("", d.title)}
                  disabled={readOnly}
                />
              </div>
              <div className="field span-2">
                <span className="field-label">Yazı içeriği</span>
                <BodyEditor value={d.body} onChange={(v) => set({ body: v })} disabled={readOnly} />
              </div>
              <Field label="Okuma süresi (dk)" id="po-min" hint={`Tahmini: ${estimateMinutes(d.body)} dk`}>
                <input id="po-min" type="number" min={1} max={60} value={d.minutes} onChange={(e) => set({ minutes: e.target.value })} />
              </Field>
              <Field label="Yayın tarihi" id="po-pub" hint="İleri bir tarih seçersen o zamana kadar görünmez.">
                <input id="po-pub" type="datetime-local" value={toLocalInput(d.published_at)} onChange={(e) => set({ published_at: fromLocalInput(e.target.value) })} />
              </Field>
              <Field label="Sıra" id="po-sort">
                <input id="po-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
              </Field>
              <div className="span-2 switch-grid">
                <Switch label="Öne çıkan" desc="Journal’ın en üstünde büyük kart" checked={d.featured} onChange={(v) => set({ featured: v })} />
                <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
              </div>
            </div>
          )}
        />
      )}

      {tab === "stories" && (
        <CrudSection
          title="Hikâyeler"
          sub="Ana sayfanın üstündeki yuvarlak hikâyeler. Bir yazıya bağlanırsa dokununca o yazı açılır."
          crud={stories}
          canEdit={canEdit}
          newLabel="Yeni hikâye"
          modalSize="md"
          rowLabel={(s) => s.title}
          columns={[
            {
              label: "Hikâye",
              render: (s) => (
                <span className="row-media round">
                  {imageSrc(s) ? <img src={imageSrc(s)} alt="" /> : <span className="row-media-none" aria-hidden="true" />}
                  <span>
                    <b>{s.title}</b>
                    <span className="dt-sub">{s.eyebrow}</span>
                  </span>
                </span>
              ),
            },
            { label: "Yazı", render: (s) => (s.post_id ? postTitle(s.post_id) : "—") },
            { label: "Durum", render: (s) => <ActivePill active={s.is_active} /> },
          ]}
          blank={() => ({ id: "", eyebrow: "", title: "", post_id: null, image_key: null, image_url: null, sort: (stories.rows.length + 1) * 10, is_active: true })}
          validate={(d, { isNew }) => {
            if (!d.title.trim()) return "Başlık zorunlu.";
            if (isNew && !ID_RE(60).test(resolveId(d.id, d.title))) return "Kimlik 2–60 karakter; küçük harf, rakam ve tire.";
            return null;
          }}
          toDb={(d, { isNew }) => ({
            ...(isNew ? { id: resolveId(d.id, d.title) } : {}),
            eyebrow: d.eyebrow?.trim() || null,
            title: d.title.trim(),
            post_id: d.post_id || null,
            image_key: d.image_key || null,
            image_url: d.image_url || null,
            sort: Number(d.sort) || 0,
            is_active: !!d.is_active,
          })}
          renderForm={(d, set, { isNew, readOnly }) => (
            <div className="form-stack">
              <Field label="Üst satır" id="st-eyebrow" hint={`${(d.eyebrow || "").length}/30`}>
                <input id="st-eyebrow" value={d.eyebrow || ""} maxLength={30} onChange={(e) => set({ eyebrow: e.target.value })} />
              </Field>
              <Field label="Başlık" id="st-title" required hint={`${d.title.length}/60`}>
                <input id="st-title" value={d.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} placeholder="ör. yeni-kavrum" />
              <Field label="Bağlı yazı" id="st-post">
                <select id="st-post" value={d.post_id || ""} onChange={(e) => set({ post_id: e.target.value || null })}>
                  <option value="">Yok</option>
                  {posts.rows.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </Field>
              <ImageField
                url={d.image_url}
                imageKey={d.image_key}
                onUrl={(u) => set({ image_url: u })}
                onKey={(k) => set({ image_key: k })}
                module="content"
                recordId={d.id || resolveId("", d.title)}
                disabled={readOnly}
              />
              <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
            </div>
          )}
        />
      )}

    </div>
  );
}
