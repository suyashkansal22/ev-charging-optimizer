// Electrical models used by the city simulation.
//
// Everything here is plain physics with documented constants. Where a number is an
// assumption (not fetched from a real source) it is marked ASSUMED, so the report can list it.
//
//  1. LV network: per-phase phasor model of DT + LT feeders (distributed load lumped at L/2)
//     -> phase voltages, voltage unbalance factor (VUF), neutral current, losses.
//  2. Harmonics: per-group current spectra, THDi / TDD (IEEE 519-2022), THDv,
//     harmonic loss factor F_HL and derating (IEEE C57.110).
//  3. Transformer thermal: IEC 60076-7 ONAN model (top-oil + hot-spot), ageing V = 2^((θh-98)/6).
//  4. 60 kW DC charger: conversion efficiency η(P), reactive power, heat derating.
//  5. EV battery: OCV curve, internal resistance, CC-CV charging limit, pack temperature,
//     chiller load, degradation cost.

// ------------------------------------------------------------------------------------------
// small complex-number helper

export interface Cx {
  re: number;
  im: number;
}
const cx = (re: number, im = 0): Cx => ({ re, im });
const add = (a: Cx, b: Cx): Cx => ({ re: a.re + b.re, im: a.im + b.im });
const sub = (a: Cx, b: Cx): Cx => ({ re: a.re - b.re, im: a.im - b.im });
const mul = (a: Cx, b: Cx): Cx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const div = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const conj = (a: Cx): Cx => ({ re: a.re, im: -a.im });
const abs = (a: Cx) => Math.hypot(a.re, a.im);
const polar = (m: number, deg: number): Cx => ({ re: m * Math.cos((deg * Math.PI) / 180), im: m * Math.sin((deg * Math.PI) / 180) });
const A = polar(1, 120);
const A2 = polar(1, 240);

// ------------------------------------------------------------------------------------------
// 1. Network constants

export const V_LL_NOM = 415; // V, LT nominal line-to-line
export const V_LN_NOM = 230; // V, nominal phase-to-neutral (V_NOM in the UI)
export const V_NOLOAD_LN = 250 * 0.975; // 433 V L-L no-load secondary at tap -2.5%  -> 243.8 V L-N (ASSUMED tap position)
export const V_MIN_CEA = V_LN_NOM * 0.94; // 216.2 V : CEA supply regulations, +/-6 % at LV
export const V_MAX_CEA = V_LN_NOM * 1.06; // 243.8 V
export const V_MIN_PLAN = V_LN_NOM * 0.95; // 218.5 V : planning margin used by our controller (ANSI C84.1 range A)
export const VUF_LIMIT = 2.0; // %, IEC 61000-2-2 / EN 50160 compatibility level

/** Transformer data by rating. Losses: ASSUMED typical values in line with IS 1180 energy-efficiency levels. */
export interface TxData {
  kva: number;
  zPct: number; // impedance %
  p0: number; // no-load (core) loss, kW
  pk: number; // load (copper) loss at rated current, kW
}
export function txData(kva: number): TxData {
  if (kva <= 400) return { kva, zPct: 4.5, p0: 0.8, pk: 4.6 };
  if (kva <= 500) return { kva, zPct: 4.5, p0: 0.95, pk: 5.5 };
  if (kva <= 630) return { kva, zPct: 4.5, p0: 1.1, pk: 6.5 };
  return { kva, zPct: 5.0, p0: 1.6, pk: 10.0 };
}
/** rated LV line current, A */
export const ratedCurrent = (kva: number) => (kva * 1000) / (Math.sqrt(3) * V_LL_NOM);

/** Transformer series impedance referred to LV, ohm per phase. R from load loss, X from Z%. */
export function txImpedance(t: TxData): Cx {
  const zBase = (V_LL_NOM * V_LL_NOM) / (t.kva * 1000);
  const rPu = t.pk / t.kva;
  const zPu = t.zPct / 100;
  const xPu = Math.sqrt(Math.max(0, zPu * zPu - rPu * rPu));
  return cx(rPu * zBase, xPu * zBase);
}

