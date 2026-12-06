import { useMemo, useState } from "react";
import { BatteryMedium, MapPin, SignalHigh, Zap } from "lucide-react";
import type { SimData } from "../data";
import { DTS, STATIONS, TARIFF, fmtClock } from "../sim/city";
import { PLAYBACK_DAY, type CarRun } from "../sim/simulate";

interface Story {
  key: string;
  name: string;
  tag: string;
  b: CarRun;
  a: CarRun;
}

const fmtDur = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = Math.round(m % 60);
  return h ? `${h} h ${mm} min` : `${mm} min`;
};
const rs = (v: number) => `₹${Math.round(v)}`;
const pct = (c: CarRun) => Math.round(c.req.soc0 * 100);

function pickStories(data: SimData): Story[] {
  const pairs: { b: CarRun; a: CarRun }[] = [];
  data.before.carsById.forEach((b, id) => {
    if (b.req.day !== PLAYBACK_DAY) return;
    const a = data.after.carsById.get(id);
    if (a) pairs.push({ b, a });
  });
  const mod = (c: CarRun) => c.req.t % 1440;
  const waitOf = (c: CarRun) => c.startT - c.arriveT;
  const out: Story[] = [];

  const urgent = pairs
    .filter(
      ({ b, a }) =>
        b.req.cls === "urgent" &&
        b.req.follows &&
        b.outcome === "charged" &&
        a.outcome === "charged" &&
        a.station !== b.station &&
        waitOf(b) >= 25 &&
        waitOf(a) <= 3 &&
        mod(b) >= 18 * 60 + 30 &&
        mod(b) <= 20 * 60,
    )
    .sort((x, y) => Math.abs(waitOf(x.b) - 38) - Math.abs(waitOf(y.b) - 38));
  if (urgent[0]) out.push({ key: "aman", name: "Aman", tag: "Needs his car back soon", ...urgent[0] });

  const night = pairs
    .filter(
      ({ b, a }) =>
        b.req.cls === "overnight" &&
        a.shifted &&
        b.outcome === "charged" &&
        a.outcome === "charged" &&
        waitOf(b) >= 15 &&
        mod(b) >= 18 * 60 + 30 &&
        mod(b) <= 20 * 60 + 30 &&
        (a.departT % 1440 >= 22 * 60 || a.departT % 1440 <= 30), // a night slot at a normal hour
    )
    .sort((x, y) => Math.abs(waitOf(x.b) - 30) - Math.abs(waitOf(y.b) - 30));
  if (night[0]) out.push({ key: "priya", name: "Priya", tag: "Doesn't need her car till morning", ...night[0] });

  const failed = pairs
    .filter(({ b, a }) => (b.outcome === "nopower" || b.outcome === "gaveup") && a.outcome === "charged" && b.req.follows && mod(b) >= 18 * 60)
    .sort((x, y) => (x.b.outcome === "nopower" ? 0 : 1) - (y.b.outcome === "nopower" ? 0 : 1) || mod(x.b) - mod(y.b));
  if (failed[0]) out.push({ key: "rohit", name: "Rohit", tag: failed[0].b.outcome === "nopower" ? "Caught in a power cut" : "Gave up in the queue", ...failed[0] });
  return out;
}

interface Step {
  t: string;
  text: string;
  sub?: string;
  tone?: "bad" | "good";
}

function beforeSteps(c: CarRun, loadAt: (dt: number, abs: number) => number): Step[] {
  const st = STATIONS[c.station];
  const steps: Step[] = [
    { t: fmtClock(c.req.t), text: `Battery at ${pct(c)}%. Needs the car again by ${c.req.cls === "overnight" ? "the morning" : fmtClock(c.req.needBy)}.`, sub: `Drives to the nearest station, ${st.name}.` },
  ];
  if (c.outcome === "nopower") {
    steps.push({
      t: fmtClock(c.arriveT),
      text: `Reaches ${st.name} station. It is completely dark.`,
      sub: `Transformer ${DTS[st.dt].id} was overloaded and its fuse blew. Power cut in ${DTS[st.dt].area}.`,
      tone: "bad",
    });
    steps.push({ t: fmtClock(c.arriveT + 2), text: `Goes home with ${pct(c)}% battery. No charge at all.`, sub: "Tomorrow's trip is now a problem.", tone: "bad" });
    return steps;
  }
  if (c.outcome === "gaveup") {
    steps.push({ t: fmtClock(c.arriveT), text: `Reaches ${st.name} station: ${c.queueAhead} cars already in line.`, sub: "No way to know how long it will take.", tone: "bad" });
    steps.push({ t: fmtClock(c.arriveT + 2), text: `Gives up and leaves with ${pct(c)}% battery.`, tone: "bad" });
    return steps;
  }
  const w = c.startT - c.arriveT;
  const K = loadAt(st.dt, c.startT);
  steps.push({
    t: fmtClock(c.arriveT),
    text: c.queueAhead > 0 ? `Reaches the station after ${c.dist.toFixed(1)} km. All ${st.chargers} chargers busy, ${c.queueAhead} cars already in line.` : `Reaches the station after ${c.dist.toFixed(1)} km. All ${st.chargers} chargers busy.`,
    sub: "No way to know how long it will take.",
    tone: "bad",
  });
  steps.push({
    t: fmtClock(c.startT),
    text: `Finally gets a charger after waiting ${w} min.`,
    sub: K > 1 ? `The local transformer is at ${Math.round(K * 100)}%, overloaded.` : undefined,
    tone: "bad",
  });
  steps.push({ t: fmtClock(c.endT), text: `Charged to 80%. Pays ${rs(c.cost)}.`, sub: `Mostly at the evening peak price (₹${TARIFF.peak}/unit).` });
  return steps;
}

