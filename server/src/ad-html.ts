// Kode iklan kustom admin (Admin > Ads): sanitasi allowlist yang dipakai
// bersama server dan client (file murni, aman di-bundle seperti
// novel-html.ts). Server adalah penentu akhir saat menyimpan dan saat
// bootstrap; client menyaring lagi sebelum render sebagai pertahanan
// kedua. Mode "code" (HTML aman) hanya mengizinkan tautan, gambar https,
// dan teks berformat sederhana. Mode "js" adalah opt-in eksplisit admin
// untuk tag jaringan iklan: kodenya TIDAK disanitasi, tapi hanya pernah
// dirender di dalam iframe sandbox srcdoc ber-origin buram (tanpa
// allow-same-origin) + CSP meta ketat di buildAdSrcDoc di bawah, jadi
// script iklan tidak bisa menyentuh halaman, cookie, atau akun Suica.
import { decodeEntities, escapeHtml } from "./novel-html";

export const AD_CODE_MAX = 8000;
export const AD_JS_CODE_MAX = 20000;
export const AD_MODES = ["text", "image", "code", "js"] as const;
export type AdMode = (typeof AD_MODES)[number];
export const isAdMode = (v: unknown): v is AdMode =>
  v === "text" || v === "image" || v === "code" || v === "js";

// Kode JS iklan disimpan apa adanya (sandbox yang mengisolasi, bukan
// sanitasi), hanya dibersihkan dari karakter kontrol dan dibatasi
// panjangnya. Dipakai server saat menyimpan/membaca dan client sebelum
// membangun srcdoc.
export function cleanAdJsCode(code: string): string {
  return String(code || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/g, "")
    .slice(0, AD_JS_CODE_MAX)
    .trim();
}

// CSP di dalam dokumen srcdoc iklan JS: hanya https (tanpa http campuran,
// tanpa 'self' karena origin-nya buram), tanpa object/base, form hanya
// ke https. Script inline + https memang diizinkan, itu inti mode ini;
// isolasinya datang dari atribut sandbox iframe di client.
export const AD_FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline' https:; " +
  "style-src 'unsafe-inline' https:; img-src https: data: blob:; " +
  "media-src https: blob:; font-src https: data:; connect-src https:; " +
  "frame-src https:; child-src https:; form-action https:; " +
  "object-src 'none'; base-uri 'none'";

