// =============================================================================
// useModuleSetting — "Akıllı Modüller" ayar bölümünü oku / kaydet
// =============================================================================
// Kaynak: Serenity app_settings.<key> (smart.churn, smart.content_calendar, smart.weather,
// smart.automations). Yazma RLS'i: Ayarlar modülü düzenleme yetkisi (setting_module → settings).
// Varsayılanlar serentycafe-app/supabase/migrations/20261212100200_smart_modules.sql
// tohumlarıyla AYNI — kayıt yoksa (migration çalıştırılmadıysa) modül KAPALI görünür.
// "section" adı Koordinat'tan korunur; Serenity'de app_settings.key sütununa karşılık gelir.
// =============================================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";

export const MODULE_DEFAULTS = {
  "smart.churn": {
    enabled: false, window_days: 30, baseline_days: 90, min_baseline_visits: 3,
    risk_threshold: 60, auto_suggest: true, suggest_min_users: 5, cooldown_days: 21,
    reward_type: "discount", reward_amount: 20, reward_valid_days: 10, welcome_card: true,
  },
  "smart.content_calendar": { enabled: false },
  // Otomasyon akışları — akışlar automation_flows tablosunda; burada genel kurallar.
  "smart.automations": { enabled: false, send_start: "10:00", send_end: "21:00", min_gap_hours: 20, catchup_hours: 48, max_per_tick: 500 },
  "smart.weather": {
    enabled: false,
    location: { name: "", lat: null, lon: null },
    sources: { open_meteo: true, met_no: true, wttr: true },
    min_agreement: 2, refresh_minutes: 10, stale_minutes: 40,
    free_coffee_daily_max: 30,
    // Otomatik pilot (AI) — sunucu varsayılanları micro_autopilot_check ile aynı.
    autopilot: {
      enabled: false, mode: "review", conditions: ["rain", "snow", "cold", "hot"], cold_below: 8, hot_above: 30,
      start_time: "08:00", end_time: "20:00", window_hours: 3, allowed: ["stamps", "notify"],
      max_stamps: 1, max_free: 1, free_min_coffees: 2, max_discount: 15, per_day: 1, per_week: 3, push: true, brief: "",
    },
  },
};

export const MODULE_SECTIONS = Object.keys(MODULE_DEFAULTS);

const merge = (section, v) => {
  const d = MODULE_DEFAULTS[section] || {};
  const out = { ...d, ...(v || {}) };
  for (const k of Object.keys(d)) {
    if (d[k] && typeof d[k] === "object" && !Array.isArray(d[k])) out[k] = { ...d[k], ...(v?.[k] || {}) };
  }
  return out;
};

/** Tüm modüllerin açık/kapalı durumu (sekme rozetleri için). */
export async function fetchModuleStates() {
  const { data, error } = await supabase.from("app_settings").select("key, value").in("key", MODULE_SECTIONS);
  if (error) throw error;
  const map = {};
  for (const s of MODULE_SECTIONS) map[s] = merge(s, data?.find((r) => r.key === s)?.value);
  return map;
}

export function useModuleSetting(section, initial) {
  const [value, setValue] = useState(() => merge(section, initial));
  const [saved, setSaved] = useState(() => merge(section, initial));
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => (alive.current = false), []);

  // ⚠️ initial YALNIZ İLK ÇİZİMDE okunur: sayfa her kayıttan sonra üst
  // durumu günceller; burada yeniden okumak kaydedilmemiş düzenlemeyi silerdi.
  const dirty = JSON.stringify(value) !== JSON.stringify(saved);

  const save = useCallback(
    async (next) => {
      const v = merge(section, next ?? value);
      setSaving(true);
      try {
        const { error } = await supabase.from("app_settings").upsert({ key: section, value: v }, { onConflict: "key" });
        if (error) throw error;
        if (alive.current) {
          setValue(v);
          setSaved(v);
        }
        return v;
      } finally {
        if (alive.current) setSaving(false);
      }
    },
    [section, value],
  );

  const reset = useCallback(() => setValue(saved), [saved]);
  return { value, setValue, saved, save, saving, dirty, reset };
}

/** Edge Function çağrısı (hata gövdesindeki mesajı yüzeye çıkarır). */
export async function callFn(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context?.json?.();
      if (j?.message) msg = j.message;
    } catch {
      /* yut */
    }
    throw new Error(msg);
  }
  if (data && (data.success === false || data.ok === false)) throw new Error(data.message || "İşlem başarısız");
  return data;
}

export const uid = () =>
  (crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 18);