// LT cable: 3.5-core 150 mm² Al XLPE (phase), 70 mm² neutral. ASSUMED typical catalogue values at 70 °C.
export const LT_R = 0.25; // ohm/km
export const LT_X = 0.072; // ohm/km
export const LT_RN = 0.52; // ohm/km (neutral, 70 mm²)
export const LT_XN = 0.08;
// Station supply cable: 2 runs of 3.5c 300 mm² Al XLPE, 60 m. ASSUMED.
export const ST_CABLE_R = (0.13 / 2) * 0.06; // ohm per phase
export const ST_CABLE_X = (0.07 / 2) * 0.06;

// 11 kV feeder: 3c 300 mm² Al XLPE underground cable. ASSUMED catalogue values; ampacity derated for grouping.
export const HV_KV = 11;
export const HV_R = 0.13; // ohm/km
export const HV_X = 0.095;
export const HV_AMPACITY = 300; // A (derated)
export const HV_LEN_KM = 4.0; // feeder length
export const HV_LEN_TO_DT_KM = 2.5; // electrical distance from substation to the modelled DTs
export const feederMVA = () => (Math.sqrt(3) * HV_KV * HV_AMPACITY) / 1000;

// ------------------------------------------------------------------------------------------
// 2. Harmonics: current spectra, magnitude of h-th harmonic as fraction of the group's fundamental.
// ASSUMED representative spectra (see report for literature basis: JRC/INL fast-charger tests,
// EV-CPW and Senol et al. for small chargers; residential aggregates from published feeder studies).

export const H_ORDERS = [3, 5, 7, 11, 13] as const;
export type Spectrum = Record<(typeof H_ORDERS)[number], number>;
export const SPEC: Record<string, Spectrum> = {
  res: { 3: 0.12, 5: 0.08, 7: 0.05, 11: 0.02, 13: 0.015 }, // LED, TV, inverter AC, fans
  com: { 3: 0.1, 5: 0.09, 7: 0.05, 11: 0.03, 13: 0.02 },
  inst: { 3: 0.1, 5: 0.09, 7: 0.05, 11: 0.03, 13: 0.02 },
  ind: { 3: 0.02, 5: 0.12, 7: 0.07, 11: 0.04, 13: 0.03 }, // 6-pulse VFDs
  dcCharger: { 3: 0.0, 5: 0.03, 7: 0.02, 11: 0.012, 13: 0.01 }, // active front end, at rated power
  lev: { 3: 0.45, 5: 0.25, 7: 0.12, 11: 0.05, 13: 0.04 }, // cheap single-phase 2W/3W chargers, no PFC
};
export const P_EC_R = 0.1; // winding eddy-current loss / I²R loss at rated current, oil DT. ASSUMED (IEEE C57.110 typical range)

// ------------------------------------------------------------------------------------------
// LV snapshot: one DT, one minute.

export interface PhaseLoad {
  p: number; // kW
  q: number; // kvar (+ lagging)
}
export interface GroupLoad {
  /** per-phase fundamental load of this group */
  ph: [PhaseLoad, PhaseLoad, PhaseLoad];
  spec: Spectrum;
  /** harmonic magnitude reference: harmonics = spec * refI (A) instead of spec * I1 (used for chargers at part load) */
  refI?: [number, number, number];
  /** true = the group sits on the LT feeders (homes, 2W/3W); false = on the station cable */
  onFeeder: boolean;
}

export interface LvResult {
  sKVA: number; // total apparent power (fundamental)
  pKW: number;
  qKvar: number;
  dpf: number; // displacement power factor at DT
  truePf: number; // incl. harmonics
  phaseI: [number, number, number]; // A, fundamental
  kMax: number; // highest phase current / rated
  kAvg: number; // average phase current / rated
  kHeat: number; // sqrt(mean I²)/rated, incl. harmonic + eddy loss weighting
  busV: [number, number, number]; // V L-N at DT LV bus
  endV: [number, number, number]; // V L-N at end of LT feeders
  minEndV: number;
  maxBusV: number;
  stationV: number;
  vuf: number; // % at feeder end
  neutralA: number; // A, DT neutral (fundamental + triplen)
  feederNeutralA: number; // A, per LT feeder
  thdi: number; // % worst phase, at DT
  tdd: number; // % worst phase vs rated current (IEEE 519)
  thdv: number; // % at DT LV bus
  fhl: number; // harmonic loss factor
  deratePu: number; // max permissible fundamental current, pu (C57.110)
  lossTxKW: number;
  lossLtKW: number;
  lossCableKW: number;
}

