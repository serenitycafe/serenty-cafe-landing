// Markdown editörü — kaynak ve önizleme YAN YANA (önizleme hep açık).
// Kod sekmesi ham markdown/düz metni monospace textarea'da gösterir;
// Önizleme sekmesi metni render eder. Önizlemeye tıklayınca kod görünümüne
// dönülür (hızlı düzenleme için). İçerik DB'ye ham metin olarak kaydedilir;
// mobil uygulama aynı metni react-native-markdown-display ile render eder.
//
// value: markdown/düz metin string
// onChange: (text) => void

// --- Mini markdown -> HTML dönüştürücü (harici bağımlılık yok) ---
// Desteklenen: # başlıklar, **kalın**, *italik*, [link](url), - ve 1. listeler,
// > alıntı, --- yatay çizgi, | tablo |, paragraf + satır sonu.
// Eski kayıtlar HTML olabilir; HTML tespit edilirse olduğu gibi gösterilir.
const HTML_TAG_RE =
  /<\/?(h[1-6]|p|strong|b|em|i|li|ul|ol|br|div|blockquote|table)[^>]*>/i;

function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inline(s) {
  return (
    s
      // Görsel: ![alt](https://…) — blog gövdesi (yasal metinlerde kullanılmaz).
      .replace(
        /!\[([^\]]*)\]\((https:\/\/[^)\s]+)(?:\s+&quot;[^&]*&quot;|\s+"[^"]*")?\)/g,
        '<img src="$2" alt="$1" loading="lazy" />'
      )
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
      )
      // Uygulama içi yol: [metin](/blog/slug) — önizlemede tıklanmaz, işaretlenir.
      .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, '<a class="md-inapp" title="$2">$1</a>')
  );
}

export function mdToHtml(src) {
  if (!src) return "";
  if (HTML_TAG_RE.test(src)) return src; // eski HTML içerik — dokunma

  const blocks = src.replace(/\r\n/g, "\n").split(/\n{2,}/);

  return blocks
    .map((block) => {
      const b = block.trim();
      if (!b) return "";

      // Yatay çizgi
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(b)) return "<hr/>";

      // Başlık (tek satırlık blok)
      const h = b.match(/^(#{1,6})\s+(.+)$/);
      if (h && !b.includes("\n")) {
        const level = Math.min(h[1].length, 6);
        return `<h${level}>${inline(esc(h[2]))}</h${level}>`;
      }

      const lines = b.split("\n");

      // Tek satırlık "1. BÖLÜM BAŞLIĞI" bloğu — tek maddelik <ol> yapıp
      // hepsini "1." olarak numaralandırma; numarası metinde kalan bir
      // bölüm başlığı olarak render et.
      if (lines.length === 1 && /^\d+[.)]\s+/.test(b)) {
        return `<h3>${inline(esc(b))}</h3>`;
      }

      // Tablo: | a | b | + ayraç satırı |---|---|
      if (
        lines.length >= 2 &&
        /^\|.*\|$/.test(lines[0].trim()) &&
        /^\|[\s\-:|]+\|$/.test(lines[1].trim())
      ) {
        const cells = (l) =>
          l
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => inline(esc(c.trim())));
        const head = cells(lines[0]);
        const rows = lines
          .slice(2)
          .filter((l) => l.trim())
          .map(cells);
        return (
          "<table><thead><tr>" +
          head.map((c) => `<th>${c}</th>`).join("") +
          "</tr></thead><tbody>" +
          rows
            .map((r) => "<tr>" + r.map((c) => `<td>${c}</td>`).join("") + "</tr>")
            .join("") +
          "</tbody></table>"
        );
      }

      // Liste (tüm satırlar madde işaretli). Numaralı listede ilk maddenin
      // numarası korunur (<ol start>), böylece 3'ten başlayan liste 1'e dönmez.
      if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
        const ordered = /^\s*\d+[.)]/.test(lines[0]);
        const items = lines
          .map(
            (l) =>
              `<li>${inline(esc(l.replace(/^\s*([-*•]|\d+[.)])\s+/, "")))}</li>`
          )
          .join("");
        if (ordered) {
          const start = parseInt(lines[0].match(/\d+/)[0], 10) || 1;
          return `<ol start="${start}">${items}</ol>`;
        }
        return `<ul>${items}</ul>`;
      }

      // Alıntı
      if (lines.every((l) => /^\s*>/.test(l))) {
        const inner = lines
          .map((l) => inline(esc(l.replace(/^\s*>\s?/, ""))))
          .join("<br/>");
        return `<blockquote>${inner}</blockquote>`;
      }

      // Paragraf (tek satır sonları <br/> olur)
      return `<p>${lines.map((l) => inline(esc(l))).join("<br/>")}</p>`;
    })
    .join("\n");
}

// header: { title, version } — Başlık/Sürüm ayrı DB sütunlarında saklanır,
// dokümanın content'ine dahil değildir. Önizlemede "kaybolmuş" görünmesinler
// diye burada doküman başlığı olarak gösterilir.
/**
 * ⚠️ ÖNİZLEME ARTIK HEP AÇIK — sekmeli yapı kaldırıldı.
 * Eskiden "Kod" / "Önizleme" sekmeleri vardı ve yazarken sonucu görmek için
 * sekme değiştirmek gerekiyordu. Yasal metinler uzun; yönetici her
 * paragraftan sonra gidip gelmek zorunda kalıyordu. Artık ikisi YAN YANA ve
 * önizleme yazdıkça güncelleniyor.
 *
 * Dar ekranda (≤900px) yan yana sığmaz; CSS orada alt alta diziyor
 * (.md-split → grid-template-columns: 1fr). Sekme durumu tutmaya gerek yok:
 * iki panel de her zaman DOM'da.
 */
// Serenity kopyası: readOnly (yalnız görüntüleme yetkisi), textareaRef (imlece
// değişken ekleme) ve toolbar (editörün üstünde ek şerit) destekler. Görünüm
// Koordinat MarkdownEditor ile birebir aynıdır.
export default function MarkdownEditorSerenity({ value, onChange, placeholder, header, readOnly, textareaRef, toolbar, preview }) {
  return (
    <div className="md-editor">
      {toolbar}
      <div className="md-editor-bar">
        <span className="md-pane-label">{"</>"} Kaynak</span>
        <span className="md-pane-label">👁 Önizleme</span>
        <span className="md-editor-hint">
          Markdown veya düz metin — sağdaki önizleme anında güncellenir
        </span>
      </div>

      <div className="md-split">
        <textarea
          ref={textareaRef}
          className="md-code"
          readOnly={readOnly}
          aria-label="Markdown kaynağı"
          value={value || ""}
          placeholder={placeholder || "Doküman metnini buraya yazın…"}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />

        <div className="legal-preview md-preview">
          {header && (header.title || header.version) && (
            <div className="md-doc-head">
              <h1>{header.title || "Başlıksız doküman"}</h1>
              {header.version && (
                <span className="md-doc-version">Sürüm {header.version}</span>
              )}
            </div>
          )}
          <div dangerouslySetInnerHTML={{ __html: mdToHtml(preview ? preview(value || "") : value || "") }} />
        </div>
      </div>
    </div>
  );
}
