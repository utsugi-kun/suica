// HTML chapter novel: sanitasi allowlist yang dipakai bersama server dan
// client (file ini murni, tanpa dependensi server, jadi aman di-bundle).
// Server adalah penentu akhir; client memakai fungsi yang sama untuk
// paste cleanup, preview, dan render reader sebagai pertahanan kedua.

export type NovelHtmlOptions = {
  // Sumber gambar tambahan yang diizinkan server, mis. CDN storage yang
  // dikonfigurasi admin. Default hanya file upload situs sendiri (/blobs/).
  allowedImageSrc?: (src: string) => boolean;
};

export const NOVEL_CONTENT_MAX = 100000;

const BLOCK_TAGS = new Set(["p", "h2", "h3", "h4", "blockquote", "ul", "ol", "li"]);
const INLINE_TAGS = new Set(["strong", "em", "u", "s", "a"]);
// Tag yang isinya dibuang sekalian, bukan cuma tag-nya.
const DROP_CONTENT_TAGS = new Set([
  "script", "style", "iframe", "object", "form", "textarea", "select",
  "button", "svg", "math", "template", "noscript", "title", "head",
  "frameset", "video", "audio", "canvas", "map", "dialog",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "base",
  "embed", "source", "track", "frame", "wbr", "col", "area"]);
const TAG_ALIASES: Record<string, string> = {
  b: "strong", i: "em", strike: "s", del: "s",
  h1: "h2", h5: "h4", h6: "h4", div: "p", tr: "p",
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", copy: "©",
  reg: "®", trade: "™", deg: "°", middot: "·", bull: "•",
  // Simbol, panah, Yunani, dan tanda baca yang sering muncul di novel.
  rarr: "→", larr: "←", uarr: "↑", darr: "↓", harr: "↔",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ",
  lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", chi: "χ",
  psi: "ψ", omega: "ω", infin: "∞", ne: "≠", le: "≤", ge: "≥",
  times: "×", divide: "÷", plusmn: "±", minus: "−", lowast: "∗",
  radic: "√", prop: "∝", part: "∂", int: "∫", sum: "∑", prod: "∏",
  dagger: "†", Dagger: "‡", permil: "‰", prime: "′", Prime: "″",
  lsaquo: "‹", rsaquo: "›", euro: "€", pound: "£", yen: "¥", cent: "¢",
  curren: "¤", brvbar: "¦", sect: "§", uml: "¨", ordf: "ª", ordm: "º",
  para: "¶", shy: "\u00ad", macr: "¯", acute: "´", micro: "µ",
  cedil: "¸", sup1: "¹", sup2: "²", sup3: "³", frac14: "¼",
  frac12: "½", frac34: "¾", iexcl: "¡", iquest: "¿", szlig: "ß",
  agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä",
  aring: "å", aelig: "æ", ccedil: "ç", egrave: "è", eacute: "é",
  ecirc: "ê", euml: "ë", igrave: "ì", iacute: "í", icirc: "î",
  iuml: "ï", eth: "ð", ntilde: "ñ", ograve: "ò", oacute: "ó",
  ocirc: "ô", otilde: "õ", ouml: "ö", oslash: "ø", ugrave: "ù",
  uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý", thorn: "þ",
  yuml: "ÿ", oelig: "œ", scaron: "š", fnof: "ƒ", circ: "ˆ",
  tilde: "˜", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009",
  zwnj: "\u200c", zwj: "\u200d", lrm: "\u200e", rlm: "\u200f",
  sbquo: "‚", bdquo: "„", hearts: "♥", spades: "♠", clubs: "♣",
  diams: "♦", star: "☆", starf: "★", check: "✓", cross: "✗",
};

