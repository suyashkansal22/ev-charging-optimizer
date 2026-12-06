// Prints the 30-day results (June 2024, Chandigarh) to the terminal:  npm run results
// Also writes a JSON copy to demo/results/results.json for the project report.
import { runSim, summarize, SIM_DAYS, PLAYBACK_DAY, FEEDERS, type Summary } from "./simulate";
import { DTS, STATIONS } from "./city";
import { ratedCurrent, txData, ieee519TddLimit } from "./electrical";
import { PRAYAS_HH } from "./realdata";

const t0 = Date.now();
const before = runSim("before");
const after = runSim("after");
const sb = summarize(before);
const sa = summarize(after);
const ms = Date.now() - t0;

const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : "-");
const pct = (x: number, d = 0) => f(100 * x, d) + "%";
const maxI = (a: number[]) => a.indexOf(Math.max(...a));
const minI = (a: number[]) => a.indexOf(Math.min(...a));
const sumA = (a: number[]) => a.reduce((x, y) => x + y, 0);

type Row = [string, (s: Summary) => string];
const section = (title: string, rows: Row[]) => {
  console.log("\n== " + title);
  console.log("Metric".padEnd(52) + "BEFORE".padEnd(26) + "AFTER");
  for (const [k, g] of rows) console.log(k.padEnd(52) + g(sb).padEnd(26) + g(sa));
};

console.log(`Simulated ${SIM_DAYS} days (1-30 June 2024) x 2 modes in ${ms} ms. Household data: ${PRAYAS_HH.households} Prayas homes.`);

section("SERVICE", [
  ["Charge requests / day", (s) => f(s.requestsPerDay, 0)],
  ["Cars charged / day", (s) => f(s.chargedPerDay, 0)],
  ["Could not charge / day", (s) => f(s.couldNotChargePerDay) + " (" + f(s.couldNotChargePct) + "%)"],
  ["Moved to night slot %", (s) => f(s.shiftedPct)],
  ["Avg wait (min)", (s) => f(s.avgWait)],
  ["Evening wait 5-10PM (min)", (s) => f(s.eveWait)],
  ["Longest wait / day (min)", (s) => f(s.maxWait, 0)],
  ["Ready on time %", (s) => f(s.onTimePct)],
  ["Avg bill / charge (Rs)", (s) => f(s.avgCost, 0)],
  ["Rs per unit (DC kWh)", (s) => f(s.costPerUnit, 2)],
  ["Extra km driven per car", (s) => f(s.avgExtraKm, 2)],
]);

section("TRANSFORMERS (8 DTs)", [
  ["Worst DT peak loading, kVA % (30-day avg / max)", (s) => pct(s.worstPeakLoading) + " / " + pct(s.worstPeakLoadingMax)],
  ["Worst phase current, % rated (30-day max)", (s) => pct(Math.max(...s.el.dtPeakPhaseK))],
  ["Overload hours/day (>100 % kVA, all DTs)", (s) => f(s.overloadHoursPerDay)],
  ["Hours/day above 90 % (all DTs)", (s) => f(sumA(s.el.dtOver90HoursPerDay))],
  ["Fuse operations, 30 days (days with a cut)", (s) => s.tripsTotal + " (" + s.daysWithCut + ")"],
  ["Home-hours without power / day", (s) => f(s.homesOutHoursPerDay, 0)],
  ["Hottest winding hot-spot, °C (30-day max)", (s) => f(Math.max(...s.el.dtMaxHot))],
  ["Hot-spot, °C (avg of daily max)", (s) => f(s.maxHot)],
  ["Top-oil, °C (30-day max)", (s) => f(Math.max(...s.el.dtMaxTopOil))],
  ["Worst DT relative ageing rate (IEC, 1.0 = normal)", (s) => f(s.worstAging, 2)],
  ["  = insulation life used, hours per day", (s) => f(Math.max(...s.el.dtLolHoursPerDay), 1)],
  ["Displacement PF at peak (worst DT)", (s) => f(Math.min(...s.el.dtPfAtPeak), 3)],
  ["True PF at peak (worst DT)", (s) => f(Math.min(...s.el.dtTruePfAtPeak), 3)],
]);

