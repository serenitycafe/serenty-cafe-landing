import { FerrisWheel, RefreshCw, TriangleAlert } from "lucide-react";
import { rpc } from "../lib/api";
import { useAsync, useCrud } from "../lib/hooks";
import { can, useCan, usePanelAccess } from "../lib/panelAccess";
import { fmt, fmtDateTime, fmtPct, ID_RE, resolveId } from "../lib/format";
import { WHEEL_TONES } from "../lib/constants";
import CrudSection, { ActivePill, IdField } from "../components/CrudSection.jsx";
import SettingsForm from "../components/SettingsForm.jsx";
import RangeButton, { useDateRange } from "../components/RangeButton.jsx";
import { Empty, ErrorBox, Field, Loading, PageHead, Section, StatCard, Switch } from "../components/ui.jsx";

const BANNED = /\b(bira|biralar|şarap|rakı|votka|viski|alkol|kokteyl|nargile|tütün|sigara|puro|shisha)\b/i;

function WheelPreview({ prizes }) {
  const live = prizes.filter((p) => p.is_active && p.weight > 0);
  if (!live.length) return null;
  const step = 360 / live.length;
  const grad = live.map((p, i) => `${WHEEL_TONES[p.tone]?.color || "#F7F3EA"} ${i * step}deg ${(i + 1) * step}deg`).join(", ");
  return (
    <div className="wheel-preview" aria-hidden="true">
      <div className="wheel-disc" style={{ background: `conic-gradient(${grad})` }} />
      <span className="wheel-hub" />
    </div>
  );
}

