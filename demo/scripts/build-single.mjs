// Builds demo/EV-Demo.html (one self-contained file) with esbuild only.
// Same output as `npm run build`, but it does not need Vite's native Rollup binary,
// which some Windows machines block (Application Control / Smart App Control).
//   npm run build:single
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const outdir = join(root, "node_modules", ".cache", "single");
mkdirSync(outdir, { recursive: true });

await build({
  entryPoints: [join(root, "src", "main.tsx")],
  bundle: true,
  minify: true,
  format: "esm",
  jsx: "automatic",
  target: "es2020",
  outdir,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
});

const js = readFileSync(join(outdir, "main.js"), "utf8").replace(/<\/script/gi, "<\\/script");
const css = readFileSync(join(outdir, "main.css"), "utf8");
let html = readFileSync(join(root, "index.html"), "utf8");
// function replacements, so "$" sequences inside the bundle are kept as-is
html = html.replace(/<script type="module" src="\/src\/main.tsx"><\/script>/, () => `<script type="module">${js}</script>`);
html = html.replace("</head>", () => `<style>${css}</style>\n  </head>`);
if (!html.includes(js.slice(0, 200))) throw new Error("inlining failed");

writeFileSync(join(root, "EV-Demo.html"), html);
console.log(`Wrote demo/EV-Demo.html (${Math.round(html.length / 1024)} KB). Double-click it to open.`);
