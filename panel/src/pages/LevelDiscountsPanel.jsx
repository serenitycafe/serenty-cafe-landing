import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/Toast.jsx";

// Mobil Ionicons ile eşleşen ikon seçenekleri (emoji sadece panelde önizleme).
const ICON_OPTIONS = [
  { key: "cafe", emoji: "☕" },
  { key: "ribbon", emoji: "🎗️" },
  { key: "star", emoji: "⭐" },
  { key: "diamond", emoji: "💎" },
  { key: "trophy", emoji: "🏆" },
  { key: "sparkles", emoji: "✨" },
  { key: "flame", emoji: "🔥" },
  { key: "medal", emoji: "🏅" },
];
const iconEmoji = (key) =>
  ICON_OPTIONS.find((o) => o.key === key)?.emoji || "☕";

// Panel hiç kayıt bulamazsa gösterilecek varsayılan (mobil ile aynı).
const DEFAULT_TIERS = [
  { key: "bronz", name: "Bronz", threshold: 0, discount: 0, color: "#B87333", icon: "cafe" },
  { key: "gumus", name: "Gümüş", threshold: 25, discount: 0, color: "#8E939E", icon: "ribbon" },
  { key: "gold", name: "Gold", threshold: 50, discount: 5, color: "#D95600", icon: "star" },
  { key: "platin", name: "Platin", threshold: 100, discount: 10, color: "#5E6E86", icon: "diamond" },
];

const clampInt = (v, min = 0, max = 999999) =>
  Math.max(min, Math.min(max, Math.round(Number(v) || 0)));

// Ada göre benzersiz key üret (a-z0-9), çakışırsa sonuna sayı ekle.
function makeKey(name, existing) {
  let base =
    (name || "")
      .toLowerCase()
      .replace(/ı/g, "i")
      .replace(/ş/g, "s")
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c")
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 20) || "seviye";
  let key = base;
  let n = 1;
  while (existing.includes(key)) key = base + ++n;
  return key;
}

