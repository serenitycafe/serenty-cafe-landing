// =============================================================================
// Sadakat ödül ürünü ("kahve" → "bira" / "çay" / …) — panel tarafı
// =============================================================================
// Kaynak: app_settings → key 'loyalty.item' (jsonb, is_public). Değer:
//   { name, acc, dat, loc, abl, gen, ins, plural, poss2, poss2_acc, poss3, emoji }
// Eksik/boş form o anki `name` üzerinden türetilir; `name` de yoksa "kahve".
// Türetme algoritması mobil (src) ve SQL (public.loyalty_item) ile BİREBİR aynı:
// bkz. ortak sözleşme. Ünsüz yumuşaması YAPILMAZ (simit → simiti); panelde elle düzeltilir.
//
// Serbest metin yer tutucuları: {urun}, {urun.acc}, … {urun.emoji};
// büyük harfle başlayan {Urun}, {Urun.acc} … aynı formu ilk harfi büyük döner.
// -----------------------------------------------------------------------------

import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";

export const ITEM_KEY = "loyalty.item";

/** Çekimli formlar — sıra panelde gösterim sırasıdır. */
export const ITEM_FORMS = ["acc", "dat", "loc", "abl", "gen", "ins", "plural", "poss2", "poss2_acc", "poss3"];

/** Panelde form kutularının etiketi + örnek kullanım. */
export const ITEM_FORM_LABELS = {
  acc: { label: "Belirtme (-i)", sample: "… al" },
  dat: { label: "Yönelme (-e)", sample: "… doyamadım" },
  loc: { label: "Bulunma (-de)", sample: "2 … 1 yaprak" },
  abl: { label: "Ayrılma (-den)", sample: "… bir tane daha" },
  gen: { label: "İlgi (-in)", sample: "… tadı" },
  ins: { label: "Vasıta (-le)", sample: "… başla" },
  plural: { label: "Çoğul (-ler)", sample: "Ücretsiz …" },
  poss2: { label: "Senin … (-in)", sample: "… hazır" },
  poss2_acc: { label: "Senin …-i", sample: "… kasada al" },
  poss3: { label: "Tamlama (-si)", sample: "Sabah …" },
};

const VOWELS = "aıoueiöü";
const BACK = "aıou";
const HARD = "fstkçşhp";

/** Türkçe küçük harf (I→ı, İ→i). */
export function lowerTr(s) {
  return String(s ?? "")
    .replace(/I/g, "ı")
    .replace(/İ/g, "i")
    .toLowerCase();
}

/** İlk harfi Türkçe kuralla büyütür (i→İ, ı→I). */
export function capTr(s) {
  const t = String(s ?? "");
  if (!t) return t;
  const c = t[0];
  const up = c === "i" ? "İ" : c === "ı" ? "I" : c.toUpperCase();
  return up + t.slice(1);
}

const normName = (s) => lowerTr(String(s ?? "").trim().replace(/\s+/g, " "));

/** name → tüm çekimli formlar (ekler son kelimeye gelir). */
export function deriveForms(name) {
  const full = normName(name) || "kahve";
  const sp = full.lastIndexOf(" ");
  const head = sp >= 0 ? full.slice(0, sp + 1) : "";
  const w = sp >= 0 ? full.slice(sp + 1) : full;

  let v = "";
  for (let i = w.length - 1; i >= 0; i--) {
    if (VOWELS.includes(w[i])) {
      v = w[i];
      break;
    }
  }
  const back = v ? BACK.includes(v) : false; // ünlü yoksa ince
  const I = !v ? "i" : v === "a" || v === "ı" ? "ı" : v === "e" || v === "i" ? "i" : v === "o" || v === "u" ? "u" : "ü";
  const A = back ? "a" : "e";
  const last = w[w.length - 1] || "";
  const vowelEnd = VOWELS.includes(last);
  const D = HARD.includes(last) ? "t" : "d";
  const y = vowelEnd ? "y" : "";

  const poss2 = w + (vowelEnd ? "" : I) + "n";
  const f = {
    name: w,
    acc: w + y + I,
    dat: w + y + A,
    loc: w + D + A,
    abl: w + D + A + "n",
    gen: w + (vowelEnd ? "n" : "") + I + "n",
    ins: w + y + "l" + A,
    plural: w + "l" + A + "r",
    poss2,
    poss2_acc: poss2 + I,
    poss3: w + (vowelEnd ? "s" : "") + I,
  };
  return Object.fromEntries(Object.entries(f).map(([k, val]) => [k, head + val]));
}

