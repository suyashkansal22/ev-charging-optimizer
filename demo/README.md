# Demo: Smart EV Charging Coordinator (visual prototype)

A stand-alone, offline demo of the project for presentations.

## Open it (no internet, no install)

Double-click **`EV-Demo.html`** in this folder. It opens in Chrome or Edge and works offline.

Keys: `Space` play/pause · `B` without our system · `A` with our system · `S` side by side.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # rebuilds EV-Demo.html (single file, everything inlined)
npm run build:single  # same file, built with esbuild only (use this if Windows blocks Vite/Rollup)
npm run results    # prints the 30-day before/after numbers in the terminal
```

## What's inside

| File | What it does |
|---|---|
| `src/sim/city.ts` | The simulated city: sectors, roads, 2 substations, 8 transformers, 8 stations, load curves, tariff |
| `src/sim/simulate.ts` | Minute-by-minute simulation. Same cars, two policies ("before" and "after") |
| `src/sim/live.ts` | What is happening at one moment (for the live map) |
| `src/pages/*` | The five screens: Live City, Power Grid, Driver's Experience, 30-Day Results, How It Works |

The simulation is deterministic (fixed seed), so every run gives the same numbers.
