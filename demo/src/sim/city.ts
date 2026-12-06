// The simulated city: a planned sector grid modelled on Chandigarh,
// its power network (2 substations -> 8 distribution transformers) and 8 charging stations.
// Distances are in kilometres. x grows east, y grows south.

import { AMBIENT_C_HOURLY, PRAYAS_UP_SUMMER_KW_15MIN } from "./realdata";

export const CITY_NAME = "Chandigarh";
export const BLOCK_W = 1.0; // one sector, east-west (km)
export const BLOCK_H = 0.9; // one sector, north-south (km)
export const COLS = 7;
export const ROWS = 4;
export const MAP_W = COLS * BLOCK_W;
export const MAP_H = ROWS * BLOCK_H;

export interface Pt {
  x: number;
  y: number;
}

export type AreaKind = "res" | "com" | "ind" | "inst";

export interface SectorDef {
  id: string;
  label: string;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
  /** how many charge requests start here (relative) */
  demand: number;
}

const S = (id: string, col: number, row: number, demand: number, label = `Sector ${id}`, colSpan = 1, rowSpan = 1): SectorDef => ({
  id,
  label,
  col,
  row,
  colSpan,
  rowSpan,
  demand,
});

export const SECTORS: SectorDef[] = [
  S("11", 0, 0, 0.6), S("10", 1, 0, 0.7), S("9", 2, 0, 1.0), S("8", 3, 0, 1.1), S("7", 4, 0, 0.8), S("26", 5, 0, 0.5), S("28", 6, 0, 0.4),
  S("15", 0, 1, 0.8), S("16", 1, 1, 1.0), S("17", 2, 1, 2.6), S("18", 3, 1, 1.3), S("19", 4, 1, 0.9), S("27", 5, 1, 0.6), S("29", 6, 1, 0.4),
  S("24", 0, 2, 0.6), S("23", 1, 2, 1.2), S("22", 2, 2, 2.6), S("21", 3, 2, 1.6), S("20", 4, 2, 1.0), S("30", 5, 2, 0.5),
  S("IND", 6, 2, 0.6, "Industrial Area", 1, 2),
  S("37", 0, 3, 0.5), S("36", 1, 3, 0.9), S("35", 2, 3, 2.2), S("34", 3, 3, 1.6), S("33", 4, 3, 0.9), S("32", 5, 3, 0.6),
];

export const MAJOR_ROADS = [
  { name: "Madhya Marg", y: 1 * BLOCK_H, x1: 0, x2: COLS * BLOCK_W },
  { name: "Dakshin Marg", y: 3 * BLOCK_H, x1: 0, x2: 6 * BLOCK_W },
];

export interface StationDef {
  idx: number;
  id: string;
  name: string;
  sector: string;
  /** point on the road where cars stop */
  road: Pt;
  /** where the station icon is drawn */
  pos: Pt;
  chargers: number;
  kw: number;
  dt: number;
  /** AC input limit of the shared power cabinet (kW). ASSUMED 75 % of connector sum */
  cabinetKW: number;
  /** contract (sanctioned) demand with the utility, kVA. ASSUMED 60 % of connector sum */
  contractKVA: number;
}

export interface DtDef {
  idx: number;
  id: string;
  name: string;
  area: string;
  ratingKVA: number;
  profile: AreaKind;
  /** household/shop load at its daily peak, as a fraction of the rating */
  peakFrac: number;
  homes: number;
  homesLabel: string;
  pos: Pt;
  ss: number;
  feeder: string;
  /** number of outgoing LT feeders and length to the farthest consumer (km). ASSUMED */
  nFeeders: number;
  feederKm: number;
  /** share of household load on phases R, Y, B (wiring as found). ASSUMED */
  phaseShare: [number, number, number];
  /** home / community charging points for 2-wheelers and e-rickshaws on this DT (single-phase). ASSUMED */
  lev: number;
}

export interface SubstationDef {
  idx: number;
  id: string;
  name: string;
  pos: Pt;
  mva: number;
}

export const SUBSTATIONS: SubstationDef[] = [
  { idx: 0, id: "SS-N", name: "Substation North", pos: { x: 4.5, y: 1.35 }, mva: 20 },
  { idx: 1, id: "SS-S", name: "Substation South", pos: { x: 1.5, y: 2.25 }, mva: 20 },
];

