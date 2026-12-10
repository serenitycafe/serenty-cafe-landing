import { useEffect, useRef, useState } from "react";
import { errText } from "../../lib/api";
import { useCrud, useSettings } from "../../lib/hooks";
import { releaseReplaced, uploadImage } from "../../lib/media";
import { can, canEditSetting, usePanelAccess } from "../../lib/panelAccess";
import { useToast } from "../../components/Toast.jsx";
import GameAwardsSerenity from "../../components/GameAwardsSerenity.jsx";
import { LoadState, ReadOnlyNote, SaveButton, ToggleRow, useSettingsForm } from "./shared.jsx";
import { itemText } from "../../lib/loyaltyItem";

// Ayarlar → Oyun & Fal → Oyunlar (Serenity: games tablosu, app_settings games.prize / games.art,
// game_award_* RPC'leri — migrations/20261212100100_fal_quests.sql).
// Koordinat düzeni: "Oyunlar (Aç/Kapa)" listesi + tek Kaydet → Lobi Görselleri (yükleyince anında
// kaydedilir) → ödül kartları (şu anki kazananlar + şimdi dağıt + skor silme, otomatik dağıtım planı,
// son ödüller). Oyunlar uygulamaya gömülü; yeni oyun eklenmez/silinmez. Koordinat'taki Çekirdek
// Patlaması ve Kahve Savaşları kartları o oyunlara özgü olduğu için yok; Serenity'ye özgü oyun kartı
// metin/renk düzenleme modalı ve ödül kartı metni var.

const HEX = /^#[0-9a-f]{6}$/i;

export default function GamesSettings() {
  const toast = useToast();
  const access = usePanelAccess();
  const canEdit = can(access, "games", true);
  const games = useCrud("games", { order: [["sort", true]] });
  const [active, setActive] = useState({});
  const [savingList, setSavingList] = useState(false);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    setActive(Object.fromEntries(games.rows.map((g) => [g.id, g.is_active])));
  }, [games.rows]);

  const changed = games.rows.filter((g) => active[g.id] !== undefined && active[g.id] !== g.is_active);

  async function saveList() {
    if (!changed.length) return toast.success("Oyun ayarları kaydedildi");
    setSavingList(true);
    try {
      for (const g of changed) await games.save({ is_active: active[g.id] }, g.id);
      toast.success("Oyun ayarları kaydedildi");
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSavingList(false);
    }
  }

  return (
    <section className="content-section">
      <div className="content-head">
        <h2>Oyunlar (Aç/Kapa)</h2>
        <div className="content-actions">
          {canEdit && <SaveButton saving={savingList} onClick={saveList} />}
        </div>
      </div>
      <p className="hint">
        Kapatılan oyun, uygulamadaki oyun lobisinde listelenmez. Oyunların kendisi uygulama sürümüyle gelir; buradan
        metinlerini, renklerini, ödül durumunu ve görünürlüğünü değiştirebilirsin.
      </p>

      {games.loading && !games.rows.length ? (
        <div className="skeleton-block" style={{ height: 240 }} />
      ) : games.error ? (
        <div className="settings-card">
          <p className="hint">Oyunlar yüklenemedi: {games.error}</p>
          <button className="btn-secondary" onClick={() => games.reload()}>
            Tekrar dene
          </button>
        </div>
      ) : games.rows.length === 0 ? (
        <p className="hint">Henüz oyun yok.</p>
      ) : (
        games.rows.map((g) => (
          <label className="toggle-row" key={g.id}>
            <span className="st-game-swatch" style={{ background: `linear-gradient(135deg, ${g.colors?.[0]}, ${g.colors?.[1]})` }} aria-hidden="true" />
            <div className="toggle-info st-grow">
              <span className="toggle-label">
                {g.name}
                {g.badge && <span className="pill free st-pill-gap">{g.badge}</span>}
                {g.prize && <span className="pill active st-pill-gap">Ödüllü</span>}
              </span>
              <span className="toggle-desc">
                {[g.tagline, g.genre].filter(Boolean).join(" · ") || "—"}
              </span>
            </div>
            <span className="st-row-end">
              {canEdit && (
                <button
                  type="button"
                  className="mini-btn"
                  onClick={(e) => {
                    e.preventDefault();
                    setEditing(g);
                  }}
                >
                  ✏️ Düzenle
                </button>
              )}
              <span className="switch">
                <input
                  type="checkbox"
                  checked={active[g.id] !== false}
                  disabled={!canEdit || savingList}
                  onChange={(e) => setActive((s) => ({ ...s, [g.id]: e.target.checked }))}
                />
                <span className="slider" />
              </span>
            </span>
          </label>
        ))
      )}

      <GameArt games={games.rows} />

      <PrizeCard />

      {(can(access, "games") || can(access, "analytics")) && <GameAwardsSerenity canAward={canEdit} />}

      {editing && (
        <GameModal
          game={editing}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            await games.save(values, editing.id);
            setEditing(null);
            toast.success("Oyun kaydedildi");
          }}
        />
      )}
    </section>
  );
}