export const DEFAULT_ITEM = Object.freeze({ ...deriveForms("kahve"), emoji: "☕" });

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : "");

/**
 * Ham ayar değeri (null / string / kısmi obje) → tam ürün.
 * Dönüşte `Name` (ilk harfi büyük ad) ve `fill(text)` kısayolları da bulunur.
 */
export function deriveItem(raw) {
  const r = raw && typeof raw === "object" ? raw : typeof raw === "string" ? { name: raw } : {};
  const name = normName(r.name) || DEFAULT_ITEM.name;
  const auto = deriveForms(name);
  const item = { name, emoji: str(r.emoji) || DEFAULT_ITEM.emoji };
  for (const k of ITEM_FORMS) item[k] = str(r[k]) || auto[k];
  item.Name = capTr(name);
  item.fill = (text) => fillItem(text, item);
  return item;
}

const PH_RE = /\{(urun|Urun)(?:\.([a-z0-9_]+))?\}/g;

/** Yer tutucuları doldurur: {urun}, {Urun.acc}, {urun.emoji} … Bilinmeyen olduğu gibi kalır. */
export function fillItem(text, item) {
  if (text == null) return text;
  const it = item && item.name ? item : DEFAULT_ITEM;
  return String(text).replace(PH_RE, (m, base, form) => {
    const key = form || "name";
    if (key !== "name" && key !== "emoji" && !ITEM_FORMS.includes(key)) return m;
    const val = it[key];
    if (val == null) return m;
    return base === "Urun" ? capTr(val) : val;
  });
}

/** Panelde tıklanıp metne eklenen yer tutucular. */
export const ITEM_PLACEHOLDERS = [
  "{urun}",
  "{Urun}",
  "{urun.acc}",
  "{urun.dat}",
  "{urun.loc}",
  "{urun.abl}",
  "{urun.gen}",
  "{urun.ins}",
  "{urun.plural}",
  "{urun.poss2}",
  "{urun.poss2_acc}",
  "{urun.poss3}",
  "{urun.emoji}",
];

// -----------------------------------------------------------------------------
// Paylaşılan önbellek — tüm sayfalar tek okumayı paylaşır.
// -----------------------------------------------------------------------------
let current = deriveItem(null);
let loaded = false;
let inflight = null;
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());

/** Ayarı (bir kez) okur. force → yeniden oku. Hata → varsayılan kalır, sonra tekrar denenir. */
export function loadLoyaltyItem(force = false) {
  if (inflight) return inflight;
  if (loaded && !force) return Promise.resolve(current);
  inflight = (async () => {
    try {
      const { data, error } = await supabase.from("app_settings").select("value").eq("key", ITEM_KEY).maybeSingle();
      if (error) throw error;
      loaded = true;
      setLoyaltyItem(data?.value ?? null);
    } catch {
      /* okunamadı → varsayılan "kahve"; sonraki çağrı yeniden dener */
    } finally {
      inflight = null;
    }
    return current;
  })();
  return inflight;
}

/** Kaydettikten sonra tüm açık ekranları anında güncelle. */
export function setLoyaltyItem(raw) {
  current = deriveItem(raw);
  emit();
}

/** Hook dışı (sabit listeler, getter'lar) için o anki ürün. */
export function getLoyaltyItem() {
  return current;
}

/**
 * Sabit listeler / mesajlar için: şablonu o anki ürünle doldurur.
 * Getter içinde kullan (`get label() { return itemText("Ücretsiz {urun}") }`) — böylece
 * ürün yüklenince/değişince bir sonraki çizimde yeni ad görünür.
 */
export function itemText(template) {
  return fillItem(template, current);
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** @returns o anki ödül ürünü (formlar + Name + fill). */
export function useLoyaltyItem() {
  const item = useSyncExternalStore(subscribe, getLoyaltyItem, getLoyaltyItem);
  useEffect(() => {
    loadLoyaltyItem();
  }, []);
  return item;
}
