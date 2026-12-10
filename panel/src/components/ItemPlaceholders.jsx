// Sadakat ödül ürünü yer tutucu çipleri — serbest metin yazılan ekranlarda.
// Çipe tıklayınca yer tutucu SON ODAKLANAN metin kutusuna (imlecin olduğu yere)
// eklenir; kutu React'te kontrollü olsa bile onChange tetiklenir.
import { useLoyaltyItem, fillItem, ITEM_PLACEHOLDERS } from "../lib/loyaltyItem";
import "../styles/loyalty-item.css";

let lastField = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (el instanceof HTMLTextAreaElement) lastField = el;
    else if (el instanceof HTMLInputElement && ["text", "search", ""].includes(el.type)) lastField = el;
  });
}

/** Metni son odaklanan kutuya imleç konumunda ekler (React onChange'i tetikler). */
export function insertIntoLastField(text) {
  const el = lastField;
  if (!el || !el.isConnected || el.disabled || el.readOnly) return false;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  if (el.maxLength > 0 && next.length > el.maxLength) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  const pos = start + text.length;
  requestAnimationFrame(() => {
    try {
      el.setSelectionRange(pos, pos);
    } catch {
      /* bazı input türleri seçim desteklemez */
    }
  });
  return true;
}

const SHORT = ["{Urun}", "{urun}", "{urun.acc}", "{urun.dat}", "{urun.loc}", "{urun.plural}", "{urun.poss2}", "{urun.poss2_acc}", "{urun.poss3}", "{urun.emoji}"];

/**
 * Tıklanabilir yer tutucu çipleri. Her çip, o anki ürünle neye dönüştüğünü de gösterir.
 * full → tüm formlar; extra → mevcut ekranın kendi yer tutucuları (ör. {ad}, {damga}).
 */
export function ItemChips({ full = false, extra = [], label = "Ürün:" }) {
  const item = useLoyaltyItem();
  const list = full ? ITEM_PLACEHOLDERS.concat("{Urun.poss2_acc}") : SHORT;
  return (
    <div className="li-chips" role="group" aria-label="Yer tutucular">
      {label && <span className="li-chips-label">{label}</span>}
      {[...list, ...extra].map((t) => (
        <button
          key={t}
          type="button"
          className="li-chip"
          title="Tıkla: imlecin olduğu metin kutusuna ekle"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => insertIntoLastField(t)}
        >
          {t}
          {t.includes("run") && <i>{fillItem(t, item)}</i>}
        </button>
      ))}
    </div>
  );
}

/** Çip istemeyen yerler için tek satır ipucu. */
export function ItemHint() {
  const item = useLoyaltyItem();
  return (
    <span className="field-hint">
      Ödül ürünü için <code>{"{urun}"}</code> ({item.name}), <code>{"{Urun}"}</code> ({item.Name}),{" "}
      <code>{"{urun.acc}"}</code> ({item.acc}), <code>{"{urun.poss2_acc}"}</code> ({item.poss2_acc}),{" "}
      <code>{"{urun.emoji}"}</code> ({item.emoji}) yazabilirsin.
    </span>
  );
}
