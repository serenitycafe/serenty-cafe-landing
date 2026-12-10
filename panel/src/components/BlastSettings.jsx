import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useToast } from "./Toast.jsx";

// =============================================================================
// BlastSettings — Çekirdek Patlaması ayarları (Ayarlar → Oyunlar)
// =============================================================================
// İki parça:
//   1. Denge → app_settings.game_tuning.blast
//      (diğer oyunların game_tuning anahtarları KORUNUR — birleştirilerek yazılır)
//   2. Düşman tipleri → blast_enemies tablosu (satır satır kaydedilir)
//
// Mobil: src/games/bean-blast/config.ts (sanitizeBlast / sanitizeEnemies).
// Aralıklar orada da AYNEN kelepçeleniyor; biri değişirse diğeri de değişmeli.
// Sunucu: supabase/game_bean_blast.sql.
//
// ÖDÜLSÜZ oyun: ücretsiz kahve verilmez (game_award_games listesinde değil).
// Oyun içinde damga da yok.
//
// ⚠️ Atış hızı ve dalga bütçesi skor hızını büyütür; game_limits('blast')
// max_pts_per_sec bu aralıkların tavanına göre hesaplandı.
// =============================================================================

const TUNE_DEFAULTS = {
  fireRate: 4,
  waveBase: 55,
  waveGrowth: 2.55,
  specialChance: 0.09,
};

const clamp = (v, min, max, d) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  return Math.max(min, Math.min(max, n));
};

function sanitizeTune(raw) {
  const r = raw || {};
  return {
    fireRate: clamp(r.fireRate, 2, 6, TUNE_DEFAULTS.fireRate),
    waveBase: Math.round(clamp(r.waveBase, 40, 200, TUNE_DEFAULTS.waveBase)),
    waveGrowth: clamp(r.waveGrowth, 1.6, 3.0, TUNE_DEFAULTS.waveGrowth),
    specialChance: clamp(r.specialChance, 0, 0.25, TUNE_DEFAULTS.specialChance),
  };
}

const SPRITES = [
  ["bean", "Çekirdek yığını"],
  ["ice", "Buz küpü"],
  ["cup", "Koordinat bardağı"],
  ["foam", "Köpük topu"],
  ["giant", "Dev çekirdek (boss)"],
  ["latte", "Latte fincanı (boss)"],
  ["moka", "Moka pot (boss)"],
  ["gem", "Kahve kristali (ana hedef)"],
];

function sanitizeEnemy(e) {
  return {
    type: String(e.type || "").trim().toLowerCase(),
    name: String(e.name || "").trim() || String(e.type || ""),
    hp_multiplier: clamp(e.hp_multiplier, 0.2, 5, 1),
    speed_multiplier: clamp(e.speed_multiplier, 0.4, 2, 1),
    sprite_key: SPRITES.some(([k]) => k === e.sprite_key) ? e.sprite_key : "bean",
    spawn_weight: clamp(e.spawn_weight, 0, 100, 1),
    min_wave: Math.round(clamp(e.min_wave, 1, 200, 1)),
    is_boss: !!e.is_boss,
    enabled: e.enabled !== false,
    sort_order: Math.round(clamp(e.sort_order, 0, 999, 0)),
  };
}

