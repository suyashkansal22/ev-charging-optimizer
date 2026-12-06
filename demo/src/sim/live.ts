// What is happening in the city at one moment of the playback day.
import { STATIONS, DTS, pointAlong, type Pt } from "./city";
import type { CarRun, Playback } from "./simulate";

export interface LiveState {
  t: number;
  driving: { id: number; p: Pt }[];
  queued: CarRun[][];
  charging: number[];
  leaving: { id: number; station: number; age: number }[];
  booked: number;
  chargedSoFar: number;
  failedSoFar: number;
  waitingNow: number;
  longestWaitNow: number;
  dtLoading: number[];
  dtTripped: boolean[];
  dtVolt: number[];
  dtHot: number[];
  dtEV: number[];
  dtBase: number[];
  overloaded: number;
  cutsSoFar: number;
  cityKW: number;
  evKW: number;
  minVolt: number;
}

export function liveAt(pb: Playback, t: number): LiveState {
  const dayStart = pb.day * 1440;
  const absT = dayStart + t;
  const m = Math.max(0, Math.min(1439, Math.floor(t)));
  const driving: LiveState["driving"] = [];
  const queued: CarRun[][] = STATIONS.map(() => []);
  const charging = STATIONS.map(() => 0);
  const leaving: LiveState["leaving"] = [];
  let booked = 0;
  let chargedSoFar = 0;
  let failedSoFar = 0;

  for (const c of pb.cars) {
    if (c.outcome === "declined") {
      if (c.endT >= dayStart && c.endT <= absT) failedSoFar++;
      continue;
    }
    if (absT < c.departT) {
      if (c.shifted && absT >= c.req.t) booked++;
      continue;
    }
    if (absT < c.arriveT) {
      if (c.path) driving.push({ id: c.req.id, p: pointAlong(c.path, (absT - c.departT) / Math.max(1, c.arriveT - c.departT)) });
      continue;
    }
    if (c.outcome === "gaveup" || c.outcome === "nopower") {
      if (c.endT >= dayStart && c.endT <= absT) failedSoFar++;
      if (absT < c.arriveT + 5) leaving.push({ id: c.req.id, station: c.station, age: absT - c.arriveT });
      continue;
    }
    if (c.startT < 0 || absT < c.startT) {
      queued[c.station].push(c);
      continue;
    }
    if (c.endT < 0 || absT < c.endT) {
      charging[c.station]++;
      continue;
    }
    if (c.endT >= dayStart) chargedSoFar++;
  }
  for (const q of queued) q.sort((a, b) => a.arriveT - b.arriveT);

  let waitingNow = 0;
  let longestWaitNow = 0;
  for (const q of queued) {
    waitingNow += q.length;
    for (const c of q) longestWaitNow = Math.max(longestWaitNow, absT - c.arriveT);
  }

  const dtLoading = DTS.map((_, i) => pb.dtLoading[i][m]);
  const dtTripped = DTS.map((_, i) => pb.dtTripped[i][m] === 1);
  const dtVolt = DTS.map((_, i) => pb.dtVolt[i][m]);
  let cutsSoFar = 0;
  for (let i = 0; i < DTS.length; i++) {
    const a = pb.dtTripped[i];
    for (let k = 0; k <= m; k++) if (a[k] === 1 && (k === 0 || a[k - 1] === 0)) cutsSoFar++;
  }
  let minVolt = 999;
  dtVolt.forEach((v, i) => {
    if (!dtTripped[i] && v < minVolt) minVolt = v;
  });

  return {
    t,
    driving,
    queued,
    charging,
    leaving,
    booked,
    chargedSoFar,
    failedSoFar,
    waitingNow,
    longestWaitNow,
    dtLoading,
    dtTripped,
    dtVolt,
    dtHot: DTS.map((_, i) => pb.dtHot[i][m]),
    dtEV: DTS.map((_, i) => pb.dtEVkW[i][m]),
    dtBase: DTS.map((_, i) => pb.dtBasekW[i][m]),
    overloaded: dtLoading.filter((k, i) => k > 1.0 && !dtTripped[i]).length,
    cutsSoFar,
    cityKW: pb.cityKW[m],
    evKW: pb.evKW[m],
    minVolt,
  };
}

// Colour only ever means state: red = problem, amber = close to the limit, green = safe.
export const C_BAD = "#e0675e";
export const C_WARN = "#d3a052";
export const C_GOOD = "#5cb38b";
export const C_NEUTRAL = "#8b929b";

export function loadColor(K: number, tripped = false): string {
  if (tripped || K > 1.0) return C_BAD;
  if (K > 0.905) return C_WARN;
  return C_GOOD;
}

/** Like loadColor, but quiet grey while the transformer is safe, so only problems draw the eye. */
export function stateColor(K: number, tripped = false): string {
  if (tripped || K > 1.0) return C_BAD;
  if (K > 0.905) return C_WARN;
  return C_NEUTRAL;
}

export function loadWord(K: number, tripped = false): string {
  if (tripped) return "Power cut";
  if (K > 1.15) return "Danger";
  if (K > 1.0) return "Overloaded";
  if (K > 0.905) return "Near limit";
  return "Safe";
}
