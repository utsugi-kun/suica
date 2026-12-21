// Buffer reader komik per gambar: tiap halaman berdiri sendiri. Halaman
// tetap di balik placeholder (skeleton + spinner, rasio 3/4 seperti panel
// dummy dan perkiraan tinggi scroll) sampai gambar ITU selesai dimuat dan
// di-decode, lalu langsung tampil. Halaman lain yang sudah selesai tidak
// menunggu halaman yang masih lambat/gagal, baik mode gulir vertikal
// maupun mode halaman (paged). Bab novel tidak memakai komponen ini.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

// Batas waktu per gambar: yang lebih lama dari ini dianggap gagal supaya
// halaman tidak menggantung selamanya di koneksi yang macet; pembaca bisa
// mencoba lagi halaman itu saja.
const IMAGE_TIMEOUT_MS = 30_000;

type Status = "loading" | "ready" | "error";
interface LoadState {
  src: string;
  attempt: number;
  status: Status;
}

interface BufferedPageImageProps {
  src: string;
  alt: string;
  // Nomor halaman (1-based) + total, untuk label placeholder/error.
  pageNumber: number;
  totalPages: number;
  // Kelas/gaya <img> saat sudah tampil (mis. h-auto w-full di mode vertikal,
  // h-full w-full object-contain di mode paged).
  className?: string;
  style?: CSSProperties;
  // Kelas/gaya kotak halaman; selama loading kotak memakai rasio 3/4 bila
  // belum punya rasio/tinggi sendiri, jadi layout + iklan sela tidak lompat.
  boxClassName?: string;
  boxStyle?: CSSProperties;
  fetchPriority?: "high" | "auto" | "low";
  // Mode paged: isi placeholder di tengah kotak setinggi layar. Mode
  // vertikal (default): isi placeholder sticky di dekat atas kotak,
  // jadi spinner/tombol retry terlihat sejak kotak masuk layar dan
  // tetap terlihat selagi kotak yang tinggi itu digulir lewat.
  centerPlaceholder?: boolean;
  // Overlay di atas gambar (badge nomor halaman, balon dialog dummy, dst):
  // hanya dirender setelah gambar tampil, tidak di atas placeholder.
  children?: ReactNode;
}

// Satu halaman komik dengan buffer-nya sendiri.
export function BufferedPageImage({
  src, alt, pageNumber, totalPages, className, style, boxClassName, boxStyle,
  fetchPriority = "auto", centerPlaceholder = false, children,
}: BufferedPageImageProps) {
  const [load, setLoad] = useState<LoadState>({ src, attempt: 0, status: "loading" });
  // Src berganti (ganti bab/halaman): status lama tidak boleh menampilkan
  // gambar baru sebelum gambar itu sendiri selesai dimuat + di-decode.
  const current: LoadState = load.src === src ? load : { src, attempt: 0, status: "loading" };
  const { status, attempt } = current;

  // Timeout per percobaan: lewat batas, halaman ini saja yang jadi error.
  useEffect(() => {
    if (status !== "loading") return;
    const timer = window.setTimeout(() => {
      setLoad((s) => (s.src === src && s.attempt === attempt && s.status === "loading"
        ? { ...s, status: "error" }
        : s));
    }, IMAGE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [src, attempt, status]);

  // Selesaikan percobaan ini sekali saja; hasil percobaan lama (src/attempt
  // sudah berganti) diabaikan.
  const settle = (next: Status) => {
    setLoad((s) => (s.src === src && s.attempt === attempt && s.status === "loading"
      ? { ...s, status: next }
      : s));
  };
  // Unduhan selesai belum cukup: tunggu decode juga, supaya halaman tampil
  // utuh sekali jalan, bukan muncul bertahap saat di-paint.
  const onLoad = (img: HTMLImageElement) => {
    if (img.naturalWidth <= 0) { settle("error"); return; }
    if (typeof img.decode === "function") {
      img.decode().then(() => settle("ready"), () => settle("error"));
    } else {
      settle("ready");
    }
  };
  // Coba lagi halaman ini saja: <img> baru dengan src yang sama (tanpa
  // cache-bust, URL bertanda tangan tidak boleh diubah).
  const retry = () => setLoad({ src, attempt: attempt + 1, status: "loading" });

  const ready = status === "ready";
  const overlayClass = centerPlaceholder
    ? "absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 text-center"
    : "absolute inset-0 px-4 text-center";
  const overlayInnerClass = centerPlaceholder
    ? "flex flex-col items-center gap-3"
    : "sticky top-28 flex flex-col items-center gap-3 pt-10";
  return (
    <div className={boxClassName} aria-busy={status === "loading" || undefined}
      style={ready ? boxStyle : { aspectRatio: "3 / 4", ...boxStyle }}>
      {status !== "error" && (
        <img key={attempt} src={src} alt={alt} draggable={false}
          loading="eager" decoding="async" fetchPriority={fetchPriority}
          // Selama loading gambar disembunyikan di luar aliran layout
          // (absolute + opacity 0) di balik placeholder; begitu ready ia
          // memakai kelas aslinya dan menentukan tinggi halaman sendiri.
          className={ready
            ? `${className || ""} transition-opacity duration-300`
            : "pointer-events-none absolute inset-0 h-full w-full object-contain opacity-0"}
          style={ready ? style : undefined}
          onLoad={(e) => onLoad(e.currentTarget)}
          onError={() => settle("error")} />
      )}
      {status === "loading" && (
        // Placeholder tidak menangkap sentuhan: swipe/ketuk reader tetap
        // jalan di mode paged selagi halaman ini dimuat.
        <div className={`skeleton pointer-events-none ${overlayClass}`}
          style={{ background: "#171717" }}
          role="status" aria-label={`Loading page ${pageNumber} of ${totalPages}`}>
          <div className={overlayInnerClass}>
            <div className="spinner" aria-hidden="true"
              style={{ borderColor: "rgba(255,255,255,.16)", borderTopColor: "var(--accent2)" }} />
            <p className="font-mono text-xs font-semibold text-white/60">
              {`Loading page ${pageNumber} of ${totalPages}`}
            </p>
          </div>
        </div>
      )}
      {status === "error" && (
        <div className={`pointer-events-none rounded-md border border-white/10 bg-[#111] ${overlayClass}`}
          role="alert">
          <div className={overlayInnerClass}>
            <p className="text-sm font-bold text-white">This page didn't load</p>
            <p className="text-xs leading-relaxed text-white/60">
              Check your connection, then retry this page.
            </p>
            <button type="button" onClick={retry} aria-label={`Retry page ${pageNumber}`}
              // Tombol menangkap sentuhannya sendiri: jangan sampai ketukan
              // retry ikut membalik halaman / membuka-tutup chrome reader.
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="btn pointer-events-auto mt-2 min-h-11 px-5">
              Retry page
            </button>
          </div>
        </div>
      )}
      {ready && children}
    </div>
  );
}