function Overview() {
  const access = usePanelAccess();
  const dr = useDateRange(30);
  const q = useAsync(() => rpc("admin_wheel_overview", { p_from: dr.fromIso, p_to: dr.toIso }), [dr.fromIso, dr.toIso]);
  if (!can(access, "wheel") && !can(access, "analytics")) return null;
  const d = q.data;
  const won = (d?.by_prize || []).reduce((a, p) => a + (p.won || 0), 0);
  const used = (d?.by_prize || []).reduce((a, p) => a + (p.used || 0), 0);
  return (
    <Section
      title="Çark raporu"
      sub={dr.label}
      actions={
        <>
          <RangeButton dr={dr} />
          <button type="button" className="btn-secondary" onClick={() => q.reload()} disabled={q.loading} aria-label="Yenile">
            <RefreshCw size={15} className={q.loading ? "spin" : ""} aria-hidden="true" />
          </button>
        </>
      }
    >
      <ErrorBox error={q.error} onRetry={q.reload} />
      {!d && q.loading ? (
        <Loading />
      ) : d ? (
        <>
          <div className="stat-cards">
            <StatCard icon="🎡" label="Çevirme" value={fmt(d.spins)} tone="accent" />
            <StatCard icon="🧍" label="Çeviren müşteri" value={fmt(d.spinners)} />
            <StatCard icon="🎟️" label="Kazanılan kupon" value={fmt(won)} />
            <StatCard icon="✅" label="Kullanılan kupon" value={fmt(used)} sub={won ? `Kullanım oranı ${fmtPct((used / won) * 100)}` : null} />
          </div>
          <div className="grid-2">
            <div className="table-wrap">
              <table className="dtable">
                <thead>
                  <tr>
                    <th>Ödül</th>
                    <th className="num">Kazanılan</th>
                    <th className="num">Kullanılan</th>
                  </tr>
                </thead>
                <tbody>
                  {(d.by_prize || []).map((p) => (
                    <tr key={p.prize_id}>
                      <td data-label="Ödül">{p.title}</td>
                      <td className="num" data-label="Kazanılan">{fmt(p.won)}</td>
                      <td className="num" data-label="Kullanılan">{fmt(p.used)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <h3 className="mini-title">Son kullanılan kuponlar</h3>
              {!(d.recent_used || []).length ? (
                <Empty>Henüz kullanılan kupon yok.</Empty>
              ) : (
                <ul className="activity compact">
                  {d.recent_used.map((r) => (
                    <li key={r.id}>
                      <span>
                        <b>{r.customer}</b> · {r.title}
                      </span>
                      <span className="dt-sub push-right">{fmtDateTime(r.used_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </Section>
  );
}

export default function WheelPanel() {
  const canEdit = useCan("wheel", true);
  const prizes = useCrud("wheel_prizes", { order: [["sort", true]] });
  const totalWeight = prizes.rows.filter((p) => p.is_active).reduce((a, p) => a + (Number(p.weight) || 0), 0);
  const pct = (p) => (p.is_active && totalWeight ? (Number(p.weight) / totalWeight) * 100 : 0);

  return (
    <div className="wrap wide">
      <PageHead icon={FerrisWheel} title="Günün Çarkı" sub="Müşteri belirlenen aralıkla bir kez çevirir; kazandığı ödül kupon olarak cüzdanına düşer ve kasada QR ile kullanılır." />

      <div className="note-box warn" role="note">
        <TriangleAlert size={16} aria-hidden="true" />
        <span>
          Alkollü içecek ve tütün ürünleri (ör. bira, nargile) çarkta, kampanyada ya da bildirimde ödül veya promosyon olarak verilemez — 4207 sayılı Kanun ve
          uygulama mağazası kuralları bunu yasaklar.
        </span>
      </div>

      <Overview />

      <SettingsForm
        title="Çark ayarları"
        fields={[
          { key: "wheel.enabled", label: "Çark açık", type: "bool", hint: "Kapalıyken uygulamada çark gösterilmez." },
          { key: "wheel.cooldown_hours", label: "İki çevirme arası (saat)", type: "int", min: 1, max: 720 },
          { key: "wheel.coupon_days", label: "Kupon geçerliliği (gün)", type: "int", min: 1, max: 90, hint: "Ödülde ayrı süre yoksa bu kullanılır." },
        ]}
      />

      <CrudSection
        title="Ödüller"
        sub={`Olasılık = ağırlık ÷ aktif ödüllerin toplam ağırlığı (${fmt(totalWeight)}). Ağırlığı 0 olan ödül çıkmaz.`}
        crud={prizes}
        canEdit={canEdit}
        newLabel="Yeni ödül"
        modalSize="md"
        rowLabel={(p) => p.title}
        deleteHint="Bu ödülü kazanmış müşterilerin kuponları etkilenmez. Yalnız çarktan çıkarmak için “Aktif”i kapat ya da ağırlığı 0 yap."
        toolbar={<WheelPreview prizes={prizes.rows} />}
        columns={[
          {
            label: "Dilim",
            render: (p) => (
              <span className="row-media">
                <span className="tone-dot" style={{ background: WHEEL_TONES[p.tone]?.color }} aria-hidden="true" />
                <span>
                  <b>
                    {p.value} {p.label}
                  </b>
                  <span className="dt-sub">{p.title}</span>
                </span>
              </span>
            ),
          },
          { label: "Ağırlık", className: "num", render: (p) => fmt(p.weight) },
          {
            label: "Olasılık",
            render: (p) => (
              <span className="prob">
                <span className="prob-bar" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, pct(p))}%` }} />
                </span>
                {fmtPct(pct(p))}
              </span>
            ),
          },
          { label: "Geçerlilik", render: (p) => (p.valid_days ? `${p.valid_days} gün` : "Varsayılan") },
          { label: "Durum", render: (p) => <ActivePill active={p.is_active} /> },
        ]}
        blank={() => ({
          id: "",
          icon: "ticket-percent",
          value: "",
          label: "",
          title: "",
          detail: "",
          weight: 10,
          tone: "cream",
          valid_days: null,
          sort: (prizes.rows.length + 1) * 10,
          is_active: true,
        })}
        validate={(d, { isNew }) => {
          if (!d.value.trim() || !d.label.trim() || !d.title.trim()) return "Değer, etiket ve başlık zorunlu.";
          if (isNew && !ID_RE(40).test(resolveId(d.id, d.title, 40))) return "Kimlik 2–40 karakter; küçük harf, rakam ve tire.";
          if (!(Number.isInteger(Number(d.weight)) && d.weight >= 0 && d.weight <= 1000)) return "Ağırlık 0–1000 arası tam sayı olmalı.";
          if (d.valid_days !== null && d.valid_days !== "" && !(Number(d.valid_days) >= 1 && Number(d.valid_days) <= 90)) return "Geçerlilik 1–90 gün olmalı.";
          if (BANNED.test(`${d.value} ${d.label} ${d.title} ${d.detail}`)) return "Alkol ya da tütün ürünü çark ödülü olamaz (4207 sayılı Kanun).";
          return null;
        }}
        toDb={(d, { isNew }) => ({
          ...(isNew ? { id: resolveId(d.id, d.title, 40) } : {}),
          icon: d.icon?.trim() || "ticket-percent",
          value: d.value.trim(),
          label: d.label.trim(),
          title: d.title.trim(),
          detail: d.detail || "",
          weight: Math.round(Number(d.weight)),
          tone: d.tone,
          valid_days: d.valid_days === null || d.valid_days === "" ? null : Math.round(Number(d.valid_days)),
          sort: Number(d.sort) || 0,
          is_active: !!d.is_active,
        })}
        renderForm={(d, set, { isNew }) => {
          const others = prizes.rows.filter((p) => p.is_active && p.id !== d.id).reduce((a, p) => a + (Number(p.weight) || 0), 0);
          const mine = d.is_active ? Number(d.weight) || 0 : 0;
          const prob = others + mine ? (mine / (others + mine)) * 100 : 0;
          return (
            <div className="form-grid">
              <Field label="Dilimdeki değer" id="wp-value" required hint="Büyük yazı, ör. %20 ya da 1 (en fazla 10)">
                <input id="wp-value" value={d.value} maxLength={10} onChange={(e) => set({ value: e.target.value })} />
              </Field>
              <Field label="Dilimdeki etiket" id="wp-label" required hint="Küçük yazı, ör. İNDİRİM (en fazla 16)">
                <input id="wp-label" value={d.label} maxLength={16} onChange={(e) => set({ label: e.target.value })} />
              </Field>
              <Field label="Kupon başlığı" id="wp-title" required className="span-2" hint={`${d.title.length}/80`}>
                <input id="wp-title" value={d.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="Bir sonraki kahvende %20 indirim" />
              </Field>
              <Field label="Açıklama" id="wp-detail" className="span-2" hint={`${(d.detail || "").length}/160`}>
                <textarea id="wp-detail" rows={2} maxLength={160} value={d.detail} onChange={(e) => set({ detail: e.target.value })} />
              </Field>
              <IdField value={d.id} onChange={(v) => set({ id: v })} isNew={isNew} max={40} placeholder="ör. yuzde-20" />
              <Field label="İkon" id="wp-icon" hint="Uygulamadaki ikon adı">
                <input id="wp-icon" value={d.icon} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
              </Field>
              <Field label="Ağırlık" id="wp-weight" hint={`Bu ayarla olasılık ≈ ${fmtPct(prob)}`}>
                <input id="wp-weight" type="number" min={0} max={1000} step={1} value={d.weight} onChange={(e) => set({ weight: e.target.value === "" ? "" : Number(e.target.value) })} />
              </Field>
              <Field label="Renk" id="wp-tone">
                <select id="wp-tone" value={d.tone} onChange={(e) => set({ tone: e.target.value })}>
                  {Object.entries(WHEEL_TONES).map(([k, t]) => (
                    <option key={k} value={k}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kupon geçerliliği (gün)" id="wp-days" hint="Boş = çark ayarındaki varsayılan">
                <input id="wp-days" type="number" min={1} max={90} value={d.valid_days ?? ""} onChange={(e) => set({ valid_days: e.target.value === "" ? null : Number(e.target.value) })} />
              </Field>
              <Field label="Sıra" id="wp-sort">
                <input id="wp-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
              </Field>
              <div className="span-2">
                <Switch label="Aktif" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
              </div>
            </div>
          );
        }}
      />
    </div>
  );
}
