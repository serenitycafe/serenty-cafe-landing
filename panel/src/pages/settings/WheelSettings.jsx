import { useEffect, useState } from "react";
import { errText, rpc } from "../../lib/api";
import { useAsync, useCrud } from "../../lib/hooks";
import { can, usePanelAccess } from "../../lib/panelAccess";
import { dayEndIso, dayStartIso, fmt, fmtDateTime, fmtPct, ID_RE, resolveId, todayYmd, ymdAdd } from "../../lib/format";
import { WHEEL_TONES } from "../../lib/constants";
import { useToast } from "../../components/Toast.jsx";
import { LoadState, ReadOnlyNote, SaveButton, ToggleRow, useSettingsForm } from "./shared.jsx";
import { itemText } from "../../lib/loyaltyItem";

// Ayarlar → Oyun & Çark → Günün Çarkı (Serenity ek modülü: wheel).
// wheel_prizes (dilimler), wheel.* ayarları, admin_wheel_overview raporu.
// Koordinat'ta karşılığı yok; Koordinat'ın kart / tablo / modal diliyle kuruldu.

// 4207 sayılı Kanun + mağaza kuralları: alkol ve tütün ödül olamaz.
const BANNED = /\b(bira|biralar|şarap|rakı|votka|viski|alkol|kokteyl|nargile|tütün|sigara|puro|shisha)\b/i;

const SETTINGS = [
  { key: "wheel.enabled", def: true, description: "Çark açık" },
  { key: "wheel.cooldown_hours", def: 24, int: { min: 1, max: 720 }, description: "İki çevirme arası (saat)" },
  { key: "wheel.coupon_days", def: 7, int: { min: 1, max: 90 }, description: "Kupon geçerliliği (gün)" },
];

function WheelPreview({ prizes }) {
  const live = prizes.filter((p) => p.is_active && p.weight > 0);
  if (!live.length) return null;
  const step = 360 / live.length;
  const grad = live.map((p, i) => `${WHEEL_TONES[p.tone]?.color || "#F7F3EA"} ${i * step}deg ${(i + 1) * step}deg`).join(", ");
  return (
    <div className="st-wheel" aria-hidden="true">
      <div className="st-wheel-disc" style={{ background: `conic-gradient(${grad})` }} />
      <span className="st-wheel-hub" />
    </div>
  );
}

