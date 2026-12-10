import { useState } from "react";
import { Coffee } from "lucide-react";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { fmtTL, ID_RE, resolveId } from "../lib/format";
import { imageSrc } from "../lib/images";
import { PRODUCT_ARTS } from "../lib/constants";
import CrudSection, { ActivePill, IdField } from "../components/CrudSection.jsx";
import { Field, ImageField, PageHead, Pill, Switch, TagInput } from "../components/ui.jsx";

const TAG_SUGGESTIONS = ["İmza", "Yeni", "Klasik", "Yöresel", "Huzur", "Hafta sonu", "Vegan", "Sezonluk"];
const HEX = /^#[0-9A-Fa-f]{6}$/;

export default function MenuPanel() {
  const canEdit = useCan("menu", true);
  const cats = useCrud("menu_categories", { key: "key" });
  const products = useCrud("products", { order: [["category_key", true], ["sort", true]] });
  const picks = useCrud("product_picks", { key: "product_id" });
  const [catFilter, setCatFilter] = useState("");
  const visible = catFilter ? products.rows.filter((p) => p.category_key === catFilter) : products.rows;
  const catLabel = (k) => cats.rows.find((c) => c.key === k)?.label || k;
  const product = (id) => products.rows.find((p) => p.id === id);

  return (
    <div className="wrap wide">
      <PageHead
        icon={Coffee}
        title="Menü"
        sub="Kategoriler ve ürünler uygulamadaki menüde bu sırayla görünür. Fotoğraf yoksa uygulama ürün için seçilen illüstrasyonu çizer."
      />

      <CrudSection
        title="Kategoriler"
        crud={cats}
        keyField="key"
        canEdit={canEdit}
        newLabel="Yeni kategori"
        rowLabel={(c) => c.label}
        deleteHint="İçinde ürün olan kategori silinemez; önce ürünleri taşı. Yalnız gizlemek için “Aktif”i kapat."
        columns={[
          { label: "Kategori", render: (c) => <b>{c.label}</b> },
          { label: "Anahtar", render: (c) => <code>{c.key}</code> },
          { label: "Ürün", className: "num", render: (c) => products.rows.filter((p) => p.category_key === c.key).length },
          { label: "Durum", render: (c) => <ActivePill active={c.is_active} /> },
        ]}
        blank={() => ({ key: "", label: "", sort: cats.rows.length * 10, is_active: true })}
        validate={(d, { isNew }) => {
          if (!d.label.trim()) return "Kategori adı zorunlu.";
          if (isNew && !ID_RE(30).test(resolveId(d.key, d.label, 30))) return "Anahtar 2–30 karakter; küçük harf, rakam ve tire.";
          return null;
        }}
        toDb={(d, { isNew }) => ({ ...(isNew ? { key: resolveId(d.key, d.label, 30) } : {}), label: d.label.trim(), sort: Number(d.sort) || 0, is_active: d.is_active })}
        modalSize="sm"
        renderForm={(d, set, { isNew }) => (
          <div className="form-stack">
            <Field label="Ad" id="cat-label" required>
              <input id="cat-label" value={d.label} maxLength={40} onChange={(e) => set({ label: e.target.value })} />
            </Field>
            <IdField value={d.key} onChange={(v) => set({ key: v })} isNew={isNew} max={30} label="Anahtar" placeholder="ör. soguk" />
            <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
          </div>
        )}
      />

      <CrudSection
        title="Ürünler"
        crud={products}
        rows={visible}
        canEdit={canEdit}
        sortable={!!catFilter}
        newLabel="Yeni ürün"
        allowDuplicate
        toolbar={
          <select className="filter-select" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Kategori filtresi">
            <option value="">Tüm kategoriler{canEdit ? " (sıralamak için kategori seç)" : ""}</option>
            {cats.rows.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        }
        columns={[
          {
            label: "Ürün",
            render: (p) => (
              <span className="row-media">
                {imageSrc(p) ? (
                  <img src={imageSrc(p)} alt="" />
                ) : (
                  <span className="row-media-none" style={{ background: p.tint }} aria-hidden="true">
                    ☕
                  </span>
                )}
                <span>
                  <b>{p.name}</b>
                  <span className="dt-sub clamp-2">{p.description}</span>
                </span>
              </span>
            ),
          },
          { label: "Kategori", render: (p) => catLabel(p.category_key) },
          { label: "Fiyat", className: "num", render: (p) => fmtTL(p.price) },
          {
            label: "Etiketler",
            render: (p) => (
              <span className="pill-row">
                {p.popular && <Pill cls="accent">Popüler</Pill>}
                {(p.tags || []).map((t) => (
                  <Pill key={t} cls="neutral">
                    {t}
                  </Pill>
                ))}
                {!p.is_available && <Pill cls="danger">Tükendi</Pill>}
              </span>
            ),
          },
          { label: "Durum", render: (p) => <ActivePill active={p.is_active} /> },
        ]}
        blank={() => ({
          id: "",
          category_key: catFilter || cats.rows[0]?.key || "",
          name: "",
          description: "",
          price: "",
          art: "latte",
          tint: "#C9A27A",
          tags: [],
          kcal: "",
          popular: false,
          image_key: null,
          image_url: null,
          is_available: true,
          sort: (visible.length + 1) * 10,
          is_active: true,
        })}
        validate={(d, { isNew }) => {
          if (!d.name.trim()) return "Ürün adı zorunlu.";
          if (!d.category_key) return "Kategori seç.";
          if (isNew && !ID_RE(60).test(resolveId(d.id, d.name))) return "Kimlik 2–60 karakter; küçük harf, rakam ve tire.";
          if (d.price === "" || !(Number(d.price) >= 0)) return "Geçerli bir fiyat gir.";
          if (d.kcal !== "" && d.kcal !== null && !(Number(d.kcal) >= 0 && Number(d.kcal) <= 3000)) return "Kalori 0–3000 arası olmalı.";
          if (!HEX.test(d.tint || "")) return "Ton rengi #RRGGBB biçiminde olmalı.";
          if ((d.tags || []).length > 4) return "En fazla 4 etiket.";
          return null;
        }}
        toDb={(d, { isNew }) => ({
          ...(isNew ? { id: resolveId(d.id, d.name) } : {}),
          category_key: d.category_key,
          name: d.name.trim(),
          description: d.description || "",
          price: Number(d.price),
          art: d.art,
          tint: d.tint.toUpperCase(),
          tags: (d.tags || []).slice(0, 4),
          kcal: d.kcal === "" || d.kcal === null ? null : Math.round(Number(d.kcal)),
          popular: !!d.popular,
          image_key: d.image_key || null,
          image_url: d.image_url || null,
          is_available: !!d.is_available,
          sort: Number(d.sort) || 0,
          is_active: !!d.is_active,
        })}
        renderForm={(d, set, { isNew, readOnly }) => (
          <div className="form-grid">
            <Field label="Ad" id="pr-name" required>
              <input id="pr-name" value={d.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} placeholder="ör. fistikli-latte" />
            <Field label="Kategori" id="pr-cat" required>
              <select id="pr-cat" value={d.category_key} onChange={(e) => set({ category_key: e.target.value })}>
                {cats.rows.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fiyat (₺)" id="pr-price" required>
              <input id="pr-price" type="number" min={0} step="0.5" value={d.price} onChange={(e) => set({ price: e.target.value })} />
            </Field>
            <Field label="Açıklama" id="pr-desc" className="span-2" hint={`${(d.description || "").length}/600`}>
              <textarea id="pr-desc" rows={3} maxLength={600} value={d.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <div className="span-2">
              <ImageField
                label="Ürün görseli"
                url={d.image_url}
                imageKey={d.image_key}
                onUrl={(u) => set({ image_url: u })}
                onKey={(k) => set({ image_key: k })}
                module="menu"
                recordId={d.id || resolveId("", d.name)}
                disabled={readOnly}
              />
            </div>
            <Field label="İllüstrasyon (fotoğraf yoksa)" id="pr-art">
              <select id="pr-art" value={d.art} onChange={(e) => set({ art: e.target.value })}>
                {Object.entries(PRODUCT_ARTS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ton rengi" id="pr-tint">
              <div className="color-input">
                <input type="color" aria-label="Ton rengi seç" value={HEX.test(d.tint || "") ? d.tint : "#C9A27A"} onChange={(e) => set({ tint: e.target.value.toUpperCase() })} />
                <input id="pr-tint" value={d.tint} maxLength={7} onChange={(e) => set({ tint: e.target.value })} />
              </div>
            </Field>
            <Field label="Etiketler" id="pr-tags" className="span-2" hint="En fazla 4. Ör. İmza, Yeni, Yöresel.">
              <TagInput id="pr-tags" value={d.tags || []} onChange={(v) => set({ tags: v.slice(0, 4) })} suggestions={TAG_SUGGESTIONS} />
            </Field>
            <Field label="Kalori (kcal)" id="pr-kcal">
              <input id="pr-kcal" type="number" min={0} max={3000} value={d.kcal ?? ""} onChange={(e) => set({ kcal: e.target.value })} />
            </Field>
            <Field label="Sıra" id="pr-sort">
              <input id="pr-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
            </Field>
            <div className="span-2 switch-grid">
              <Switch label="Popüler" desc="Menüde öne çıkar" checked={d.popular} onChange={(v) => set({ popular: v })} />
              <Switch label="Satışta" desc="Kapalıysa “tükendi” görünür" checked={d.is_available} onChange={(v) => set({ is_available: v })} />
              <Switch label="Aktif" desc="Pasif ürün menüde görünmez" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
            </div>
          </div>
        )}
      />

      <CrudSection
        title="“Serenity’de denediniz mi?” önerileri"
        sub="Ana sayfada, müşterinin henüz denemediği ürünler arasından bu sırayla gösterilir."
        crud={picks}
        keyField="product_id"
        canEdit={canEdit}
        newLabel="Öneri ekle"
        modalSize="md"
        rowLabel={(r) => product(r.product_id)?.name || r.product_id}
        columns={[
          {
            label: "Ürün",
            render: (r) => {
              const p = product(r.product_id);
              return (
                <span className="row-media">
                  {imageSrc(p) ? <img src={imageSrc(p)} alt="" /> : <span className="row-media-none" aria-hidden="true">☕</span>}
                  <span>
                    <b>{p?.name || r.product_id}</b>
                    <span className="dt-sub">{r.reason}</span>
                  </span>
                </span>
              );
            },
          },
          { label: "Not", render: (r) => <span className="dt-sub clamp-2">{r.note || "—"}</span> },
          { label: "Durum", render: (r) => <ActivePill active={r.is_active} /> },
        ]}
        blank={() => ({ product_id: "", reason: "", note: "", sort: (picks.rows.length + 1) * 10, is_active: true })}
        validate={(d) => {
          if (!d.product_id) return "Ürün seç.";
          if (!d.reason.trim()) return "Neden (kısa başlık) zorunlu.";
          return null;
        }}
        toDb={(d, { isNew }) => ({
          ...(isNew ? { product_id: d.product_id } : {}),
          reason: d.reason.trim(),
          note: d.note || "",
          sort: Number(d.sort) || 0,
          is_active: !!d.is_active,
        })}
        renderForm={(d, set, { isNew }) => (
          <div className="form-stack">
            <Field label="Ürün" id="pk-product" required hint={isNew ? "Her ürün bir kez önerilebilir." : "Ürün değiştirilemez; silip yeniden ekle."}>
              <select id="pk-product" value={d.product_id} disabled={!isNew} onChange={(e) => set({ product_id: e.target.value })}>
                <option value="">Seç…</option>
                {products.rows
                  .filter((p) => !isNew || !picks.rows.some((x) => x.product_id === p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {catLabel(p.category_key)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Neden" id="pk-reason" required hint={`Kartın üst satırı (${(d.reason || "").length}/40). Ör. “Hatay’ın imzası”.`}>
              <input id="pk-reason" value={d.reason} maxLength={40} onChange={(e) => set({ reason: e.target.value })} />
            </Field>
            <Field label="Not" id="pk-note" hint={`${(d.note || "").length}/160`}>
              <textarea id="pk-note" rows={2} maxLength={160} value={d.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
            <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
          </div>
        )}
      />
    </div>
  );
}
