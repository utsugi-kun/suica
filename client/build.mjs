// Builds the React client into client/dist (served by server/src/index.ts).
import tailwind from "bun-plugin-tailwind";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outdir = join(here, "dist");
mkdirSync(outdir, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(here, "src/main.tsx")],
  outdir,
  target: "browser",
  minify: true,
  naming: "[name]-[hash].[ext]",
  plugins: [tailwind],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const js = result.outputs.find((o) => o.path.endsWith(".js"));
const css = result.outputs.find((o) => o.path.endsWith(".css"));
let html = await Bun.file(join(here, "index.html")).text();
html = html.replace('<script src="./src/main.tsx" type="module"></script>',
  (css ? `<link rel="stylesheet" href="/${css.path.split("/").pop()}">` : "") +
  `<script src="/${js.path.split("/").pop()}" type="module"></script>`);
await Bun.write(join(outdir, "index.html"), html);
console.log("Client built:", result.outputs.map((o) => o.path.split("/").pop()).join(", "));
