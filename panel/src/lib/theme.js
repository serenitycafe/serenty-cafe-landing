// Tema yönetimi — açık / koyu / sistem.
//
// Tema `<html data-theme="light|dark">` üzerinden uygulanır; styles.css içindeki
// tüm renkler bu seçiciye bağlı token'lardan okunur. Seçim localStorage'da
// tutulur (cihaz bazlı; hesaba bağlı DEĞİL — kasa tableti ile yöneticinin
// dizüstü farklı tercih isteyebilir).
//
// "system" modunda işletim sisteminin tercihi izlenir ve OS teması değişince
// panel canlı olarak takip eder.

const KEY = "serenity-panel-theme"; // "light" | "dark" | "system"
export const THEMES = ["light", "dark", "system"];

const mq = () =>
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

/** Kayıtlı tercih ("light" | "dark" | "system"). Varsayılan: açık. */
export function getStoredTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.includes(v) ? v : "light";
  } catch {
    return "light";
  }
}

/** Tercihin o an karşılık geldiği gerçek tema ("light" | "dark"). */
export function resolveTheme(pref = getStoredTheme()) {
  if (pref === "system") return mq()?.matches ? "dark" : "light";
  return pref === "dark" ? "dark" : "light";
}

/** data-theme'i DOM'a yazar. */
function paint(pref) {
  document.documentElement.setAttribute("data-theme", resolveTheme(pref));
}

/**
 * Tercihi kaydeder + hemen uygular.
 * @param {"light"|"dark"|"system"} pref
 */
export function setTheme(pref) {
  const next = THEMES.includes(pref) ? pref : "light";
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* özel sekmede yazma engellenebilir — tema yine de uygulanır */
  }
  paint(next);
  window.dispatchEvent(new CustomEvent("serenity-theme-change", { detail: next }));
  return next;
}

/**
 * Uygulama açılışında çağrılır (main.jsx). Kayıtlı temayı uygular ve "system"
 * modundaysa OS değişimini dinler.
 */
export function initTheme() {
  paint(getStoredTheme());

  const m = mq();
  // OS teması değişti: yalnızca "system" modundayken yeniden boya.
  m?.addEventListener?.("change", () => {
    if (getStoredTheme() === "system") paint("system");
  });
}
