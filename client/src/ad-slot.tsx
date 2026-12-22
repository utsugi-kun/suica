// Slot iklan (Admin > Ads). Isi menurut mode admin: teks+link, gambar+link,
// kode HTML aman (disanitasi), atau tag JavaScript jaringan iklan yang
// hanya dirender di iframe sandbox srcdoc ber-origin buram.
// Slot reader (sela halaman/paragraf) bisa ditutup pembaca setelah
// hitung mundur yang diatur admin; slot bawah konten tidak.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildAdSrcDoc, cleanAdJsCode, safeAdHttpsUrl, sanitizeAdHtml,
} from "../../server/src/ad-html";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type D = any;

// Iframe iklan JS. Sandbox SENGAJA tanpa allow-same-origin: dokumen
// srcdoc jadi origin buram, script iklan tidak bisa membaca DOM parent,
// cookie, localStorage, atau token sesi Suica. allow-popups (+escape)
// supaya klik iklan membuka tab baru; navigasi top-level tetap dilarang
// sandbox, jadi iklan tidak bisa membajak halaman reader. Tinggi
// menyesuaikan laporan postMessage bertoken dari dalam frame, di-clamp
// 40-1200px; sebelum laporan pertama tingginya 250px (ukuran banner
// umum) lalu menyusut/memanjang mengikuti isi.
export function SandboxedAdFrame({ code }: { code: string }) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(250);
  const token = useMemo(
    () => Math.random().toString(36).slice(2) + Date.now().toString(36), []);
  const srcDoc = useMemo(() => buildAdSrcDoc(code, token), [code, token]);
  useEffect(() => { setHeight(250); }, [code]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const d = e.data as D;
      if (!d || d.type !== "suica-ad-resize" || d.token !== token) return;
      const h = Math.floor(Number(d.height));
      if (Number.isFinite(h) && h > 0) setHeight(Math.min(1200, Math.max(40, h)));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [token]);
  return <iframe ref={frameRef} title="Advertisement" loading="lazy"
    sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
    srcDoc={srcDoc} scrolling="no"
    className="mx-auto mt-2 block w-full border-0"
    style={{ height, maxWidth: "100%", background: "transparent" }} />;
}

// Isi slot iklan menurut mode. Kode HTML sudah disanitasi server; di sini
// disaring lagi sebelum render. Mode JS hanya jalan bila opt-in admin
// (adJsEnabled) menyala, selain itu jatuh ke teks. Mode gambar/kode/JS
// yang kosong juga jatuh ke teks.
export function AdBody({ cfg }: { cfg: D }) {
  const link = safeAdHttpsUrl(String(cfg?.adLink || ""));
  const text = cfg?.adText || "Your ad here — Premium members never see ads.";
  if (cfg?.adMode === "js" && cfg?.adJsEnabled) {
    const js = cleanAdJsCode(String(cfg?.adJsCode || ""));
    if (js) return <SandboxedAdFrame code={js} />;
  }
  if (cfg?.adMode === "image") {
    const img = safeAdHttpsUrl(String(cfg?.adImageUrl || ""));
    if (img) {
      // minHeight mencadangkan ruang sebelum gambar iklan termuat (CLS).
      const image = <img src={img} alt={cfg?.adText || "Advertisement"} loading="lazy" decoding="async"
        className="mx-auto block h-auto max-w-full rounded-lg" style={{ minHeight: 90 }} />;
      return link
        ? <a className="mt-2 block" href={link} target="_blank" rel="noreferrer sponsored">{image}</a>
        : <div className="mt-2">{image}</div>;
    }
  }
  if (cfg?.adMode === "code") {
    const code = sanitizeAdHtml(String(cfg?.adCode || ""));
    if (code) return <div data-no-i18n className="ad-code mt-2 text-sm"
      dangerouslySetInnerHTML={{ __html: code }} />;
  }
  return link
    ? <a className="mt-1 block text-sm font-medium text-sky-300 hover:underline" href={link}
      target="_blank" rel="noreferrer sponsored">{text}</a>
    : <span className="mt-1 block text-sm" style={{ color: "var(--dim)" }}>{text}</span>;
}