// Dokumen srcdoc untuk mode JS. Script pelapor kecil (milik Suica, bukan
// admin) mengirim tinggi konten ke parent lewat postMessage bertoken
// supaya iframe bisa auto-resize, dan memaksa tautan iklan membuka tab
// baru (sandbox melarang navigasi top-level, jadi klik tidak bisa
// membajak halaman reader). Token hanya menjaga pesan acak dari frame
// lain; tinggi tetap di-clamp parent, jadi token bocor ke kode iklan di
// dokumen yang sama tidak memberi apa-apa selain mengubah tinggi slotnya
// sendiri dalam batas clamp.
export function buildAdSrcDoc(code: string, token: string): string {
  const safeToken = String(token || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const reporter = "<script>(function(){"
    + "var token=" + JSON.stringify(safeToken) + ";"
    + "function report(){try{var h=Math.max(document.body?document.body.scrollHeight:0,"
    + "document.documentElement?document.documentElement.scrollHeight:0,"
    + "document.body?document.body.offsetHeight:0);"
    + "parent.postMessage({type:'suica-ad-resize',token:token,height:h},'*');}catch(e){}}"
    + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest"
    + "?e.target.closest('a[href]'):null;if(a&&!a.target){a.target='_blank';"
    + "a.rel='noopener noreferrer sponsored';}},true);"
    + "window.addEventListener('load',report);"
    + "if(window.ResizeObserver&&document.body){new ResizeObserver(report).observe(document.body);}"
    + "document.addEventListener('DOMContentLoaded',report);"
    + "setTimeout(report,300);setTimeout(report,1200);setTimeout(report,3000);"
    + "})();</" + "script>";
  return "<!doctype html><html><head><meta charset=\"utf-8\">"
    + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
    + "<meta http-equiv=\"Content-Security-Policy\" content=\"" + AD_FRAME_CSP + "\">"
    + "<style>html,body{margin:0;padding:0;background:transparent}"
    + "body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;text-align:center;"
    + "overflow:hidden}img,iframe,video,ins{max-width:100%}img{display:block;margin:0 auto}"
    + "</style></head><body>"
    + reporter
    + cleanAdJsCode(code)
    + "</body></html>";
}

const ALLOWED_TAGS = new Set(["a", "img", "div", "span", "p", "br", "strong", "em"]);
const TAG_ALIASES: Record<string, string> = { b: "strong", i: "em" };
// Tag yang isinya dibuang sekalian, bukan cuma tag-nya.
const DROP_CONTENT_TAGS = new Set([
  "script", "style", "iframe", "object", "form", "textarea", "select",
  "button", "svg", "math", "template", "noscript", "title", "head",
  "frameset", "video", "audio", "canvas", "map", "dialog", "input",
]);
const VOID_TAGS = new Set(["br", "img", "input", "meta", "link", "base",
  "embed", "source", "track", "frame", "hr", "wbr", "col", "area"]);
// Properti style yang aman untuk banner sederhana. Nilai disaring lagi di
// bawah: tanpa url(), expression(), javascript:, atau karakter aneh.
const STYLE_PROPS = new Set([
  "text-align", "max-width", "width", "height", "margin", "margin-left",
  "margin-right", "margin-top", "margin-bottom", "padding", "color",
  "background-color", "font-size", "font-weight", "border-radius",
  "display", "line-height",
]);

const escapeAttr = (text: string) => escapeHtml(text).replace(/"/g, "&quot;");
const cleanText = (text: string) =>
  decodeEntities(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufeff]/g, "");

// Hanya URL https penuh (tanpa kredensial) yang boleh jadi href/src iklan.
export function safeAdHttpsUrl(raw: string): string | null {
  const url = cleanText(raw || "").trim();
  if (!url || url.length > 2000 || /[\s"'<>\\]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password
      || !parsed.hostname.includes(".")) return null;
    return url;
  } catch { return null; }
}

function sanitizeStyle(raw: string): string {
  const kept: string[] = [];
  for (const decl of cleanText(raw || "").split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const value = decl.slice(idx + 1).trim().toLowerCase();
    if (!STYLE_PROPS.has(prop) || !value || value.length > 80) continue;
    // Nilai hanya boleh berisi karakter CSS sederhana; ini menolak
    // url(...), expression(...), javascript:, dan escape CSS.
    if (!/^[a-z0-9#.,%()+\- ]+$/.test(value)) continue;
    if (/url|expression|javascript|behavior|-moz-binding/.test(value)) continue;
    kept.push(prop + ":" + value);
  }
  return kept.join(";");
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const name = m[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}

// Sanitasi kode iklan ke allowlist. Tag tak dikenal di-unwrap (isinya
// tetap), tag berbahaya dibuang beserta isinya, semua atribut event dan
// class dibuang. Hasilnya selalu well-formed dan dibatasi AD_CODE_MAX.
export function sanitizeAdHtml(html: string): string {
  const input = String(html || "").slice(0, AD_CODE_MAX * 2);
  const out: string[] = [];
  const stack: { source: string; emitted: string }[] = [];
  let dropDepth = 0;
  let dropTag = "";

  const closeThrough = (index: number) => {
    while (stack.length > index) {
      const open = stack.pop()!;
      if (open.emitted) out.push("</" + open.emitted + ">");
    }
  };

  const tokenRe = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([a-zA-Z][a-zA-Z0-9-]*)[^>]*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*)\s*(\/?)>|[^<]+|</g;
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
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]!.source === source) { closeThrough(i); break; }
      }
      continue;
    }
    if (!openName) {
      if (whole.startsWith("<!") || whole.startsWith("<?")) continue;
      const text = cleanText(whole);
      if (text) out.push(escapeHtml(text));
      continue;
    }
    const source = openName.toLowerCase();
    const attrs = parseAttrs(rawAttrs || "");
    if (DROP_CONTENT_TAGS.has(source)) {
      if (!selfClose && !VOID_TAGS.has(source)) { dropDepth = 1; dropTag = source; }
      continue;
    }
    if (VOID_TAGS.has(source)) {
      if (source === "br") out.push("<br>");
      else if (source === "img") {
        const src = safeAdHttpsUrl(attrs.src || "");
        if (src) {
          const alt = cleanText(attrs.alt || "").slice(0, 200);
          const dim = (name: string, v: string | undefined) =>
            v && /^\d{1,4}$/.test(v.trim()) ? ` ${name}="${v.trim()}"` : "";
          out.push(`<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"`
            + dim("width", attrs.width) + dim("height", attrs.height)
            + ` loading="lazy" decoding="async">`);
        }
      }
      continue;
    }
    const tag = TAG_ALIASES[source] || source;
    if (!ALLOWED_TAGS.has(tag)) {
      // Tag lain (section, table, h1, ul, ...): unwrap, isi tetap.
      stack.push({ source, emitted: "" });
      if (selfClose) closeThrough(stack.length - 1);
      continue;
    }
    if (tag === "a") {
      const href = safeAdHttpsUrl(attrs.href || "");
      if (!href) {
        // Tautan tidak aman (javascript:, http:, relatif): unwrap.
        stack.push({ source, emitted: "" });
        if (selfClose) closeThrough(stack.length - 1);
        continue;
      }
      const title = cleanText(attrs.title || "").slice(0, 200);
      const style = sanitizeStyle(attrs.style || "");
      stack.push({ source, emitted: "a" });
      out.push(`<a href="${escapeAttr(href)}"`
        + (title ? ` title="${escapeAttr(title)}"` : "")
        + (style ? ` style="${escapeAttr(style)}"` : "")
        + ` target="_blank" rel="noopener noreferrer sponsored">`);
    } else {
      const style = sanitizeStyle(attrs.style || "");
      stack.push({ source, emitted: tag });
      out.push("<" + tag + (style ? ` style="${escapeAttr(style)}"` : "") + ">");
    }
    if (selfClose) closeThrough(stack.length - 1);
  }
  closeThrough(0);
  return out.join("").slice(0, AD_CODE_MAX).trim();
}
