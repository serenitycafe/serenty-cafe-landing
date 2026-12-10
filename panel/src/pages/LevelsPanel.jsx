import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { errText, toApiError } from "../lib/api";
import { slugify } from "../lib/format";
import { ACHIEVEMENT_METRICS } from "../lib/constants";
import { useCan } from "../lib/panelAccess";
import { useToast } from "../components/Toast.jsx";
import "../styles/LevelsPanel.css";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";

// Uygulamadaki ikon adları (Lucide / eski MaterialCommunity adları — uygulama
// ikisini de çözer). Emoji yalnız panelde önizleme içindir.
const TIER_ICONS = [
  { key: "sprout", emoji: "🌱" },
  { key: "leaf", emoji: "🍃" },
  { key: "tree", emoji: "🌳" },
  { key: "pine-tree", emoji: "🌲" },
  { key: "coffee", emoji: "☕" },
  { key: "star", emoji: "⭐" },
  { key: "gem", emoji: "💎" },
  { key: "crown", emoji: "👑" },
  { key: "trophy", emoji: "🏆" },
  { key: "medal", emoji: "🏅" },
];
const BADGE_ICONS = [
  { key: "coffee-outline", emoji: "☕" },
  { key: "coffee", emoji: "🫖" },
  { key: "leaf", emoji: "🍃" },
  { key: "crown-outline", emoji: "👑" },
  { key: "gift-outline", emoji: "🎁" },
  { key: "hand-heart-outline", emoji: "🤲" },
  { key: "account-multiple-plus-outline", emoji: "👥" },
  { key: "weather-sunset-up", emoji: "🌅" },
  { key: "weather-night", emoji: "🌙" },
  { key: "trophy-outline", emoji: "🏆" },
  { key: "fire", emoji: "🔥" },
  { key: "ticket-percent", emoji: "🎟️" },
  { key: "star", emoji: "⭐" },
  { key: "award", emoji: "🏅" },
  { key: "heart", emoji: "❤️" },
  { key: "message-square-text", emoji: "💬" },
];
const ALL_ICONS = [...TIER_ICONS, ...BADGE_ICONS];
const iconEmoji = (key) => ALL_ICONS.find((o) => o.key === key)?.emoji || "☕";

const clampInt = (v, min = 0, max = 999999) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

// Ada göre benzersiz kimlik (a-z0-9-), çakışırsa sonuna sayı ekle.
function makeId(name, existing, max, fallback) {
  const base = slugify(name, max - 3) || fallback;
  let id = base.length >= 2 ? base : fallback;
  let n = 1;
  while (existing.includes(id)) id = `${base}-${++n}`;
  return id;
}

let tmpSeq = 0;
const tmpKey = () => `new-${++tmpSeq}`;

const TIER_COLS = "id, name, min_coffee, perk, icon, sort, is_active";
const BADGE_COLS = "id, name, description, icon, metric, target, sort, is_active";

/**
 * Tablo kayıtlarını düzenlenen listeyle eşitler: silinenleri siler, değişenleri
 * günceller, yenileri ekler. Benzersiz index çakışması (ör. iki seviyenin
 * eşiğini takas etmek) geçici olabileceği için çakışan güncellemeler diğerleri
 * bittikten sonra yeniden denenir.
 */
async function syncTable(table, original, next, fields) {
  const origById = Object.fromEntries(original.map((r) => [r.id, r]));
  const keep = new Set(next.filter((r) => !r._new).map((r) => r.id));
  for (const r of original) {
    if (!keep.has(r.id)) {
      const { error } = await supabase.from(table).delete().eq("id", r.id);
      if (error) throw toApiError(error);
    }
  }
  let pending = next
    .filter((r) => !r._new)
    .map((r) => {
      const o = origById[r.id];
      const patch = {};
      for (const f of fields) if (o && r[f] !== o[f]) patch[f] = r[f];
      return { id: r.id, patch };
    })
    .filter((u) => Object.keys(u.patch).length);
  while (pending.length) {
    const failed = [];
    let lastErr = null;
    for (const u of pending) {
      const { data, error } = await supabase.from(table).update(u.patch).eq("id", u.id).select("id");
      if (error && error.code === "23505") {
        failed.push(u);
        lastErr = error;
      } else if (error) throw toApiError(error);
      else if (!data?.length) throw toApiError({ message: "forbidden", code: "42501" });
    }
    if (failed.length === pending.length) throw toApiError(lastErr);
    pending = failed;
  }
  const inserts = next
    .filter((r) => r._new)
    .map((r) => Object.fromEntries([["id", r.id], ...fields.map((f) => [f, r[f]])]));
  if (inserts.length) {
    const { error } = await supabase.from(table).insert(inserts);
    if (error) throw toApiError(error);
  }
}

