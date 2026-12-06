// Turns the Vite build into ONE self-contained file: dist/EV-Demo.html
// It opens by double-click, with no internet and no server.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
let html = readFileSync(join(dist, "index.html"), "utf8");
const assets = readdirSync(join(dist, "assets"));

for (const f of assets) {
  const code = readFileSync(join(dist, "assets", f), "utf8");
  if (f.endsWith(".js")) {
    html = html.replace(
      new RegExp(`<script[^>]*src="\./assets/${f.replace(/\./g, "\.")}"[^>]*></script>`),
      () => `<script type="module">${code}</script>`,
    );
  } else if (f.endsWith(".css")) {
    html = html.replace(
      new RegExp(`<link[^>]*href="\./assets/${f.replace(/\./g, "\.")}"[^>]*>`),
      () => `<style>${code}</style>`,
    );
  }
}
writeFileSync(join(dist, "EV-Demo.html"), html);
writeFileSync(join(dist, "..", "EV-Demo.html"), html); // easy-to-find copy: demo/EV-Demo.html
console.log("Wrote demo/EV-Demo.html (" + Math.round(html.length / 1024) + " KB). Double-click it to open.");
