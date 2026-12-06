import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const out = resolve("node_modules/.cache/report.mjs");
await build({ entryPoints: ["src/sim/report.ts"], bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "error" });
await import(pathToFileURL(out).href);
const { mkdirSync, writeFileSync } = await import("node:fs");
if (globalThis.__EV_RESULTS) {
  mkdirSync("results", { recursive: true });
  writeFileSync("results/results.json", globalThis.__EV_RESULTS);
  console.log("wrote results/results.json");
}
