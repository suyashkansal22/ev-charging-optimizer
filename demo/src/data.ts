import { runSim, summarize, type ModeResult, type Summary } from "./sim/simulate";

export interface SimData {
  before: ModeResult;
  after: ModeResult;
  sb: Summary;
  sa: Summary;
  ms: number;
}

/** Runs the full 30-day simulation twice (same cars, two ways). ~1 second. */
export function computeAll(): SimData {
  const t0 = performance.now();
  const before = runSim("before");
  const after = runSim("after");
  return { before, after, sb: summarize(before), sa: summarize(after), ms: performance.now() - t0 };
}

export const PLAYBACK_LABEL = "Tuesday · Day 8 of 30";
