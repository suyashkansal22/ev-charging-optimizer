// Hosting-capacity study: scale the daily 4-wheeler charge demand and find the largest demand the
// network carries within limits, with and without the coordinator.  npm run hosting
import { runSim, summarize } from "./simulate";

const LIMIT_LOADING = 1.0; // 30-day max DT loading, kVA pu
const LIMIT_HOTSPOT = 120; // °C, IEC 60076-7 normal cyclic loading limit (distribution transformers)
const LIMIT_V = 216.2; // V, CEA -6 %
const MIN_ON_TIME = 95; // % of requests charged by the time the driver needs the car

const scales = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2.0];
const rows: Record<string, unknown>[] = [];
for (const mode of ["before", "after"] as const) {
  for (const sc of scales) {
    const s = summarize(runSim(mode, 11, { demandScale: sc, playback: false }));
    const grid = s.worstPeakLoadingMax <= LIMIT_LOADING && Math.max(...s.el.dtMaxHot) <= LIMIT_HOTSPOT && s.minVoltageWorst >= LIMIT_V;
    const ok = grid && s.onTimePct >= MIN_ON_TIME;
    rows.push({ mode, scale: sc, requestsPerDay: Math.round(s.requestsPerDay), maxLoading: +(s.worstPeakLoadingMax * 100).toFixed(1), maxHot: +Math.max(...s.el.dtMaxHot).toFixed(1), minV: +s.minVoltageWorst.toFixed(1), onTime: +s.onTimePct.toFixed(1), gridOk: grid, ok });
    console.log(`${mode.padEnd(7)} x${sc.toFixed(1)}  req/day ${Math.round(s.requestsPerDay)}  maxDT ${(s.worstPeakLoadingMax * 100).toFixed(0)}%  hot ${Math.max(...s.el.dtMaxHot).toFixed(0)}C  minV ${s.minVoltageWorst.toFixed(1)}  onTime ${s.onTimePct.toFixed(1)}%  ${ok ? "OK" : grid ? "grid ok, service fails" : "LIMIT BROKEN"}`);
  }
}
for (const mode of ["before", "after"]) {
  const ok = rows.filter((r) => r.mode === mode && r.ok) as { requestsPerDay: number }[];
  console.log(`Hosting capacity ${mode}: ${ok.length ? Math.max(...ok.map((r) => r.requestsPerDay)) : 0} charge requests/day`);
}
(globalThis as unknown as { __EV_HOSTING: string }).__EV_HOSTING = JSON.stringify(rows, null, 1);