// Decode entity HTML (nama umum + numerik) sebelum teks di-escape ulang,
// supaya "&lt;script&gt;" tetap teks dan tidak berubah jadi tag.
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      try { return String.fromCodePoint(code); } catch { return whole; }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export const escapeAttr = (text: string) => escapeHtml(text).replace(/"/g, "&quot;");

// Buang karakter kontrol dan penanda arah teks (bidi) yang bisa dipakai
// menyamarkan isi; tab dan newline dipertahankan.
export const cleanText = (text: string) =>
  decodeEntities(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");

// Chapter lama berupa teks polos. HTML editor biasanya diawali tag
// blok, tapi hasil paste/import bisa diawali teks, tag inline tunggal
// di tengah kalimat (<br>, <em> tanpa penutup), tag struktural
// (<section>/<table>), tag namespace Word (<o:p>), atau ter-encode
// (&lt;p&gt;, bahkan dobel &amp;lt;p&amp;gt;) — semuanya harus
// dirender sebagai HTML, bukan ditampilkan mentah di reader. Teks
// polos yang cuma menyebut satu "<" di tengah kalimat tidak ikut,
// dan penyebutan satu tag ter-encode tanpa pasangan tidak ikut.
const KNOWN_TAG = "p|h1|h2|h3|h4|h5|h6|blockquote|ul|ol|li|div|span|strong|em|u|s|b|i|strike|del|br|hr|img|a|figure|figcaption|section|article|main|header|footer|table|thead|tbody|tr|td|th|pre|code|font|center|small|sub|sup|mark";
const ENCODED_TAG_RE = new RegExp(
  "&(?:amp;)?lt;(\\/?(?:" + KNOWN_TAG + ")\\b[^&]*?)&(?:amp;)?gt;", "gi");
export function isNovelHtml(content: string): boolean {
  const raw = String(content || "").replace(/^\ufeff/, "");
  if (new RegExp("<\\/?(?:" + KNOWN_TAG + "|[a-z]+:[a-z]+)\\b[^>]*>", "i").test(raw)) return true;
  const encoded = raw.match(ENCODED_TAG_RE) || [];
  if (encoded.length >= 2) return true;
  // Satu tag ter-encode hanya HTML bila void (br/hr/img) di tengah teks.
  return encoded.length === 1 && /&(?:amp;)?lt;(?:br|hr|img)\b/i.test(encoded[0]!);
}

// Isi ter-encode di-decode sebelum sanitasi; sanitizer tetap penentu
// akhir tag/atribut yang lolos. Ini juga menyembuhkan chapter lama
// yang terlanjur tersimpan ter-escape (<p>Line&lt;br&gt;Line</p>)
// dan salinan offline lama, karena reader melewati jalur yang sama.
function decodeEncodedHtml(raw: string): string {
  return raw.replace(ENCODED_TAG_RE, (_whole, inner: string) =>
    "<" + decodeEntities(inner) + ">");
}

// Teks polos -> paragraf HTML (baris kosong = paragraf baru, satu newline
// = <br>), sama seperti tampilan reader lama.
export function plainToNovelHtml(text: string): string {
  return String(text || "").replace(/\r\n?/g, "\n").split(/\n\s*\n/)
    .map((para) => para.trim()).filter(Boolean)
    .map((para) => "<p>" + para.split("\n").map((line) => escapeHtml(cleanText(line))).join("<br>") + "</p>")
    .join("");
}

// Link hanya http/https/mailto, anchor, atau path relatif situs ini.
// javascript:, data:, dan protocol-relative (//host) ditolak.
export function safeNovelHref(raw: string): string | null {
  const href = cleanText(raw).trim();
  if (!href || href.length > 2000) return null;
  const compact = href.replace(/[\u0000-\u0020]/g, "");
  if (/^(https?:|mailto:)/i.test(compact)) return href;
  if (compact.startsWith("#")) return href;
  if (compact.startsWith("/") && !compact.startsWith("//") && !compact.startsWith("/\\")) return href;
  if (/^\.\.?\//.test(compact)) return href;
  return null;
}

// Gambar default hanya file upload situs sendiri. SVG dan data: ditolak
// (bisa membawa script), begitu juga host eksternal yang tidak diizinkan.
export function isSafeBlobImageSrc(src: string): boolean {
  if (!/^\/blobs\/[A-Za-z0-9._\-/]+$/.test(src)) return false;
  if (src.split("/").slice(1).some((seg) => seg === ".." || seg === "." || seg === "")) return false;
  return /\.(jpe?g|png|webp|gif)$/i.test(src);
}

// Untuk preview/reader client: gambar CDN situs sendiri berbentuk URL
// http(s). CDN custom admin bisa http (mis. hostname lokal/self-host),
// dan gambar hasil upload editor tidak boleh hilang di preview/reader
// hanya karena skemanya http. Host mana yang benar-benar diizinkan
// tetap diputuskan server saat menyimpan dan saat bootstrap; paste
// eksternal sudah dibuang sebelum masuk editor.
export function isHttpsImageSrc(src: string): boolean {
  try {
    const url = new URL(src);
    return (url.protocol === "https:" || url.protocol === "http:")
      && !url.username && !url.password
      && /\.(jpe?g|png|webp|gif)$/i.test(url.pathname);
  } catch { return false; }
}

function safeImageSrc(raw: string, opts?: NovelHtmlOptions): string | null {
  const src = cleanText(raw).trim();
  if (!src || src.length > 2000 || /[\s"'<>\\]/.test(src)) return null;
  if (isSafeBlobImageSrc(src)) return src;
  if (opts?.allowedImageSrc?.(src)) return src;
  return null;
}

const alignOf = (attrs: Record<string, string>): string | null => {
  const fromStyle = /(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\b/i.exec(attrs.style || "");
  if (fromStyle) return fromStyle[1]!.toLowerCase();
  const align = (attrs.align || "").trim().toLowerCase();
  return ["left", "center", "right", "justify"].includes(align) ? align : null;
};

// Parse atribut satu tag: nama="nilai" / nama='nilai' / nama=nilai / nama.
export function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const name = m[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}

type OpenTag = { source: string; emitted: string[] };

// Sanitasi HTML ke allowlist. Tag tak dikenal di-unwrap (isinya tetap),
// tag berbahaya dibuang beserta isinya, semua atribut event/style dibuang
// kecuali text-align. Hasilnya selalu well-formed.
export function sanitizeNovelHtml(html: string, opts?: NovelHtmlOptions): string {
  const input = decodeEncodedHtml(String(html || "")).slice(0, NOVEL_CONTENT_MAX * 2);
  const out: string[] = [];
  const stack: OpenTag[] = [];
  let dropDepth = 0;
  let dropTag = "";

  const closeThrough = (index: number) => {
    while (stack.length > index) {
      const open = stack.pop()!;
      for (let i = open.emitted.length - 1; i >= 0; i--) out.push("</" + open.emitted[i] + ">");
    }
  };
  const findOpen = (source: string) => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.source === source) return i;
    return -1;
  };
  const blockOpen = () => stack.some((t) => t.emitted.some((e) => BLOCK_TAGS.has(e)));
  const ensureBlock = () => {
    if (!blockOpen()) { stack.push({ source: "p", emitted: ["p"] }); out.push("<p>"); }
  };
  const closeParagraph = () => {
    const i = findOpen("p");
    if (i >= 0) closeThrough(i);
  };

  const tokenRe = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([a-zA-Z][a-zA-Z0-9:-]*)[^>]*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*(\/?)>|[^<]+|</g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(input))) {
    const [whole, closeName, openName, rawAttrs, selfClose] = m;
    if (dropDepth > 0) {
      if (openName && openName.toLowerCase() === dropTag && !selfClose) dropDepth++;
      else if (closeName && closeName.toLowerCase() === dropTag) dropDepth--;
      continue;
    }
    if (closeName) {
      const source = closeName.toLowerCase();
      const alias = TAG_ALIASES[source] || source;
      // Tutup berdasarkan nama sumber, atau nama hasil alias (mis. </b>).
      let i = findOpen(source);
      if (i < 0) {
        for (let j = stack.length - 1; j >= 0; j--) {
          if (stack[j]!.emitted.includes(alias)) { i = j; break; }
        }
      }
      if (i >= 0) closeThrough(i);
      continue;
    }
    if (!openName) {
      // Komentar, doctype, CDATA, dan processing instruction dibuang.
      if (whole.startsWith("<!") || whole.startsWith("<?")) continue;
      // Teks (termasuk "<" yang bukan tag).
      const text = cleanText(whole);
      if (!text) continue;
      if (!blockOpen() && !text.trim()) continue;
      ensureBlock();
      out.push(escapeHtml(text));
      continue;
    }

    const source = openName.toLowerCase();
    const attrs = parseAttrs(rawAttrs || "");
    if (DROP_CONTENT_TAGS.has(source)) {
      if (!selfClose && !VOID_TAGS.has(source)) { dropDepth = 1; dropTag = source; }
      continue;
    }
    if (VOID_TAGS.has(source)) {
      if (source === "br") { ensureBlock(); out.push("<br>"); }
      else if (source === "hr") { closeParagraph(); out.push("<hr>"); }
      else if (source === "img") {
        const src = safeImageSrc(attrs.src || "", opts);
        if (src) {
          ensureBlock();
          const alt = cleanText(attrs.alt || "").slice(0, 200);
          out.push(`<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" loading="lazy" decoding="async">`);
        }
      }
      continue;
    }

    const tag = TAG_ALIASES[source] || source;
    if (BLOCK_TAGS.has(tag)) {
      if (tag !== "li") closeParagraph();
      if (tag === "li") {
        // Item baru menutup item sebelumnya pada level yang sama.
        if (stack.length && stack[stack.length - 1]!.source === "li") closeThrough(stack.length - 1);
        if (!stack.some((t) => t.emitted.includes("ul") || t.emitted.includes("ol"))) {
          stack.push({ source: "ul", emitted: ["ul"] }); out.push("<ul>");
        }
      }
      if (["h2", "h3", "h4", "blockquote"].includes(tag)) {
        for (const other of ["h2", "h3", "h4"]) {
          const i = findOpen(other);
          if (i >= 0) closeThrough(i);
        }
      }
      const align = alignOf(attrs);
      const style = align && align !== "left" ? ` style="text-align:${align}"` : "";
      stack.push({ source, emitted: [tag] });
      out.push("<" + tag + style + ">");
      if (selfClose) closeThrough(stack.length - 1);
      continue;
    }
    if (INLINE_TAGS.has(tag)) {
      ensureBlock();
      if (tag === "a") {
        const href = safeNovelHref(attrs.href || "");
        if (!href) { stack.push({ source, emitted: [] }); continue; }
        const external = /^https?:/i.test(href);
        const title = cleanText(attrs.title || "").slice(0, 200);
        stack.push({ source, emitted: ["a"] });
        out.push(`<a href="${escapeAttr(href)}"${title ? ` title="${escapeAttr(title)}"` : ""}`
          + (external ? ` target="_blank" rel="noopener noreferrer nofollow ugc"` : "") + ">");
      } else {
        stack.push({ source, emitted: [tag] });
        out.push("<" + tag + ">");
      }
      if (selfClose) closeThrough(stack.length - 1);
      continue;
    }
    if (source === "span" || source === "font") {
      // Paste dari Word/Google Docs: gaya inline umum diubah jadi tag
      // semantik, sisanya dibuang.
      const style = (attrs.style || "").toLowerCase();
      const emitted: string[] = [];
      if (/font-weight\s*:\s*(bold|[6-9]00)/.test(style)) emitted.push("strong");
      if (/font-style\s*:\s*italic/.test(style)) emitted.push("em");
      if (/text-decoration[^;]*underline/.test(style)) emitted.push("u");
      if (/text-decoration[^;]*line-through/.test(style)) emitted.push("s");
      if (emitted.length) ensureBlock();
      stack.push({ source, emitted });
      for (const e of emitted) out.push("<" + e + ">");
      if (selfClose) closeThrough(stack.length - 1);
      continue;
    }
    // Tag lain (section, article, figure, table, td, code, ...): unwrap.
    stack.push({ source, emitted: [] });
    if (selfClose) closeThrough(stack.length - 1);
  }
  closeThrough(0);
  return out.join("")
    .replace(/<p>(?:\s|&nbsp;|<br>)*<\/p>/g, "")
    .replace(/<(strong|em|u|s|a)(?:\s[^>]*)?>\s*<\/\1>/g, "")
    .trim();
}

// Normalisasi isi chapter novel apa pun yang masuk: HTML editor
// disanitasi, teks polos lama diubah jadi paragraf HTML.
export function normalizeNovelContent(content: string, opts?: NovelHtmlOptions): string {
  const raw = String(content || "");
  return isNovelHtml(raw) ? sanitizeNovelHtml(raw, opts) : plainToNovelHtml(raw);
}

// Teks polos dari isi chapter (untuk word count, TTS, pencarian, validasi).
export function novelContentToText(content: string): string {
  const raw = String(content || "");
  if (!isNovelHtml(raw)) return cleanText(raw).trim();
  return decodeEntities(
    sanitizeNovelHtml(raw)
      .replace(/<br>/g, "\n")
      .replace(/<(li|ul|ol)>/g, "\n")
      .replace(/<\/(p|h2|h3|h4|blockquote|li|ul|ol)>/g, "\n\n")
      .replace(/<hr>/g, "\n\n")
      .replace(/<[^>]+>/g, ""),
  ).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type NovelBlock = { html: string; text: string };

// Blok tingkat atas untuk reader (komentar per paragraf, simpan passage).
// Teks polos lama: satu baris = satu blok, seperti reader sebelumnya.
export function novelBlocks(content: string, opts?: NovelHtmlOptions): NovelBlock[] {
  const raw = String(content || "");
  if (!isNovelHtml(raw)) {
    return raw.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean)
      .map((line) => ({ html: "<p>" + escapeHtml(cleanText(line)) + "</p>", text: cleanText(line) }));
  }
  const html = sanitizeNovelHtml(raw, opts);
  const blocks: NovelBlock[] = [];
  const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)[^>]*>|[^<]+/g;
  let depth = 0;
  let current = "";
  let m: RegExpExecArray | null;
  const flush = () => {
    const trimmed = current.trim();
    current = "";
    if (!trimmed) return;
    const text = novelContentToText(trimmed.startsWith("<") ? trimmed : "<p>" + trimmed + "</p>");
    if (text || /<(img|hr)[\s>]/.test(trimmed)) {
      blocks.push({ html: trimmed.startsWith("<") ? trimmed : "<p>" + trimmed + "</p>", text });
    }
  };
  while ((m = tokenRe.exec(html))) {
    const whole = m[0];
    const name = (m[1] || "").toLowerCase();
    const isClose = whole.startsWith("</");
    const isVoid = VOID_TAGS.has(name);
    if (!isClose && !isVoid && depth === 0 && BLOCK_TAGS.has(name) && current.trim()) flush();
    current += whole;
    if (name && !isVoid) depth += isClose ? -1 : 1;
    if (depth <= 0) { depth = 0; if (isClose || isVoid) flush(); }
  }
  flush();
  return blocks;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
