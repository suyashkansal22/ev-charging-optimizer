import { useMemo } from "react";
import type { Clock } from "../App";
import type { SimData } from "../data";
import { PLAYBACK_LABEL } from "../data";
import CityMap, { MAP } from "../components/CityMap";
import Timeline, { cutsOf } from "../components/Timeline";
import { C_BAD, C_GOOD, C_WARN, liveAt, type LiveState } from "../sim/live";
import { TARIFF, fmtClock, tariffBand } from "../sim/city";
import { V_LOW_LIMIT, type Mode, type SimEvent } from "../sim/simulate";

const BANNER: Record<Mode, { title: string; sub: string }> = {
  before: { title: "Without our system", sub: "Every driver goes to the nearest station. Chargers always run at full power." },
  after: { title: "With our system", sub: "Drivers are sent to a free charger. Charging speed is controlled so no transformer overloads." },
};

const BAND_TEXT = { night: `Night rate · ₹${TARIFF.night}/unit`, day: `Day rate · ₹${TARIFF.day}/unit`, peak: `Evening peak · ₹${TARIFF.peak}/unit` };

function Tariff({ band }: { band: keyof typeof BAND_TEXT }) {
  return (
    <span className="tariff">
      <span className={`dot ${band}`} />
      {BAND_TEXT[band]}
    </span>
  );
}

function Legend() {
  return (
    <div className="overlay legend">
      <span>
        <i style={{ background: MAP.car }} /> Car on its way
      </span>
      <span>
        <i style={{ background: C_WARN }} /> Waiting in line
      </span>
      <span>
        <i className="sq" style={{ background: MAP.slotBusy }} /> Charger in use
      </span>
      <span>
        <i style={{ background: C_BAD }} /> Left without charging
      </span>
      <span className="sep" />
      <span>Transformer load:</span>
      <span>
        <i style={{ background: C_GOOD }} /> safe
      </span>
      <span>
        <i style={{ background: C_WARN }} /> near limit
      </span>
      <span>
        <i style={{ background: C_BAD }} /> overloaded
      </span>
    </div>
  );
}

function Stat({ label, value, unit, note, bad }: { label: string; value: string | number; unit?: string; note?: string; bad?: boolean }) {
  return (
    <div className="stat">
      <div className="tl">{label}</div>
      <div className={`tv num ${bad ? "c-bad" : ""}`}>
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {note && <div className="tn">{note}</div>}
    </div>
  );
}

function RightNow({ s }: { s: LiveState }) {
  const cut = s.dtTripped.filter(Boolean).length;
  return (
    <div className="stats c2">
      <Stat label="Cars waiting in line" value={s.waitingNow} note="at all 8 stations" bad={s.waitingNow >= 8} />
      <Stat label="Longest wait now" value={Math.round(s.longestWaitNow)} unit="min" note="one driver, still waiting" bad={s.longestWaitNow >= 20} />
      <Stat label="Transformers overloaded" value={s.overloaded + cut} unit="of 8" note={cut ? `${cut} tripped: power cut` : "above 100% of rating"} bad={s.overloaded + cut > 0} />
      <Stat label="Lowest voltage" value={Math.round(s.minVolt)} unit="V" note="legal range 216–244 V" bad={s.minVolt < V_LOW_LIMIT} />
    </div>
  );
}

function Feed({ events, t }: { events: SimEvent[]; t: number }) {
  const shown = useMemo(() => {
    const past = events.filter((e) => e.t <= t);
    return past.slice(-6).reverse();
  }, [events, Math.floor(t)]);
  return (
    <div className="feed">
      {shown.length === 0 && <div className="faint" style={{ fontSize: 12.5 }}>Nothing unusual yet. Press play and watch the evening rush.</div>}
      {shown.map((e, i) => (
        <div key={`${e.t}-${i}-${e.text.slice(0, 12)}`} className={`ev ${e.kind}`}>
          <span className={`dot ${e.kind}`} />
          <div className="et num">{fmtClock(e.t)}</div>
          <div>{e.text}</div>
        </div>
      ))}
    </div>
  );
}