export default function BlastSettings() {
  const toast = useToast();
  const [tune, setTune] = useState(TUNE_DEFAULTS);
  const [enemies, setEnemies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: s }, { data: rows, error }] = await Promise.all([
      supabase.from("app_settings").select("value").eq("section", "game_tuning").maybeSingle(),
      supabase.from("blast_enemies").select("*").order("sort_order"),
    ]);
    setTune(sanitizeTune(s?.value?.blast));
    setMissing(!!error);
    setEnemies((rows || []).map((r) => ({ ...r, _dirty: false, _new: false })));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveTune() {
    setSaving("tune");
    // Güncel değeri tekrar oku: arada başka bir sekmeden jungle/piano
    // ayarı kaydedildiyse ezilmesin.
    const { data: s } = await supabase.from("app_settings").select("value").eq("section", "game_tuning").maybeSingle();
    const next = { ...(s?.value || {}), blast: sanitizeTune(tune) };
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("app_settings")
      .upsert({ section: "game_tuning", value: next, updated_by: u?.user?.id || null }, { onConflict: "section" });
    setSaving(null);
    if (error) toast.error("Kaydedilemedi: " + error.message);
    else {
      setTune(next.blast);
      toast.success("Çekirdek Patlaması ayarları kaydedildi");
    }
  }

  const patch = (i, p) => setEnemies((list) => list.map((e, j) => (j === i ? { ...e, ...p, _dirty: true } : e)));

  async function saveEnemy(i) {
    const row = sanitizeEnemy(enemies[i]);
    if (!/^[a-z][a-z0-9_]{1,23}$/.test(row.type)) {
      toast.error("Tip anahtarı küçük harf/rakam/alt çizgi olmalı (ör. iced_latte)");
      return;
    }
    setSaving("e" + i);
    const { error } = await supabase.from("blast_enemies").upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "type" });
    setSaving(null);
    if (error) toast.error("Kaydedilemedi: " + error.message);
    else {
      setEnemies((list) => list.map((e, j) => (j === i ? { ...row, _dirty: false, _new: false } : e)));
      toast.success(`${row.name} kaydedildi`);
    }
  }

  async function deleteEnemy(i) {
    const e = enemies[i];
    if (e._new) {
      setEnemies((list) => list.filter((_, j) => j !== i));
      return;
    }
    if (!window.confirm(`"${e.name}" silinsin mi? (Kapatmak için "Açık" kutusunu da kaldırabilirsiniz.)`)) return;
    const { error } = await supabase.from("blast_enemies").delete().eq("type", e.type);
    if (error) toast.error("Silinemedi: " + error.message);
    else setEnemies((list) => list.filter((_, j) => j !== i));
  }

  function addEnemy() {
    setEnemies((list) => [
      ...list,
      {
        type: "",
        name: "",
        hp_multiplier: 1,
        speed_multiplier: 1,
        sprite_key: "bean",
        spawn_weight: 2,
        min_wave: 1,
        is_boss: false,
        enabled: true,
        sort_order: (list[list.length - 1]?.sort_order || 0) + 1,
        _dirty: true,
        _new: true,
      },
    ]);
  }

  if (loading) {
    return (
      <div className="settings-card" style={{ marginTop: 20 }}>
        <p className="hint">Çekirdek Patlaması ayarları yükleniyor…</p>
      </div>
    );
  }

  const num = (v) => (v === "" || v == null ? "" : v);
  const cell = { padding: "6px 4px", verticalAlign: "middle" };
  const input = { width: "100%", minWidth: 0, padding: "6px 8px", borderRadius: 8, border: "1px solid #F3E7DC", font: "inherit" };

  return (
    <>
      <div className="settings-card" style={{ marginTop: 20 }}>
        <div className="settings-card-head">
          <div>
            <h3>💥 Çekirdek Patlaması — Denge</h3>
            <p className="settings-card-sub">Değişiklik oyuncunun bir sonraki oyun açılışında geçerli olur.</p>
          </div>
          <button className="btn-primary" disabled={saving === "tune"} onClick={saveTune}>
            {saving === "tune" ? "Kaydediliyor…" : "Kaydet"}
          </button>
        </div>

        <div className="field">
          <label>Başlangıç atış hızı (atış/sn)</label>
          <input type="number" min={2} max={6} step={0.1} value={num(tune.fireRate)} onChange={(e) => setTune((t) => ({ ...t, fireRate: e.target.value }))} />
          <span className="field-hint">2 – 6 (varsayılan 4). Oyun yavaş başlar; her seviye +%7 hızlanır.</span>
        </div>
        <div className="field">
          <label>1. dalganın toplam HP&apos;si</label>
          <input type="number" min={40} max={200} step={5} value={num(tune.waveBase)} onChange={(e) => setTune((t) => ({ ...t, waveBase: e.target.value }))} />
          <span className="field-hint">40 – 200 (varsayılan 55). Büyüdükçe oyun zorlaşır.</span>
        </div>
        <div className="field">
          <label>Seviye zorluk eğrisi (üs)</label>
          <input type="number" min={1.6} max={3} step={0.05} value={num(tune.waveGrowth)} onChange={(e) => setTune((t) => ({ ...t, waveGrowth: e.target.value }))} />
          <span className="field-hint">1,6 – 3,0 (varsayılan 2,55). Büyüdükçe ileri seviyeler çok daha zor — 100. seviye aylarca sürer.</span>
        </div>
        <div className="field">
          <label>Özel hedef olasılığı</label>
          <input type="number" min={0} max={0.25} step={0.01} value={num(tune.specialChance)} onChange={(e) => setTune((t) => ({ ...t, specialChance: e.target.value }))} />
          <span className="field-hint">0 – 0,25 (varsayılan 0,09). Altın / gökkuşağı / bomba yığınlarının çıkma şansı (2. seviyeden itibaren).</span>
        </div>
      </div>

      <div className="settings-card" style={{ marginTop: 20 }}>
        <div className="settings-card-head">
          <div>
            <h3>🫘 Düşman Tipleri</h3>
            <p className="settings-card-sub">
              HP/hız çarpanı, görsel ve doğma ağırlığı. Ağırlık 0 = normal dalgada çıkmaz. Boss tipleri her 5 seviyede sırayla gelir.
            </p>
          </div>
          <button className="btn-secondary" onClick={addEnemy} disabled={missing}>
            + Yeni tip
          </button>
        </div>
        {missing ? (
          <p className="hint">blast_enemies tablosu yok — önce supabase/game_bean_blast.sql çalıştırılmalı. Uygulama varsayılan tipleri kullanıyor.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "#8D6E63" }}>
                  <th style={cell}>Anahtar</th>
                  <th style={cell}>Ad</th>
                  <th style={cell}>Görsel</th>
                  <th style={cell}>HP ×</th>
                  <th style={cell}>Hız ×</th>
                  <th style={cell}>Ağırlık</th>
                  <th style={cell}>İlk dalga</th>
                  <th style={cell}>Boss</th>
                  <th style={cell}>Açık</th>
                  <th style={cell} />
                </tr>
              </thead>
              <tbody>
                {enemies.map((e, i) => (
                  <tr key={e._new ? `new-${i}` : e.type} style={{ borderTop: "1px solid #F3E7DC" }}>
                    <td style={{ ...cell, width: 110 }}>
                      <input style={input} value={e.type} disabled={!e._new} onChange={(ev) => patch(i, { type: ev.target.value })} placeholder="iced_latte" />
                    </td>
                    <td style={{ ...cell, minWidth: 150 }}>
                      <input style={input} value={e.name} onChange={(ev) => patch(i, { name: ev.target.value })} />
                    </td>
                    <td style={{ ...cell, width: 150 }}>
                      <select style={input} value={e.sprite_key} onChange={(ev) => patch(i, { sprite_key: ev.target.value })}>
                        {SPRITES.map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={{ ...cell, width: 74 }}>
                      <input style={input} type="number" step={0.05} min={0.2} max={5} value={num(e.hp_multiplier)} onChange={(ev) => patch(i, { hp_multiplier: ev.target.value })} />
                    </td>
                    <td style={{ ...cell, width: 74 }}>
                      <input style={input} type="number" step={0.05} min={0.4} max={2} value={num(e.speed_multiplier)} onChange={(ev) => patch(i, { speed_multiplier: ev.target.value })} />
                    </td>
                    <td style={{ ...cell, width: 74 }}>
                      <input style={input} type="number" step={1} min={0} max={100} value={num(e.spawn_weight)} onChange={(ev) => patch(i, { spawn_weight: ev.target.value })} />
                    </td>
                    <td style={{ ...cell, width: 74 }}>
                      <input style={input} type="number" step={1} min={1} max={200} value={num(e.min_wave)} onChange={(ev) => patch(i, { min_wave: ev.target.value })} />
                    </td>
                    <td style={cell}>
                      <input type="checkbox" checked={!!e.is_boss} onChange={(ev) => patch(i, { is_boss: ev.target.checked })} />
                    </td>
                    <td style={cell}>
                      <input type="checkbox" checked={e.enabled !== false} onChange={(ev) => patch(i, { enabled: ev.target.checked })} />
                    </td>
                    <td style={{ ...cell, whiteSpace: "nowrap" }}>
                      <button className="btn-primary" disabled={!e._dirty || saving === "e" + i} onClick={() => saveEnemy(i)} style={{ padding: "6px 12px" }}>
                        {saving === "e" + i ? "…" : "Kaydet"}
                      </button>{" "}
                      <button className="btn-secondary" onClick={() => deleteEnemy(i)} style={{ padding: "6px 10px" }} title="Sil">
                        🗑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
