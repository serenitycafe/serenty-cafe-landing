// =============================================================================
// useStampGoal — yaprak hedefini panel ayarından okuyan hook (Koordinat API'si)
// =============================================================================
// Serenity kaynağı: app_settings → key 'loyalty.stamp_goal' (sayı).
// Kart dolunca 1 ücretsiz kahve verilir (sunucu: _add_stamps). Ayar
// okunamazsa STAMP_GOAL (8) kullanılır.
// -----------------------------------------------------------------------------

import { useEffect, useState } from "react";
import { STAMP_GOAL, supabase } from "./supabase";

/** @returns {{ stampsPerCard: number, freePerCard: number }} */
export function useLoyaltyConfig() {
  const [cfg, setCfg] = useState({ stampsPerCard: STAMP_GOAL, freePerCard: 1 });

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "loyalty.stamp_goal")
        .maybeSingle();
      if (!alive || error) return;
      const n = Math.floor(Number(data?.value));
      if (Number.isFinite(n) && n > 0) setCfg({ stampsPerCard: n, freePerCard: 1 });
    })();
    return () => {
      alive = false;
    };
  }, []);

  return cfg;
}

/** @returns {number} kart başına yaprak sayısı */
export function useStampGoal() {
  return useLoyaltyConfig().stampsPerCard;
}
