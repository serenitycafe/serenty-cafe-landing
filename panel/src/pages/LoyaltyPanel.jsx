import { Sprout } from "lucide-react";
import { useCrud } from "../lib/hooks";
import { useCan } from "../lib/panelAccess";
import { ID_RE, resolveId } from "../lib/format";
import { ACHIEVEMENT_METRICS } from "../lib/constants";
import CrudSection, { ActivePill, IdField } from "../components/CrudSection.jsx";
import SettingsForm from "../components/SettingsForm.jsx";
import { Field, PageHead, Switch } from "../components/ui.jsx";

export default function LoyaltyPanel() {
  const canEdit = useCan("loyalty", true);
  const tiers = useCrud("tiers", { order: [["min_coffee", true]] });
  const achievements = useCrud("achievements", { order: [["sort", true]] });

  return (
    <div className="wrap">
      <PageHead
        icon={Sprout}
        title="Sadakat"
        sub="Huzur Kartı: her kahve bir yaprak, kart dolunca bir kahve bizden. Üyelik seviyesi müşterinin toplam kahve sayısına göre hesaplanır."
      />

      <div className="level-journey" aria-label="Seviye yolculuğu">
        {tiers.rows
          .filter((t) => t.is_active)
          .map((t, i) => (
            <div key={t.id} className="lj-step" style={{ "--lvl": ["#78936A", "#2D5925", "#C5A46D", "#193B24", "#7A5C28"][i % 5] }}>
              <span className="lj-dot" aria-hidden="true" />
              <b>{t.name}</b>
              <small>{t.min_coffee}+ kahve</small>
            </div>
          ))}
      </div>

      <SettingsForm
        title="Huzur Kartı ve kasa QR kuralları"
        fields={[
          { key: "loyalty.stamp_goal", label: "Ücretsiz kahve için yaprak", type: "int", min: 1, max: 50, hint: "Uygulamada kart bu kadar yaprakla dolar." },
          { key: "loyalty.welcome_stamps", label: "Yeni üyeye hoş geldin yaprağı", type: "int", min: 0, max: 10 },
          { key: "loyalty.qr_ttl_seconds", label: "Kasa QR geçerlilik süresi (sn)", type: "int", min: 30, max: 900, is_public: false },
          { key: "loyalty.max_stamps_per_qr", label: "Tek QR ile en fazla yaprak", type: "int", min: 1, max: 10, is_public: false },
          { key: "loyalty.max_qr_per_day", label: "Müşteri başı günlük en fazla yaprak okutma", type: "int", min: 1, max: 100, is_public: false },
          { key: "loyalty.birthday_notification", label: "Doğum günü kutlama bildirimi", type: "bool", is_public: false, hint: "Doğum gününde sabah 10:00 civarı tek bildirim gider." },
        ]}
      />

      <SettingsForm
        title="Davet ve kahve hediyesi"
        fields={[
          { key: "referral.reward_stamps", label: "Davet ödülü (yaprak, iki tarafa)", type: "int", min: 0, max: 10, hint: "Davet edilen ilk kahvesini aldığında verilir." },
          { key: "referral.window_days", label: "Davet kodu girme süresi (gün)", type: "int", min: 1, max: 90 },
          { key: "gift.enabled", label: "Ücretsiz kahveyi arkadaşa hediye etme", type: "bool", hint: "Üye numarasıyla bir arkadaşın kartına kahve gönderilir." },
        ]}
      />

      <CrudSection
        title="Üyelik seviyeleri"
        sub="Aktif seviyelerde en az kahve eşikleri benzersiz olmalıdır. Kimlik bildirim hedef kitlesinde (seviye) kullanılır."
        crud={tiers}
        sortable={false}
        canEdit={canEdit}
        newLabel="Yeni seviye"
        deleteHint="Bu seviyeye bağlı “Sana özel” fırsatların seviye koşulu kalkar."
        columns={[
          { label: "Seviye", render: (t) => <span className="dt-name">{t.name}<small className="dt-sub mono"> · {t.id}</small></span> },
          { label: "En az kahve", className: "num", render: (t) => t.min_coffee },
          { label: "Ayrıcalık", render: (t) => <span className="dt-sub">{t.perk || "—"}</span> },
          { label: "İkon", render: (t) => <span className="dt-sub mono">{t.icon}</span> },
          { label: "Durum", render: (t) => <ActivePill active={t.is_active} /> },
        ]}
        blank={() => ({ id: "", name: "", min_coffee: 0, perk: "", icon: "leaf", sort: tiers.rows.length * 10, is_active: true })}
        validate={(d, { isNew }) => {
          if (!d.name.trim()) return "Ad zorunlu.";
          if (isNew && !ID_RE(30).test(resolveId(d.id, d.name, 30))) return "Kimlik 2–30 karakter; küçük harf, rakam ve tire.";
          if (!(Number(d.min_coffee) >= 0) || !Number.isInteger(Number(d.min_coffee))) return "En az kahve 0 ya da daha büyük tam sayı olmalı.";
          return null;
        }}
        toDb={(d, { isNew }) => ({
          ...(isNew ? { id: resolveId(d.id, d.name, 30) } : {}),
          name: d.name.trim(),
          min_coffee: Math.round(Number(d.min_coffee)),
          perk: d.perk?.trim() || "",
          icon: d.icon?.trim() || "leaf",
          sort: Number(d.sort) || 0,
          is_active: d.is_active,
        })}
        renderForm={(d, set, { isNew }) => (
          <div className="form-grid">
            <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} max={30} placeholder="ör. defne" />
            <Field label="Ad" id="tr-name" required>
              <input id="tr-name" value={d.name} maxLength={30} onChange={(e) => set({ name: e.target.value })} placeholder="Defne" />
            </Field>
            <Field label="En az toplam kahve" id="tr-min" required>
              <input id="tr-min" type="number" min={0} step={1} value={d.min_coffee} onChange={(e) => set({ min_coffee: e.target.value })} />
            </Field>
            <Field label="İkon" id="tr-icon" hint="Uygulamadaki ikon adı (ör. sprout, leaf, tree, pine-tree).">
              <input id="tr-icon" value={d.icon} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
            </Field>
            <Field label="Ayrıcalık" id="tr-perk" className="span-2" hint="Uygulamada seviye kutusunda görünür (en fazla 120 karakter).">
              <input id="tr-perk" value={d.perk} maxLength={120} onChange={(e) => set({ perk: e.target.value })} placeholder="Doğum gününde tatlı + kahve" />
            </Field>
            <Field label="Sıra" id="tr-sort">
              <input id="tr-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
            </Field>
            <div className="span-2">
              <Switch label="Aktif" desc="Pasif seviye hesaplamada kullanılmaz." checked={d.is_active} onChange={(v) => set({ is_active: v })} />
            </div>
          </div>
        )}
      />

      <CrudSection
        title="Rozetler"
        sub="Uygulamada profilde gösterilen başarı rozetleri. Ölçüt sunucuda hesaplanır; hedefe ulaşan rozeti kazanır."
        crud={achievements}
        canEdit={canEdit}
        newLabel="Yeni rozet"
        columns={[
          { label: "Rozet", render: (b) => <span className="dt-name">{b.name}<small className="dt-sub mono"> · {b.icon}</small></span> },
          { label: "Ölçüt", render: (b) => `${ACHIEVEMENT_METRICS[b.metric] || b.metric} ≥ ${b.target}` },
          { label: "Açıklama", render: (b) => <span className="dt-sub">{b.description}</span> },
          { label: "Durum", render: (b) => <ActivePill active={b.is_active} /> },
        ]}
        blank={() => ({ id: "", name: "", icon: "award", description: "", metric: "total_coffee", target: 1, sort: achievements.rows.length * 10, is_active: true })}
        validate={(d, { isNew }) => {
          if (!d.name.trim()) return "Ad zorunlu.";
          if (isNew && !ID_RE(40).test(resolveId(d.id, d.name, 40))) return "Kimlik 2–40 karakter; küçük harf, rakam ve tire.";
          const t = Number(d.target);
          if (!Number.isInteger(t) || t < 1 || t > 100000) return "Hedef 1–100000 arası tam sayı olmalı.";
          return null;
        }}
        toDb={(d, { isNew }) => ({
          ...(isNew ? { id: resolveId(d.id, d.name, 40) } : {}),
          name: d.name.trim(),
          icon: d.icon?.trim() || "award",
          description: d.description || "",
          metric: d.metric,
          target: Number(d.target),
          sort: Number(d.sort) || 0,
          is_active: d.is_active,
        })}
        renderForm={(d, set, { isNew }) => (
          <div className="form-grid">
            <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} max={40} placeholder="ör. sabah-kusu" />
            <Field label="Ad" id="ac-name" required>
              <input id="ac-name" value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Ölçüt" id="ac-metric">
              <select id="ac-metric" value={d.metric} onChange={(e) => set({ metric: e.target.value })}>
                {Object.entries(ACHIEVEMENT_METRICS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Hedef" id="ac-target" required>
              <input id="ac-target" type="number" min={1} max={100000} value={d.target} onChange={(e) => set({ target: e.target.value })} />
            </Field>
            <Field label="İkon" id="ac-icon" hint="Uygulamadaki ikon adı (ör. coffee, leaf, trophy-outline).">
              <input id="ac-icon" value={d.icon} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
            </Field>
            <Field label="Sıra" id="ac-sort">
              <input id="ac-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
            </Field>
            <Field label="Açıklama" id="ac-desc" className="span-2">
              <input id="ac-desc" value={d.description} maxLength={120} onChange={(e) => set({ description: e.target.value })} placeholder="09:00’dan önce 5 kahve" />
            </Field>
            <div className="span-2">
              <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
            </div>
          </div>
        )}
      />
    </div>
  );
}