export const STATIONS: StationDef[] = [
  { idx: 0, id: "S1", name: "Sector 22", sector: "22", road: { x: 3.0, y: 2.25 }, pos: { x: 2.7, y: 2.33 }, chargers: 8, kw: 60, dt: 0, cabinetKW: 360, contractKVA: 288 },
  { idx: 1, id: "S2", name: "Sector 35", sector: "35", road: { x: 2.0, y: 3.15 }, pos: { x: 2.3, y: 3.2 }, chargers: 6, kw: 60, dt: 1, cabinetKW: 270, contractKVA: 216 },
  { idx: 2, id: "S3", name: "Sector 17", sector: "17", road: { x: 2.5, y: 0.9 }, pos: { x: 2.5, y: 1.32 }, chargers: 6, kw: 60, dt: 2, cabinetKW: 270, contractKVA: 216 },
  { idx: 3, id: "S4", name: "Sector 34", sector: "34", road: { x: 3.5, y: 2.7 }, pos: { x: 3.5, y: 3.2 }, chargers: 4, kw: 60, dt: 3, cabinetKW: 180, contractKVA: 144 },
  { idx: 4, id: "S5", name: "Sector 8", sector: "8", road: { x: 3.5, y: 0.9 }, pos: { x: 3.5, y: 0.6 }, chargers: 4, kw: 60, dt: 4, cabinetKW: 180, contractKVA: 144 },
  { idx: 5, id: "S6", name: "Sector 26", sector: "26", road: { x: 5.5, y: 0.9 }, pos: { x: 5.5, y: 0.58 }, chargers: 6, kw: 60, dt: 5, cabinetKW: 270, contractKVA: 216 },
  { idx: 6, id: "S7", name: "Industrial Area", sector: "IND", road: { x: 6.0, y: 2.4 }, pos: { x: 6.5, y: 2.5 }, chargers: 8, kw: 60, dt: 6, cabinetKW: 360, contractKVA: 288 },
  { idx: 7, id: "S8", name: "Sector 37", sector: "37", road: { x: 0.5, y: 2.7 }, pos: { x: 0.5, y: 3.2 }, chargers: 4, kw: 60, dt: 7, cabinetKW: 180, contractKVA: 144 },
];

export const DTS: DtDef[] = [
  { idx: 0, id: "T1", name: "T1 · Sector 22", area: "Sector 22", ratingKVA: 630, profile: "res", peakFrac: 0.76, homes: 260, homesLabel: "260 homes & shops", pos: { x: 2.7, y: 2.04 }, ss: 1, feeder: "Feeder S-1", nFeeders: 4, feederKm: 0.4, phaseShare: [0.37, 0.33, 0.3], lev: 40 },
  { idx: 1, id: "T2", name: "T2 · Sector 35", area: "Sector 35", ratingKVA: 500, profile: "res", peakFrac: 0.74, homes: 210, homesLabel: "210 homes", pos: { x: 2.3, y: 2.95 }, ss: 1, feeder: "Feeder S-1", nFeeders: 4, feederKm: 0.4, phaseShare: [0.35, 0.31, 0.34], lev: 34 },
  { idx: 2, id: "T3", name: "T3 · Sector 17", area: "Sector 17", ratingKVA: 630, profile: "com", peakFrac: 0.72, homes: 180, homesLabel: "180 shops & offices", pos: { x: 2.5, y: 1.07 }, ss: 0, feeder: "Feeder N-1", nFeeders: 4, feederKm: 0.3, phaseShare: [0.34, 0.35, 0.31], lev: 12 },
  { idx: 3, id: "T4", name: "T4 · Sector 34", area: "Sector 34", ratingKVA: 400, profile: "res", peakFrac: 0.72, homes: 170, homesLabel: "170 homes", pos: { x: 3.5, y: 2.97 }, ss: 1, feeder: "Feeder S-2", nFeeders: 3, feederKm: 0.45, phaseShare: [0.38, 0.31, 0.31], lev: 30 },
  { idx: 4, id: "T5", name: "T5 · Sector 8", area: "Sector 8", ratingKVA: 400, profile: "res", peakFrac: 0.7, homes: 160, homesLabel: "160 homes", pos: { x: 3.5, y: 0.35 }, ss: 0, feeder: "Feeder N-1", nFeeders: 3, feederKm: 0.42, phaseShare: [0.32, 0.36, 0.32], lev: 26 },
  { idx: 5, id: "T6", name: "T6 · Sector 26", area: "Sector 26", ratingKVA: 1000, profile: "inst", peakFrac: 0.65, homes: 120, homesLabel: "120 offices & mandi shops", pos: { x: 5.5, y: 0.3 }, ss: 0, feeder: "Feeder N-2", nFeeders: 5, feederKm: 0.3, phaseShare: [0.34, 0.33, 0.33], lev: 10 },
  { idx: 6, id: "T7", name: "T7 · Industrial Area", area: "Industrial Area", ratingKVA: 1000, profile: "ind", peakFrac: 0.7, homes: 40, homesLabel: "40 factories", pos: { x: 6.5, y: 2.2 }, ss: 0, feeder: "Feeder N-2", nFeeders: 5, feederKm: 0.35, phaseShare: [0.33, 0.34, 0.33], lev: 6 },
  { idx: 7, id: "T8", name: "T8 · Sector 37", area: "Sector 37", ratingKVA: 400, profile: "res", peakFrac: 0.68, homes: 150, homesLabel: "150 homes", pos: { x: 0.5, y: 2.97 }, ss: 1, feeder: "Feeder S-2", nFeeders: 3, feederKm: 0.45, phaseShare: [0.31, 0.32, 0.37], lev: 26 },
];

