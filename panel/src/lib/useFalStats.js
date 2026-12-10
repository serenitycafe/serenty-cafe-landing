import { useEffect, useState } from "react";
import { supabase } from "./supabase";

// Analiz → Kullanım: "Fal baktıran" satırı (Koordinat AnalyticsPanel'deki fal_readers).
// Sunucu: public.analytics_fal(p_from, p_to) — migrations/20261212100100_fal_quests.sql.
// range: AnalyticsPanel'in resolveRange() çıktısı ({ from, to, prev: { from, to } }, ms).
// Dönen: { cur, prev } — her biri { fal_readers, fal_readings, coffee, tarot, quest_claims } | null.
export function useFalStats(range, enabled = true) {
  const [stats, setStats] = useState({ cur: null, prev: null });
  const key = range ? `${range.from}|${range.to}|${range.prev?.from}|${range.prev?.to}` : "";

  useEffect(() => {
    if (!enabled || !range) return undefined;
    let alive = true;
    // Serenity analiz RPC'leri aralığı iki uç dahil sayar → [from, to) için 1 ms geri.
    const iso = (ms) => new Date(ms).toISOString();
    const call = (from, to) => supabase.rpc("analytics_fal", { p_from: iso(from), p_to: iso(Math.max(from, to - 1)) });
    Promise.all([call(range.from, range.to), range.prev ? call(range.prev.from, range.prev.to) : Promise.resolve({ data: null })])
      .then(([c, p]) => alive && setStats({ cur: c.error ? null : c.data, prev: p.error ? null : p.data }))
      .catch(() => alive && setStats({ cur: null, prev: null }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return stats;
}
