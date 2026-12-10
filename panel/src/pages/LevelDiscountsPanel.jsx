import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { rpc, errText } from "../lib/api";
import { slugify } from "../lib/format";
import { useCan } from "../lib/panelAccess";
import { useToast } from "../components/Toast.jsx";
import { itemText, useLoyaltyItem } from "../lib/loyaltyItem";

// =============================================================================
// Seviye İndirimleri — Koordinat "Seviye İndirimleri" sayfasının Serenity karşılığı.
// Kaynak: public.tiers (Serenity'de seviyeler tablo; Koordinat'ta app_settings JSON'u).
// Bu sayfa ad / eşik / indirim % / renk / ikon / öğrenci seviyesi alanlarını yazar
// (save_level_discounts RPC, discounts yetkisi). Ayrıcalık metni ve aktiflik
// "Seviyeler & Rozetler" sayfasınındır; burada değişmez.
// =============================================================================

// Uygulamadaki ikon adları (Seviyeler & Rozetler ile aynı). Emoji yalnız panelde önizleme.
const ICON_OPTIONS = [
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
const iconEmoji = (key) => ICON_OPTIONS.find((o) => o.key === key)?.emoji || "☕";

const clampInt = (v, min = 0, max = 999999) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

// Ada göre benzersiz kimlik (a-z0-9-), çakışırsa sonuna sayı ekle.
function makeKey(name, existing) {
  const base = slugify(name, 24) || "seviye";
  let key = base.length >= 2 ? base : "seviye";
  let n = 1;
  while (existing.includes(key)) key = `${base}-${++n}`;
  return key;
}

let tmpSeq = 0;

const SAVE_CODES = {
  empty: "En az bir seviye olmalı.",
  get duplicate_threshold() { return itemText("İki seviye aynı {urun} eşiğine sahip olamaz."); },
  duplicate_id: "Seviye anahtarları çakışıyor — bir seviyeyi silip tekrar ekleyin.",
  multiple_student: "Yalnız bir öğrenci seviyesi olabilir.",
  invalid: "Bir alan geçersiz (ad 1–30 karakter, eşik ≥ 0, indirim 0–100).",
};

const fromRow = (t) => ({
  key: t.id,
  id: t.id,
  name: t.name,
  threshold: t.min_coffee,
  discount: t.discount ?? 0,
  color: t.color || "#B87333",
  icon: t.icon || "leaf",
  student: !!t.is_student,
  active: t.is_active !== false,
});

export default function LevelDiscountsPanel() {
  const item = useLoyaltyItem();
  const [tiers, setTiers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canEdit = useCan("discounts", true);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("tiers")
      .select("id, name, min_coffee, discount, color, icon, is_student, is_active")
      .order("min_coffee", { ascending: true });
    if (error) {
      console.error(error);
      toast.error("Seviyeler yüklenemedi: " + errText(error));
      setTiers([]);
    } else {
      setTiers((data || []).map(fromRow));
    }
    setDirty(false);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function patch(i, key, val) {
    setTiers((prev) => {
      const copy = [...prev];
      copy[i] = { ...copy[i], [key]: val };
      return copy;
    });
    setDirty(true);
  }

  function addTier() {
    setTiers((prev) => {
      const maxThr = prev.reduce((m, t) => Math.max(m, Number(t.threshold) || 0), 0);
      return [
        ...prev,
        {
          key: `new-${++tmpSeq}`,
          _new: true,
          name: "Yeni Seviye",
          threshold: maxThr + 50,
          discount: 0,
          color: "#B87333",
          icon: "trophy",
          active: true,
        },
      ];
    });
    setDirty(true);
  }

  // Öğrenci seviyesi TEKTİR: biri işaretlenince diğerlerinin işareti kalkar.
  function toggleStudent(i, on) {
    setTiers((prev) => prev.map((t, idx) => ({ ...t, student: idx === i ? on : false })));
    setDirty(true);
  }

  function removeTier(i) {
    setTiers((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  }

  async function save() {
    // Doğrula + normalize et
    const taken = tiers.filter((t) => !t._new).map((t) => t.id);
    const cleaned = tiers.map((t) => {
      const name = (t.name || "").trim().slice(0, 30) || "Seviye";
      const id = t._new ? makeKey(name, taken) : t.id;
      if (t._new) taken.push(id);
      return {
        id,
        ...(t._new ? { _new: true } : {}),
        name,
        min_coffee: clampInt(t.threshold),
        discount: clampInt(t.discount, 0, 100),
        color: /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "#B87333",
        icon: t.icon || "leaf",
        // Öğrenci seviyesi: onaylanan öğrencilere otomatik atanır, kahveyle
        // kazanılmaz (sunucu: student_tier_id / _tier_of).
        is_student: !!t.student,
        _active: t.active,
      };
    });

    if (cleaned.length === 0) {
      toast.error("En az bir seviye olmalı.");
      return;
    }
    // Eşik benzersizliği (aynı eşikte iki aktif seviye karışıklık yaratır)
    const thrs = cleaned.filter((t) => t._active !== false).map((t) => t.min_coffee);
    if (new Set(thrs).size !== thrs.length) {
      toast.error(itemText("İki seviye aynı {urun} eşiğine sahip olamaz."));
      return;
    }

    cleaned.sort((a, b) => a.min_coffee - b.min_coffee);

    setSaving(true);
    try {
      await rpc(
        "save_level_discounts",
        // eslint-disable-next-line no-unused-vars
        { p_tiers: cleaned.map(({ _active, ...t }) => t) },
        SAVE_CODES
      );
      toast.success("Seviyeler kaydedildi");
      await load();
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSaving(false);
    }
  }

  const readOnly = !canEdit;

  return (
    <div className="wrap content-panel">
      <div className="page-head">
        <div>
          <h1>
            Seviye İndirimleri
            {dirty && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
          </h1>
          <p className="page-sub">
            Üyelik seviyelerini tanımla: ad, {item.name} eşiği, yüzde indirim, renk ve
            ikon. Yeni seviye ekleyebilirsin (ör. 300 {item.name} için üst seviye).
          </p>
        </div>
        <div className="content-actions">
          <button className="btn-secondary" onClick={addTier} disabled={loading || readOnly}>
            + Yeni Seviye
          </button>
          <button className="btn-primary" disabled={saving || loading || readOnly} onClick={save}>
            {saving ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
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
              Düzenledikçe anında güncellenir; kaydetmeden nasıl görüneceğini
              gösterir. */}
          {tiers.length > 0 && (
            <div className="tier-preview">
              {[...tiers]
                .filter((t) => t.active !== false)
                .sort((a, b) => (Number(a.threshold) || 0) - (Number(b.threshold) || 0))
                .map((t, i, arr) => (
                  <div className="tier-step" key={t.key}>
                    <span className="tier-step-badge" style={{ background: t.color || "#B87333" }}>
                      {iconEmoji(t.icon)}
                    </span>
                    <b>{t.name || "Seviye"}</b>
                    <span className="tier-step-meta">
                      {t.student ? "🎓 onaylı öğrenci" : `${t.threshold || 0}+ ${item.name}`}
                      {Number(t.discount) > 0 ? ` · %${t.discount} indirim` : ""}
                    </span>
                    {i < arr.length - 1 && <span className="tier-arrow">→</span>}
                  </div>
                ))}
            </div>
          )}

          {tiers.map((t, i) => (
            <div className="tier-row" key={t.key}>
              <span className="tier-icon-badge" style={{ background: t.color }}>
                {iconEmoji(t.icon)}
              </span>

              <div className="field">
                <label>
                  Seviye adı
                  {t.active === false && (
                    <span className="hint" style={{ margin: 0, display: "inline" }}>
                      {" "}· pasif
                    </span>
                  )}
                </label>
                <input
                  value={t.name || ""}
                  maxLength={30}
                  disabled={readOnly}
                  onChange={(e) => patch(i, "name", e.target.value)}
                />
              </div>

              <div className="field">
                <label>{t.student ? "Sıra (eşik)" : `${item.Name} eşiği (≥)`}</label>
                <input
                  type="number"
                  min={0}
                  value={t.threshold}
                  disabled={readOnly}
                  onChange={(e) => patch(i, "threshold", e.target.value)}
                />
              </div>

              <div className="field">
                <label>İndirim %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={t.discount}
                  disabled={readOnly}
                  onChange={(e) => patch(i, "discount", e.target.value)}
                />
              </div>

              <div className="field">
                <label>Renk</label>
                <input
                  type="color"
                  value={t.color || "#B87333"}
                  disabled={readOnly}
                  onChange={(e) => patch(i, "color", e.target.value)}
                />
              </div>

              <button className="tier-del" title="Seviyeyi sil" disabled={readOnly} onClick={() => removeTier(i)}>
                ✕
              </button>

              <label
                className="tier-student-toggle"
                style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}
              >
                <input
                  type="checkbox"
                  checked={!!t.student}
                  disabled={readOnly}
                  onChange={(e) => toggleStudent(i, e.target.checked)}
                />
                <span>
                  🎓 <b>Öğrenci seviyesi</b> — öğrenci belgesi onaylanan kullanıcılara otomatik
                  atanır, {item.ins} kazanılmaz. Eşik yalnızca diğer seviyelere göre sırasını belirler.
                </span>
              </label>

              {/* İkon seçici (satırın altında, tam genişlik) */}
              <div className="icon-picker" style={{ gridColumn: "1 / -1" }}>
                {ICON_OPTIONS.map((ic) => (
                  <button
                    key={ic.key}
                    type="button"
                    disabled={readOnly}
                    className={"icon-opt" + ((t.icon || "leaf") === ic.key ? " on" : "")}
                    onClick={() => patch(i, "icon", ic.key)}
                  >
                    <span className="icon-emoji">{ic.emoji}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          {tiers.length === 0 && <div className="empty">Henüz seviye yok. "+ Yeni Seviye" ile ekle.</div>}
        </>
      )}

      <p className="hint">
        Bir müşterinin seviyesi, toplam {item.name} sayısı ≥ eşik olan en yüksek
        seviyedir; rolüne bağlı ya da kişiye özel atanmış seviye daha yüksekse o geçerlidir.
        İndirim QR okutmada otomatik hesaplanır; kasada, müşteri ekranında ve mobil
        profilde görünür. En düşük seviyenin eşiği <b>0</b> olmalı (herkes bir seviyeye girsin).
      </p>
    </div>
  );
}