export function lvSnapshot(t: TxData, nFeeders: number, feederKm: number, hvPu: number, groups: GroupLoad[]): LvResult {
  const zt = txImpedance(t);
  const zf = cx((LT_R * feederKm) / 2, (LT_X * feederKm) / 2);
  const zn = cx((LT_RN * feederKm) / 2, (LT_XN * feederKm) / 2);
  const zc = cx(ST_CABLE_R, ST_CABLE_X);
  const v0 = [0, -120, 120].map((a) => polar(V_NOLOAD_LN * hvPu, a));
  const Irated = ratedCurrent(t.kva);

  // fundamental currents per group and phase
  const iTot: Cx[] = [cx(0), cx(0), cx(0)];
  const iFeed: Cx[] = [cx(0), cx(0), cx(0)];
  const iSt: Cx[] = [cx(0), cx(0), cx(0)];
  let P = 0;
  let Q = 0;
  // harmonic squares per phase per order, and triplen arithmetic for the neutral
  const h2 = [0, 0, 0].map(() => new Map<number, number>());
  const h2Feed = [0, 0, 0].map(() => new Map<number, number>());
  const h2St = [0, 0, 0];
  let i3Neutral = 0;
  let i3NeutralFeed = 0;
  for (const g of groups) {
    for (let p = 0; p < 3; p++) {
      const L = g.ph[p];
      if (L.p === 0 && L.q === 0) continue;
      P += L.p;
      Q += L.q;
      const s = cx(L.p * 1000, L.q * 1000);
      const I = conj(div(s, v0[p]));
      iTot[p] = add(iTot[p], I);
      if (g.onFeeder) iFeed[p] = add(iFeed[p], I);
      else iSt[p] = add(iSt[p], I);
      const base = g.refI ? g.refI[p] : abs(I);
      for (const h of H_ORDERS) {
        const ih = g.spec[h] * base;
        if (ih === 0) continue;
        h2[p].set(h, (h2[p].get(h) ?? 0) + ih * ih); // groups add with random phase (root-sum-square)
        if (g.onFeeder) h2Feed[p].set(h, (h2Feed[p].get(h) ?? 0) + ih * ih);
        else h2St[p] += ih * ih;
        if (h === 3) {
          i3Neutral += ih; // triplens are zero-sequence: they add arithmetically in the neutral
          if (g.onFeeder) i3NeutralFeed += ih;
        }
      }
    }
  }

  const busV: Cx[] = [0, 1, 2].map((p) => sub(v0[p], mul(iTot[p], zt)));
  const iF = iFeed.map((I) => ({ re: I.re / nFeeders, im: I.im / nFeeders }));
  const iFN = add(add(iF[0], iF[1]), iF[2]);
  const endV: Cx[] = [0, 1, 2].map((p) => sub(sub(busV[p], mul(iF[p], zf)), mul(iFN, zn)));
  const stV = sub(busV[0], mul(iSt[0], zc));

  const v1 = div(add(add(endV[0], mul(A, endV[1])), mul(A2, endV[2])), cx(3));
  const v2 = div(add(add(endV[0], mul(A2, endV[1])), mul(A, endV[2])), cx(3));
  const vuf = (100 * abs(v2)) / Math.max(1, abs(v1));

  const phaseI = iTot.map(abs) as [number, number, number];
  const iN1 = abs(add(add(iTot[0], iTot[1]), iTot[2]));
  const neutralA = Math.hypot(iN1, i3Neutral);
  const feederNeutralA = Math.hypot(abs(iFN), i3NeutralFeed / nFeeders);

  // harmonics at the DT
  let thdi = 0;
  let tdd = 0;
  let thdv = 0;
  let sumH2 = 0;
  let sumH2h2 = 0;
  let sumI1sq = 0;
  for (let p = 0; p < 3; p++) {
    let s2 = 0;
    let v2s = 0;
    for (const [h, val] of h2[p]) {
      s2 += val;
      sumH2h2 += val * h * h;
      const vh = Math.sqrt(val) * h * zt.im;
      v2s += vh * vh;
    }
    sumH2 += s2;
    sumI1sq += phaseI[p] * phaseI[p];
    const ih = Math.sqrt(s2);
    thdi = Math.max(thdi, phaseI[p] > 1 ? (100 * ih) / phaseI[p] : 0);
    tdd = Math.max(tdd, (100 * ih) / Irated);
    thdv = Math.max(thdv, (100 * Math.sqrt(v2s)) / V_LN_NOM);
  }
  const fhl = sumI1sq + sumH2 > 0 ? (sumI1sq + sumH2h2) / (sumI1sq + sumH2) : 1;
  const deratePu = Math.sqrt((1 + P_EC_R) / (1 + fhl * P_EC_R));
  // load-loss weighting (fundamental + harmonics, eddy loss ∝ h²), relative to rated I²R(1+P_EC)
  const kHeat = Math.sqrt((sumI1sq + sumH2 + P_EC_R * (sumI1sq + sumH2h2)) / (3 * Irated * Irated * (1 + P_EC_R)));

  const sKVA = Math.hypot(P, Q);
  const iRmsTotSq = sumI1sq + sumH2;
  const truePf = sKVA > 0 ? (P / sKVA) * Math.sqrt(sumI1sq / Math.max(1e-9, iRmsTotSq)) : 1;

  // losses
  const lossTxKW = t.p0 + t.pk * kHeat * kHeat;
  let feedHarmSq = 0;
  for (let p = 0; p < 3; p++) for (const v of h2Feed[p].values()) feedHarmSq += v / (nFeeders * nFeeders);
  const feedFundSq = iF.reduce((a, I) => a + abs(I) ** 2, 0);
  const lossLtKW = (nFeeders * ((feedFundSq + feedHarmSq) * LT_R * feederKm + feederNeutralA ** 2 * LT_RN * feederKm)) / 3 / 1000;
  const stSq = iSt.reduce((a, I) => a + abs(I) ** 2, 0) + h2St.reduce((a, b) => a + b, 0);
  const lossCableKW = (stSq * ST_CABLE_R) / 1000;

  const endMag = endV.map(abs) as [number, number, number];
  const busMag = busV.map(abs) as [number, number, number];
  return {
    sKVA,
    pKW: P,
    qKvar: Q,
    dpf: sKVA > 0 ? P / sKVA : 1,
    truePf,
    phaseI,
    kMax: Math.max(...phaseI) / Irated,
    kAvg: (phaseI[0] + phaseI[1] + phaseI[2]) / 3 / Irated,
    kHeat,
    busV: busMag,
    endV: endMag,
    minEndV: Math.min(...endMag),
    maxBusV: Math.max(...busMag),
    stationV: abs(stV),
    vuf,
    neutralA,
    feederNeutralA,
    thdi,
    tdd,
    thdv,
    fhl,
    deratePu,
    lossTxKW,
    lossLtKW,
    lossCableKW,
  };
}

