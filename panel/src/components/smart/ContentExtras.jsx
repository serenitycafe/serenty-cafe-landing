// =============================================================================
// ContentExtras — içerik editörlerine Akıllı Modül alanları
// =============================================================================
//   ScheduleFields  İçerik Takvimi açıkken: yayın başlangıcı / bitişi
//   ScheduleBadge   liste kartında durum: Yayında · Zamanlandı · Süresi doldu
//   EnFields        Dil Desteği açıkken: *_en alanları (boşsa Türkçe gösterilir)
// Tarih alanları tarayıcının yerel saatiyle (panel Türkiye'de) girilir, ISO
// (UTC) olarak saklanır; sunucu karşılaştırmayı timestamptz ile yapar.
// =============================================================================

const pad = (n) => String(n).padStart(2, "0");

/** ISO → <input type="datetime-local"> değeri (yerel saat). */
export function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** datetime-local değeri → ISO (UTC). Boş → "". */
export function fromLocalInput(v) {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export const fmtDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

export function scheduleState(item, now = Date.now()) {
  const p = item?.publish_at ? Date.parse(item.publish_at) : NaN;
  const u = item?.unpublish_at ? Date.parse(item.unpublish_at) : NaN;
  if (!Number.isNaN(u) && u <= now) return "ended";
  if (!Number.isNaN(p) && p > now) return "scheduled";
  if (!Number.isNaN(u)) return "live_until";
  return "live";
}

export function ScheduleBadge({ item }) {
  const st = scheduleState(item);
  if (st === "live") return null;
  const label =
    st === "scheduled"
      ? `🕒 ${fmtDateTime(item.publish_at)}`
      : st === "ended"
        ? "⏹ Süresi doldu"
        : `⏳ Bitiş ${fmtDateTime(item.unpublish_at)}`;
  return <span className={"sm-sched-badge " + st}>{label}</span>;
}

export function ScheduleFields({ it, onPatch }) {
  const st = scheduleState(it);
  return (
    <div className="sm-extra">
      <div className="sm-extra-head">
        <b>🗓️ Zamanlama</b>
        <span className="field-hint">
          Boş bırakırsan hemen yayına girer / süresiz kalır. Sunucu dakikada bir kontrol eder.
        </span>
      </div>
      <div className="sm-grid-2">
        <div className="field">
          <label>Yayın başlangıcı</label>
          <input
            type="datetime-local"
            value={toLocalInput(it.publish_at)}
            onChange={(e) => onPatch("publish_at", fromLocalInput(e.target.value))}
          />
        </div>
        <div className="field">
          <label>Yayından kaldırma</label>
          <input
            type="datetime-local"
            value={toLocalInput(it.unpublish_at)}
            min={toLocalInput(it.publish_at) || undefined}
            onChange={(e) => onPatch("unpublish_at", fromLocalInput(e.target.value))}
          />
        </div>
      </div>
      <p className="field-hint" style={{ marginTop: 8 }}>
        Durum:{" "}
        <b>
          {st === "scheduled"
            ? "Zamanlandı — henüz uygulamada görünmüyor"
            : st === "ended"
              ? "Süresi doldu — uygulamada görünmüyor"
              : st === "live_until"
                ? "Yayında — süresi dolunca otomatik kalkacak"
                : "Yayında"}
        </b>
      </p>
    </div>
  );
}

const EN_FIELDS = {
  carousel: [
    ["title_en", "Başlık (EN)", "input"],
    ["subtitle_en", "Rozet (EN)", "input"],
    ["text_en", "Açıklama (EN)", "area"],
  ],
  posters: [
    ["title_en", "Detay başlığı (EN)", "input"],
    ["body_en", "Detay metni (EN)", "area"],
  ],
  products: [
    ["name_en", "Ürün adı (EN)", "input"],
    ["category_en", "Kategori (EN)", "input"],
    ["desc_en", "Açıklama (EN)", "area"],
  ],
  announcements: [
    ["title_en", "Başlık (EN)", "input"],
    ["text_en", "Metin (EN)", "area"],
  ],
};

export function EnFields({ section, it, onPatch }) {
  const fields = EN_FIELDS[section];
  if (!fields) return null;
  return (
    <div className="sm-extra">
      <div className="sm-extra-head">
        <b>🌍 İngilizce (turistler)</b>
        <span className="field-hint">Boş bırakılan alan İngilizce kullanıcıya Türkçe gösterilir.</span>
      </div>
      {fields.map(([key, label, kind]) => (
        <div className="field" key={key} style={{ marginBottom: 10 }}>
          <label>{label}</label>
          {kind === "area" ? (
            <textarea rows={3} value={it[key] || ""} onChange={(e) => onPatch(key, e.target.value)} />
          ) : (
            <input value={it[key] || ""} onChange={(e) => onPatch(key, e.target.value)} />
          )}
        </div>
      ))}
      {section === "products" ? (
        <p className="field-hint">
          Kategori (EN): aynı Türkçe kategorideki tüm ürünlere aynı İngilizce adı yaz — filtre adı buradan oluşur.
        </p>
      ) : null}
    </div>
  );
}