function afterSteps(c: CarRun, near: string): Step[] {
  const st = STATIONS[c.station];
  const steps: Step[] = [{ t: fmtClock(c.req.t), text: `Opens the SmartCharge app. Battery ${pct(c)}%.` }];
  if (c.shifted) {
    steps.push({
      t: fmtClock(c.req.t),
      text: `App: "You don't need the car till ${c.req.cls === "overnight" ? "morning" : fmtClock(c.req.needBy)}. Charge tonight at ${fmtClock(c.departT)} at ₹${TARIFF.night}/unit?"`,
      sub: "Taps Book. Stays home and eats dinner.",
      tone: "good",
    });
    steps.push({ t: fmtClock(c.arriveT), text: `Reaches ${st.name} station on empty night roads.`, sub: `Charger is free, waits ${c.startT - c.arriveT} min.`, tone: "good" });
  } else {
    steps.push({
      t: fmtClock(c.req.t),
      text: `App: "Go to ${st.name}, ${c.dist.toFixed(1)} km. A charger will be free when you arrive."`,
      sub: `Skips the long line at ${near}.`,
      tone: "good",
    });
    steps.push({ t: fmtClock(c.arriveT), text: `Arrives and plugs in. Waits ${c.startT - c.arriveT} min.`, tone: "good" });
  }
  steps.push({ t: fmtClock(c.endT), text: `Charged to 80%. Pays ${rs(c.cost)}.`, sub: "The local transformer stayed below 90% the whole time." });
  return steps;
}