/** IEEE 519-2022 current distortion limit (TDD, %) for 120 V - 69 kV by Isc/IL. */
export function ieee519TddLimit(iscOverIl: number): number {
  if (iscOverIl < 20) return 5;
  if (iscOverIl < 50) return 8;
  if (iscOverIl < 100) return 12;
  if (iscOverIl < 1000) return 15;
  return 20;
}

// ------------------------------------------------------------------------------------------
// 3. IEC 60076-7 thermal model, ONAN distribution transformer (exponential/difference form)

export const IEC = {
  dThetaOr: 55, // K, top-oil rise at rated losses
  hgr: 25.3, // K, H x gr = 1.1 x 23
  R: 5, // load loss / no-load loss at rated current
  x: 0.8,
  y: 1.6,
  tauOil: 180, // min
  tauWdg: 7, // min (k22·τw effective, 1-minute step)
};
export const topOilRiseUlt = (k: number) => IEC.dThetaOr * Math.pow((k * k * IEC.R + 1) / (IEC.R + 1), IEC.x);
export const hotSpotGradUlt = (k: number) => IEC.hgr * Math.pow(k, IEC.y);
/** IEC 60076-7 relative ageing rate, non-thermally-upgraded kraft paper (reference 98 °C, doubles every 6 K) */
export const iecAgeingRate = (thetaH: number) => Math.pow(2, (thetaH - 98) / 6);

