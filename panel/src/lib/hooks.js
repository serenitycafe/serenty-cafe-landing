import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { deleteRow, errText, saveRow, toApiError, unwrap } from "./api";

/**
 * Basit asenkron yükleyici. fn değişince (deps) yeniden çalışır.
 * { data, error, loading, reload, setData }
 */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  const reload = useCallback(async ({ silent } = {}) => {
    const my = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await run();
      if (my === seq.current) setState({ data, error: null, loading: false });
      return data;
    } catch (e) {
      if (my === seq.current) setState((s) => ({ ...s, error: errText(e), loading: false }));
      return undefined;
    }
  }, [run]);
  useEffect(() => {
    reload();
  }, [reload]);
  const setData = useCallback((updater) => {
    setState((s) => ({ ...s, data: typeof updater === "function" ? updater(s.data) : updater }));
  }, []);
  return { ...state, reload, setData };
}

/**
 * Tablo CRUD kancası.
 *   table: tablo adı · key: birincil anahtar · order: [[sütun, artan?], …]
 * Döner: { rows, loading, error, reload, save(values, originalKey?), remove(key), move(row, dir) }
 */
export function useCrud(table, { key = "id", select = "*", order = [["sort", true]], filter } = {}) {
  const q = useAsync(async () => {
    let query = supabase.from(table).select(select);
    if (filter) query = filter(query);
    for (const [col, asc] of order) query = query.order(col, { ascending: asc, nullsFirst: false });
    return unwrap(await query);
  }, [table, select, JSON.stringify(order)]);

  const save = useCallback(
    async (values, original) => {
      const row = await saveRow(table, values, { key, original });
      q.setData((list) => {
        const arr = list || [];
        const i = arr.findIndex((r) => r[key] === (original ?? row[key]));
        if (i >= 0) return arr.map((r, j) => (j === i ? row : r));
        return [...arr, row];
      });
      return row;
    },
    [table, key, q],
  );

  const remove = useCallback(
    async (keyValue) => {
      await deleteRow(table, keyValue, key);
      q.setData((list) => (list || []).filter((r) => r[key] !== keyValue));
    },
    [table, key, q],
  );

  // Sıralama: komşu kayıtla sort değerini takas eder (dir: -1 yukarı, +1 aşağı).
  const move = useCallback(
    async (row, dir, list) => {
      const arr = list || q.data || [];
      const i = arr.findIndex((r) => r[key] === row[key]);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= arr.length) return;
      const other = arr[j];
      // Sort değerleri eşitse sıra indeksten yeniden üretilir.
      const a = Number(row.sort ?? i);
      const b = Number(other.sort ?? j);
      const [na, nb] = a === b ? [j, i] : [b, a];
      const { error: e1 } = await supabase.from(table).update({ sort: na }).eq(key, row[key]);
      if (e1) throw toApiError(e1);
      const { error: e2 } = await supabase.from(table).update({ sort: nb }).eq(key, other[key]);
      if (e2) throw toApiError(e2);
      await q.reload({ silent: true });
    },
    [table, key, q],
  );

  return { rows: q.data || [], loading: q.loading, error: q.error, reload: q.reload, setRows: q.setData, save, remove, move };
}

/**
 * app_settings satırları. keys: tam anahtarlar ya da "wheel." gibi önekler.
 * { rows: {key: row}, values: {key: value}, loading, error, save(key, value), reload }
 * Not: is_public=false ayarları yalnız "settings" modülü yetkisiyle okunur/yazılır.
 */
export function useSettings(keys) {
  const sig = JSON.stringify(keys);
  const q = useAsync(async () => {
    const exact = keys.filter((k) => !k.endsWith("."));
    const prefixes = keys.filter((k) => k.endsWith("."));
    let query = supabase.from("app_settings").select("key, value, is_public, description, updated_at");
    const ors = [...exact.map((k) => `key.eq.${k}`), ...prefixes.map((p) => `key.like.${p}*`)];
    if (ors.length) query = query.or(ors.join(","));
    const data = unwrap(await query.order("key"));
    return Object.fromEntries((data || []).map((r) => [r.key, r]));
  }, [sig]);

  const save = useCallback(
    async (key, value, meta = {}) => {
      const existing = q.data?.[key];
      const row = existing
        ? await saveRow("app_settings", { value }, { key: "key", original: key })
        : await saveRow("app_settings", { key, value, is_public: meta.is_public ?? true, description: meta.description ?? null });
      q.setData((d) => ({ ...(d || {}), [key]: { ...(d?.[key] || {}), ...row } }));
      return row;
    },
    [q],
  );

  const rows = q.data || {};
  const values = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.value]));
  return { rows, values, loading: q.loading, error: q.error, save, reload: q.reload };
}

/** Belge görünürken her `ms` milisaniyede fn çağırır. */
export function useInterval(fn, ms) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!ms) return undefined;
    const t = setInterval(() => document.visibilityState === "visible" && ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

/** localStorage'da hatırlanan durum. */
export function useStoredState(key, initial) {
  const [v, setV] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : JSON.parse(raw);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* gizli pencere — yalnız bu oturumda kalır */
    }
  }, [key, v]);
  return [v, setV];
}

/** Değeri gecikmeli günceller (arama kutuları). */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ---------------------------------------------------------------------------
// Kişi adları: panel_profile_names RPC'si (her panel kullanıcısı çağırabilir, ≤500 kimlik).
// Profil tablosunu okuma yetkisi olmayan sayfalarda (denetim, bildirim…) ad göstermek için.
// ---------------------------------------------------------------------------
const nameCache = new Map(); // id → { id, name, member_code, role }

export async function fetchProfileNames(ids) {
  const want = [...new Set((ids || []).filter(Boolean))].filter((id) => !nameCache.has(id));
  for (let i = 0; i < want.length; i += 500) {
    const { data, error } = await supabase.rpc("panel_profile_names", { p_ids: want.slice(i, i + 500) });
    if (error) throw toApiError(error);
    for (const r of data || []) nameCache.set(r.id, r);
    // Bulunamayan kimlikler tekrar sorulmasın.
    for (const id of want.slice(i, i + 500)) if (!nameCache.has(id)) nameCache.set(id, null);
  }
  return Object.fromEntries((ids || []).filter(Boolean).map((id) => [id, nameCache.get(id) || null]));
}

/** { [id]: { name, member_code, role } | null } — ids değişince yeniden yüklenir. */
export function useProfileNames(ids) {
  const key = [...new Set((ids || []).filter(Boolean))].sort().join(",");
  const [names, setNames] = useState({});
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    fetchProfileNames(key.split(","))
      .then((m) => alive && setNames((prev) => ({ ...prev, ...m })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key]);
  return names;
}

/** Görünen ad: önce embed'li profil, sonra panel_profile_names, en son kısa kimlik. */
export function personLabel(names, id, fallback = "İsimsiz") {
  if (!id) return fallback;
  const n = names?.[id];
  return n?.name?.trim() || (n === undefined ? "…" : fallback);
}