function Steps({ steps }: { steps: Step[] }) {
  return (
    <div className="steps">
      {steps.map((s, i) => (
        <div className="step" key={i}>
          <div className="st num">{s.t}</div>
          <div className={`sd ${s.tone ?? ""}`}>
            {s.text}
            {s.sub && <small>{s.sub}</small>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Phone({ s }: { s: Story }) {
  const { a, b } = s;
  const st = STATIONS[a.station];
  const near = STATIONS[b.req.nearest];
  const range = Math.round(a.req.cap * a.req.soc0 * 6.5);
  const travelMin = Math.max(2, a.arriveT - a.departT);
  const nowCost = a.req.energy * TARIFF.peak;
  return (
    <div className="phone">
      <div className="screen">
        <div className="ph-status">
          <span className="num">{fmtClock(a.req.t, false)}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            5G <SignalHigh size={13} />
          </span>
        </div>
        <div className="ph-head">
          <div className="ph-logo">
            <Zap size={16} />
          </div>
          <div>
            <div style={{ fontWeight: 600 }}>SmartCharge</div>
            <div className="muted" style={{ fontSize: 11.5 }}>Hi {s.name}</div>
          </div>
        </div>
        <div className="ph-body">
          <div className="ph-batt">
            <div>
              <div className="muted" style={{ fontSize: 11 }}>
                {a.req.plate}
              </div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>
                {pct(a)}% · about {range} km left
              </div>
            </div>
            <BatteryMedium size={24} color={pct(a) < 25 ? "#e0675e" : "#d3a052"} />
          </div>
          {a.shifted ? (
            <>
              <div className="ph-card best">
                <div className="pt">Cheapest, as you're not in a hurry</div>
                <div className="pn">Charge tonight at {fmtClock(a.departT)}</div>
                <div className="ph-grid">
                  <div>
                    <span>Price</span>₹{TARIFF.night}/unit (night)
                  </div>
                  <div>
                    <span>You pay</span>
                    {rs(a.cost)}
                  </div>
                  <div>
                    <span>Ready by</span>
                    {fmtClock(a.endT)}
                  </div>
                  <div>
                    <span>You save</span>
                    <b>{rs(nowCost - a.cost)}</b>
                  </div>
                </div>
                <button className="ph-btn">Book tonight's slot</button>
              </div>
              <div className="ph-card">
                <div className="pt dim">Charge now instead</div>
                <div className="pn" style={{ fontSize: 14 }}>
                  ₹{TARIFF.peak}/unit · about {rs(nowCost)}
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                  Evening peak: stations busy, grid under stress
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="ph-card best">
                <div className="pt">Best for you right now</div>
                <div className="pn">
                  <MapPin size={14} style={{ verticalAlign: -2 }} /> {st.name} station
                </div>
                <div className="ph-grid">
                  <div>
                    <span>Distance</span>
                    {a.dist.toFixed(1)} km · {travelMin} min
                  </div>
                  <div>
                    <span>Wait on arrival</span>
                    {a.startT - a.arriveT <= 1 ? "None" : `${a.startT - a.arriveT} min`}
                  </div>
                  <div>
                    <span>Ready by</span>
                    {fmtClock(a.endT)}
                  </div>
                  <div>
                    <span>Cost</span>
                    {rs(a.cost)}
                  </div>
                </div>
                <button className="ph-btn">Reserve charger &amp; go</button>
              </div>
              <div className="ph-card">
                <div className="pt warn">Nearest, but avoid right now</div>
                <div className="pn" style={{ fontSize: 14 }}>
                  {near.name} · {b.req.dists[b.req.nearest].toFixed(1)} km
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                  {b.outcome === "nopower" ? "Power cut in this area" : `Long line: about ${Math.max(10, b.startT - b.arriveT)} min wait`}
                </div>
              </div>
            </>
          )}
          <div className="faint" style={{ fontSize: 11, marginTop: "auto", textAlign: "center" }}>
            Every plan is checked against the local transformer's spare capacity.
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DriverPage({ data }: { data: SimData }) {
  const stories = useMemo(() => pickStories(data), [data]);
  const [key, setKey] = useState(stories[0]?.key ?? "");
  const s = stories.find((x) => x.key === key) ?? stories[0];
  if (!s) return <div className="content">No matching driver found.</div>;
  const loadAt = (dt: number, abs: number) => {
    const m = abs - data.before.playback.day * 1440;
    return m >= 0 && m < 1440 ? data.before.playback.dtLoading[dt][m] : 0;
  };
  const b = s.b;
  const a = s.a;
  const bWait = b.outcome === "charged" ? b.startT - b.arriveT : null;
  const aWait = a.startT - a.arriveT;
  const bTotal = b.outcome === "charged" ? b.endT - b.req.t : null;
  return (
    <div className="content">
      <h1 className="h1">What changes for the driver</h1>
      <p className="lead">
        Three real drivers from our simulated Tuesday. Same person, same car, same evening, lived twice: once the way charging works today, once with our system.
      </p>
      <div className="drivers-pick">
        {stories.map((x) => (
          <button key={x.key} className={`pickbtn ${x.key === s.key ? "on" : ""}`} onClick={() => setKey(x.key)}>
            <b>
              {x.name} · {fmtClock(x.b.req.t)}
            </b>
            <span>
              {x.tag} · battery {pct(x.b)}%
            </span>
          </button>
        ))}
      </div>
      <div className="story">
        <div className="card storycard">
          <div className="sh">
            <span className="dot before" />
            Without our system
          </div>
          <Steps steps={beforeSteps(b, loadAt)} />
          <div className="sumrow">
            <div>
              <b className={`num ${bWait !== null && bWait >= 15 ? "c-bad" : ""}`}>{bWait === null ? "–" : `${bWait} min`}</b>
              <span>waiting in line</span>
            </div>
            <div>
              <b className={`num ${bTotal === null ? "c-bad" : ""}`}>{bTotal === null ? "No charge" : fmtDur(bTotal)}</b>
              <span>total time</span>
            </div>
            <div>
              <b className="num">{b.outcome === "charged" ? rs(b.cost) : "₹0"}</b>
              <span>{b.outcome === "charged" ? "paid" : "car not ready"}</span>
            </div>
          </div>
        </div>
        <Phone s={s} />
        <div className="card storycard">
          <div className="sh">
            <span className="dot after" />
            With our system
          </div>
          <Steps steps={afterSteps(a, STATIONS[b.req.nearest].name)} />
          <div className="sumrow">
            <div>
              <b className="c-good num">{aWait} min</b>
              <span>waiting in line</span>
            </div>
            <div>
              <b className="c-good num">{a.shifted ? "Ready" : fmtDur(a.endT - a.req.t)}</b>
              <span>{a.shifted ? `by ${fmtClock(a.endT)}` : "total time"}</span>
            </div>
            <div>
              <b className="c-good num">{rs(a.cost)}</b>
              <span>{b.outcome === "charged" && b.cost > a.cost ? `saved ${rs(b.cost - a.cost)}` : "paid"}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