// ------------------------------------------------------------------------------------------
// 4. 60 kW DC charger (CCS2). Datasheet-style constants: ASSUMED typical of Indian 60 kW units.

export const CHARGER = {
  pRated: 60, // kW DC output
  iMax: 150, // A DC output current limit
  vMin: 150,
  vMax: 1000,
  pMinStable: 5, // kW: lowest stable output setpoint (power-module minimum)
  standbyKW: 0.15, // kW per charger: controller, display, fans, comms (always on)
  qFilterKvar: 0.8, // leading kvar of the input LCL/EMI filter, per energised charger
  derateStartC: 40, // full power up to 40 °C ambient
  deratePerC: 0.025, // -2.5 %/°C above that
  derateFloor: 0.75,
};
/** conversion loss (kW) at DC output P (kW): fixed + linear + I²R-like terms. η ≈ 95.5 % at 30-60 kW, 93.7 % at 10 kW, 90 % at 5 kW */
export const chargerLossKW = (p: number) => (p <= 0 ? 0 : 0.4 + 0.025 * p + 0.00025 * p * p);
export const chargerEff = (p: number) => (p <= 0 ? 0 : p / (p + chargerLossKW(p)));
export const chargerDerate = (ambientC: number) =>
  Math.max(CHARGER.derateFloor, Math.min(1, 1 - CHARGER.deratePerC * (ambientC - CHARGER.derateStartC)));
/** reactive power drawn from the grid by a charger at DC output p (kvar, + lagging) */
export const chargerQ = (p: number) => 0.1 * (p + chargerLossKW(p)) - CHARGER.qFilterKvar;

// ------------------------------------------------------------------------------------------
// 5. EV battery models

export type Chem = "LFP" | "NMC";
export interface PackDef {
  capKWh: number;
  chem: Chem;
  ns: number; // series cells
  iMax: number; // A, BMS peak charge current
  r25: number; // ohm, pack DC resistance at 25 °C, new
  cThKJperK: number; // thermal mass
  coolKW: number; // chiller thermal capacity
  kWhPerKm: number; // urban consumption at 25 °C, no AC
}
// Four car classes. ASSUMED representative of Indian 4W EVs (30/40 kWh LFP compact cars, 50/60 kWh NMC SUVs).
export const PACKS: PackDef[] = [
  { capKWh: 30, chem: "LFP", ns: 100, iMax: 100, r25: 0.12, cThKJperK: 195, coolKW: 2.5, kWhPerKm: 0.11 },
  { capKWh: 40, chem: "LFP", ns: 110, iMax: 140, r25: 0.11, cThKJperK: 260, coolKW: 2.5, kWhPerKm: 0.13 },
  { capKWh: 50, chem: "NMC", ns: 96, iMax: 160, r25: 0.09, cThKJperK: 320, coolKW: 4, kWhPerKm: 0.15 },
  { capKWh: 60, chem: "NMC", ns: 108, iMax: 200, r25: 0.08, cThKJperK: 385, coolKW: 4, kWhPerKm: 0.17 },
];

