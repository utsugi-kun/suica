// Terjemahan otomatis sinopsis seri ke Bahasa Indonesia (client-side).
// Hanya jalan saat bahasa UI = id dan sinopsis terlihat bukan Bahasa
// Indonesia. Judul/nama tidak pernah diterjemahkan — komponen ini hanya
// menerima teks sinopsis. Penyedia gratis tanpa kunci: MyMemory dulu,
// Google Translate (gtx) sebagai cadangan kalau kuota MyMemory habis /
// gagal. Hasil di-cache di localStorage per hash sinopsis, jadi seri yang
// sama tidak diterjemahkan ulang. Gagal/offline -> teks asli tetap tampil.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { Lang } from "./i18n";

const CACHE_PREFIX = "suica-syn-id:v1:";
const CACHE_MAX = 60;
const CHUNK_MAX = 420; // di bawah batas 500 karakter MyMemory
const FETCH_TIMEOUT_MS = 9000;

// Kata fungsi yang khas; cukup untuk membedakan sinopsis ID vs EN.
const ID_WORDS = new Set(("yang dan di ke dari untuk dengan adalah ini itu tidak akan pada seorang ketika karena juga telah dalam dia mereka ia kami kita kamu aku ada atau tapi namun setelah sebelum tentang menjadi lebih sangat hanya bisa dapat harus sudah belum masih seperti antara oleh bagi para sang si nya pun lah kah seorang gadis pemuda dunia cerita kisah hidup mati kekuatan kerajaan sekolah kota desa").split(" "));
const EN_WORDS = new Set(("the and of to a in is who with for her his she he they their this that when after before into from but not are was were has have had will would can could one two world story life death power kingdom school city village girl boy young man woman").split(" "));

// Bahasa sumber kasar dari aksara dominan; selain itu anggap Inggris.
export function detectSourceLang(text: string): string {
  const kana = (text.match(/[぀-ヿ]/g) || []).length;
  const hangul = (text.match(/[가-힯]/g) || []).length;
  const han = (text.match(/[一-鿿]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (kana > 10 && kana + han > latin) return "ja";
  if (hangul > 10 && hangul > latin) return "ko";
  if (han > 10 && han > latin) return "zh-CN";
  return "en";
}

export function looksIndonesian(text: string): boolean {
  if (detectSourceLang(text) !== "en") return false;
  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) || [];
  let id = 0, en = 0;
  for (const w of words) {
    if (ID_WORDS.has(w)) id++;
    else if (EN_WORDS.has(w)) en++;
  }
  if (id > 0 && en === 0) return true;
  if (en > 0 && id === 0) return false;
  return id >= en && id >= 2;
}

// Hash stabil (FNV-1a 32-bit + panjang) untuk kunci cache.
export function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36) + "-" + text.length.toString(36);
}

// Pecah per paragraf, lalu per kalimat, kemas <= CHUNK_MAX karakter.
export function chunkText(text: string): string[][] {
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  return paragraphs.map((para) => {
    const sentences = para.match(/[^.!?…]+[.!?…]+["”'’)]?\s*|[^.!?…]+$/g) || [para];
    const chunks: string[] = [];
    let cur = "";
    const push = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ""; };
    for (const raw of sentences) {
      let s = raw.trim();
      while (s.length > CHUNK_MAX) {
        const cut = s.lastIndexOf(" ", CHUNK_MAX);
        const piece = s.slice(0, cut > 80 ? cut : CHUNK_MAX).trim();
        if (cur && cur.length + 1 + piece.length > CHUNK_MAX) push();
        cur = cur ? cur + " " + piece : piece;
        push();
        s = s.slice(piece.length).trim();
      }
      if (!s) continue;
      if (cur && cur.length + 1 + s.length > CHUNK_MAX) push();
      cur = cur ? cur + " " + s : s;
    }
    push();
    return chunks.length ? chunks : [para];
  });
}

function readCache(text: string): string | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + hashText(text));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { t?: unknown };
    return typeof parsed.t === "string" && parsed.t.trim() ? parsed.t : null;
  } catch { return null; }
}

function writeCache(text: string, translated: string) {
  try {
    localStorage.setItem(CACHE_PREFIX + hashText(text), JSON.stringify({ t: translated, at: Date.now() }));
    // Jaga cache tidak membengkak: buang yang paling lama.
    const keys: { key: string; at: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CACHE_PREFIX)) continue;
      let at = 0;
      try { at = Number((JSON.parse(localStorage.getItem(key) || "{}") as { at?: unknown }).at) || 0; } catch { /* abaikan */ }
      keys.push({ key, at });
    }
    keys.sort((a, b) => a.at - b.at);
    while (keys.length > CACHE_MAX) localStorage.removeItem(keys.shift()!.key);
  } catch { /* kuota penuh / mode privat: abaikan, teks tetap tampil */ }
}

async function fetchJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error("http " + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}

const BAD_MARKERS = ["MYMEMORY WARNING", "QUERY LENGTH LIMIT", "INVALID LANGUAGE PAIR", "NO QUERY SPECIFIED", "PLEASE SELECT TWO DISTINCT LANGUAGES"];