section("VOLTAGE & UNBALANCE (end of LT feeders)", [
  ["Lowest voltage, V (avg of daily min / 30-day min)", (s) => f(s.minVoltage) + " / " + f(s.minVoltageWorst)],
  ["Hours/day below 216.2 V (CEA -6 %), all DTs", (s) => f(sumA(s.el.dtBelowCEAHoursPerDay), 2)],
  ["Hours/day below 218.5 V (-5 %), all DTs", (s) => f(sumA(s.el.dtBelowPlanHoursPerDay), 2)],
  ["Hours/day above 243.8 V at DT bus, all DTs", (s) => f(sumA(s.el.dtAboveCEAHoursPerDay), 2)],
  ["Lowest DT LV bus voltage, V", (s) => f(Math.min(...s.el.dtMinBusV))],
  ["Highest VUF, % (limit 2 %)", (s) => f(Math.max(...s.el.dtMaxVUF), 2)],
  ["Hours/day with VUF > 2 %, all DTs", (s) => f(sumA(s.el.dtVufOverHoursPerDay), 2)],
  ["Max DT neutral current, A (% of phase rating)", (s) => { const i = maxI(s.el.dtNeutralPct); return f(s.el.dtMaxNeutralA[i], 0) + " (" + f(s.el.dtNeutralPct[i], 0) + "%) " + DTS[i].id; }],
  ["Max LT feeder neutral current, A", (s) => f(Math.max(...s.el.dtMaxFeederNeutralA), 0)],
  ["Lowest charging-station bus voltage, V", (s) => f(Math.min(...s.el.stMinV))],
]);

section("HARMONICS", [
  ["Max THDi at DT, %", (s) => f(Math.max(...s.el.dtMaxTHDi))],
  ["Max TDD at DT, % (IEEE 519 limit 8 %)", (s) => f(Math.max(...s.el.dtMaxTDD), 2)],
  ["Max THDv at DT LV bus, % (limit 8 %)", (s) => f(Math.max(...s.el.dtMaxTHDv), 2)],
  ["Max harmonic loss factor F_HL", (s) => f(Math.max(...s.el.dtMaxFHL), 2)],
  ["Min harmonic derating (C57.110), pu", (s) => f(Math.min(...s.el.dtMinDerate), 3)],
]);

section("LOSSES (kWh per day)", [
  ["Transformer losses (all 8 DTs)", (s) => f(s.el.lossTx, 0) + " (no-load " + f(s.el.lossTxNoLoad, 0) + ")"],
  ["LT feeder losses", (s) => f(s.el.lossLt, 0)],
  ["Station supply cable losses", (s) => f(s.el.lossCable, 1)],
  ["11 kV feeder losses (whole feeders)", (s) => f(s.el.lossHvFeeder, 0)],
  ["Charger conversion losses", (s) => f(s.el.lossCharger, 0)],
  ["Charger standby", (s) => f(s.el.lossStandby, 0)],
  ["Battery I²R losses", (s) => f(s.el.lossBattery, 0)],
  ["Network loss % (DT+LT+cable / energy at DTs)", (s) => f((100 * (s.el.lossTx + s.el.lossLt + s.el.lossCable)) / s.el.energyAtDTs, 2) + "%"],
]);

section("NETWORK & LOAD SHAPE", [
  ["City peak (8 DTs), MW / MVA", (s) => f(s.cityPeakMW, 2) + " / " + f(s.el.cityPeakKVA / 1000, 2)],
  ["EV (station) peak MW", (s) => f(s.evPeakMW, 2)],
  ["2W/3W charging peak, kW", (s) => f(s.el.levPeakKW, 0)],
  ["Load factor", (s) => f(s.loadFactor, 3)],
  ["Peak-to-average ratio", (s) => f(s.el.peakToAverage, 3)],
  ["Worst 11 kV feeder peak, % ampacity", (s) => pct(Math.max(...s.el.feederPeak))],
  ["Lowest 11 kV voltage at DTs, pu", (s) => f(Math.min(...s.el.feederMinHv), 4)],
  ["Substation peak, % of 20 MVA (N / S)", (s) => pct(s.el.ssPeak[0]) + " / " + pct(s.el.ssPeak[1])],
]);

section("CHARGING STATIONS", [
  ["Charger efficiency (energy-weighted)", (s) => pct(s.el.chargerEff, 2)],
  ["DC energy delivered, MWh/day", (s) => f(s.el.stationDcKWh / 1000, 2)],
  ["Max 30-min demand, worst station, kVA", (s) => { const i = maxI(s.el.stMD30.map((x, k) => x / STATIONS[k].contractKVA)); return f(s.el.stMD30[i], 0) + " (contract " + STATIONS[i].contractKVA + ", " + STATIONS[i].name + ")"; }],
  ["Station-days above contract demand (of 240)", (s) => String(sumA(s.el.stContractExceedDays))],
  ["Cabinet-limited hours/day (all stations)", (s) => f(sumA(s.el.stCabinetHoursPerDay), 1)],
  ["Charger heat-derating hours/day (all)", (s) => f(s.el.stDerateHoursPerDay, 1)],
  ["Station-minutes with lost OCPP command, %", (s) => f(s.el.commsFailPct, 2)],
]);