// Shape of the normal (non-EV) electricity use through the day, 0..1 of that area's peak.
// Summer weekday, typical Indian city.
const PROFILES: Record<AreaKind, number[]> = {
  //      0     1     2     3     4     5     6     7     8     9    10    11    12    13    14    15    16    17    18    19    20    21    22    23
  res: [0.72, 0.66, 0.6, 0.56, 0.54, 0.55, 0.6, 0.68, 0.74, 0.74, 0.72, 0.72, 0.74, 0.76, 0.76, 0.74, 0.72, 0.75, 0.82, 0.92, 0.98, 1.0, 0.96, 0.85],
  com: [0.3, 0.28, 0.27, 0.27, 0.27, 0.3, 0.36, 0.45, 0.58, 0.72, 0.88, 0.96, 1.0, 1.0, 0.98, 0.97, 0.95, 0.92, 0.9, 0.86, 0.8, 0.66, 0.45, 0.34],
  inst: [0.4, 0.38, 0.37, 0.37, 0.38, 0.42, 0.5, 0.62, 0.8, 0.95, 1.0, 1.0, 1.0, 1.0, 0.98, 0.95, 0.88, 0.72, 0.58, 0.52, 0.5, 0.47, 0.44, 0.42],
  ind: [0.36, 0.35, 0.35, 0.35, 0.36, 0.4, 0.48, 0.72, 0.92, 1.0, 1.0, 1.0, 0.96, 1.0, 1.0, 1.0, 0.95, 0.82, 0.58, 0.46, 0.42, 0.4, 0.38, 0.37],
};

/** fraction of peak for a given area type at a minute of the day (smoothly interpolated) */
// Residential shape is REAL: Prayas eMARC summer-weekday household load (UP), 15-minute blocks, normalised to peak = 1.
const RES_PEAK = Math.max(...PRAYAS_UP_SUMMER_KW_15MIN);
const RES_SHAPE = PRAYAS_UP_SUMMER_KW_15MIN.map((x) => x / RES_PEAK);

export function profileAt(kind: AreaKind, minuteOfDay: number): number {
  if (kind === "res") {
    const b = (((minuteOfDay % 1440) + 1440) % 1440) / 15 - 0.5;
    const i = Math.floor(b);
    const f = b - i;
    return RES_SHAPE[(i + 96) % 96] * (1 - f) + RES_SHAPE[(i + 1) % 96] * f;
  }
  const p = PROFILES[kind];
  const h = (((minuteOfDay % 1440) + 1440) % 1440) / 60;
  const i = Math.floor(h);
  const f = h - i;
  return p[i] * (1 - f) + p[(i + 1) % 24] * f;
}

/** Charge requests per hour of the day (relative weights). Big evening peak. */
export const ARRIVAL_WEIGHTS = [
  0.4, 0.25, 0.15, 0.1, 0.1, 0.2, 0.6, 1.4, 2.4, 3.0, 3.4, 3.6, 3.8, 3.8, 3.8, 4.0, 4.8, 6.8, 9.6, 11.2, 10.4, 7.8, 4.6, 2.0,
];

// Electricity price for public charging (Rs per unit = per kWh), time-of-day tariff.
export const TARIFF = { night: 14, day: 18, peak: 22 };
export function tariffAt(minuteOfDay: number): number {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  if (m < 360 || m >= 1320) return TARIFF.night;
  if (m >= 1080) return TARIFF.peak;
  return TARIFF.day;
}
export function tariffBand(minuteOfDay: number): "night" | "day" | "peak" {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  if (m < 360 || m >= 1320) return "night";
  if (m >= 1080) return "peak";
  return "day";
}