// Slot iklan sela reader dengan tombol tutup berhitung mundur.
// Hitung mundur mulai saat slot pertama kali terlihat di layar (bukan
// saat chapter dibuka), supaya pembaca benar-benar melihat iklannya
// selama durasi itu. closeSeconds 0 = tombol tutup langsung aktif.
// Menutup hanya menyembunyikan slot ini; slot berikutnya menghitung
// mundur sendiri. Premium/admin tidak pernah sampai ke sini: pemanggil
// menyaringnya dan server tidak mengirim isi iklan ke mereka.
export function ReaderAdSlot({ label, cfg, closeSeconds, onPremium }: {
  label: string; cfg: D; closeSeconds: number; onPremium: () => void;
}) {
  const total = Math.min(60, Math.max(0, Math.floor(Number(closeSeconds) || 0)));
  const [dismissed, setDismissed] = useState(false);
  const [remaining, setRemaining] = useState(total);
  const [started, setStarted] = useState(total === 0);
  const slotRef = useRef<HTMLElement | null>(null);
  const endRef = useRef(0);

  // Mulai hitung mundur saat slot terlihat; tanpa IntersectionObserver
  // (browser sangat lama) langsung mulai saja.
  useEffect(() => {
    if (total === 0 || started) return;
    const el = slotRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setStarted(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) { setStarted(true); io.disconnect(); }
    }, { threshold: 0.3 });
    io.observe(el);
    // Cadangan: bila IO tidak pernah fire (webview aneh), hitung mundur
    // tetap mulai setelah 15 detik supaya tombol tutup tidak terkunci
    // selamanya.
    const fallback = window.setTimeout(() => setStarted(true), 15000);
    return () => { io.disconnect(); window.clearTimeout(fallback); };
  }, [total, started]);

  useEffect(() => {
    if (total === 0) { setRemaining(0); return; }
    // Belum terlihat: remaining tetap penuh, tombol tutup terkunci.
    if (!started) return;
    endRef.current = Date.now() + total * 1000;
    setRemaining(total);
    const tick = () => {
      const left = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) window.clearInterval(timer);
    };
    const timer = window.setInterval(tick, 200);
    tick();
    return () => window.clearInterval(timer);
  }, [started, total]);

  if (dismissed) return null;
  const canClose = total === 0 || (started && remaining <= 0);
  const progress = total === 0 ? 100
    : Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
  return <aside ref={slotRef} aria-label="Advertisement"
    className="relative mx-auto my-4 w-full max-w-[720px] overflow-hidden rounded-xl border border-dashed px-4 pb-5 pt-12 text-center"
    style={{ borderColor: "var(--border-strong)", background: "var(--surface-alt)", minHeight: 240 }}>
    {total > 0 && <div className="absolute inset-x-0 top-0 h-1" role="progressbar"
      aria-label="Ad close countdown" aria-valuemin={0} aria-valuemax={total}
      aria-valuenow={total - remaining}
      style={{ background: "var(--border-soft)" }}>
      <div className="h-full transition-[width] duration-200 ease-linear"
        style={{ width: progress + "%", background: "#38bdf8" }} />
    </div>}
    <span className="block text-[10px] font-bold uppercase tracking-[0.2em]"
      style={{ color: "var(--faint)" }}>Ad · {label}</span>
    <button type="button" disabled={!canClose} onClick={() => setDismissed(true)}
      aria-label={canClose ? "Close ad" : undefined}
      className="absolute right-2 top-2 inline-flex min-h-9 items-center gap-1 rounded-[7px] border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
      style={{ borderColor: "var(--border-strong)", background: "var(--surface)",
        color: canClose ? "var(--text)" : "var(--dim)" }}>
      {canClose
        ? <><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" fill="none" /></svg><span>Close</span></>
        : <span>Close in {remaining}s</span>}
    </button>
    {total > 0 && !canClose && <span className="sr-only">
      <span>Ad can be closed in</span> {remaining} <span>seconds</span></span>}
    <AdBody cfg={cfg} />
    <button className="mt-2 text-xs font-semibold text-sky-300 hover:underline"
      onClick={onPremium}>Remove ads with Premium</button>
  </aside>;
}