// Lobi görselleri — app_settings games.art ({ reward, <oyun id> } → R2 adresi). Mobil: src/app/(tabs)/games.js
// (useGameArt). Görseller uygulama paketinde DEĞİL: buradan yüklenip değiştirilir, sürüm gerekmez.
// Yüklenir yüklenmez kaydedilir; değiştirilen/kaldırılan eski görsel R2'den silinir (releaseReplaced).
const ART_KEY = "games.art";

function GameArt({ games }) {
  const toast = useToast();
  const access = usePanelAccess();
  const s = useSettings([ART_KEY]);
  const [uploading, setUploading] = useState(null);
  const [saving, setSaving] = useState(false);
  const art = s.values[ART_KEY] && typeof s.values[ART_KEY] === "object" ? s.values[ART_KEY] : {};
  const artRef = useRef(art);
  artRef.current = art;
  const editable = canEditSetting(access, ART_KEY, !!s.rows[ART_KEY]);

  const items = [
    {
      key: "reward",
      label: "Ödül kartı",
      get desc() { return itemText("“Her oyunda 1. olan {urun} kazanır” kartının zemini"); },
      ratio: 3.2,
      hint: "Geniş yatay (ör. 1500×470). Görsel koyu perdenin altında kalır; sade/koyu tonlar okunurluğu korur.",
    },
    ...games.map((g) => ({
      key: g.id,
      label: g.name,
      desc: "Oyun afişi (gömülü afişin yerine geçer)",
      ratio: 3 / 4,
      hint: "Dikey 3:4 (ör. 900×1200). Öne çıkan kartta 16:9 ortadan kırpılır — ana nesneyi ortaya, yazısız koyun.",
    })),
  ];

  async function persist(next) {
    const old = artRef.current;
    setSaving(true);
    try {
      await s.save(ART_KEY, next, { is_public: true, description: "Oyun lobisi görselleri: { reward, <oyun id> } → görsel adresi" });
      releaseReplaced(old, next);
      toast.success("Lobi görseli kaydedildi");
    } catch (e) {
      console.error(e);
      toast.error("Kaydedilemedi: " + errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function upload(key, file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Lütfen bir resim dosyası seç.");
    if (file.size > 10 * 1024 * 1024) return toast.error("Görsel 10 MB'den küçük olmalı.");
    setUploading(key);
    try {
      const url = await uploadImage(file, "games", { id: `art-${key}` });
      await persist({ ...artRef.current, [key]: url });
    } catch (e) {
      console.error(e);
      toast.error("Görsel yüklenemedi: " + errText(e));
    } finally {
      setUploading(null);
    }
  }

  return (
    <>
      <div className="content-head" style={{ marginTop: 28 }}>
        <h2>Lobi Görselleri</h2>
        {/* Ayrı "Kaydet" YOK: yükleme/kaldırma anında kaydedilir. */}
        <div className="content-actions">
          {(saving || !!uploading) && (
            <span className="hint" style={{ margin: 0 }}>
              {uploading ? "Yükleniyor…" : "Kaydediliyor…"}
            </span>
          )}
        </div>
      </div>
      <p className="hint">
        Oyun lobisindeki kartların arka planları. Yüklenen görsel otomatik küçültülüp <b>WebP</b>&apos;ye çevrilir ve{" "}
        <b>anında kaydedilir</b>; değiştirilen ya da kaldırılan eski görsel sunucudan silinir. Görsel yoksa uygulama
        kendi afişini gösterir.
      </p>
      {s.loading || s.error ? (
        <LoadState form={s} height={200} />
      ) : (
        <>
          {!editable && <ReadOnlyNote keys={[ART_KEY]} />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 16, marginTop: 12 }}>
            {items.map((it) => {
              const url = art[it.key] || "";
              const busy = uploading === it.key;
              return (
                <div key={it.key} className="splash-field">
                  <span className="lnum-label">{it.label}</span>
                  <span className="lnum-hint">{it.desc}</span>
                  {/* Önizleme — uygulamadaki gibi aynı oranda, ortadan kırpılmış. */}
                  <div
                    style={{
                      aspectRatio: String(it.ratio),
                      maxHeight: 260,
                      borderRadius: 18,
                      overflow: "hidden",
                      background: url
                        ? `url("${url}") center / cover no-repeat`
                        : "linear-gradient(135deg, var(--green-50, #E6EEE3), var(--green-200, #B7C4B0))",
                      border: "1px solid var(--border, #DDE5D8)",
                      margin: "8px 0",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "var(--text-2, #566557)",
                      fontSize: 13,
                    }}
                  >
                    {!url && "Görsel yok"}
                  </div>
                  {editable && (
                    <div className="splash-upload-row" style={{ gap: 8, display: "flex" }}>
                      <label className="btn-secondary upload-btn">
                        {busy ? "Yükleniyor…" : url ? "📤 Değiştir" : "📤 Görsel Yükle"}
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          disabled={!!uploading || saving}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            upload(it.key, f);
                          }}
                        />
                      </label>
                      {!!url && (
                        <button
                          className="btn-secondary"
                          disabled={!!uploading || saving}
                          onClick={() => {
                            if (window.confirm(`${it.label} görseli kaldırılsın mı?`)) {
                              const next = { ...artRef.current };
                              delete next[it.key];
                              persist(next);
                            }
                          }}
                        >
                          Kaldır
                        </button>
                      )}
                    </div>
                  )}
                  <span className="lnum-hint">{it.hint}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// Oyun lobisindeki ödül kartının metni (Serenity'ye özgü). Kazanana verilen kahve adedi
// Koordinat'taki gibi "Otomatik Dağıtım" kartında (games.prize_rewards).
const PRIZE_FIELDS = [{ key: "games.prize", def: { title: "", sub: "" }, description: "Oyunlar ekranındaki ödül metni" }];

function PrizeCard() {
  const f = useSettingsForm(PRIZE_FIELDS);
  if (f.loading || f.error) return <LoadState form={f} height={200} />;
  const p = f.draft["games.prize"] && typeof f.draft["games.prize"] === "object" ? f.draft["games.prize"] : {};
  const lockP = !f.editable("games.prize") || f.saving;

  return (
    <div className="settings-card" style={{ marginTop: 20 }}>
      <div className="settings-card-head">
        <div>
          <h3>Ödül Kartı</h3>
          <p className="settings-card-sub">{itemText("Oyun lobisindeki “1. olan {urun} kazanır” kartının metni.")}</p>
        </div>
        {f.canEdit && (
          <SaveButton
            saving={f.saving}
            onClick={() =>
              f.save("Ödül kartı", { validate: (d) => (!String(d["games.prize"]?.title || "").trim() ? "Ödül başlığı boş olamaz." : null) })
            }
          />
        )}
      </div>
      {!f.canEdit && <ReadOnlyNote keys={PRIZE_FIELDS.map((x) => x.key)} />}
      <div className="settings-grid-2">
        <div className="field">
          <label htmlFor="gp-title">Ödül başlığı</label>
          <input
            id="gp-title"
            value={p.title || ""}
            maxLength={80}
            disabled={lockP}
            onChange={(e) => f.set("games.prize", { ...p, title: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="gp-sub">Alt metin</label>
          <input
            id="gp-sub"
            value={p.sub || ""}
            maxLength={120}
            disabled={lockP}
            onChange={(e) => f.set("games.prize", { ...p, sub: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}

function GameModal({ game, onClose, onSave }) {
  const toast = useToast();
  const [d, setD] = useState(() => ({
    name: game.name || "",
    tagline: game.tagline || "",
    genre: game.genre || "",
    colors: [game.colors?.[0] || "#2D5925", game.colors?.[1] || "#193B24"],
    icon: game.icon || "",
    badge: game.badge || "",
    prize: !!game.prize,
    max_score: game.max_score ?? 1000000,
    sort: game.sort ?? 0,
  }));
  const [busy, setBusy] = useState(false);
  const set = (p) => setD((x) => ({ ...x, ...p }));
  const setColor = (i, v) => set({ colors: d.colors.map((c, j) => (j === i ? v : c)) });

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function save() {
    if (!d.name.trim()) return toast.error("Oyun adı zorunlu");
    if (!HEX.test(d.colors[0]) || !HEX.test(d.colors[1])) return toast.error("Renkler #RRGGBB biçiminde olmalı");
    const max = Number(d.max_score);
    if (!(Number.isInteger(max) && max > 0)) return toast.error("En yüksek skor pozitif tam sayı olmalı");
    setBusy(true);
    try {
      await onSave({
        name: d.name.trim(),
        tagline: d.tagline.trim(),
        genre: d.genre.trim(),
        colors: d.colors.map((c) => c.toUpperCase()),
        icon: d.icon.trim() || "gamepad-2",
        badge: d.badge.trim() || null,
        prize: !!d.prize,
        max_score: max,
        sort: Number(d.sort) || 0,
      });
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
          <h3>Oyunu Düzenle</h3>
          <button className="modal-x" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <p className="modal-sub">
          <b>{game.name}</b> · oyun lobisindeki kartın metni, rengi ve ödül durumu.
        </p>

        <div className="modal-body">
          <div className="st-game-preview" style={{ background: `linear-gradient(135deg, ${d.colors[0]}, ${d.colors[1]})` }}>
            <b>{d.name || "Oyun adı"}</b>
            <span>{d.tagline || "Kısa açıklama"}</span>
            {d.badge && <i>{d.badge}</i>}
          </div>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor="gm-name">Ad</label>
              <input id="gm-name" value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="gm-genre">Tür</label>
              <input id="gm-genre" value={d.genre} maxLength={20} placeholder="Refleks, Bulmaca…" onChange={(e) => set({ genre: e.target.value })} />
            </div>
            <div className="field st-span-2">
              <label htmlFor="gm-tag">Kısa açıklama ({d.tagline.length}/80)</label>
              <input id="gm-tag" value={d.tagline} maxLength={80} onChange={(e) => set({ tagline: e.target.value })} />
            </div>
            {[0, 1].map((i) => (
              <div className="field" key={i}>
                <label htmlFor={`gm-col-${i}`}>{i === 0 ? "Renk 1" : "Renk 2"}</label>
                <div className="st-color">
                  <input
                    type="color"
                    aria-label={`Renk ${i + 1} seç`}
                    value={HEX.test(d.colors[i]) ? d.colors[i] : "#000000"}
                    onChange={(e) => setColor(i, e.target.value.toUpperCase())}
                  />
                  <input id={`gm-col-${i}`} value={d.colors[i]} maxLength={7} onChange={(e) => setColor(i, e.target.value)} />
                </div>
              </div>
            ))}
            <div className="field">
              <label htmlFor="gm-badge">Rozet</label>
              <input id="gm-badge" value={d.badge} maxLength={16} placeholder="ör. YENİ" onChange={(e) => set({ badge: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="gm-icon">İkon</label>
              <input id="gm-icon" value={d.icon} maxLength={40} onChange={(e) => set({ icon: e.target.value })} />
              <span className="field-hint">Uygulamadaki ikon adı</span>
            </div>
            <div className="field">
              <label htmlFor="gm-max">Kabul edilen en yüksek skor</label>
              <input id="gm-max" type="number" min={1} step={1} value={d.max_score} onChange={(e) => set({ max_score: e.target.value })} />
              <span className="field-hint">Hile koruması: üstündeki skorlar reddedilir</span>
            </div>
            <div className="field">
              <label htmlFor="gm-sort">Sıra</label>
              <input id="gm-sort" type="number" value={d.sort} onChange={(e) => set({ sort: e.target.value })} />
            </div>
          </div>
          <ToggleRow label="Ödüllü" desc={itemText("Ödül döneminin birincisi ücretsiz {urun} kazanır")} checked={d.prize} onChange={(v) => set({ prize: v })} />
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className="btn-primary" disabled={busy} onClick={save}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>
      </div>
    </div>
  );
}