/** REAL outdoor temperature (°C) at absolute sim minute T (T = 0 is 31 May 2024 00:00 IST), Open-Meteo ERA5, Chandigarh. */
export function ambientAtT(T: number): number {
  const h = Math.max(0, T / 60);
  const i = Math.min(AMBIENT_C_HOURLY.length - 2, Math.floor(h));
  const f = Math.min(1, h - i);
  return AMBIENT_C_HOURLY[i] * (1 - f) + AMBIENT_C_HOURLY[i + 1] * f;
}
/** mean temperature of a sim day (real data) */
export function dayMeanTemp(day: number): number {
  const a = AMBIENT_C_HOURLY.slice(day * 24, day * 24 + 24);
  return a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
}
/** June-2024 average diurnal temperature (°C) at a minute of the day (real data) */
export function ambientAt(minuteOfDay: number): number {
  let s = 0;
  for (let d = 1; d <= 30; d++) s += ambientAtT(d * 1440 + (((minuteOfDay % 1440) + 1440) % 1440));
  return s / 30;
}
/** sim day 0 = Friday 31 May 2024, so day 1..30 = 1..30 June 2024 */
export const isWeekendDay = (day: number) => day % 7 === 1 || day % 7 === 2;

// ---------- road routing on the sector grid ----------

const EPS = 1e-6;
const onV = (p: Pt) => Math.abs(p.x / BLOCK_W - Math.round(p.x / BLOCK_W)) < EPS;
const onH = (p: Pt) => Math.abs(p.y / BLOCK_H - Math.round(p.y / BLOCK_H)) < EPS;

function exitPoint(p: Pt, toward: Pt): Pt {
  if (onV(p) && onH(p)) return p;
  if (onV(p)) {
    const y = toward.y > p.y ? Math.ceil(p.y / BLOCK_H - EPS) * BLOCK_H : Math.floor(p.y / BLOCK_H + EPS) * BLOCK_H;
    return { x: p.x, y };
  }
  const x = toward.x > p.x ? Math.ceil(p.x / BLOCK_W - EPS) * BLOCK_W : Math.floor(p.x / BLOCK_W + EPS) * BLOCK_W;
  return { x, y: p.y };
}

/** Driving path along roads (sector boundary roads) from a to b. */
export function routePath(a: Pt, b: Pt): Pt[] {
  if (onV(a) && onV(b) && Math.abs(a.x - b.x) < EPS) return [a, b];
  if (onH(a) && onH(b) && Math.abs(a.y - b.y) < EPS) return [a, b];
  const ia = exitPoint(a, b);
  const ib = exitPoint(b, a);
  const corner = { x: ib.x, y: ia.y };
  const pts = [a, ia, corner, ib, b];
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > EPS || Math.abs(last.y - p.y) > EPS) out.push(p);
  }
  return out;
}

export function pathLength(path: Pt[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y);
  return d;
}

export function pointAlong(path: Pt[], frac: number): Pt {
  const total = pathLength(path);
  let target = Math.max(0, Math.min(1, frac)) * total;
  for (let i = 1; i < path.length; i++) {
    const seg = Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y);
    if (target <= seg || i === path.length - 1) {
      const f = seg === 0 ? 0 : Math.min(1, target / seg);
      return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * f, y: path[i - 1].y + (path[i].y - path[i - 1].y) * f };
    }
    target -= seg;
  }
  return path[path.length - 1];
}

/** A random spot on one of the four roads around a sector. */
export function randomRoadPoint(sec: SectorDef, r: () => number): Pt {
  const x0 = sec.col * BLOCK_W;
  const y0 = sec.row * BLOCK_H;
  const w = sec.colSpan * BLOCK_W;
  const h = sec.rowSpan * BLOCK_H;
  const side = Math.floor(r() * 4);
  const f = 0.1 + 0.8 * r();
  if (side === 0) return { x: x0 + f * w, y: y0 };
  if (side === 1) return { x: x0 + f * w, y: y0 + h };
  if (side === 2) return { x: x0, y: y0 + f * h };
  return { x: x0 + w, y: y0 + f * h };
}

export const TOTAL_CHARGERS = STATIONS.reduce((a, s) => a + s.chargers, 0);
export const TOTAL_HOMES = DTS.reduce((a, d) => a + d.homes, 0);

export function fmtClock(minute: number, withAmPm = true): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  let h = Math.floor(m / 60);
  const mm = m % 60;
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${mm.toString().padStart(2, "0")}${withAmPm ? " " + ampm : ""}`;
}
