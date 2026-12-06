// Minute-by-minute simulation of a city's public EV charging and its power grid (June 2024, Chandigarh).
// The SAME charge requests are played through two policies:
//   "before" — today: every driver goes to the nearest station, joins the line, charges at full power.
//   "after"  — with our coordinator: route to the station that has free chargers AND spare transformer
//              capacity, offer flexible drivers a cheaper night slot, keep every transformer under its
//              limits (kVA, phase current, hot-spot temperature, voltage, 11 kV feeder), and schedule
//              smart 2W/3W chargers on the least-loaded phase and hour.
//
// The electrical models live in ./electrical.ts. Real input data (temperature, household load) in ./realdata.ts.

import {
  ARRIVAL_WEIGHTS,
  DTS,
  SECTORS,
  STATIONS,
  ambientAtT,
  dayMeanTemp,
  isWeekendDay,
  pathLength,
  profileAt,
  randomRoadPoint,
  routePath,
  tariffAt,
  fmtClock,
  type AreaKind,
  type Pt,
} from "./city";
import {
  CHARGER,
  HV_KV,
  HV_LEN_KM,
  HV_LEN_TO_DT_KM,
  HV_R,
  HV_X,
  PACKS,
  SPEC,
  V_MIN_CEA,
  V_MIN_PLAN,
  V_MAX_CEA,
  VUF_LIMIT,
  chargerDerate,
  chargerLossKW,
  chargerQ,
  chillerCop,
  currentForPower,
  degradationRs,
  feederMVA,
  hotSpotGradUlt,
  iecAgeingRate,
  kWhPerKm,
  lvSnapshot,
  maxAcceptKW,
  ratedCurrent,
  topOilRiseUlt,
  txData,
  type GroupLoad,
  type LvResult,
  type TxData,
} from "./electrical";
import { gauss, hash01, mulberry32, pickWeighted } from "./rng";

export type Mode = "before" | "after";

export const PF = 0.95; // nominal power factor used for kW <-> kVA display conversions
export const SMART_CAP = 0.9; // our system keeps every transformer at or below 90 % of its kVA rating
// LT protection: gG HRC fuse per phase, In = DT rated current. Inverse-time thermal model (IEC 60269):
// conventional non-fusing current 1.25 In (never blows), fusing current 1.6 In blows within ~60 min.
// The fuse "heat" integrates (I/In)² - 1.25² per minute and blows at FUSE_I2T; it cools with a 30-min time constant.
export const TRIP_LEVEL = 1.25; // non-fusing current, pu of In
export const TRIP_MINUTES = 60; // operating time at 1.6 In
export const FUSE_I2T = (1.6 * 1.6 - TRIP_LEVEL * TRIP_LEVEL) * TRIP_MINUTES; // pu²·min
export const RESTORE_MINUTES = 45; // time for the lineman to restore supply
export const SPEED_KM_PER_MIN = 0.42; // ~25 km/h city driving
export const SIM_DAYS = 30;
export const SEED = 2026;
export const V_NOM = 230;
export const V_LOW_LIMIT = V_MIN_CEA; // 216.2 V (CEA: -6 % at LV)
export const REQ_WEEKDAY = 640;
export const REQ_WEEKEND = 580;
export const FOLLOW_RATE = 0.85; // 15 % of drivers ignore the app
export const PLAYBACK_DAY = 11; // Tuesday 11 June 2024, shown live on the map
export const TELEMETRY_DELAY_MIN = 2; // smart-meter telemetry (1 min) + OCPP SetChargingProfile actuation (1 min)
export const COMMS_FAIL_PROB = 0.02; // per station-minute: OCPP SetChargingProfile not applied, chargers hold last setpoint (ASSUMED)
export const LEV_SMART_FRAC = 0.6; // share of 2W/3W charging points that are smart (IEC 61851 / IS 17017 controllable)
export const AREA_PF: Record<AreaKind, number> = { res: 0.92, com: 0.9, inst: 0.92, ind: 0.85 }; // ASSUMED
export const JUNE_MEAN_C = 33.5; // real June-2024 mean temperature (Open-Meteo)

export type CarClass = "urgent" | "flexible" | "overnight";
export type Outcome = "charged" | "gaveup" | "nopower" | "declined" | "pending";

export interface Request {
  id: number;
  day: number;
  t: number; // absolute minute the driver wants to charge
  sector: string;
  origin: Pt;
  cap: number;
  maxKW: number; // average power the car accepts 10-80 % (used for planning estimates)
  soc0: number;
  energy: number; // kWh to store in the battery
  cls: CarClass;
  needBy: number;
  patience: number;
  acceptsShift: boolean;
  /** uses our app and follows its advice (the rest drive to the nearest station like before) */
  follows: boolean;
  plate: string;
  dists: number[];
  nearest: number;
  pack: number; // index into PACKS
  soh: number; // state of health 0..1
  socTarget: number;
}

export interface CarRun {
  req: Request;
  station: number;
  shifted: boolean;
  departT: number;
  arriveT: number;
  startT: number;
  endT: number;
  outcome: Outcome;
  energyLeft: number;
  delivered: number; // kWh at the charger DC output (billed)
  cost: number;
  power: number; // kW DC now
  path: Pt[] | null;
  dist: number;
  queueAhead: number;
  throttled: number; // minutes charged below what the car could take
  // battery state
  soc: number;
  tBatt: number;
  driveKWh: number;
  stored: number; // kWh into the battery chemistry
  battLossKWh: number;
  chillerKWh: number;
  degrRs: number;
  maxTBatt: number;
  taperMin: number;
  hotDerateMin: number;
  pausedMin: number;
}

export interface SimEvent {
  t: number; // minute of the playback day
  kind: "bad" | "warn" | "good" | "info";
  text: string;
}

/** per-day electrical metrics; arrays are per DT unless named otherwise */
export interface ElecDay {
  dtMaxKVA: number[];
  dtMaxPhaseK: number[];
  dtOver90Min: number[];
  dtMinBusV: number[];
  dtMaxBusV: number[];
  dtMinutesBelowCEA: number[];
  dtMinutesBelowPlan: number[];
  dtMinutesAboveCEA: number[];
  dtMaxVUF: number[];
  dtVufOverMin: number[];
  dtMaxNeutralA: number[];
  dtMaxFeederNeutralA: number[];
  dtMaxTopOil: number[];
  dtMaxTHDi: number[];
  dtMaxTDD: number[];
  dtMaxTHDv: number[];
  dtMaxFHL: number[];
  dtMinDerate: number[];
  dtPfAtPeak: number[];
  dtTruePfAtPeak: number[];
  dtEnergyKWh: number[];
  dtLossTxKWh: number[];
  dtLossLtKWh: number[];
  dtLossCableKWh: number[];
  dtLevPeakKW: number[];
  feederMaxLoad: number[]; // per 11 kV feeder, fraction of ampacity
  feederMinHvPu: number[];
  feederLossKWh: number[];
  ssMaxLoad: number[]; // per substation, fraction of MVA rating
  stChargerLossKWh: number[];
  stStandbyKWh: number[];
  stDcKWh: number[];
  stInputKWh: number[];
  stMD30: number[]; // max 30-min average kVA
  stCabinetMin: number[];
  stMinV: number[];
  stDerateMin: number[];
  stCommsFailMin: number[];
  cityPeakKVA: number;
}

export interface DayMetrics {
  day: number;
  requests: number;
  charged: number;
  gaveup: number;
  nopower: number;
  declined: number;
  shifted: number;
  waitSum: number;
  waitN: number;
  eveWaitSum: number;
  eveWaitN: number;
  maxWait: number;
  onTime: number;
  costSum: number;
  energySum: number;
  extraKmSum: number;
  stSessions: number[];
  stBusyMin: number[];
  stEveBusyMin: number[];
  stEnergy: number[];
  dtMaxLoading: number[];
  dtOverMin: number[];
  dtTrips: number[];
  dtMinV: number[];
  dtMaxHot: number[];
  dtAging: number[];
  homesOutMin: number;
  cityPeakKW: number;
  cityEnergy: number;
  evPeakKW: number;
  el: ElecDay;
  // vehicle-side, per charged car
  sessionMinSum: number;
  storedSum: number;
  battLossSum: number;
  chillerSum: number;
  degrSum: number;
  maxTBattSum: number;
  maxTBattMax: number;
  taperMinSum: number;
  hotDerateMinSum: number;
  pausedMinSum: number;
  driveKWhSum: number;
  driveKmSum: number;
  throttledMinSum: number;
}

export interface Profiles {
  cityKW: Float64Array;
  evKW: Float64Array;
  dtLoading: Float64Array[];
  dtEVkW: Float64Array[];
  dtBasekW: Float64Array[];
  waitByHourSum: Float64Array;
  waitByHourN: Float64Array;
}

export interface Playback {
  day: number;
  cars: CarRun[];
  dtLoading: Float32Array[];
  dtEVkW: Float32Array[];
  dtBasekW: Float32Array[];
  dtVolt: Float32Array[];
  dtHot: Float32Array[];
  dtTripped: Uint8Array[];
  dtVUF: Float32Array[];
  cityKW: Float32Array;
  evKW: Float32Array;
  ambient: Float32Array;
  events: SimEvent[];
}

export interface ModeResult {
  mode: Mode;
  days: DayMetrics[];
  profiles: Profiles;
  playback: Playback;
  carsById: Map<number, CarRun>;
}