const OCV: Record<Chem, [number, number][]> = {
  LFP: [[0, 3.0], [0.1, 3.2], [0.3, 3.27], [0.7, 3.31], [0.9, 3.35], [1, 3.45]],
  NMC: [[0, 3.3], [0.1, 3.55], [0.3, 3.65], [0.5, 3.75], [0.7, 3.9], [0.9, 4.08], [1, 4.18]],
};
const V_CELL_MAX: Record<Chem, number> = { LFP: 3.65, NMC: 4.2 };
export const CYCLE_LIFE: Record<Chem, number> = { LFP: 3500, NMC: 2000 }; // full cycles to 80 % SoH at 0.5C, 25 °C. ASSUMED (published ranges)
export const PACK_COST_RS_PER_KWH = 9000; // ASSUMED replacement cost

function interp(tab: [number, number][], x: number) {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++)
    if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1];
      const [x1, y1] = tab[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  return tab[tab.length - 1][1];
}
export const packOcv = (pk: PackDef, soc: number) => pk.ns * interp(OCV[pk.chem], soc);
export const packVmax = (pk: PackDef) => pk.ns * V_CELL_MAX[pk.chem];
/** pack resistance (ohm) vs temperature (Arrhenius) and state of health */
export const packR = (pk: PackDef, tC: number, soh: number) => pk.r25 * Math.exp(1500 * (1 / (tC + 273) - 1 / 298)) * (1 + 2.5 * (1 - soh));
/** BMS current limit (A): CC up to 55 % SoC, taper to 45 % at 80 %, 12 % at 95 %; temperature derating above 45 °C */
export function bmsCurrentLimit(pk: PackDef, soc: number, tC: number): number {
  const taper = soc <= 0.55 ? 1 : soc <= 0.8 ? 1 - (0.55 * (soc - 0.55)) / 0.25 : soc <= 0.95 ? 0.45 - (0.33 * (soc - 0.8)) / 0.15 : 0.12;
  const fT = tC <= 45 ? 1 : Math.max(0.4, 1 - (tC - 45) / 20);
  return pk.iMax * taper * fT;
}
/** Max DC power (kW) the car accepts now, and the current that goes with it. Includes CV limit and charger I/V limits. */
export function maxAcceptKW(pk: PackDef, soc: number, tC: number, soh: number): number {
  const ocv = packOcv(pk, soc);
  const r = packR(pk, tC, soh);
  let i = Math.min(bmsCurrentLimit(pk, soc, tC), CHARGER.iMax);
  i = Math.min(i, Math.max(0, (packVmax(pk) - ocv) / r)); // constant-voltage limit
  return ((ocv + i * r) * i) / 1000;
}
/** battery current (A) for a DC power p (kW) at the terminals: p = (OCV + I·R)·I */
export function currentForPower(pk: PackDef, soc: number, tC: number, soh: number, pKW: number) {
  const ocv = packOcv(pk, soc);
  const r = packR(pk, tC, soh);
  const i = (-ocv + Math.sqrt(ocv * ocv + 4 * r * pKW * 1000)) / (2 * r);
  return { i, r, ocv, vTerm: ocv + i * r };
}
/** chiller COP falls as the condenser sees hotter air */
export const chillerCop = (ambientC: number) => Math.max(1.5, 3.2 - 0.05 * (ambientC - 25));
/** urban consumption kWh/km incl. stop-go and air-conditioning load (ASSUMED +1.2 %/°C above 25 °C) */
export const kWhPerKm = (pk: PackDef, ambientC: number) => pk.kWhPerKm * 1.08 * (1 + 0.012 * Math.max(0, ambientC - 25));
/** degradation cost (Rs) of storing e kWh at C-rate c and pack temperature tC */
export function degradationRs(pk: PackDef, eKWh: number, cRate: number, tC: number) {
  const cycles = eKWh / (2 * pk.capKWh);
  const fC = 1 + 0.6 * Math.max(0, cRate - 0.5);
  const fT = Math.pow(2, (tC - 25) / 10);
  return (cycles * fC * fT * pk.capKWh * PACK_COST_RS_PER_KWH * 0.2) / CYCLE_LIFE[pk.chem] / 0.2;
}