section("VEHICLES (per charged session)", [
  ["Session length, min", (s) => f(s.el.sessionMin)],
  ["Average DC power, kW", (s) => f(s.el.avgPowerKW)],
  ["Share of time in taper (>55 % SoC)", (s) => pct(s.el.taperShare)],
  ["Share of time power-limited by coordinator", (s) => pct(s.el.throttledShare)],
  ["Paused minutes (below 5 kW min)", (s) => f(s.el.pausedMinPerSession, 2)],
  ["Battery charging efficiency", (s) => pct(s.el.battEff, 1)],
  ["Max pack temperature, °C (avg / max)", (s) => f(s.el.maxTBattAvg) + " / " + f(s.el.maxTBattMax)],
  ["Time BMS-derated for heat", (s) => pct(s.el.hotDerateShare, 1)],
  ["Chiller energy, kWh", (s) => f(s.el.chillerKWhPerSession, 2)],
  ["Battery degradation cost, Rs", (s) => f(s.el.degrRsPerSession, 1)],
  ["Driving consumption, kWh/km", (s) => f(s.el.kWhPerKm, 3)],
  ["Energy used to reach station, kWh", (s) => f(s.el.driveKWhPerSession, 2)],
]);

console.log("\nPer transformer: peak kVA% / worst-phase% / hot-spot max / LoL h/day / min V / VUF max / TDD max");
DTS.forEach((d, i) => {
  const g = (s: Summary) =>
    `${pct(s.dtPeak[i])}/${pct(s.el.dtPeakPhaseK[i])}/${f(s.el.dtMaxHot[i], 0)}C/${f(s.el.dtLolHoursPerDay[i], 1)}/${f(s.el.dtMinEndV[i], 0)}V/${f(s.el.dtMaxVUF[i], 2)}/${f(s.el.dtMaxTDD[i], 1)}`;
  console.log(`${d.name} (${d.ratingKVA} kVA, Irated ${f(ratedCurrent(d.ratingKVA), 0)} A, TDD limit ${ieee519TddLimit(100 / txData(d.ratingKVA).zPct)}%)`.padEnd(64) + g(sb).padEnd(46) + g(sa));
});
console.log("\n11 kV feeders: peak % ampacity / min pu");
FEEDERS.forEach((fd, k) => console.log(fd.padEnd(20) + `${pct(sb.el.feederPeak[k])} / ${f(sb.el.feederMinHv[k], 4)}`.padEnd(30) + `${pct(sa.el.feederPeak[k])} / ${f(sa.el.feederMinHv[k], 4)}`));
console.log("\nPer station: customers/day, use% all-day, use% 5-11PM, MD30 kVA (contract), min V");
STATIONS.forEach((s, i) =>
  console.log(
    s.name.padEnd(20) +
      `${f(sb.stSessionsPerDay[i], 0)} / ${pct(sb.stUtil[i])} / ${pct(sb.stEveUtil[i])} / ${f(sb.el.stMD30[i], 0)} (${s.contractKVA}) / ${f(sb.el.stMinV[i], 0)}`.padEnd(46) +
      `${f(sa.stSessionsPerDay[i], 0)} / ${pct(sa.stUtil[i])} / ${pct(sa.stEveUtil[i])} / ${f(sa.el.stMD30[i], 0)} / ${f(sa.el.stMinV[i], 0)}`,
  ),
);
console.log("\nPlayback day " + PLAYBACK_DAY + " events (before): " + before.playback.events.length + ", after: " + after.playback.events.length);
void minI;

(globalThis as unknown as { __EV_RESULTS: string }).__EV_RESULTS = (JSON.stringify({ generatedMs: ms, before: sb, after: sa, perDayBefore: before.days.map((d) => ({ day: d.day, trips: sumA(d.dtTrips), worst: Math.max(...d.dtMaxLoading), minV: Math.min(...d.dtMinV), notCharged: d.gaveup + d.nopower + d.declined })), perDayAfter: after.days.map((d) => ({ day: d.day, trips: sumA(d.dtTrips), worst: Math.max(...d.dtMaxLoading), minV: Math.min(...d.dtMinV), notCharged: d.gaveup + d.nopower + d.declined })) }, null, 1));
