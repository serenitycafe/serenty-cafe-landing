// Küçük, bağımlılıksız Markdown → HTML dönüştürücü (yalnızca yasal metinlerin
// kullandığı CommonMark alt kümesi): ##/### başlıklar, paragraflar, "-" ve "1."
// listeleri (bir seviye iç içe), > alıntı, ---, **kalın**, *italik*, `kod`,
// [bağlantı](adres) ve <https://otomatik-bağlantı>. Ham HTML desteklenmez, kaçışlanır.
// Build sırasında çalışır; tarayıcıya JavaScript gönderilmez.

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TR_MAP = { ç: "c", ğ: "g", ı: "i", i: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

/** "8. Haklarınız ve Başvuru" → "8-haklariniz-ve-basvuru" */
export function slugify(text) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıiöşüâîû]/g, (c) => TR_MAP[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function safeUrl(url) {
  const u = url.trim();
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(u)) return u;
  return null;
}

/** Satır içi biçimlendirme. */
export function inline(src) {
  const tokens = [];
  const stash = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = src;
  // `kod`
  s = s.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  // [metin](adres)
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (all, text, url) => {
    const href = safeUrl(url);
    if (!href) return all;
    const external = /^https?:/i.test(href);
    return stash(
      `<a href="${esc(href)}"${external ? ' rel="noopener noreferrer"' : ""}>${inline(text)}</a>`,
    );
  });
  // <https://…>
  s = s.replace(/<(https?:\/\/[^>\s]+)>/g, (_, url) => stash(`<a href="${esc(url)}" rel="noopener noreferrer">${esc(url)}</a>`));
  // [… girilecek] işaretleri (eksik config alanları) — görünür kalsın
  s = s.replace(/\[([^\]\n]*girilecek[^\]\n]*)\]/g, (_, t) => stash(`<mark class="todo">[${esc(t)}]</mark>`));
  s = esc(s);
  s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/**
 * @param {string} md
 * @returns {{ html: string, headings: { level: number, id: string, text: string }[] }}
 */
export function renderMarkdown(md) {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const headings = [];
  const used = new Map();
  let i = 0;

  const uniqueId = (text) => {
    const base = slugify(text) || "bolum";
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return n ? `${base}-${n + 1}` : base;
  };

  const isBlockStart = (l) => /^#{1,6}\s/.test(l) || LIST_RE.test(l) || /^>\s?/.test(l) || /^(-{3,}|\*{3,})\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // başlık
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const level = Math.min(Math.max(h[1].length, 2), 4);
      const text = h[2];
      const id = uniqueId(text);
      headings.push({ level, id, text: text.replace(/\*\*|__|\*|`/g, "") });
      out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      i++;
      continue;
    }

    // yatay çizgi
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push("<hr />");
      i++;
      continue;
    }

    // alıntı
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(buf.join("\n")).html}</blockquote>`);
      continue;
    }

    // liste (bir seviye iç içe destekli)
    if (LIST_RE.test(line)) {
      const baseIndent = line.match(LIST_RE)[1].length;
      const ordered = /\d/.test(line.match(LIST_RE)[2]);
      const items = []; // { text, children: [{text}], childOrdered }
      while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) {
          // boş satırdan sonra liste devam ediyorsa sürdür
          const next = lines[i + 1];
          if (next && LIST_RE.test(next) && next.match(LIST_RE)[1].length >= baseIndent) {
            i++;
            continue;
          }
          break;
        }
        const m = l.match(LIST_RE);
        if (m) {
          const indent = m[1].length;
          if (indent > baseIndent + 1 && items.length) {
            const parent = items[items.length - 1];
            parent.childOrdered = /\d/.test(m[2]);
            parent.children.push({ text: m[3] });
          } else {
            items.push({ text: m[3], children: [], childOrdered: false });
          }
          i++;
          continue;
        }
        if (/^\s+\S/.test(l) && items.length) {
          // devam satırı
          const parent = items[items.length - 1];
          const target = parent.children.length ? parent.children[parent.children.length - 1] : parent;
          target.text += " " + l.trim();
          i++;
          continue;
        }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(
        `<${tag}>${items
          .map((it) => {
            const sub = it.children.length
              ? `<${it.childOrdered ? "ol" : "ul"}>${it.children.map((c) => `<li>${inline(c.text)}</li>`).join("")}</${it.childOrdered ? "ol" : "ul"}>`
              : "";
            return `<li>${inline(it.text)}${sub}</li>`;
          })
          .join("")}</${tag}>`,
      );
      continue;
    }

    // paragraf
    const buf = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) {
      buf.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${inline(buf.join(" "))}</p>`);
  }

  return { html: out.join("\n"), headings };
}
