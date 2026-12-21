import { QueryClient } from "@tanstack/react-query";
// Data bootstrap dianggap segar 30 detik: pindah aplikasi/fokus ulang di HP
// tidak lagi mengunduh+mem-parse seluruh dataset setiap kali. Mutasi tetap
// meng-invalidate query, jadi perubahan sendiri langsung terlihat.
const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// If you edit this file: keep `<QueryClientProvider client={spaceQueryClient}>`
// wrapping the app (every space shares the SDK's QueryClient), and keep
// BOTH the `hatch-space-root` class AND the `data-hatch-space-root`
// attribute on the outer div. The SDK styles select on
// `.hatch-space-root[data-hatch-space-root]` to apply mobile safe-area
// insets (notches, gesture bars, etc.), correct viewport sizing, and the
// hosting header/chrome offsets — dropping either breaks layout silently.
/* Tandai <html> selama scroll aktif supaya theme.css bisa mematikan
   backdrop-blur header + bayangan cover sementara (jank HP). Pasif +
   rAF-throttled; kelas lepas 140ms setelah scroll berhenti. */
{
  let raf = 0;
  let idle = 0;
  window.addEventListener("scroll", () => {
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      document.documentElement.classList.add("is-scrolling");
    });
    window.clearTimeout(idle);
    idle = window.setTimeout(() =>
      document.documentElement.classList.remove("is-scrolling"), 140);
  }, { passive: true, capture: true });
}
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