async function viaMyMemory(chunk: string, source: string): Promise<string> {
  const pair = (source === "zh-CN" ? "zh" : source) + "|id";
  const data = await fetchJson("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(chunk) + "&langpair=" + encodeURIComponent(pair)) as {
    responseStatus?: unknown; responseData?: { translatedText?: unknown };
  };
  const out = typeof data.responseData?.translatedText === "string" ? data.responseData.translatedText.trim() : "";
  if (String(data.responseStatus) !== "200" || !out || BAD_MARKERS.some((m) => out.toUpperCase().includes(m))) {
    throw new Error("mymemory unavailable");
  }
  return out;
}

async function viaGoogle(chunk: string, source: string): Promise<string> {
  const data = await fetchJson("https://translate.googleapis.com/translate_a/single?client=gtx&sl=" + encodeURIComponent(source) + "&tl=id&dt=t&q=" + encodeURIComponent(chunk)) as unknown;
  const segments = Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [];
  const out = segments.map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : "")).join("").trim();
  if (!out) throw new Error("google unavailable");
  return out;
}

const inflight = new Map<string, Promise<string | null>>();

// Terjemahkan satu sinopsis utuh. Null = gagal, pemanggil tampilkan asli.
export function translateSynopsisText(text: string): Promise<string | null> {
  const key = hashText(text);
  const existing = inflight.get(key);
  if (existing) return existing;
  const job = (async (): Promise<string | null> => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
      const source = detectSourceLang(text);
      let myMemoryDown = false;
      const outParagraphs: string[] = [];
      for (const chunks of chunkText(text)) {
        const outChunks: string[] = [];
        for (const chunk of chunks) {
          let translated: string | null = null;
          if (!myMemoryDown) {
            try { translated = await viaMyMemory(chunk, source); }
            catch { myMemoryDown = true; }
          }
          if (!translated) {
            try { translated = await viaGoogle(chunk, source); }
            catch { return null; }
          }
          outChunks.push(translated);
        }
        outParagraphs.push(outChunks.join(" "));
      }
      const result = outParagraphs.join("\n\n").trim();
      if (!result || result === text.trim()) return null;
      writeCache(text, result);
      return result;
    } catch { return null; }
    finally { inflight.delete(key); }
  })();
  inflight.set(key, job);
  return job;
}

export function SynopsisText({ text, lang, className, style, expandable, enabled = true }: {
  text: string; lang: Lang; className?: string; style?: CSSProperties; expandable?: boolean;
  // Eksperimen "Auto-translate synopsis" di Profil: mati = teks asli saja.
  enabled?: boolean;
}) {
  const original = String(text || "");
  const shouldTranslate = enabled && lang === "id" && original.trim().length > 0 && !looksIndonesian(original);
  const cached = useMemo(() => (shouldTranslate ? readCache(original) : null), [original, shouldTranslate]);
  const [fetched, setFetched] = useState<{ forText: string; value: string } | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => { setShowOriginal(false); setOpen(false); }, [original, lang]);

  useEffect(() => {
    if (!shouldTranslate || cached || (fetched && fetched.forText === original)) return;
    if (failedFor === original && retry === 0) return;
    let alive = true;
    translateSynopsisText(original).then((result) => {
      if (!alive) return;
      if (result) setFetched({ forText: original, value: result });
      else setFailedFor(original);
    });
    return () => { alive = false; };
    // retry sengaja jadi pemicu coba lagi manual
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original, shouldTranslate, cached, retry]);

  const translated = fetched && fetched.forText === original ? fetched.value : cached;
  const failed = shouldTranslate && !translated && failedFor === original;
  const loading = shouldTranslate && !translated && !failed;
  const shown = translated && !showOriginal ? translated : original;
  const long = shown.length > 180;

  return (
    <div>
      <p data-no-i18n className={(className || "") + " whitespace-pre-wrap" + (expandable && long && !open ? " line-clamp-4" : "")} style={style}>{shown}</p>
      {expandable && long && (
        <button className="mt-1 min-h-9 text-sm font-semibold text-sky-300" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
      {shouldTranslate && (
        <div data-no-i18n className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" style={{ color: "var(--dim)" }} aria-live="polite">
          {loading && <span className="animate-pulse">Menerjemahkan sinopsis…</span>}
          {translated && !showOriginal && (<>
            <span>Terjemahan otomatis</span>
            <span aria-hidden="true">·</span>
            <button className="min-h-9 font-semibold text-sky-300 hover:underline" onClick={() => setShowOriginal(true)}>Lihat asli</button>
          </>)}
          {translated && showOriginal && (
            <button className="min-h-9 font-semibold text-sky-300 hover:underline" onClick={() => setShowOriginal(false)}>Lihat terjemahan otomatis</button>
          )}
          {failed && (<>
            <span>Terjemahan otomatis gagal dimuat.</span>
            <button className="min-h-9 font-semibold text-sky-300 hover:underline"
              onClick={() => { setFailedFor(null); setRetry((n) => n + 1); }}>Coba lagi</button>
          </>)}
        </div>
      )}
    </div>
  );
}