export interface SimOptions {
  /** multiplies the number of daily 4-wheeler charge requests (hosting-capacity study) */
  demandScale?: number;
  /** collect the playback day (UI) - off for batch studies */
  playback?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Requests (the same list is used by both modes)

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const LETTERS = "ABCDEFGHJKLMNPRSTUVWXYZ";

export function generateRequests(day: number, scale = 1): Request[] {
  const r = mulberry32(SEED * 7919 + day * 104729 + 17);
  const N = Math.round((isWeekendDay(day) ? REQ_WEEKEND : REQ_WEEKDAY) * scale * (1 + 0.04 * gauss(r)));
  const out: Request[] = [];
  for (let i = 0; i < N; i++) {
    const hour = pickWeighted(r, HOURS, ARRIVAL_WEIGHTS);
    const t = day * 1440 + hour * 60 + Math.floor(r() * 60);
    const sec = pickWeighted(r, SECTORS, SECTORS.map((s) => s.demand));
    const origin = randomRoadPoint(sec, r);
    const ci = pickWeighted(r, [0, 1, 2, 3], [0.35, 0.35, 0.18, 0.12]);
    const cap = PACKS[ci].capKWh;
    const maxKW = [25, 33, 42, 50][ci]; // average power accepted 10-80 % (planning estimate)
    const soc0 = 0.1 + 0.32 * r();
    const soh = Math.max(0.82, Math.min(1, 0.93 + 0.035 * gauss(r)));
    const socTarget = r() < 0.85 ? 0.8 : r() < 0.6 ? 0.9 : 1.0;
    const energy = cap * soh * (socTarget - soc0);
    const cr = r();
    let cls: CarClass = cr < 0.45 ? "urgent" : cr < 0.7 ? "flexible" : "overnight";
    if (cls === "overnight" && hour < 15) cls = "flexible";
    const r1 = r();
    const needBy =
      cls === "urgent" ? t + 100 + Math.floor(r1 * 30) : cls === "flexible" ? t + 240 + Math.floor(r1 * 120) : (day + 1) * 1440 + 420 + Math.floor(r1 * 120);
    const patience = cls === "urgent" ? 30 + r() * 30 : 40 + r() * 40;
    const acceptsShift = r() < 0.8;
    const plate = `CH01-${LETTERS[Math.floor(r() * LETTERS.length)]}${LETTERS[Math.floor(r() * LETTERS.length)]}-${1000 + Math.floor(r() * 9000)}`;
    const follows = r() < FOLLOW_RATE;
    const dists = STATIONS.map((s) => pathLength(routePath(origin, s.road)));
    let nearest = 0;
    for (let s = 1; s < dists.length; s++) if (dists[s] < dists[nearest]) nearest = s;
    out.push({ id: 0, day, t, sector: sec.id, origin, cap, maxKW, soc0, energy, cls, needBy, patience, acceptsShift, follows, plate, dists, nearest, pack: ci, soh, socTarget });
  }
  out.sort((a, b) => a.t - b.t);
  out.forEach((q, i) => (q.id = day * 10000 + i));
  return out;
}

const reqCache = new Map<number, Request[][]>();
export function allRequests(scale = 1): Request[][] {
  let c = reqCache.get(scale);
  if (!c) {
    c = Array.from({ length: SIM_DAYS + 1 }, (_, d) => generateRequests(d, scale));
    reqCache.set(scale, c);
  }
  return c;
}

// ---------------------------------------------------------------------------------------------
// 2-wheeler / e-rickshaw charging at homes and community points (single-phase)

export interface Lev {
  dt: number;
  phase: number;
  plugT: number;
  kw: number;
  energy: number;
  needBy: number;
  smart: boolean;
  kind: "2W" | "3W";
}

function generateLevs(day: number): Lev[] {
  const out: Lev[] = [];
  DTS.forEach((d, dt) => {
    const r = mulberry32(SEED * 31 + day * 977 + dt * 131 + 5);
    const n = Math.round(d.lev * (0.85 + 0.15 * r()));
    for (let i = 0; i < n; i++) {
      const kind = r() < 0.65 ? "2W" : "3W";
      const phase = pickWeighted(r, [0, 1, 2], d.phaseShare);
      const plugH = kind === "2W" ? 20.5 + 1.0 * gauss(r) : 22.0 + 0.7 * gauss(r);
      const plugT = day * 1440 + Math.round(Math.max(17.5, Math.min(23.9, plugH)) * 60);
      const kw = kind === "2W" ? 0.75 : 1.8;
      const energy = kind === "2W" ? 1.5 + r() * 1.0 : 4.0 + r() * 2.0;
      out.push({ dt, phase, plugT, kw, energy, needBy: (day + 1) * 1440 + 420, smart: r() < LEV_SMART_FRAC, kind });
    }
  });
  return out;
}
const levCache: Lev[][] = [];
function allLevs(): Lev[][] {
  if (!levCache.length) for (let d = 0; d <= SIM_DAYS; d++) levCache.push(generateLevs(d));
  return levCache;
}

// ---------------------------------------------------------------------------------------------
// Household / shop load on each transformer (kVA). Residential shape: REAL Prayas data.
// Day-to-day cooling load follows the REAL daily mean temperature (+1.2 %/°C, ASSUMED sensitivity).

const WEEKEND_FACTOR: Record<AreaKind, number> = { res: 1.04, com: 0.85, inst: 0.6, ind: 0.6 };
const tempFactor = (kind: AreaKind, day: number) => (kind === "ind" ? 1 : 1 + 0.012 * (dayMeanTemp(day) - JUNE_MEAN_C));

export function baseKVA(dt: number, T: number): number {
  const d = DTS[dt];
  const day = Math.floor(T / 1440);
  let frac = d.peakFrac * profileAt(d.profile, T % 1440);
  if (isWeekendDay(day)) frac *= WEEKEND_FACTOR[d.profile];
  frac *= tempFactor(d.profile, day);
  frac *= 0.985 + 0.03 * hash01(day + 11, dt + 3);
  frac *= 1 + 0.012 * Math.sin(T / 37 + dt * 1.3) + 0.008 * Math.sin(T / 11.3 + dt * 2.1);
  return frac * d.ratingKVA;
}
export function baseKW(dt: number, T: number): number {
  return baseKVA(dt, T) * AREA_PF[DTS[dt].profile];
}

/** What our system expects the load to be (typical profile + weather forecast, no noise). */
export function forecastBaseKW(dt: number, T: number): number {
  const d = DTS[dt];
  const day = Math.floor(T / 1440);
  let frac = d.peakFrac * profileAt(d.profile, T % 1440);
  if (isWeekendDay(day)) frac *= WEEKEND_FACTOR[d.profile];
  frac *= tempFactor(d.profile, day);
  return frac * d.ratingKVA * PF;
}

// 11 kV feeders and substations: the modelled DTs are part of larger feeders. The rest of each feeder's
// load is an aggregate "background" (ASSUMED: feeder peak without EVs ≈ 78 % of cable ampacity).
export const FEEDERS = Array.from(new Set(DTS.map((d) => d.feeder)));
const FEEDER_MIX: Record<string, AreaKind> = { "Feeder S-1": "res", "Feeder S-2": "res", "Feeder N-1": "com", "Feeder N-2": "inst" };
const feederBgPeakKVA = FEEDERS.map((f) => {
  const own = DTS.filter((d) => d.feeder === f).reduce((a, d) => a + d.peakFrac * d.ratingKVA, 0);
  return Math.max(0, 0.78 * feederMVA() * 1000 - own);
});
const feederBgKVA = (fi: number, T: number) => {
  const day = Math.floor(T / 1440);
  const kind = FEEDER_MIX[FEEDERS[fi]] ?? "res";
  let f = profileAt(kind, T % 1440);
  if (isWeekendDay(day)) f *= WEEKEND_FACTOR[kind];
  return feederBgPeakKVA[fi] * f * tempFactor(kind, day);
};
export const SS_MVA = 20;
const SS_OTHER_FEEDERS_MVA = 2 * 0.65 * feederMVA(); // two other outgoing feeders per substation (ASSUMED)

// ---------------------------------------------------------------------------------------------

interface StationState {
  chargers: (CarRun | null)[];
  queue: CarRun[];
  enroute: CarRun[];
  lastQueueMilestone: number;
  kvaHist: Float64Array; // last 30 minutes of station input kVA (maximum-demand meter)
}

interface DtState {
  tripped: boolean;
  trippedUntil: number;
  overCount: number; // fuse thermal accumulator, pu²·min
  dTO: number;
  dH: number;
  level: number; // 0 normal, 1 above 100 %, 2 above 115 %
  lastLevelEvt: number[];
  lastWarnT: number;
  vScale: number; // voltage-support multiplier on EV allowance (after mode)
  last: LvResult | null;
  hist: { base: number; levPh: [number, number, number] }[]; // ring buffer for telemetry delay
}

const zeros = (n: number) => Array.from({ length: n }, () => 0);
const emptyEl = (): ElecDay => ({
  dtMaxKVA: zeros(DTS.length),
  dtMaxPhaseK: zeros(DTS.length),
  dtOver90Min: zeros(DTS.length),
  dtMinBusV: DTS.map(() => 999),
  dtMaxBusV: zeros(DTS.length),
  dtMinutesBelowCEA: zeros(DTS.length),
  dtMinutesBelowPlan: zeros(DTS.length),
  dtMinutesAboveCEA: zeros(DTS.length),
  dtMaxVUF: zeros(DTS.length),
  dtVufOverMin: zeros(DTS.length),
  dtMaxNeutralA: zeros(DTS.length),
  dtMaxFeederNeutralA: zeros(DTS.length),
  dtMaxTopOil: zeros(DTS.length),
  dtMaxTHDi: zeros(DTS.length),
  dtMaxTDD: zeros(DTS.length),
  dtMaxTHDv: zeros(DTS.length),
  dtMaxFHL: zeros(DTS.length),
  dtMinDerate: DTS.map(() => 1),
  dtPfAtPeak: zeros(DTS.length),
  dtTruePfAtPeak: zeros(DTS.length),
  dtEnergyKWh: zeros(DTS.length),
  dtLossTxKWh: zeros(DTS.length),
  dtLossLtKWh: zeros(DTS.length),
  dtLossCableKWh: zeros(DTS.length),
  dtLevPeakKW: zeros(DTS.length),
  feederMaxLoad: zeros(FEEDERS.length),
  feederMinHvPu: FEEDERS.map(() => 9),
  feederLossKWh: zeros(FEEDERS.length),
  ssMaxLoad: [0, 0],
  stChargerLossKWh: zeros(STATIONS.length),
  stStandbyKWh: zeros(STATIONS.length),
  stDcKWh: zeros(STATIONS.length),
  stInputKWh: zeros(STATIONS.length),
  stMD30: zeros(STATIONS.length),
  stCabinetMin: zeros(STATIONS.length),
  stMinV: STATIONS.map(() => 999),
  stDerateMin: zeros(STATIONS.length),
  stCommsFailMin: zeros(STATIONS.length),
  cityPeakKVA: 0,
});

const emptyDay = (day: number): DayMetrics => ({
  day,
  requests: 0,
  charged: 0,
  gaveup: 0,
  nopower: 0,
  declined: 0,
  shifted: 0,
  waitSum: 0,
  waitN: 0,
  eveWaitSum: 0,
  eveWaitN: 0,
  maxWait: 0,
  onTime: 0,
  costSum: 0,
  energySum: 0,
  extraKmSum: 0,
  stSessions: zeros(STATIONS.length),
  stBusyMin: zeros(STATIONS.length),
  stEveBusyMin: zeros(STATIONS.length),
  stEnergy: zeros(STATIONS.length),
  dtMaxLoading: zeros(DTS.length),
  dtOverMin: zeros(DTS.length),
  dtTrips: zeros(DTS.length),
  dtMinV: DTS.map(() => 999),
  dtMaxHot: zeros(DTS.length),
  dtAging: zeros(DTS.length),
  homesOutMin: 0,
  cityPeakKW: 0,
  cityEnergy: 0,
  evPeakKW: 0,
  el: emptyEl(),
  sessionMinSum: 0,
  storedSum: 0,
  battLossSum: 0,
  chillerSum: 0,
  degrSum: 0,
  maxTBattSum: 0,
  maxTBattMax: 0,
  taperMinSum: 0,
  hotDerateMinSum: 0,
  pausedMinSum: 0,
  driveKWhSum: 0,
  driveKmSum: 0,
  throttledMinSum: 0,
});

/** IEEE C57.91 ageing acceleration factor (thermally upgraded paper, 110 °C reference) - kept for comparison */
export const agingFactor = (hotC: number) => Math.exp(15000 / 383 - 15000 / (hotC + 273));
/** permitted loading multiplier vs current hot-spot (our thermal guard, after mode) */
const thermalCap = (thetaH: number) => (thetaH <= 95 ? 1 : Math.max(0.7, 1 - (thetaH - 95) * 0.025));

const TX: TxData[] = DTS.map((d) => txData(d.ratingKVA));
const I_CHARGER_RATED = (CHARGER.pRated + chargerLossKW(CHARGER.pRated)) * 1000 / (3 * V_NOM); // A per phase at full output

export function runSim(mode: Mode, playbackDay = PLAYBACK_DAY, opts: SimOptions = {}): ModeResult {
  const scale = opts.demandScale ?? 1;
  const wantPb = opts.playback ?? true;
  const reqDays = allRequests(scale);
  const flat: Request[] = reqDays.flat();
  const levFlat: Lev[] = allLevs().flat().sort((a, b) => a.plugT - b.plugT);
  const END = (SIM_DAYS + 1) * 1440 + 720;
  const pbStart = playbackDay * 1440;
  const pbEnd = pbStart + 1440;
  const inPb = (T: number) => wantPb && T >= pbStart && T < pbEnd;

  const stations: StationState[] = STATIONS.map((s) => ({
    chargers: Array(s.chargers).fill(null),
    queue: [],
    enroute: [],
    lastQueueMilestone: 0,
    kvaHist: new Float64Array(30),
  }));
  const dts: DtState[] = DTS.map((_, i) => {
    const K0 = baseKVA(i, 0) / DTS[i].ratingKVA;
    return {
      tripped: false,
      trippedUntil: -1,
      overCount: 0,
      dTO: topOilRiseUlt(K0),
      dH: hotSpotGradUlt(K0),
      level: 0,
      lastLevelEvt: [-9999, -9999, -9999],
      lastWarnT: -9999,
      vScale: 1,
      last: null,
      hist: [],
    };
  });
  const feederHv = FEEDERS.map(() => 1.0);
  const days = Array.from({ length: SIM_DAYS }, (_, i) => emptyDay(i + 1));
  const profiles: Profiles = {
    cityKW: new Float64Array(1440),
    evKW: new Float64Array(1440),
    dtLoading: DTS.map(() => new Float64Array(1440)),
    dtEVkW: DTS.map(() => new Float64Array(1440)),
    dtBasekW: DTS.map(() => new Float64Array(1440)),
    waitByHourSum: new Float64Array(24),
    waitByHourN: new Float64Array(24),
  };
  const pb: Playback = {
    day: playbackDay,
    cars: [],
    dtLoading: DTS.map(() => new Float32Array(1440)),
    dtEVkW: DTS.map(() => new Float32Array(1440)),
    dtBasekW: DTS.map(() => new Float32Array(1440)),
    dtVolt: DTS.map(() => new Float32Array(1440)),
    dtHot: DTS.map(() => new Float32Array(1440)),
    dtTripped: DTS.map(() => new Uint8Array(1440)),
    dtVUF: DTS.map(() => new Float32Array(1440)),
    cityKW: new Float32Array(1440),
    evKW: new Float32Array(1440),
    ambient: new Float32Array(1440),
    events: [],
  };
  const event = (T: number, kind: SimEvent["kind"], text: string) => {
    if (inPb(T)) pb.events.push({ t: T - pbStart, kind, text: `${text}` });
  };
  let lastRouteEvt = -999;
  let lastShiftEvt = -999;
  let lastGiveUpEvt = -999;

  const cars: CarRun[] = [];
  const carsById = new Map<number, CarRun>();
  const arrivals = new Map<number, CarRun[]>();
  const wakes = new Map<number, CarRun[]>();
  const push = (m: Map<number, CarRun[]>, k: number, c: CarRun) => {
    const a = m.get(k);
    if (a) a.push(c);
    else m.set(k, [c]);
  };
  // night-slot bookings (15-minute slots) used to spread deferred cars evenly — avoids a new peak at 10 PM
  const booked = new Map<number, number>();

  // 2W/3W charging: active list and per-(dt,phase,15-min slot) bookings for smart scheduling
  const levActive: { lev: Lev; start: number; left: number }[] = [];
  const levBooked = new Map<string, number>();
  const levStarts = new Map<number, Lev[]>();
  let li = 0;

  const baseNow = new Float64Array(DTS.length);

  const assign = (car: CarRun, s: number, T: number) => {
    car.station = s;
    car.path = routePath(car.req.origin, STATIONS[s].road);
    car.dist = car.req.dists[s];
    const travel = Math.max(2, Math.round(car.dist / SPEED_KM_PER_MIN + 1));
    car.departT = T;
    car.arriveT = T + travel;
    stations[s].enroute.push(car);
    push(arrivals, car.arriveT, car);
  };

  const predict = (s: number, T: number, arrive: number, car: CarRun) => {
    const st = stations[s];
    const def = STATIONS[s];
    const dt = DTS[def.dt];
    const allowance = Math.max(0, SMART_CAP * dt.ratingKVA * PF - forecastBaseKW(def.dt, arrive));
    let busy = 0;
    for (const c of st.chargers) if (c) busy++;
    const sharing = Math.max(1, Math.min(def.chargers, busy + st.queue.length + st.enroute.length + 1));
    const share = allowance / sharing;
    const pEst = (c: CarRun) => Math.max(4, Math.min(c.req.maxKW, def.kw, share));
    const free = st.chargers.map((c) => (c ? T + (c.energyLeft / Math.max(4, c.power || pEst(c))) * 60 : T));
    const pending = [...st.queue, ...[...st.enroute].sort((a, b) => a.arriveT - b.arriveT)];
    for (const q of pending) {
      let k = 0;
      for (let j = 1; j < free.length; j++) if (free[j] < free[k]) k = j;
      const start = Math.max(free[k], q.arriveT);
      free[k] = start + (q.energyLeft / pEst(q)) * 60;
    }
    let k = 0;
    for (let j = 1; j < free.length; j++) if (free[j] < free[k]) k = j;
    const start = Math.max(free[k], arrive);
    return { wait: start - arrive, dur: (car.energyLeft / pEst(car)) * 60 };
  };

  const smartChoose = (car: CarRun, T: number) => {
    const d = car.req.dists;
    const minD = Math.min(...d);
    let best: { s: number; score: number; wait: number } | null = null;
    let nearestWait = 0;
    for (let s = 0; s < STATIONS.length; s++) {
      if (dts[STATIONS[s].dt].tripped) continue;
      const travel = d[s] / SPEED_KM_PER_MIN + 1;
      const p = predict(s, T, T + travel, car);
      if (s === car.req.nearest) nearestWait = p.wait;
      if (d[s] - minD > 4.5) continue;
      const score = travel + p.wait + 0.25 * p.dur;
      if (!best || score < best.score) best = { s, score, wait: p.wait };
    }
    return best ? { ...best, nearestWait } : null;
  };

  const chooseNightSlot = (car: CarRun, T: number): number | null => {
    const day = Math.floor(T / 1440);
    const estDur = (car.req.energy / Math.min(car.req.maxKW, 45)) * 60;
    // slots between 10 PM and 2 AM only — hours a real driver would accept
    const latest = Math.min(car.req.needBy - estDur - 20, (day + 1) * 1440 + 120);
    let first = day * 1440 + 1320; // 10 PM
    if (T + 30 > first) first = Math.ceil((T + 30) / 15) * 15;
    let bestS: number | null = null;
    let bestScore = Infinity;
    for (let S = first; S <= latest; S += 15) {
      let cityBase = 0;
      for (let i = 0; i < DTS.length; i++) cityBase += forecastBaseKW(i, S) / (DTS[i].ratingKVA * PF);
      const score = cityBase * 20 + (booked.get(S) ?? 0) * 12 + tariffAt(S % 1440) * 2;
      if (score < bestScore) {
        bestScore = score;
        bestS = S;
      }
    }
    return bestS;
  };

  /** smart 2W/3W: pick the 15-min start slot with the lowest forecast load on that DT phase */
  const scheduleLev = (lev: Lev): number => {
    const dur = Math.ceil(((lev.energy / lev.kw) * 60) / 15) * 15;
    const latest = lev.needBy - dur - 15;
    const d = DTS[lev.dt];
    let best = lev.plugT;
    let bestScore = Infinity;
    for (let S = Math.ceil(lev.plugT / 15) * 15; S <= latest; S += 15) {
      let score = 0;
      for (let k = 0; k < dur; k += 15) {
        const phaseKW = forecastBaseKW(lev.dt, S + k) * d.phaseShare[lev.phase] + (levBooked.get(`${lev.dt}|${lev.phase}|${S + k}`) ?? 0);
        score += phaseKW / (d.ratingKVA / 3);
      }
      score = score / (dur / 15) + 0.0004 * (S - lev.plugT) / 15; // small preference for earlier
      if (score < bestScore) {
        bestScore = score;
        best = S;
      }
    }
    for (let k = 0; k < dur; k += 15) {
      const key = `${lev.dt}|${lev.phase}|${best + k}`;
      levBooked.set(key, (levBooked.get(key) ?? 0) + lev.kw);
    }
    return best;
  };

  let ri = 0;
  for (let T = 0; T < END; T++) {
    const mod = T % 1440;
    const day = Math.floor(T / 1440);
    const dm = day >= 1 && day <= SIM_DAYS ? days[day - 1] : null;
    const amb = ambientAtT(T);

    // 0. restore supply after a power cut
    for (let i = 0; i < DTS.length; i++) {
      const ds = dts[i];
      if (ds.tripped && T >= ds.trippedUntil) {
        ds.tripped = false;
        ds.overCount = 0;
        event(T, "info", `Power back in ${DTS[i].area} after ${RESTORE_MINUTES} min. The fuse was replaced.`);
      }
      baseNow[i] = baseKVA(i, T);
    }

    // 0b. 2W/3W plug-ins
    while (li < levFlat.length && levFlat[li].plugT === T) {
      const lev = levFlat[li++];
      const start = mode === "after" && lev.smart ? scheduleLev(lev) : lev.plugT;
      const a = levStarts.get(start);
      if (a) a.push(lev);
      else levStarts.set(start, [lev]);
    }
    const ls = levStarts.get(T);
    if (ls) {
      for (const lev of ls) levActive.push({ lev, start: T, left: lev.energy });
      levStarts.delete(T);
    }
    const levPh = DTS.map(() => [0, 0, 0] as [number, number, number]);
    for (let k = levActive.length - 1; k >= 0; k--) {
      const a = levActive[k];
      if (dts[a.lev.dt].tripped) continue;
      levPh[a.lev.dt][a.lev.phase] += a.lev.kw;
      a.left -= a.lev.kw / 60;
      if (a.left <= 0) levActive.splice(k, 1);
    }

    // 1. new charge requests
    while (ri < flat.length && flat[ri].t === T) {
      const req = flat[ri++];
      const car: CarRun = {
        req,
        station: -1,
        shifted: false,
        departT: T,
        arriveT: -1,
        startT: -1,
        endT: -1,
        outcome: "pending",
        energyLeft: req.energy,
        delivered: 0,
        cost: 0,
        power: 0,
        path: null,
        dist: 0,
        queueAhead: 0,
        throttled: 0,
        soc: req.soc0,
        tBatt: amb + 5,
        driveKWh: 0,
        stored: 0,
        battLossKWh: 0,
        chillerKWh: 0,
        degrRs: 0,
        maxTBatt: 0,
        taperMin: 0,
        hotDerateMin: 0,
        pausedMin: 0,
      };
      cars.push(car);
      carsById.set(req.id, car);
      if (mode === "before" || !req.follows) {
        assign(car, req.nearest, T);
        continue;
      }
      // with our system
      const eveningWindow = mod >= 16 * 60 + 30 && mod < 22 * 60;
      if (req.cls !== "urgent" && req.acceptsShift && eveningWindow) {
        const slot = chooseNightSlot(car, T);
        if (slot !== null) {
          car.shifted = true;
          booked.set(slot, (booked.get(slot) ?? 0) + 1);
          push(wakes, slot, car);
          if (T - lastShiftEvt >= 9) {
            const save = Math.round(req.energy * (tariffAt(mod) - tariffAt(slot % 1440)));
            event(T, "good", `${req.plate} does not need the car till ${req.cls === "overnight" ? "morning" : fmtClock(req.needBy)}. Booked a ${fmtClock(slot)} slot at night price and saves ₹${save}.`);
            lastShiftEvt = T;
          }
          continue;
        }
      }
      const pick = smartChoose(car, T);
      if (!pick || (pick.wait > req.patience + 10 && req.cls === "urgent")) {
        car.outcome = "declined";
        car.endT = T;
        continue;
      }
      assign(car, pick.s, T);
      if (pick.s !== req.nearest && pick.nearestWait - pick.wait >= 12 && T - lastRouteEvt >= 6) {
        event(
          T,
          "good",
          `${req.plate} sent to ${STATIONS[pick.s].name} instead of ${STATIONS[req.nearest].name}. Free charger there, saves ~${Math.round(pick.nearestWait - pick.wait)} min of waiting.`,
        );
        lastRouteEvt = T;
      }
    }

    // 2. booked cars leave for their night slot
    const wk = wakes.get(T);
    if (wk) {
      for (const car of wk) {
        const pick = smartChoose(car, T);
        assign(car, pick ? pick.s : car.req.nearest, T);
      }
      wakes.delete(T);
    }

    // 3. cars reach their station (driving energy taken from the battery: kWh/km depends on the real temperature)
    const arr = arrivals.get(T);
    if (arr) {
      for (const car of arr) {
        const st = stations[car.station];
        const def = STATIONS[car.station];
        st.enroute.splice(st.enroute.indexOf(car), 1);
        const pk = PACKS[car.req.pack];
        car.driveKWh = car.dist * kWhPerKm(pk, amb);
        car.soc = Math.max(0.03, car.req.soc0 - car.driveKWh / (pk.capKWh * car.req.soh));
        car.energyLeft = pk.capKWh * car.req.soh * (car.req.socTarget - car.soc);
        car.tBatt = amb + 5;
        if (dts[def.dt].tripped) {
          car.outcome = "nopower";
          car.endT = T;
          if (T - lastGiveUpEvt >= 4) {
            event(T, "bad", `${car.req.plate} reached ${def.name} station but there is no power. Driver leaves without charging.`);
            lastGiveUpEvt = T;
          }
          continue;
        }
        let busy = 0;
        for (const c of st.chargers) if (c) busy++;
        car.queueAhead = st.queue.length;
        if (mode === "before" || !car.req.follows) {
          const est = busy < def.chargers && st.queue.length === 0 ? 0 : ((st.queue.length + 1) * 32) / def.chargers;
          if (est > car.req.patience) {
            car.outcome = "gaveup";
            car.endT = T;
            if (T - lastGiveUpEvt >= 4) {
              event(T, "bad", `${car.req.plate} gave up at ${def.name}. ${st.queue.length} cars were already in line, so the driver left with a low battery.`);
              lastGiveUpEvt = T;
            }
            continue;
          }
        }
        st.queue.push(car);
        if (mode === "before") {
          const q = st.queue.length;
          const ms = q >= 15 ? 15 : q >= 10 ? 10 : q >= 6 ? 6 : 0;
          if (ms > st.lastQueueMilestone) {
            event(T, "warn", `${def.name} station: ${q} cars waiting in line, all ${def.chargers} chargers busy.`);
          }
          st.lastQueueMilestone = Math.max(st.lastQueueMilestone, ms);
          if (q < 3) st.lastQueueMilestone = 0;
        }
      }
      arrivals.delete(T);
    }

    // 4. free chargers take the next car in line
    for (let s = 0; s < STATIONS.length; s++) {
      const st = stations[s];
      if (dts[STATIONS[s].dt].tripped) continue;
      for (let k = 0; k < st.chargers.length && st.queue.length; k++) {
        if (!st.chargers[k]) {
          const c = st.queue.shift()!;
          c.startT = T;
          st.chargers[k] = c;
        }
      }
      if (mode === "before" && st.queue.length < 3) st.lastQueueMilestone = 0;
    }

    // 4b. telemetry the coordinator sees (TELEMETRY_DELAY_MIN old)
    for (let i = 0; i < DTS.length; i++) {
      const h = dts[i].hist;
      h.push({ base: baseNow[i], levPh: [...levPh[i]] as [number, number, number] });
      if (h.length > TELEMETRY_DELAY_MIN + 1) h.shift();
    }

    // 5. decide charging power for every car (car + charger physics) and deliver energy
    const evKW = new Float64Array(DTS.length); // station AC input, kW
    const evKvar = new Float64Array(DTS.length);
    const stRefI = new Float64Array(DTS.length); // harmonic reference current per phase
    const stDemand = STATIONS.map((def, s) => {
      let d = 0;
      for (const c of stations[s].chargers) if (c) d += Math.min(maxAcceptKW(PACKS[c.req.pack], c.soc, c.tBatt, c.req.soh), CHARGER.pRated * chargerDerate(amb));
      return d;
    });
    // feeder-level share of headroom (after mode), from delayed telemetry
    const feederAllow = new Map<number, number>();
    if (mode === "after") {
      FEEDERS.forEach((f, fi) => {
        let nonEv = feederBgKVA(fi, T - TELEMETRY_DELAY_MIN);
        const members = DTS.map((d, i) => i).filter((i) => DTS[i].feeder === f);
        for (const i of members) {
          const h = dts[i].hist[0];
          nonEv += h.base + (h.levPh[0] + h.levPh[1] + h.levPh[2]) / 0.95;
        }
        const head = Math.max(0, 0.95 * feederMVA() * 1000 - nonEv);
        const want = members.reduce((a, i) => a + stDemand[STATIONS.findIndex((s) => s.dt === i)] * 1.05, 0);
        for (const i of members) {
          const si = STATIONS.findIndex((s) => s.dt === i);
          feederAllow.set(i, want > 0 ? (head * stDemand[si] * 1.05) / want : head);
        }
      });
    }
    for (let s = 0; s < STATIONS.length; s++) {
      const def = STATIONS[s];
      const st = stations[s];
      const ds = dts[def.dt];
      const active = st.chargers.filter((c): c is CarRun => c !== null);
      if (ds.tripped) {
        for (const c of active) c.power = 0;
        continue;
      }
      const dcMax = CHARGER.pRated * chargerDerate(amb);
      const full = new Map<CarRun, number>();
      for (const c of active) {
        const pk = PACKS[c.req.pack];
        const veh = maxAcceptKW(pk, c.soc, c.tBatt, c.req.soh);
        const vehCool = maxAcceptKW(pk, c.soc, Math.min(c.tBatt, 45), c.req.soh);
        if (veh < vehCool - 0.5) c.hotDerateMin++;
        if (c.soc > 0.55) c.taperMin++;
        if (dcMax < CHARGER.pRated && veh > dcMax && dm) dm.el.stDerateMin[s]++;
        full.set(c, Math.min(veh, dcMax));
      }
      let inputCap = def.cabinetKW; // hardware limit of the shared power cabinet (both modes)
      let limitedByCoordinator = false;
      if (mode === "after") {
        const d = DTS[def.dt];
        const h = ds.hist[0]; // delayed telemetry
        const lastRes = ds.last;
        const kCap = SMART_CAP * thermalCap(ds.dH + ds.dTO + amb) * Math.min(1, lastRes ? lastRes.deratePu / 0.97 : 1);
        // phase-aware: balanced station load must fit under the most loaded phase
        let worstPhase = 0;
        for (let p = 0; p < 3; p++) worstPhase = Math.max(worstPhase, h.base * d.phaseShare[p] + h.levPh[p] / 0.95);
        let allowKVA = 3 * Math.max(0, (kCap * d.ratingKVA) / 3 - worstPhase);
        allowKVA *= ds.vScale;
        allowKVA = Math.min(allowKVA, feederAllow.get(def.dt) ?? allowKVA);
        const allowKW = allowKVA * 0.99 - CHARGER.standbyKW * def.chargers;
        if (allowKW < inputCap) {
          inputCap = Math.max(0, allowKW);
          limitedByCoordinator = true;
        }
      }
      // allocate: most urgent car first (least slack before it is needed)
      active.sort((a, b) => a.req.needBy - (a.energyLeft / a.req.maxKW) * 60 - (b.req.needBy - (b.energyLeft / b.req.maxKW) * 60));
      let budget = inputCap;
      let limited = 0;
      if (mode === "before") {
        // cabinet shares power equally when the sum exceeds its rating
        let want = 0;
        for (const c of active) want += full.get(c)! + chargerLossKW(full.get(c)!);
        const f = want > inputCap ? inputCap / want : 1;
        if (f < 1 && dm) dm.el.stCabinetMin[s]++;
        for (const c of active) c.power = full.get(c)! * f;
      } else if (hash01(T + 7, s * 13 + 1) < COMMS_FAIL_PROB) {
        // command lost: chargers keep last minute's setpoint; a car that just plugged in starts at full power (OCPP default)
        if (dm) dm.el.stCommsFailMin[s]++;
        for (const c of active) c.power = c.startT === T ? full.get(c)! : Math.min(full.get(c)!, c.power);
      } else {
        for (const c of active) {
          const want = full.get(c)!;
          // largest DC power whose input (P + loss) fits in the remaining budget, in 1 kW steps
          let p = want;
          while (p > 0 && p + chargerLossKW(p) > budget) p = Math.floor(p - 1);
          p = Math.max(0, p);
          if (p < CHARGER.pMinStable && want >= CHARGER.pMinStable) {
            p = 0; // below the power module's minimum stable setpoint: pause
            c.pausedMin++;
          }
          c.power = p;
          budget -= p > 0 ? p + chargerLossKW(p) : 0;
          if (p < want - 0.5) {
            limited++;
            c.throttled++;
          }
        }
        if (!limitedByCoordinator && limited && dm) dm.el.stCabinetMin[s]++;
        if (limited >= 2 && limitedByCoordinator && T - ds.lastWarnT >= 120) {
          event(T, "info", `${DTS[def.dt].id} (${def.name}) is near its safe limit. Charging slowed a little for ${limited} cars that are not in a hurry. No overload.`);
          ds.lastWarnT = T;
        }
      }
      // physics of each charging car
      let stIn = CHARGER.standbyKW * def.chargers;
      let stQ = 0;
      let refI = 0;
      let nEnergised = 0;
      for (let k = 0; k < st.chargers.length; k++) {
        const c = st.chargers[k];
        if (!c) continue;
        nEnergised++;
        const pk = PACKS[c.req.pack];
        const p = c.power;
        const cop = chillerCop(amb);
        let chillerKW = 0;
        if (c.tBatt > 33) chillerKW = Math.min(pk.coolKW, 0.5 * (c.tBatt - 33) + 1) / cop;
        const pTerm = Math.max(0, p - chillerKW);
        let heat = 0;
        if (pTerm > 0) {
          const { i, r } = currentForPower(pk, c.soc, c.tBatt, c.req.soh, pTerm);
          heat = (i * i * r) / 1000;
        }
        const qCool = chillerKW * cop;
        const storedKW = Math.max(0, pTerm - heat);
        c.tBatt += ((heat - (p > 0 ? qCool : 0) - 0.015 * (c.tBatt - amb)) * 60) / pk.cThKJperK;
        c.maxTBatt = Math.max(c.maxTBatt, c.tBatt);
        const e = Math.min(c.energyLeft, storedKW / 60);
        c.energyLeft -= e;
        c.stored += e;
        c.soc += e / (pk.capKWh * c.req.soh);
        c.battLossKWh += heat / 60;
        if (p > 0) c.chillerKWh += chillerKW / 60;
        c.degrRs += degradationRs(pk, e, pTerm / pk.capKWh, c.tBatt);
        c.delivered += p / 60;
        c.cost += (p / 60) * tariffAt(mod);
        stIn += p > 0 ? p + chargerLossKW(p) : 0;
        stQ += p > 0 ? chargerQ(p) : -CHARGER.qFilterKvar;
        refI += I_CHARGER_RATED * (p > 0 ? 0.4 + 0.6 * (p / CHARGER.pRated) : 0);
        if (dm) {
          dm.el.stChargerLossKWh[s] += chargerLossKW(p) / 60;
          dm.el.stDcKWh[s] += p / 60;
        }
        if (c.energyLeft <= 1e-6) {
          c.endT = T + 1;
          c.outcome = "charged";
          st.chargers[k] = null;
        }
      }
      stQ += -CHARGER.qFilterKvar * 0.25 * (def.chargers - nEnergised); // idle chargers: filters partly energised
      evKW[def.dt] += stIn;
      evKvar[def.dt] += stQ;
      stRefI[def.dt] += refI;
      const kva = Math.hypot(stIn, stQ);
      st.kvaHist[T % 30] = kva;
      if (dm) {
        dm.el.stStandbyKWh[s] += (CHARGER.standbyKW * def.chargers) / 60;
        dm.el.stInputKWh[s] += stIn / 60;
        let sum = 0;
        for (let k = 0; k < 30; k++) sum += st.kvaHist[k];
        dm.el.stMD30[s] = Math.max(dm.el.stMD30[s], sum / 30);
      }
    }

    // 6. network: LV phasor model per DT, protection, IEC thermal model; then 11 kV feeders
    let cityKW = 0;
    let cityKVA = 0;
    let evTotal = 0;
    const dtS = new Float64Array(DTS.length);
    const dtP = new Float64Array(DTS.length);
    const dtQ = new Float64Array(DTS.length);
    for (let i = 0; i < DTS.length; i++) {
      const d = DTS[i];
      const ds = dts[i];
      const fi = FEEDERS.indexOf(d.feeder);
      let res: LvResult | null = null;
      let K = 0;
      let kPhase = 0;
      if (!ds.tripped) {
        const sB = baseNow[i];
        const pf = AREA_PF[d.profile];
        const pB = sB * pf;
        const qB = sB * Math.sqrt(1 - pf * pf);
        const groups: GroupLoad[] = [
          {
            ph: [0, 1, 2].map((p) => ({ p: pB * d.phaseShare[p], q: qB * d.phaseShare[p] })) as GroupLoad["ph"],
            spec: SPEC[d.profile],
            onFeeder: true,
          },
          {
            ph: [0, 1, 2].map((p) => ({ p: levPh[i][p], q: levPh[i][p] * 0.33 })) as GroupLoad["ph"],
            spec: SPEC.lev,
            onFeeder: true,
          },
          {
            ph: [0, 1, 2].map(() => ({ p: evKW[i] / 3, q: evKvar[i] / 3 })) as GroupLoad["ph"],
            spec: SPEC.dcCharger,
            refI: [stRefI[i], stRefI[i], stRefI[i]],
            onFeeder: false,
          },
        ];
        res = lvSnapshot(TX[i], d.nFeeders, d.feederKm, feederHv[fi], groups);
        K = res.sKVA / d.ratingKVA;
        kPhase = res.kMax;
        dtS[i] = res.sKVA + TX[i].p0;
        dtP[i] = res.pKW + res.lossTxKW;
        dtQ[i] = res.qKvar;
        // voltage-support loop of the coordinator (acts on the next minute)
        if (mode === "after") ds.vScale = res.minEndV < V_MIN_PLAN ? Math.max(0.4, ds.vScale - 0.05) : Math.min(1, ds.vScale + 0.01);
        ds.last = res;
        const lvl = kPhase > 1.15 ? 2 : kPhase > 1.0 ? 1 : kPhase < 0.97 ? 0 : Math.min(ds.level, 1);
        if (lvl > ds.level && T - ds.lastLevelEvt[lvl] >= 60) {
          if (lvl === 1) event(T, "warn", `${d.id} (${d.area}) is OVERLOADED: ${Math.round(kPhase * 100)}% of rated current on the worst phase. Homes + charging station are pulling more than it can safely give.`);
          else event(T, "bad", `${d.id} (${d.area}) at ${Math.round(kPhase * 100)}%: dangerously overloaded. End-of-line voltage is down to ${Math.round(res.minEndV)} V and the transformer is overheating.`);
          ds.lastLevelEvt[lvl] = T;
        }
        ds.level = lvl;
        ds.overCount = kPhase > TRIP_LEVEL ? ds.overCount + (kPhase * kPhase - TRIP_LEVEL * TRIP_LEVEL) : ds.overCount * Math.exp(-1 / 30);
        if (ds.overCount >= FUSE_I2T) {
          ds.tripped = true;
          ds.trippedUntil = T + RESTORE_MINUTES;
          ds.overCount = 0;
          ds.level = 0;
          if (dm) dm.dtTrips[i]++;
          event(T, "bad", `POWER CUT in ${d.area}. ${d.id} ran above its fuse rating long enough (worst phase ${Math.round(kPhase * 100)}%) and the LT fuse blew. ${d.homesLabel} and the charging station are dark.`);
        }
      }
      const kHeat = res ? res.kHeat : 0;
      ds.dTO += (topOilRiseUlt(kHeat) - ds.dTO) / 180;
      ds.dH += (hotSpotGradUlt(kHeat) - ds.dH) / 7;
      const topOil = amb + ds.dTO;
      const hot = topOil + ds.dH;
      const volt = ds.tripped || !res ? 0 : res.minEndV;
      const loadKW = res ? res.pKW : 0;
      cityKW += loadKW;
      cityKVA += res ? res.sKVA : 0;
      const evNow = ds.tripped ? 0 : evKW[i];
      evTotal += evNow;

      if (dm) {
        const el = dm.el;
        if (K > dm.dtMaxLoading[i]) {
          dm.dtMaxLoading[i] = K;
          if (res) {
            el.dtPfAtPeak[i] = res.dpf;
            el.dtTruePfAtPeak[i] = res.truePf;
          }
        }
        if (K > 1.0) dm.dtOverMin[i]++;
        if (K > SMART_CAP) el.dtOver90Min[i]++;
        if (ds.tripped) dm.homesOutMin += d.homes;
        else if (res) {
          if (volt < dm.dtMinV[i]) dm.dtMinV[i] = volt;
          el.dtMaxKVA[i] = Math.max(el.dtMaxKVA[i], res.sKVA);
          el.dtMaxPhaseK[i] = Math.max(el.dtMaxPhaseK[i], res.kMax);
          el.dtMinBusV[i] = Math.min(el.dtMinBusV[i], Math.min(...res.busV));
          el.dtMaxBusV[i] = Math.max(el.dtMaxBusV[i], res.maxBusV);
          if (res.minEndV < V_MIN_CEA) el.dtMinutesBelowCEA[i]++;
          if (res.minEndV < V_MIN_PLAN) el.dtMinutesBelowPlan[i]++;
          if (res.maxBusV > V_MAX_CEA) el.dtMinutesAboveCEA[i]++;
          el.dtMaxVUF[i] = Math.max(el.dtMaxVUF[i], res.vuf);
          if (res.vuf > VUF_LIMIT) el.dtVufOverMin[i]++;
          el.dtMaxNeutralA[i] = Math.max(el.dtMaxNeutralA[i], res.neutralA);
          el.dtMaxFeederNeutralA[i] = Math.max(el.dtMaxFeederNeutralA[i], res.feederNeutralA);
          el.dtMaxTHDi[i] = Math.max(el.dtMaxTHDi[i], res.thdi);
          el.dtMaxTDD[i] = Math.max(el.dtMaxTDD[i], res.tdd);
          el.dtMaxTHDv[i] = Math.max(el.dtMaxTHDv[i], res.thdv);
          el.dtMaxFHL[i] = Math.max(el.dtMaxFHL[i], res.fhl);
          el.dtMinDerate[i] = Math.min(el.dtMinDerate[i], res.deratePu);
          el.dtEnergyKWh[i] += res.pKW / 60;
          el.dtLossTxKWh[i] += res.lossTxKW / 60;
          el.dtLossLtKWh[i] += res.lossLtKW / 60;
          el.dtLossCableKWh[i] += res.lossCableKW / 60;
          el.dtLevPeakKW[i] = Math.max(el.dtLevPeakKW[i], levPh[i][0] + levPh[i][1] + levPh[i][2]);
          const si = STATIONS.findIndex((s) => s.dt === i);
          if (si >= 0) el.stMinV[si] = Math.min(el.stMinV[si], res.stationV);
        }
        el.dtMaxTopOil[i] = Math.max(el.dtMaxTopOil[i], topOil);
        if (hot > dm.dtMaxHot[i]) dm.dtMaxHot[i] = hot;
        dm.dtAging[i] += iecAgeingRate(hot) / 1440;
        profiles.dtLoading[i][mod] += K;
        profiles.dtEVkW[i][mod] += evNow;
        profiles.dtBasekW[i][mod] += ds.tripped ? 0 : baseNow[i] * AREA_PF[d.profile];
      }
      if (inPb(T)) {
        const m = T - pbStart;
        pb.dtLoading[i][m] = K;
        pb.dtEVkW[i][m] = evNow;
        pb.dtBasekW[i][m] = ds.tripped ? 0 : baseNow[i] * AREA_PF[d.profile];
        pb.dtVolt[i][m] = volt;
        pb.dtHot[i][m] = hot;
        pb.dtTripped[i][m] = ds.tripped ? 1 : 0;
        pb.dtVUF[i][m] = res ? res.vuf : 0;
      }
    }
    // 11 kV feeders (voltage at the DTs is used in the next minute) and substations
    const ssLoad = [0, 0];
    FEEDERS.forEach((f, fi) => {
      let P = 0;
      let Q = 0;
      let ss = 0;
      DTS.forEach((d, i) => {
        if (d.feeder !== f) return;
        P += dtP[i];
        Q += dtQ[i];
        ss = d.ss;
      });
      const bg = feederBgKVA(fi, T);
      P += bg * 0.92;
      Q += bg * Math.sqrt(1 - 0.92 * 0.92);
      const S = Math.hypot(P, Q);
      const I = S / (Math.sqrt(3) * HV_KV);
      const drop = ((P / 1000) * HV_R + (Q / 1000) * HV_X) * HV_LEN_TO_DT_KM / (HV_KV * HV_KV);
      feederHv[fi] = 1.0 - drop;
      ssLoad[ss] += S;
      if (dm) {
        dm.el.feederMaxLoad[fi] = Math.max(dm.el.feederMaxLoad[fi], I / 300);
        dm.el.feederMinHvPu[fi] = Math.min(dm.el.feederMinHvPu[fi], feederHv[fi]);
        dm.el.feederLossKWh[fi] += (3 * I * I * HV_R * HV_LEN_KM * 0.5) / 1000 / 60;
      }
    });
    if (dm) {
      for (let k = 0; k < 2; k++) {
        const other = SS_OTHER_FEEDERS_MVA * 1000 * profileAt(k === 0 ? "com" : "res", mod);
        dm.el.ssMaxLoad[k] = Math.max(dm.el.ssMaxLoad[k], (ssLoad[k] + other) / (SS_MVA * 1000));
      }
      dm.el.cityPeakKVA = Math.max(dm.el.cityPeakKVA, cityKVA);
      if (cityKW > dm.cityPeakKW) dm.cityPeakKW = cityKW;
      if (evTotal > dm.evPeakKW) dm.evPeakKW = evTotal;
      dm.cityEnergy += cityKW / 60;
      profiles.cityKW[mod] += cityKW;
      profiles.evKW[mod] += evTotal;
      for (let s = 0; s < STATIONS.length; s++) {
        let busy = 0;
        for (const c of stations[s].chargers) if (c) busy++;
        dm.stBusyMin[s] += busy;
        if (mod >= 17 * 60 && mod < 23 * 60) dm.stEveBusyMin[s] += busy;
      }
    }
    if (inPb(T)) {
      pb.cityKW[T - pbStart] = cityKW;
      pb.evKW[T - pbStart] = evTotal;
      pb.ambient[T - pbStart] = amb;
    }
  }

  // ---- per-car results, counted on the day the driver asked for a charge
  for (const car of cars) {
    const d = car.req.day;
    if (d < 1 || d > SIM_DAYS) continue;
    const dm = days[d - 1];
    dm.requests++;
    if (car.shifted) dm.shifted++;
    if (car.outcome === "charged") {
      const wait = car.startT - car.arriveT;
      dm.charged++;
      dm.waitSum += wait;
      dm.waitN++;
      const rm = car.req.t % 1440;
      if (rm >= 17 * 60 && rm < 22 * 60) {
        dm.eveWaitSum += wait;
        dm.eveWaitN++;
      }
      profiles.waitByHourSum[Math.floor(rm / 60)] += wait;
      profiles.waitByHourN[Math.floor(rm / 60)]++;
      if (wait > dm.maxWait) dm.maxWait = wait;
      if (car.endT <= car.req.needBy) dm.onTime++;
      dm.costSum += car.cost;
      dm.energySum += car.delivered;
      dm.extraKmSum += car.dist - car.req.dists[car.req.nearest];
      dm.stSessions[car.station]++;
      dm.stEnergy[car.station] += car.delivered;
      dm.sessionMinSum += car.endT - car.startT;
      dm.storedSum += car.stored;
      dm.battLossSum += car.battLossKWh;
      dm.chillerSum += car.chillerKWh;
      dm.degrSum += car.degrRs;
      dm.maxTBattSum += car.maxTBatt;
      dm.maxTBattMax = Math.max(dm.maxTBattMax, car.maxTBatt);
      dm.taperMinSum += car.taperMin;
      dm.hotDerateMinSum += car.hotDerateMin;
      dm.pausedMinSum += car.pausedMin;
      dm.driveKWhSum += car.driveKWh;
      dm.driveKmSum += car.dist;
      dm.throttledMinSum += car.throttled;
    } else if (car.outcome === "gaveup") dm.gaveup++;
    else if (car.outcome === "nopower") dm.nopower++;
    else if (car.outcome === "declined") dm.declined++;
  }
  const n = SIM_DAYS;
  for (const arr of [profiles.cityKW, profiles.evKW, ...profiles.dtLoading, ...profiles.dtEVkW, ...profiles.dtBasekW]) for (let m = 0; m < 1440; m++) arr[m] /= n;

  // cars that are on the map at some point during the playback day
  pb.cars = wantPb
    ? cars.filter((c) => {
        const startShown = c.departT;
        const endShown = c.endT < 0 ? Infinity : c.endT + 6;
        return startShown < pbEnd && endShown >= pbStart && c.req.t < pbEnd;
      })
    : [];
  pb.events.sort((a, b) => a.t - b.t);
  return { mode, days, profiles, playback: pb, carsById };
}

// ---------------------------------------------------------------------------------------------
// 30-day summary

export interface ElecSummary {
  // transformer
  dtPeakKVA: number[]; // 30-day max, kVA
  dtPeakPhaseK: number[]; // 30-day max phase current, pu
  dtOver90HoursPerDay: number[];
  dtMaxHot: number[]; // 30-day max hot-spot
  dtMaxTopOil: number[];
  dtLolHoursPerDay: number[]; // IEC loss of life, hours per day
  dtPfAtPeak: number[];
  dtTruePfAtPeak: number[];
  // voltage
  dtMinEndV: number[]; // 30-day min, V
  dtMinBusV: number[];
  dtMaxBusV: number[];
  dtBelowCEAHoursPerDay: number[];
  dtBelowPlanHoursPerDay: number[];
  dtAboveCEAHoursPerDay: number[];
  dtMaxVUF: number[];
  dtVufOverHoursPerDay: number[];
  dtMaxNeutralA: number[];
  dtNeutralPct: number[]; // of rated phase current
  dtMaxFeederNeutralA: number[];
  // harmonics
  dtMaxTHDi: number[];
  dtMaxTDD: number[];
  dtMaxTHDv: number[];
  dtMaxFHL: number[];
  dtMinDerate: number[];
  // losses per day (kWh)
  lossTx: number;
  lossTxNoLoad: number;
  lossLt: number;
  lossCable: number;
  lossCharger: number;
  lossStandby: number;
  lossBattery: number;
  lossHvFeeder: number;
  energyAtDTs: number;
  // network
  feederPeak: number[];
  feederMinHv: number[];
  ssPeak: number[];
  cityPeakKVA: number;
  peakToAverage: number;
  levPeakKW: number;
  // station
  chargerEff: number; // energy-weighted
  stMD30: number[]; // 30-day max
  stContractExceedDays: number[];
  stCabinetHoursPerDay: number[];
  stMinV: number[];
  stDerateHoursPerDay: number;
  commsFailPct: number;
  stationDcKWh: number;
  // vehicle (per charged session)
  sessionMin: number;
  avgPowerKW: number;
  battEff: number;
  chillerKWhPerSession: number;
  degrRsPerSession: number;
  maxTBattAvg: number;
  maxTBattMax: number;
  taperShare: number; // share of session minutes above 55 % SoC
  hotDerateShare: number;
  pausedMinPerSession: number;
  kWhPerKm: number;
  driveKWhPerSession: number;
  throttledShare: number;
}

export interface Summary {
  requestsPerDay: number;
  chargedPerDay: number;
  couldNotChargePerDay: number;
  couldNotChargePct: number;
  shiftedPct: number;
  avgWait: number;
  eveWait: number;
  maxWait: number;
  onTimePct: number;
  avgCost: number;
  costPerUnit: number;
  avgExtraKm: number;
  worstPeakLoading: number;
  worstPeakLoadingMax: number;
  overloadHoursPerDay: number;
  tripsTotal: number;
  tripsPerDay: number;
  daysWithCut: number;
  homesOutHoursPerDay: number;
  minVoltage: number;
  minVoltageWorst: number;
  maxHot: number;
  worstAging: number;
  dtAging: number[];
  dtPeak: number[];
  dtOverHours: number[];
  dtTrips: number[];
  cityPeakMW: number;
  evPeakMW: number;
  loadFactor: number;
  stSessionsPerDay: number[];
  stUtil: number[];
  stEveUtil: number[];
  energySoldMWh: number;
  revenueLakhPerDay: number;
  el: ElecSummary;
}

export function summarize(r: ModeResult): Summary {
  const D = r.days;
  const n = D.length;
  const sum = (f: (d: DayMetrics) => number) => D.reduce((a, d) => a + f(d), 0);
  const avg = (f: (d: DayMetrics) => number) => sum(f) / n;
  const mx = (f: (d: DayMetrics) => number) => Math.max(...D.map(f));
  const mn = (f: (d: DayMetrics) => number) => Math.min(...D.map(f));
  const perDt = <T>(f: (i: number) => T) => DTS.map((_, i) => f(i));
  const perSt = <T>(f: (i: number) => T) => STATIONS.map((_, i) => f(i));
  const req = sum((d) => d.requests);
  const charged = sum((d) => d.charged);
  const notCharged = sum((d) => d.gaveup + d.nopower + d.declined);
  const energy = sum((d) => d.energySum);
  const cost = sum((d) => d.costSum);
  const dtAging = perDt((i) => avg((d) => d.dtAging[i]));
  const dtPeak = perDt((i) => avg((d) => d.dtMaxLoading[i]));
  const sessMin = sum((d) => d.sessionMinSum);
  const chargerLoss = sum((d) => d.el.stChargerLossKWh.reduce((a, b) => a + b, 0));
  const dcKWh = sum((d) => d.el.stDcKWh.reduce((a, b) => a + b, 0));
  const el: ElecSummary = {
    dtPeakKVA: perDt((i) => mx((d) => d.el.dtMaxKVA[i])),
    dtPeakPhaseK: perDt((i) => mx((d) => d.el.dtMaxPhaseK[i])),
    dtOver90HoursPerDay: perDt((i) => avg((d) => d.el.dtOver90Min[i]) / 60),
    dtMaxHot: perDt((i) => mx((d) => d.dtMaxHot[i])),
    dtMaxTopOil: perDt((i) => mx((d) => d.el.dtMaxTopOil[i])),
    dtLolHoursPerDay: perDt((i) => avg((d) => d.dtAging[i]) * 24),
    dtPfAtPeak: perDt((i) => avg((d) => d.el.dtPfAtPeak[i])),
    dtTruePfAtPeak: perDt((i) => avg((d) => d.el.dtTruePfAtPeak[i])),
    dtMinEndV: perDt((i) => mn((d) => d.dtMinV[i])),
    dtMinBusV: perDt((i) => mn((d) => d.el.dtMinBusV[i])),
    dtMaxBusV: perDt((i) => mx((d) => d.el.dtMaxBusV[i])),
    dtBelowCEAHoursPerDay: perDt((i) => avg((d) => d.el.dtMinutesBelowCEA[i]) / 60),
    dtBelowPlanHoursPerDay: perDt((i) => avg((d) => d.el.dtMinutesBelowPlan[i]) / 60),
    dtAboveCEAHoursPerDay: perDt((i) => avg((d) => d.el.dtMinutesAboveCEA[i]) / 60),
    dtMaxVUF: perDt((i) => mx((d) => d.el.dtMaxVUF[i])),
    dtVufOverHoursPerDay: perDt((i) => avg((d) => d.el.dtVufOverMin[i]) / 60),
    dtMaxNeutralA: perDt((i) => mx((d) => d.el.dtMaxNeutralA[i])),
    dtNeutralPct: perDt((i) => (100 * mx((d) => d.el.dtMaxNeutralA[i])) / ratedCurrent(DTS[i].ratingKVA)),
    dtMaxFeederNeutralA: perDt((i) => mx((d) => d.el.dtMaxFeederNeutralA[i])),
    dtMaxTHDi: perDt((i) => mx((d) => d.el.dtMaxTHDi[i])),
    dtMaxTDD: perDt((i) => mx((d) => d.el.dtMaxTDD[i])),
    dtMaxTHDv: perDt((i) => mx((d) => d.el.dtMaxTHDv[i])),
    dtMaxFHL: perDt((i) => mx((d) => d.el.dtMaxFHL[i])),
    dtMinDerate: perDt((i) => mn((d) => d.el.dtMinDerate[i])),
    lossTx: avg((d) => d.el.dtLossTxKWh.reduce((a, b) => a + b, 0)),
    lossTxNoLoad: TX.reduce((a, t) => a + t.p0, 0) * 24,
    lossLt: avg((d) => d.el.dtLossLtKWh.reduce((a, b) => a + b, 0)),
    lossCable: avg((d) => d.el.dtLossCableKWh.reduce((a, b) => a + b, 0)),
    lossCharger: chargerLoss / n,
    lossStandby: avg((d) => d.el.stStandbyKWh.reduce((a, b) => a + b, 0)),
    lossBattery: avg((d) => d.battLossSum),
    lossHvFeeder: avg((d) => d.el.feederLossKWh.reduce((a, b) => a + b, 0)),
    energyAtDTs: avg((d) => d.el.dtEnergyKWh.reduce((a, b) => a + b, 0)),
    feederPeak: FEEDERS.map((_, f) => mx((d) => d.el.feederMaxLoad[f])),
    feederMinHv: FEEDERS.map((_, f) => mn((d) => d.el.feederMinHvPu[f])),
    ssPeak: [0, 1].map((k) => mx((d) => d.el.ssMaxLoad[k])),
    cityPeakKVA: avg((d) => d.el.cityPeakKVA),
    peakToAverage: avg((d) => d.cityPeakKW / (d.cityEnergy / 24)),
    levPeakKW: mx((d) => d.el.dtLevPeakKW.reduce((a, b) => a + b, 0)),
    chargerEff: dcKWh / Math.max(1, dcKWh + chargerLoss),
    stMD30: perSt((i) => mx((d) => d.el.stMD30[i])),
    stContractExceedDays: perSt((i) => D.filter((d) => d.el.stMD30[i] > STATIONS[i].contractKVA).length),
    stCabinetHoursPerDay: perSt((i) => avg((d) => d.el.stCabinetMin[i]) / 60),
    stMinV: perSt((i) => mn((d) => d.el.stMinV[i])),
    stDerateHoursPerDay: avg((d) => d.el.stDerateMin.reduce((a, b) => a + b, 0)) / 60,
    commsFailPct: (100 * sum((d) => d.el.stCommsFailMin.reduce((a, b) => a + b, 0))) / (n * 1440 * STATIONS.length),
    stationDcKWh: dcKWh / n,
    sessionMin: sessMin / charged,
    avgPowerKW: (energy / Math.max(1, sessMin)) * 60,
    battEff: sum((d) => d.storedSum) / Math.max(1, sum((d) => d.storedSum + d.battLossSum + d.chillerSum)),
    chillerKWhPerSession: sum((d) => d.chillerSum) / charged,
    degrRsPerSession: sum((d) => d.degrSum) / charged,
    maxTBattAvg: sum((d) => d.maxTBattSum) / charged,
    maxTBattMax: mx((d) => d.maxTBattMax),
    taperShare: sum((d) => d.taperMinSum) / Math.max(1, sessMin),
    hotDerateShare: sum((d) => d.hotDerateMinSum) / Math.max(1, sessMin),
    pausedMinPerSession: sum((d) => d.pausedMinSum) / charged,
    kWhPerKm: sum((d) => d.driveKWhSum) / Math.max(1e-9, sum((d) => d.driveKmSum)),
    driveKWhPerSession: sum((d) => d.driveKWhSum) / charged,
    throttledShare: sum((d) => d.throttledMinSum) / Math.max(1, sessMin),
  };
  return {
    requestsPerDay: req / n,
    chargedPerDay: charged / n,
    couldNotChargePerDay: notCharged / n,
    couldNotChargePct: (100 * notCharged) / req,
    shiftedPct: (100 * sum((d) => d.shifted)) / req,
    avgWait: sum((d) => d.waitSum) / sum((d) => d.waitN),
    eveWait: sum((d) => d.eveWaitSum) / sum((d) => d.eveWaitN),
    maxWait: avg((d) => d.maxWait),
    onTimePct: (100 * sum((d) => d.onTime)) / req,
    avgCost: cost / charged,
    costPerUnit: cost / energy,
    avgExtraKm: sum((d) => d.extraKmSum) / charged,
    worstPeakLoading: avg((d) => Math.max(...d.dtMaxLoading)),
    worstPeakLoadingMax: Math.max(...D.map((d) => Math.max(...d.dtMaxLoading))),
    overloadHoursPerDay: avg((d) => d.dtOverMin.reduce((a, b) => a + b, 0)) / 60,
    tripsTotal: sum((d) => d.dtTrips.reduce((a, b) => a + b, 0)),
    tripsPerDay: sum((d) => d.dtTrips.reduce((a, b) => a + b, 0)) / n,
    daysWithCut: D.filter((d) => d.dtTrips.some((x) => x > 0)).length,
    homesOutHoursPerDay: avg((d) => d.homesOutMin) / 60,
    minVoltage: avg((d) => Math.min(...d.dtMinV)),
    minVoltageWorst: Math.min(...D.map((d) => Math.min(...d.dtMinV))),
    maxHot: avg((d) => Math.max(...d.dtMaxHot)),
    worstAging: Math.max(...dtAging),
    dtAging,
    dtPeak,
    dtOverHours: perDt((i) => avg((d) => d.dtOverMin[i]) / 60),
    dtTrips: perDt((i) => sum((d) => d.dtTrips[i])),
    cityPeakMW: avg((d) => d.cityPeakKW) / 1000,
    evPeakMW: avg((d) => d.evPeakKW) / 1000,
    loadFactor: avg((d) => d.cityEnergy / 24 / d.cityPeakKW),
    stSessionsPerDay: perSt((s) => avg((d) => d.stSessions[s])),
    stUtil: STATIONS.map((st, s) => avg((d) => d.stBusyMin[s]) / (st.chargers * 1440)),
    stEveUtil: STATIONS.map((st, s) => avg((d) => d.stEveBusyMin[s]) / (st.chargers * 360)),
    energySoldMWh: energy / n / 1000,
    revenueLakhPerDay: cost / n / 100000,
    el,
  };
}
