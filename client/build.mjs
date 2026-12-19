// Builds the React client into client/dist (served by server/src/index.ts).
import tailwind from "bun-plugin-tailwind";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const outdir = join(here, "dist");
// Bangun ke folder sementara lalu tukar: dist lama (bundle hash basi yang
// menumpuk tiap build) dibuang, dan build gagal tidak merusak dist aktif.
const tmpdir = join(here, "dist.tmp-build");
rmSync(tmpdir, { recursive: true, force: true });
mkdirSync(tmpdir, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(here, "src/main.tsx")],
  outdir: tmpdir,
  target: "browser",
  minify: true,
  // Code splitting: chunk lazy (ZIP/kompres/QR) hanya diunduh saat dipakai.
  splitting: true,
  naming: "[name]-[hash].[ext]",
  plugins: [tailwind],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  rmSync(tmpdir, { recursive: true, force: true });
  process.exit(1);
}
const js = result.outputs.find((o) => o.path.endsWith(".js") && o.kind === "entry-point");
const css = result.outputs.find((o) => o.path.endsWith(".css"));
let html = await Bun.file(join(here, "index.html")).text();
html = html.replace('<script src="./src/main.tsx" type="module"></script>',
  (css ? `<link rel="stylesheet" href="/${css.path.split("/").pop()}">` : "") +
  `<script src="/${js.path.split("/").pop()}" type="module"></script>`);
await Bun.write(join(tmpdir, "index.html"), html);
rmSync(outdir, { recursive: true, force: true });
renameSync(tmpdir, outdir);
// Laporkan ukuran mentah + gzip tiap JS/CSS agar regresi bundle terlihat.
for (const o of result.outputs) {
  if (!/\.(js|css)$/.test(o.path)) continue;
  const bytes = new Uint8Array(await Bun.file(o.path.replace(tmpdir, outdir)).arrayBuffer());
  console.log(`${o.path.split("/").pop()}  ${(bytes.length / 1024).toFixed(0)} KB  gzip ${(gzipSync(bytes).length / 1024).toFixed(0)} KB`);
}
console.log("Client built:", result.outputs.map((o) => o.path.split("/").pop()).join(", "));