export default function LivePage({ data, mode, split, clock }: { data: SimData; mode: Mode; split: boolean; clock: Clock }) {
  const t = clock.t;
  const pbB = data.before.playback;
  const pbA = data.after.playback;
  const sB = useMemo(() => (split || mode === "before" ? liveAt(pbB, t) : null), [pbB, t, split, mode]);
  const sA = useMemo(() => (split || mode === "after" ? liveAt(pbA, t) : null), [pbA, t, split, mode]);
  const cutsB = useMemo(() => cutsOf(pbB.dtTripped), [pbB]);
  const cutsA = useMemo(() => cutsOf(pbA.dtTripped), [pbA]);
  const band = tariffBand(t);

  if (split && sB && sA) {
    const box = (m: Mode, s: LiveState) => {
      const over = s.overloaded + s.dtTripped.filter(Boolean).length;
      return (
        <div className="mapbox">
          <div className="mapwrap">
            <CityMap live={s} compact />
            <div className="overlay banner">
              <span className={`dot ${m}`} />
              <div className="b-title">{BANNER[m].title}</div>
            </div>
          </div>
          <div className="stats c4">
            <Stat label="Waiting in line" value={s.waitingNow} bad={m === "before" && s.waitingNow >= 8} />
            <Stat label="Overloaded" value={over} unit="of 8" bad={over > 0} />
            <Stat label="Lowest voltage" value={Math.round(s.minVolt)} unit="V" bad={s.minVolt < V_LOW_LIMIT} />
            <Stat label="Could not charge" value={s.failedSoFar} note="so far today" bad={s.failedSoFar > 0} />
          </div>
        </div>
      );
    };
    return (
      <div className="live split">
        <div className="mapcol">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 28, fontWeight: 600 }} className="num">
              {fmtClock(t)}
            </div>
            <Tariff band={band} />
            <span className="muted" style={{ fontSize: 13 }}>
              Same city · same cars · same moment. Only the charging system is different.
            </span>
          </div>
          <div className="maps2">
            {box("before", sB)}
            {box("after", sA)}
          </div>
          <Timeline clock={clock} cuts={cutsB} />
        </div>
      </div>
    );
  }

  const s = (mode === "before" ? sB : sA)!;
  const pb = mode === "before" ? pbB : pbA;
  return (
    <div className="live">
      <div className="mapcol">
        <div className="mapwrap">
          <CityMap live={s} />
          <div className="overlay banner">
            <span className={`dot ${mode}`} />
            <div>
              <div className="b-title">{BANNER[mode].title}</div>
              <div className="b-sub">{BANNER[mode].sub}</div>
            </div>
          </div>
          <Legend />
        </div>
        <Timeline clock={clock} cuts={mode === "before" ? cutsB : cutsA} />
      </div>
      <aside className="side">
        <div className="clock">
          <div className="time num">{fmtClock(t)}</div>
          <div className="date">{PLAYBACK_LABEL} (simulated)</div>
          <Tariff band={band} />
        </div>
        <section>
          <h3 className="side-h">Right now</h3>
          <RightNow s={s} />
        </section>
        <section>
          <h3 className="side-h">So far today</h3>
          <div className="rows">
            <div className="row">
              <span>Cars fully charged</span>
              <b className="num">{s.chargedSoFar}</b>
            </div>
            <div className="row">
              <span>Drivers who could not charge</span>
              <b className={`num ${s.failedSoFar > 0 ? "c-bad" : ""}`}>{s.failedSoFar}</b>
            </div>
            <div className="row">
              <span>Power cuts caused by overload</span>
              <b className={`num ${s.cutsSoFar > 0 ? "c-bad" : ""}`}>{s.cutsSoFar}</b>
            </div>
            {mode === "after" && (
              <div className="row">
                <span>Cars booked for a cheaper night slot</span>
                <b className="num">{s.booked}</b>
              </div>
            )}
            <div className="row">
              <span>City power demand now</span>
              <b className="num">
                {(s.cityKW / 1000).toFixed(2)} <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>MW</span>
              </b>
            </div>
          </div>
        </section>
        <section>
          <h3 className="side-h">What's happening</h3>
          <Feed events={pb.events} t={t} />
        </section>
      </aside>
    </div>
  );
}