export default function LevelsPanel() {
  const item = useLoyaltyItem();
  const canEdit = useCan("loyalty", true);
  const [tiers, setTiers] = useState([]);
  const [badges, setBadges] = useState([]);
  const [origTiers, setOrigTiers] = useState([]);
  const [origBadges, setOrigBadges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const tiersQ = supabase.from("tiers").select(TIER_COLS).order("min_coffee");
    const badgesQ = supabase.from("achievements").select(BADGE_COLS).order("sort").order("id");
    const [t, b] = await Promise.all([tiersQ, badgesQ]);
    if (t.error || b.error) {
      toast.error("Seviyeler yüklenemedi: " + errText(t.error || b.error));
    }
    const tr = (t.data || []).map((r) => ({ ...r, _key: r.id }));
    const br = (b.data || []).map((r) => ({ ...r, _key: r.id }));
    setTiers(tr);
    setOrigTiers(t.data || []);
    setBadges(br);
    setOrigBadges(b.data || []);
    setDirty(false);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function patchTier(i, key, val) {
    setTiers((prev) => prev.map((t, idx) => (idx === i ? { ...t, [key]: val } : t)));
    setDirty(true);
  }
  function patchBadge(i, key, val) {
    setBadges((prev) => prev.map((b, idx) => (idx === i ? { ...b, [key]: val } : b)));
    setDirty(true);
  }

  function addTier() {
    setTiers((prev) => {
      const maxThr = prev.reduce((m, t) => Math.max(m, Number(t.min_coffee) || 0), 0);
      return [
        ...prev,
        {
          _key: tmpKey(),
          _new: true,
          name: "Yeni Seviye",
          min_coffee: prev.length ? maxThr + 25 : 0,
          perk: "",
          icon: "trophy",
          is_active: true,
        },
      ];
    });
    setDirty(true);
  }

  function addBadge() {
    setBadges((prev) => [
      ...prev,
      {
        _key: tmpKey(),
        _new: true,
        name: "Yeni Rozet",
        description: "",
        icon: "award",
        metric: "total_coffee",
        target: 1,
        is_active: true,
      },
    ]);
    setDirty(true);
  }

  function removeTier(i) {
    setTiers((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  }
  function removeBadge(i) {
    setBadges((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  }

  async function save() {
    // ---- Seviyeler: doğrula + normalize et
    const takenTier = tiers.filter((t) => !t._new).map((t) => t.id);
    const cleanTiers = tiers.map((t) => {
      const name = (t.name || "").trim().slice(0, 30) || "Seviye";
      const id = t._new ? makeId(name, takenTier, 30, "seviye") : t.id;
      if (t._new) takenTier.push(id);
      return {
        ...t,
        id,
        name,
        min_coffee: clampInt(t.min_coffee),
        perk: (t.perk || "").trim().slice(0, 120),
        icon: t.icon || "leaf",
        is_active: t.is_active !== false,
      };
    });
    const active = cleanTiers.filter((t) => t.is_active);
    if (active.length === 0) {
      toast.error("En az bir aktif seviye olmalı.");
      return;
    }
    // Eşik benzersizliği (sunucu: aktif seviyelerde min_coffee benzersiz)
    const thrs = active.map((t) => t.min_coffee);
    if (new Set(thrs).size !== thrs.length) {
      toast.error(itemText("İki aktif seviye aynı {urun} eşiğine sahip olamaz."));
      return;
    }
    cleanTiers.sort((a, b) => a.min_coffee - b.min_coffee);
    cleanTiers.forEach((t, i) => (t.sort = i * 10));

    // ---- Rozetler
    const takenBadge = badges.filter((b) => !b._new).map((b) => b.id);
    const cleanBadges = badges.map((b, i) => {
      const name = (b.name || "").trim().slice(0, 40) || "Rozet";
      const id = b._new ? makeId(name, takenBadge, 40, "rozet") : b.id;
      if (b._new) takenBadge.push(id);
      return {
        ...b,
        id,
        name,
        description: (b.description || "").trim().slice(0, 120),
        icon: b.icon || "award",
        metric: b.metric || "total_coffee",
        target: clampInt(b.target, 1, 100000),
        sort: i * 10,
        is_active: b.is_active !== false,
      };
    });

    const removedTiers = origTiers.filter((o) => !cleanTiers.some((t) => !t._new && t.id === o.id));
    if (
      removedTiers.length &&
      !window.confirm(
        `${removedTiers.map((t) => `"${t.name}"`).join(", ")} silinecek. Bu seviyeye bağlı “Sana özel” fırsatların seviye koşulu kalkar. Devam edilsin mi?`
      )
    )
      return;

    setSaving(true);
    try {
      await syncTable("tiers", origTiers, cleanTiers, ["name", "min_coffee", "perk", "icon", "sort", "is_active"]);
      await syncTable("achievements", origBadges, cleanBadges, [
        "name",
        "description",
        "icon",
        "metric",
        "target",
        "sort",
        "is_active",
      ]);
      toast.success("Seviyeler ve rozetler kaydedildi");
      await load();
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
      await load();
    } finally {
      setSaving(false);
    }
  }

  const previewTiers = [...tiers]
    .map((t, i) => ({ ...t, _ci: i }))
    .sort((a, b) => (Number(a.min_coffee) || 0) - (Number(b.min_coffee) || 0));
  const colorOf = (key) => {
    const i = previewTiers.findIndex((t) => t._key === key);
    return "lv-c" + (Math.max(0, i) % 5);
  };

  return (
    <div className="wrap content-panel">
      <div className="page-head">
        <div>
          <h1>
            Seviyeler &amp; Rozetler
            {dirty && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
          </h1>
          <p className="page-sub">
            Üyelik seviyelerini tanımla: ad, {item.name} eşiği, ayrıcalık ve ikon. Yeni seviye ekleyebilirsin
            (ör. 150 {item.name} için üst seviye). Rozetler uygulamada profilde görünür.
          </p>
        </div>
        {canEdit && (
          <div className="content-actions">
            <button className="btn-secondary" onClick={addTier} disabled={loading}>
              + Yeni Seviye
            </button>
            <button className="btn-primary" disabled={saving || loading} onClick={save}>
              {saving ? "Kaydediliyor…" : "Kaydet"}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="table-wrap">
          {Array.from({ length: 4 }).map((_, i) => (
            <div className="tier-row" key={i}>
              <div className="skel-bar" style={{ height: 40 }} />
              <div className="skel-bar" />
              <div className="skel-bar" />
              <div className="skel-bar" />
              <div className="skel-bar" />
              <div className="skel-bar" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Canlı önizleme — müşterinin göreceği seviye yolculuğu.
              Düzenledikçe anında güncellenir. */}
          {tiers.length > 0 && (
            <div className="tier-preview">
              {previewTiers.map((t, i, arr) => (
                <div className={"tier-step" + (t.is_active === false ? " lv-off" : "")} key={t._key}>
                  <span className={"tier-step-badge " + colorOf(t._key)}>{iconEmoji(t.icon)}</span>
                  <b>{t.name || "Seviye"}</b>
                  <span className="tier-step-meta">
                    {`${Number(t.min_coffee) || 0}+ ${item.name}`}
                    {t.is_active === false ? " · pasif" : ""}
                  </span>
                  {t.perk ? <span className="tier-step-meta lv-perk" title={t.perk}>· {t.perk}</span> : null}
                  {i < arr.length - 1 && <span className="tier-arrow">→</span>}
                </div>
              ))}
            </div>
          )}

          {tiers.map((t, i) => (
            <div className={"tier-row" + (t.is_active === false ? " lv-off" : "")} key={t._key}>
              <span className={"tier-icon-badge " + colorOf(t._key)}>{iconEmoji(t.icon)}</span>

              <div className="field">
                <label>Seviye adı</label>
                <input
                  value={t.name || ""}
                  maxLength={30}
                  disabled={!canEdit}
                  onChange={(e) => patchTier(i, "name", e.target.value)}
                />
              </div>

              <div className="field">
                <label>{item.Name} eşiği (≥)</label>
                <input
                  type="number"
                  min={0}
                  value={t.min_coffee}
                  disabled={!canEdit}
                  onChange={(e) => patchTier(i, "min_coffee", e.target.value)}
                />
              </div>

              <div className="field">
                <label>Ayrıcalık</label>
                <input
                  value={t.perk || ""}
                  maxLength={120}
                  placeholder={`ör. Doğum gününde tatlı + ${item.name}`}
                  disabled={!canEdit}
                  onChange={(e) => patchTier(i, "perk", e.target.value)}
                />
              </div>

              <div className="field lv-active-cell">
                <label>Aktif</label>
                <label className="switch" title="Pasif seviye hesaplamada kullanılmaz">
                  <input
                    type="checkbox"
                    checked={t.is_active !== false}
                    disabled={!canEdit}
                    onChange={(e) => patchTier(i, "is_active", e.target.checked)}
                  />
                  <span className="slider" />
                </label>
              </div>

              {canEdit ? (
                <button className="tier-del" title="Seviyeyi sil" onClick={() => removeTier(i)}>
                  ✕
                </button>
              ) : (
                <span />
              )}

              {/* İkon seçici (satırın altında, tam genişlik) */}
              {canEdit && (
                <IconPicker
                  options={TIER_ICONS}
                  value={t.icon || "leaf"}
                  onChange={(v) => patchTier(i, "icon", v)}
                />
              )}
            </div>
          ))}

          {tiers.length === 0 && (
            <div className="empty">Henüz seviye yok.{canEdit ? ' "+ Yeni Seviye" ile ekle.' : ""}</div>
          )}

          <p className="hint">
            Bir müşterinin seviyesi, toplam {item.name} sayısı ≥ eşik olan en yüksek aktif seviyedir. Ayrıcalık
            metni uygulamada seviye kutusunda görünür. En düşük seviyenin eşiği <b>0</b> olmalı (herkes bir
            seviyeye girsin). Huzur Kartı kuralları Ayarlar → Sadakat &amp; Kampanya'da.
          </p>

          {/* ---------------------------- Rozetler ---------------------------- */}
          <div className="page-head lv-section-head">
            <div>
              <h1>Rozetler</h1>
              <p className="page-sub">
                Uygulamada profilde gösterilen başarı rozetleri. Ölçüt sunucuda hesaplanır; hedefe ulaşan
                müşteri rozeti kazanır.
              </p>
            </div>
            {canEdit && (
              <div className="content-actions">
                <button className="btn-secondary" onClick={addBadge}>
                  + Yeni Rozet
                </button>
              </div>
            )}
          </div>

          {badges.map((b, i) => (
            <div className={"tier-row" + (b.is_active === false ? " lv-off" : "")} key={b._key}>
              <span className="tier-icon-badge lv-badge">{iconEmoji(b.icon)}</span>

              <div className="field">
                <label>Rozet adı</label>
                <input
                  value={b.name || ""}
                  maxLength={40}
                  disabled={!canEdit}
                  onChange={(e) => patchBadge(i, "name", e.target.value)}
                />
              </div>

              <div className="field">
                <label>Ölçüt</label>
                <select
                  className="filter-select"
                  value={b.metric}
                  disabled={!canEdit}
                  onChange={(e) => patchBadge(i, "metric", e.target.value)}
                >
                  {Object.entries(ACHIEVEMENT_METRICS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Hedef (≥)</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={b.target}
                  disabled={!canEdit}
                  onChange={(e) => patchBadge(i, "target", e.target.value)}
                />
              </div>

              <div className="field lv-active-cell">
                <label>Aktif</label>
                <label className="switch" title="Pasif rozet uygulamada görünmez">
                  <input
                    type="checkbox"
                    checked={b.is_active !== false}
                    disabled={!canEdit}
                    onChange={(e) => patchBadge(i, "is_active", e.target.checked)}
                  />
                  <span className="slider" />
                </label>
              </div>

              {canEdit ? (
                <button className="tier-del" title="Rozeti sil" onClick={() => removeBadge(i)}>
                  ✕
                </button>
              ) : (
                <span />
              )}

              <div className="field" style={{ gridColumn: "1 / -1" }}>
                <label>Açıklama</label>
                <input
                  value={b.description || ""}
                  maxLength={120}
                  placeholder={`ör. 09:00'dan önce 5 ${item.name}`}
                  disabled={!canEdit}
                  onChange={(e) => patchBadge(i, "description", e.target.value)}
                />
              </div>

              {canEdit && (
                <IconPicker
                  options={BADGE_ICONS}
                  value={b.icon || "award"}
                  onChange={(v) => patchBadge(i, "icon", v)}
                />
              )}
            </div>
          ))}

          {badges.length === 0 && (
            <div className="empty">Henüz rozet yok.{canEdit ? ' "+ Yeni Rozet" ile ekle.' : ""}</div>
          )}

          <p className="hint">
            Rozet, müşterinin seçilen ölçütteki sayısı hedefe ulaşınca kazanılır (ör. "Toplam {item.name} ≥ 10").
            Değişiklikler sayfanın üstündeki <b>Kaydet</b> ile seviyelerle birlikte kaydedilir.
          </p>
        </>
      )}
    </div>
  );
}

function IconPicker({ options, value, onChange }) {
  const known = options.some((o) => o.key === value);
  return (
    <div className="icon-picker" style={{ gridColumn: "1 / -1" }}>
      {!known && value && (
        <button type="button" className="icon-opt on" title={value}>
          <span className="icon-emoji">{iconEmoji(value)}</span>
          <span className="icon-name">{value}</span>
        </button>
      )}
      {options.map((ic) => (
        <button
          key={ic.key}
          type="button"
          title={ic.key}
          className={"icon-opt" + (value === ic.key ? " on" : "")}
          onClick={() => onChange(ic.key)}
        >
          <span className="icon-emoji">{ic.emoji}</span>
        </button>
      ))}
    </div>
  );
}