export default function WheelSettings() {
  const toast = useToast();
  const access = usePanelAccess();
  const canEdit = can(access, "wheel", true);
  const prizes = useCrud("wheel_prizes", { order: [["sort", true]] });
  const [editing, setEditing] = useState(null); // {} = yeni
  const [deleting, setDeleting] = useState(null);
  const totalWeight = prizes.rows.filter((p) => p.is_active).reduce((a, p) => a + (Number(p.weight) || 0), 0);
  const pct = (p) => (p.is_active && totalWeight ? (Number(p.weight) / totalWeight) * 100 : 0);

  async function remove(p) {
    if (
      !window.confirm(
        `“${p.title}” çarktan silinsin mi?\n\nBu ödülü kazanmış müşterilerin kuponları etkilenmez. Yalnız çarktan çıkarmak için “Aktif”i kapat ya da ağırlığı 0 yap.`,
      )
    )
      return;
    setDeleting(p.id);
    try {
      await prizes.remove(p.id);
      toast.success("Ödül silindi");
    } catch (e) {
      toast.error("Silinemedi: " + errText(e));
    } finally {
      setDeleting(null);
    }
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Günün Çarkı</h2>
        <div className="content-actions">
          {canEdit && (
            <button className="btn-primary" onClick={() => setEditing({})}>
              + Ödül Ekle
            </button>
          )}
        </div>
      </div>
      <p className="hint">
        Müşteri belirlenen aralıkla bir kez çevirir; kazandığı ödül kupon olarak cüzdanına düşer ve kasada QR ile
        kullanılır.
      </p>

      <div className="info-box" style={{ marginBottom: 16 }}>
        <span className="info-box-ic">⚠️</span>
        <span>
          <b>Alkollü içecek ve tütün ürünleri</b> (ör. bira, nargile) çarkta, kampanyada ya da bildirimde ödül veya
          promosyon olarak verilemez — 4207 sayılı Kanun ve uygulama mağazası kuralları bunu yasaklar.
        </span>
      </div>

      <WheelSettingsCard />

      {/* ---- Ödüller (dilimler) ---- */}
      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <h3>Ödüller</h3>
            <p className="settings-card-sub">
              Olasılık = ağırlık ÷ aktif ödüllerin toplam ağırlığı ({fmt(totalWeight)}). Ağırlığı 0 olan ödül çıkmaz.
            </p>
          </div>
          <WheelPreview prizes={prizes.rows} />
        </div>

        <div className="table-wrap">
          <div className="table-scroll">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Dilim</th>
                  <th>Ağırlık</th>
                  <th>Olasılık</th>
                  <th>Geçerlilik</th>
                  <th>Durum</th>
                  {canEdit && <th aria-label="İşlemler" />}
                </tr>
              </thead>
              <tbody>
                {prizes.loading && !prizes.rows.length ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i} className="skeleton">
                      {Array.from({ length: canEdit ? 6 : 5 }).map((__, j) => (
                        <td key={j}>
                          <div className="skel-bar" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : prizes.error ? (
                  <tr>
                    <td colSpan={6} className="dt-empty">
                      Ödüller yüklenemedi: {prizes.error}
                    </td>
                  </tr>
                ) : prizes.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="dt-empty">
                      Henüz ödül yok.
                    </td>
                  </tr>
                ) : (
                  prizes.rows.map((p) => (
                    <tr key={p.id} className={p.is_active ? "" : "inactive"}>
                      <td className="dt-primary">
                        <div className="dt-name">
                          <span className="st-tone" style={{ background: WHEEL_TONES[p.tone]?.color }} aria-hidden="true" />
                          {p.value} {p.label}
                        </div>
                        <div className="dt-sub">{p.title}</div>
                      </td>
                      <td className="dt-num" data-label="Ağırlık">
                        {fmt(p.weight)}
                      </td>
                      <td data-label="Olasılık">
                        <span className="st-prob">
                          <span className="st-prob-bar" aria-hidden="true">
                            <i style={{ width: `${Math.min(100, pct(p))}%` }} />
                          </span>
                          {fmtPct(pct(p))}
                        </span>
                      </td>
                      <td className="dt-sub" data-label="Geçerlilik">
                        {p.valid_days ? `${p.valid_days} gün` : "Varsayılan"}
                      </td>
                      <td data-label="Durum">
                        <span className={"pill " + (p.is_active ? "active" : "passive")}>{p.is_active ? "Aktif" : "Pasif"}</span>
                      </td>
                      {canEdit && (
                        <td className="dt-actions-cell">
                          <div className="dt-actions">
                            <button className="mini-btn" onClick={() => setEditing(p)}>
                              ✏️ Düzenle
                            </button>
                            <button className="mini-btn danger" disabled={deleting === p.id} onClick={() => remove(p)}>
                              {deleting === p.id ? "…" : "🗑 Sil"}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {(can(access, "wheel") || can(access, "analytics")) && <WheelReport />}

      {editing && (
        <PrizeModal
          prize={editing}
          rows={prizes.rows}
          onClose={() => setEditing(null)}
          onSave={async (values, isNew) => {
            await prizes.save(values, isNew ? undefined : editing.id);
            setEditing(null);
            toast.success(isNew ? "Ödül eklendi" : "Ödül kaydedildi");
          }}
        />
      )}
    </section>
  );
}

function WheelSettingsCard() {
  const f = useSettingsForm(SETTINGS);
  if (f.loading || f.error) return <LoadState form={f} height={200} />;
  const d = f.draft;
  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Çark Ayarları</h3>
          <p className="settings-card-sub">Çarkın görünürlüğü, iki çevirme arasındaki süre ve kuponların geçerliliği.</p>
        </div>
        {f.canEdit && <SaveButton saving={f.saving} onClick={() => f.save("Çark ayarları")} />}
      </div>
      {!f.canEdit && <ReadOnlyNote keys={SETTINGS.map((x) => x.key)} />}
      <ToggleRow
        label="Çark açık"
        desc="Kapalıyken uygulamada çark gösterilmez"
        checked={d["wheel.enabled"] !== false}
        onChange={(v) => f.set("wheel.enabled", v)}
        disabled={!f.editable("wheel.enabled") || f.saving}
      />
      <div className="settings-grid-2">
        <div className="field">
          <label htmlFor="wh-cool">İki çevirme arası (saat)</label>
          <input
            id="wh-cool"
            type="number"
            min={1}
            max={720}
            value={d["wheel.cooldown_hours"] ?? ""}
            disabled={!f.editable("wheel.cooldown_hours") || f.saving}
            onChange={(e) => f.set("wheel.cooldown_hours", e.target.value)}
          />
          <span className="field-hint">1–720 · 24 = günde bir kez</span>
        </div>
        <div className="field">
          <label htmlFor="wh-days">Kupon geçerliliği (gün)</label>
          <input
            id="wh-days"
            type="number"
            min={1}
            max={90}
            value={d["wheel.coupon_days"] ?? ""}
            disabled={!f.editable("wheel.coupon_days") || f.saving}
            onChange={(e) => f.set("wheel.coupon_days", e.target.value)}
          />
          <span className="field-hint">1–90 · ödülde ayrı süre yoksa bu kullanılır</span>
        </div>
      </div>
    </div>
  );
}

function WheelReport() {
  const [from, setFrom] = useState(ymdAdd(todayYmd(), -29));
  const [to, setTo] = useState(todayYmd());
  const q = useAsync(() => rpc("admin_wheel_overview", { p_from: dayStartIso(from), p_to: dayEndIso(to) }), [from, to]);
  const d = q.data;
  const won = (d?.by_prize || []).reduce((a, p) => a + (p.won || 0), 0);
  const used = (d?.by_prize || []).reduce((a, p) => a + (p.used || 0), 0);

  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <div>
          <h3>Çark Raporu</h3>
          <p className="settings-card-sub">Seçilen aralıkta çevirmeler, kazanılan ve kullanılan kuponlar.</p>
        </div>
        <div className="date-range">
          <label htmlFor="wr-from">Başlangıç</label>
          <input id="wr-from" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <span>–</span>
          <input id="wr-to" type="date" aria-label="Bitiş" value={to} min={from} max={todayYmd()} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
      </div>
      {q.error ? (
        <>
          <p className="hint">Rapor alınamadı: {q.error}</p>
          <button className="btn-secondary" onClick={() => q.reload()}>
            Tekrar dene
          </button>
        </>
      ) : !d ? (
        <div className="skeleton-block" style={{ height: 160 }} />
      ) : (
        <>
          <div className="stat-cards">
            <div className="stat-card">
              <span className="stat-card-ic">🎡</span>
              <span className="stat-card-val">{fmt(d.spins)}</span>
              <span className="stat-card-lbl">Çevirme</span>
            </div>
            <div className="stat-card">
              <span className="stat-card-ic">🧍</span>
              <span className="stat-card-val">{fmt(d.spinners)}</span>
              <span className="stat-card-lbl">Çeviren müşteri</span>
            </div>
            <div className="stat-card">
              <span className="stat-card-ic">🎟️</span>
              <span className="stat-card-val">{fmt(won)}</span>
              <span className="stat-card-lbl">Kazanılan kupon</span>
            </div>
            <div className="stat-card">
              <span className="stat-card-ic">✅</span>
              <span className="stat-card-val">{fmt(used)}</span>
              <span className="stat-card-lbl">Kullanılan kupon{won ? ` · %${Math.round((used / won) * 100)}` : ""}</span>
            </div>
          </div>
          <div className="st-grid-2">
            <div className="table-wrap">
              <table className="dtable">
                <thead>
                  <tr>
                    <th>Ödül</th>
                    <th>Kazanılan</th>
                    <th>Kullanılan</th>
                  </tr>
                </thead>
                <tbody>
                  {(d.by_prize || []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="dt-empty">
                        Ödül yok.
                      </td>
                    </tr>
                  ) : (
                    d.by_prize.map((p) => (
                      <tr key={p.prize_id}>
                        <td className="dt-primary">{p.title}</td>
                        <td className="dt-num" data-label="Kazanılan">
                          {fmt(p.won)}
                        </td>
                        <td className="dt-num" data-label="Kullanılan">
                          {fmt(p.used)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table className="dtable">
                <thead>
                  <tr>
                    <th>Son kullanılan kuponlar</th>
                    <th>Zaman</th>
                  </tr>
                </thead>
                <tbody>
                  {(d.recent_used || []).length === 0 ? (
                    <tr>
                      <td colSpan={2} className="dt-empty">
                        Henüz kullanılan kupon yok.
                      </td>
                    </tr>
                  ) : (
                    d.recent_used.map((r) => (
                      <tr key={r.id}>
                        <td className="dt-primary">
                          <div className="dt-name">{r.customer}</div>
                          <div className="dt-sub">{r.title}</div>
                        </td>
                        <td className="dt-sub" data-label="Zaman">
                          {fmtDateTime(r.used_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function PrizeModal({ prize, rows, onClose, onSave }) {
  const toast = useToast();
  const isNew = !prize.id;
  const [d, setD] = useState(() => ({
    id: prize.id || "",
    icon: prize.icon || "ticket-percent",
    value: prize.value || "",
    label: prize.label || "",
    title: prize.title || "",
    detail: prize.detail || "",
    weight: prize.weight ?? 10,
    tone: prize.tone || "cream",
    valid_days: prize.valid_days ?? "",
    sort: prize.sort ?? (rows.length + 1) * 10,
    is_active: prize.is_active ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const set = (p) => setD((x) => ({ ...x, ...p }));

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const others = rows.filter((p) => p.is_active && p.id !== prize.id).reduce((a, p) => a + (Number(p.weight) || 0), 0);
  const mine = d.is_active ? Number(d.weight) || 0 : 0;
  const prob = others + mine ? (mine / (others + mine)) * 100 : 0;

  async function save() {
    if (!d.value.trim() || !d.label.trim() || !d.title.trim()) return toast.error("Değer, etiket ve başlık zorunlu");
    const id = resolveId(d.id, d.title, 40);
    if (isNew && !ID_RE(40).test(id)) return toast.error("Kimlik 2–40 karakter; küçük harf, rakam ve tire");
    const w = Number(d.weight);
    if (!(Number.isInteger(w) && w >= 0 && w <= 1000)) return toast.error("Ağırlık 0–1000 arası tam sayı olmalı");
    const vd = d.valid_days === "" || d.valid_days === null ? null : Number(d.valid_days);
    if (vd !== null && !(Number.isInteger(vd) && vd >= 1 && vd <= 90)) return toast.error("Geçerlilik 1–90 gün olmalı");
    if (BANNED.test(`${d.value} ${d.label} ${d.title} ${d.detail}`)) return toast.error("Alkol ya da tütün ürünü çark ödülü olamaz (4207 sayılı Kanun)");
    setBusy(true);
    try {
      await onSave(
        {
          ...(isNew ? { id } : {}),
          icon: d.icon.trim() || "ticket-percent",
          value: d.value.trim(),
          label: d.label.trim(),
          title: d.title.trim(),
          detail: d.detail.trim(),
          weight: w,
          tone: d.tone,
          valid_days: vd,
          sort: Number(d.sort) || 0,
          is_active: !!d.is_active,
        },
        isNew,
      );
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal st-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{isNew ? "Yeni Ödül" : "Ödülü Düzenle"}</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">Çark dilimindeki yazı ve müşterinin cüzdanına düşecek kupon.</p>

        <div className="modal-body">
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor="wp-value">Dilimdeki değer</label>
              <input id="wp-value" value={d.value} maxLength={10} placeholder="%20" onChange={(e) => set({ value: e.target.value })} autoFocus />
              <span className="field-hint">Büyük yazı (en fazla 10)</span>
            </div>
            <div className="field">
              <label htmlFor="wp-label">Dilimdeki etiket</label>
              <input id="wp-label" value={d.label} maxLength={16} placeholder="İNDİRİM" onChange={(e) => set({ label: e.target.value })} />
              <span className="field-hint">Küçük yazı (en fazla 16)</span>
            </div>
            <div className="field st-span-2">
              <label htmlFor="wp-title">Kupon başlığı ({d.title.length}/80)</label>
              <input id="wp-title" value={d.title} maxLength={80} placeholder={itemText("Bir sonraki {urun.loc} %20 indirim")} onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="field st-span-2">
              <label htmlFor="wp-detail">Açıklama ({d.detail.length}/160)</label>
              <textarea id="wp-detail" rows={2} maxLength={160} value={d.detail} onChange={(e) => set({ detail: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="wp-id">Kimlik</label>
              <input
                id="wp-id"
                value={d.id}
                maxLength={40}
                placeholder={isNew ? resolveId("", d.title, 40) || "ör. yuzde-20" : ""}
                disabled={!isNew}
                onChange={(e) => set({ id: e.target.value })}
              />
              <span className="field-hint">{isNew ? "Boş = başlıktan üretilir" : "Kimlik değiştirilemez"}</span>
            </div>
            <div className="field">
              <label htmlFor="wp-icon">İkon</label>
              <input id="wp-icon" value={d.icon} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
              <span className="field-hint">Uygulamadaki ikon adı</span>
            </div>
            <div className="field">
              <label htmlFor="wp-weight">Ağırlık</label>
              <input id="wp-weight" type="number" min={0} max={1000} step={1} value={d.weight} onChange={(e) => set({ weight: e.target.value })} />
              <span className="field-hint">Bu ayarla olasılık ≈ {fmtPct(prob)}</span>
            </div>
            <div className="field">
              <label htmlFor="wp-tone">Renk</label>
              <select id="wp-tone" className="filter-select" value={d.tone} onChange={(e) => set({ tone: e.target.value })}>
                {Object.entries(WHEEL_TONES).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="wp-days">Kupon geçerliliği (gün)</label>
              <input id="wp-days" type="number" min={1} max={90} value={d.valid_days} onChange={(e) => set({ valid_days: e.target.value })} />
              <span className="field-hint">Boş = çark ayarındaki varsayılan</span>
            </div>
            <div className="field">
              <label htmlFor="wp-sort">Sıra</label>
              <input id="wp-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
            </div>
          </div>
          <ToggleRow label="Aktif" desc="Pasif ödül çarkta çıkmaz" checked={d.is_active} onChange={(v) => set({ is_active: v })} />
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={save}>
            {busy ? "Kaydediliyor…" : isNew ? "Ekle" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}