export default function LevelDiscountsPanel() {
  const [tiers, setTiers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("app_settings")
      .select("value")
      .eq("section", "loyalty_tiers")
      .maybeSingle();
    if (!error && Array.isArray(data?.value) && data.value.length) {
      const sorted = [...data.value].sort(
        (a, b) => (a.threshold || 0) - (b.threshold || 0)
      );
      setTiers(sorted);
    } else if (error) {
      console.error(error);
      toast.error("Seviyeler yüklenemedi: " + error.message);
      setTiers(DEFAULT_TIERS);
    } else {
      setTiers(DEFAULT_TIERS);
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
      const maxThr = prev.reduce((m, t) => Math.max(m, t.threshold || 0), 0);
      const key = makeKey("seviye", prev.map((t) => t.key));
      return [
        ...prev,
        {
          key,
          name: "Yeni Seviye",
          threshold: maxThr + 50,
          discount: 0,
          color: "#B87333",
          icon: "trophy",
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
    const cleaned = tiers.map((t) => ({
      key: t.key,
      name: (t.name || "").trim() || "Seviye",
      threshold: clampInt(t.threshold),
      discount: clampInt(t.discount, 0, 100),
      color: t.color || "#B87333",
      icon: t.icon || "cafe",
      // Öğrenci seviyesi: onaylanan öğrencilere otomatik atanır, kahveyle
      // kazanılmaz (sunucu: student_tier_key / tier_key).
      ...(t.student ? { student: true } : {}),
    }));

    if (cleaned.length === 0) {
      toast.error("En az bir seviye olmalı.");
      return;
    }
    // Eşik benzersizliği (aynı eşikte iki seviye karışıklık yaratır)
    const thrs = cleaned.map((t) => t.threshold);
    if (new Set(thrs).size !== thrs.length) {
      toast.error("İki seviye aynı kahve eşiğine sahip olamaz.");
      return;
    }
    // key benzersizliği güvence
    const keys = cleaned.map((t) => t.key);
    if (new Set(keys).size !== keys.length) {
      toast.error("Seviye anahtarları çakışıyor — bir seviyeyi silip tekrar ekleyin.");
      return;
    }

    cleaned.sort((a, b) => a.threshold - b.threshold);

    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("app_settings").upsert(
      { section: "loyalty_tiers", value: cleaned, updated_by: u?.user?.id || null },
      { onConflict: "section" }
    );
    setSaving(false);
    if (error) {
      console.error(error);
      toast.error("Kaydedilemedi: " + error.message);
    } else {
      setTiers(cleaned);
      setDirty(false);
      toast.success("Seviyeler kaydedildi");
    }
  }

  return (
    <div className="wrap content-panel">
      <div className="page-head">
        <div>
          <h1>
            Seviye İndirimleri
            {dirty && <span className="dirty-dot" title="Kaydedilmemiş değişiklik" />}
          </h1>
          <p className="page-sub">
            Üyelik seviyelerini tanımla: ad, kahve eşiği, yüzde indirim, renk ve
            ikon. Yeni seviye ekleyebilirsin (ör. 300 kahve için üst seviye).
          </p>
        </div>
        <div className="content-actions">
          <button className="btn-secondary" onClick={addTier} disabled={loading}>
            + Yeni Seviye
          </button>
          <button className="btn-primary" disabled={saving || loading} onClick={save}>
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
                .sort((a, b) => (a.threshold || 0) - (b.threshold || 0))
                .map((t, i, arr) => (
                  <div className="tier-step" key={t.key}>
                    <span
                      className="tier-step-badge"
                      style={{ background: t.color || "#B87333" }}
                    >
                      {iconEmoji(t.icon)}
                    </span>
                    <b>{t.name || "Seviye"}</b>
                    <span className="tier-step-meta">
                      {t.student ? "🎓 onaylı öğrenci" : `${t.threshold || 0}+ kahve`}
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
                <label>Seviye adı</label>
                <input
                  value={t.name || ""}
                  onChange={(e) => patch(i, "name", e.target.value)}
                />
              </div>

              <div className="field">
                <label>{t.student ? "Sıra (eşik)" : "Kahve eşiği (≥)"}</label>
                <input
                  type="number"
                  min={0}
                  value={t.threshold}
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
                  onChange={(e) => patch(i, "discount", e.target.value)}
                />
              </div>

              <div className="field">
                <label>Renk</label>
                <input
                  type="color"
                  value={t.color || "#B87333"}
                  onChange={(e) => patch(i, "color", e.target.value)}
                />
              </div>

              <button
                className="tier-del"
                title="Seviyeyi sil"
                onClick={() => removeTier(i)}
              >
                ✕
              </button>

              <label
                className="tier-student-toggle"
                style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}
              >
                <input
                  type="checkbox"
                  checked={!!t.student}
                  onChange={(e) => toggleStudent(i, e.target.checked)}
                />
                <span>
                  🎓 <b>Öğrenci seviyesi</b> — öğrenci belgesi onaylanan kullanıcılara otomatik
                  atanır, kahveyle kazanılmaz. Eşik yalnızca diğer seviyelere göre sırasını belirler.
                </span>
              </label>

              {/* İkon seçici (satırın altında, tam genişlik) */}
              <div className="icon-picker" style={{ gridColumn: "1 / -1" }}>
                {ICON_OPTIONS.map((ic) => (
                  <button
                    key={ic.key}
                    type="button"
                    className={"icon-opt" + ((t.icon || "cafe") === ic.key ? " on" : "")}
                    onClick={() => patch(i, "icon", ic.key)}
                  >
                    <span className="icon-emoji">{ic.emoji}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          {tiers.length === 0 && (
            <div className="empty">
              Henüz seviye yok. "+ Yeni Seviye" ile ekle.
            </div>
          )}
        </>
      )}

      <p className="hint">
        Bir müşterinin seviyesi, toplam kahve sayısı ≥ eşik olan en yüksek
        seviyedir. İndirim QR okutmada otomatik hesaplanır; kasada, müşteri
        ekranında ve mobil profilde görünür. En düşük seviyenin eşiği <b>0</b>
        olmalı (herkes bir seviyeye girsin).
      </p>
    </div>
  );
}
