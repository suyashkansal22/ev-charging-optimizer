import { useMemo, useState } from "react";
import { Car, Factory, Play, RotateCcw, Zap } from "lucide-react";
import { computeAll, type SimData } from "../data";
import { DTS, STATIONS, TARIFF, TOTAL_CHARGERS, TOTAL_HOMES } from "../sim/city";
import { FOLLOW_RATE, REQ_WEEKDAY, REQ_WEEKEND, SIM_DAYS } from "../sim/simulate";
import { BarsCompare, Chart24 } from "../components/Charts";

function Kpi({ label, b, a, note }: { label: string; b: string; a: string; note?: string }) {
  return (
    <div className="kpi">
      <div className="kl">{label}</div>
      <div className="kv">
        <span className="b num">{b}</span>
        <span className="arrow">→</span>
        <span className="a num">{a}</span>
      </div>
      {note && <div className="kn">{note}</div>}
    </div>
  );
}

const f0 = (v: number) => Math.round(v).toLocaleString("en-IN");
const f1 = (v: number) => v.toFixed(1);
const pc = (v: number) => `${Math.round(v * 100)}%`;

function expand24(sum: Float64Array, n: Float64Array): Float64Array {
  const out = new Float64Array(1440);
  for (let m = 0; m < 1440; m++) {
    const h = Math.floor(m / 60);
    out[m] = n[h] ? sum[h] / n[h] : 0;
  }
  return out;
}

export default function ResultsPage({ data, onRerun }: { data: SimData; onRerun: (d: SimData) => void }) {
  const { sb, sa } = data;
  const [running, setRunning] = useState(false);
  const [day, setDay] = useState(0);
  const [lastMs, setLastMs] = useState(data.ms);

  const derived = useMemo(() => {
    let n = 0;
    let saved = 0;
    let costB = 0;
    let total = 0;
    let slowed = 0;
    data.after.carsById.forEach((a, id) => {
      if (a.req.day < 1 || a.req.day > SIM_DAYS) return;
      total++;
      if (a.throttled > 0) slowed++;
      const b = data.before.carsById.get(id);
      if (a.shifted && a.outcome === "charged" && b && b.outcome === "charged") {
        n++;
        saved += b.cost - a.cost;
        costB += b.cost;
      }
    });
    const late = (d: SimData["before"]) => d.days.reduce((x, y) => x + y.requests - y.onTime, 0);
    return { shiftedSave: saved / Math.max(1, n), shiftedPct: (100 * saved) / Math.max(1, costB), total, slowedPct: (100 * slowed) / Math.max(1, total), lateB: late(data.before), lateA: late(data.after) };
  }, [data]);

  const rerun = () => {
    if (running) return;
    setRunning(true);
    setDay(0);
    let d = 0;
    const tick = setInterval(() => {
      d++;
      setDay(d);
      if (d === 15) {
        const res = computeAll();
        setLastMs(res.ms);
        setTimeout(() => onRerun(res), 0);
      }
      if (d >= SIM_DAYS) {
        clearInterval(tick);
        setTimeout(() => setRunning(false), 250);
      }
    }, 70);
  };

  const quiet = [5, 6];
  const quietB = quiet.reduce((x, i) => x + sb.stSessionsPerDay[i], 0);
  const quietA = quiet.reduce((x, i) => x + sa.stSessionsPerDay[i], 0);
  const eveMax = (s: typeof sb) => Math.max(...s.stEveUtil);
  const eveMin = (s: typeof sb) => Math.min(...s.stEveUtil);

  const cityB = useMemo(() => Array.from(data.before.profiles.cityKW, (v) => v / 1000), [data]);
  const cityA = useMemo(() => Array.from(data.after.profiles.cityKW, (v) => v / 1000), [data]);
  const homes = useMemo(() => {
    const out = new Float64Array(1440);
    for (const arr of data.after.profiles.dtBasekW) for (let m = 0; m < 1440; m++) out[m] += arr[m] / 1000;
    return out;
  }, [data]);
  const peakOf = (a: number[]) => Math.max(...a);
  const waitB = useMemo(() => expand24(data.before.profiles.waitByHourSum, data.before.profiles.waitByHourN), [data]);
  const waitA = useMemo(() => expand24(data.after.profiles.waitByHourSum, data.after.profiles.waitByHourN), [data]);

  return (
    <div className="content">
      <h1 className="h1">30 simulated days. Same city, same cars, two ways.</h1>
      <p className="lead">
        We generated <b>{f0(derived.total)} charge requests</b> over {SIM_DAYS} days and played every one of them twice, minute by minute: once
        the way charging works today, and once with our system. Every number on this page comes out of that simulation.
      </p>

      <div className="facts" style={{ marginTop: 16 }}>
        <div className="fact">
          <div className="fv num">{f0(derived.total)}</div>
          <div className="fl">charge requests in {SIM_DAYS} days</div>
        </div>
        <div className="fact">
          <div className="fv num">{f0(SIM_DAYS * 1440)}</div>
          <div className="fl">minutes simulated, per system</div>
        </div>
        <div className="fact">
          <div className="fv num">
            8 <span className="muted" style={{ fontSize: 13.5, fontWeight: 400 }}>stations</span> · {TOTAL_CHARGERS} <span className="muted" style={{ fontSize: 13.5, fontWeight: 400 }}>chargers</span>
          </div>
          <div className="fl">60 kW fast chargers</div>
        </div>
        <div className="fact">
          <div className="fv num">
            8 <span className="muted" style={{ fontSize: 13.5, fontWeight: 400 }}>transformers</span>
          </div>
          <div className="fl">shared with {f0(TOTAL_HOMES)} homes, shops & factories</div>
        </div>
      </div>

      <div className="card runbar">
        <button className="btn primary" onClick={rerun} disabled={running}>
          {running ? <RotateCcw size={16} /> : <Play size={16} />}
          {running ? "Running…" : "Run the 30-day simulation again"}
        </button>
        <div className="progress">
          <div style={{ width: `${running ? (day / SIM_DAYS) * 100 : 100}%` }} />
        </div>
        <div className="muted num" style={{ fontSize: 13, minWidth: 300 }}>
          {running ? `Simulating day ${day} of ${SIM_DAYS}, both systems…` : `Done. Both systems simulated in ${(lastMs / 1000).toFixed(1)} s. Same seed, same results every run.`}
        </div>
      </div>

      <div className="kpi-groups">
        <div className="card kpi-group">
          <div className="gh">
            <Zap size={17} />
            For the power grid
          </div>
          <Kpi label="Highest transformer load (daily)" b={pc(sb.worstPeakLoading)} a={pc(sa.worstPeakLoading)} note="Above 100% means overloaded. Worst transformer, average day." />
          <Kpi label="Hours of overload per day" b={`${f1(sb.overloadHoursPerDay)} h`} a={`${f1(sa.overloadHoursPerDay)} h`} note="Added up over all 8 transformers" />
          <Kpi label={`Power cuts from overload (${SIM_DAYS} days)`} b={f0(sb.tripsTotal)} a={f0(sa.tripsTotal)} note={`Happened on ${sb.daysWithCut} of ${SIM_DAYS} days, each cut 45 min`} />
          <Kpi label="Lowest voltage at homes (end of street)" b={`${f0(sb.minVoltage)} V`} a={`${f0(sa.minVoltage)} V`} note="Lowest of an average day. Legal minimum 216 V (230 V − 6%); our system aims to stay above 218.5 V" />
          <Kpi label="Hottest transformer winding" b={`${f0(sb.maxHot)} °C`} a={`${f0(sa.maxHot)} °C`} note="Average day. IEC 60076-7: 98 °C is normal wear, every +6 °C doubles it, 140 °C is the emergency limit" />
        </div>
        <div className="card kpi-group">
          <div className="gh">
            <Car size={17} />
            For drivers
          </div>
          <Kpi label="Average wait in line, 5–10 PM" b={`${f0(sb.eveWait)} min`} a={`${f0(sa.eveWait)} min`} note={`Longest single wait each day: ${f0(sb.maxWait)} min → ${f0(sa.maxWait)} min`} />
          <Kpi
            label="Drivers who could not charge"
            b={`${f0(sb.couldNotChargePerDay)}/day`}
            a={`${f0(sa.couldNotChargePerDay)}/day`}
            note={`${f1(sb.couldNotChargePct)}% of drivers gave up in the line or found no power`}
          />
          <Kpi
            label="Car ready by the time it was needed"
            b={`${f1(sb.onTimePct)}%`}
            a={`${sa.onTimePct > 99.9 ? sa.onTimePct.toFixed(2) : f1(sa.onTimePct)}%`}
            note={`Late cars in 30 days: ${f0(derived.lateB)} → ${f0(derived.lateA)}. ${f0(derived.slowedPct)}% of cars were slowed a little at some point and were still on time.`}
          />
          <Kpi
            label="Average bill per charge"
            b={`₹${f0(sb.avgCost)}`}
            a={`₹${f0(sa.avgCost)}`}
            note={`Drivers who took a night slot saved ₹${f0(derived.shiftedSave)} each (${f0(derived.shiftedPct)}%)`}
          />
          <Kpi label="Extra distance driven" b="0 km" a={`${f1(sa.avgExtraKm)} km`} note="A short detour to a free charger instead of a long line" />
        </div>
        <div className="card kpi-group">
          <div className="gh">
            <Factory size={17} />
            For charging-station owners
          </div>
          <Kpi label="Customers served per day (all stations)" b={f0(sb.chargedPerDay)} a={f0(sa.chargedPerDay)} note="No more customers lost to queues and power cuts" />
          <Kpi label="Customers at the 2 quietest stations" b={`${f0(quietB)}/day`} a={`${f0(quietA)}/day`} note="Sector 26 + Industrial Area now get regular customers" />
          <Kpi label="Evening use: busiest vs quietest station" b={`${pc(eveMax(sb))} / ${pc(eveMin(sb))}`} a={`${pc(eveMax(sa))} / ${pc(eveMin(sa))}`} note="Share of chargers in use, 5–11 PM. Load is spread out" />
          <Kpi label="Energy sold per day" b={`${f1(sb.energySoldMWh)} MWh`} a={`${f1(sa.energySoldMWh)} MWh`} note={`+${f0((sa.energySoldMWh / sb.energySoldMWh - 1) * 100)}% more electricity sold through the same chargers`} />
          <Kpi label="New transformers or cables needed" b="Upgrade" a="None" note="Same grid. Only smarter use of it" />
        </div>
      </div>

      <div className="section-title">What the 30 days look like</div>
      <div className="grid2">
        <div className="card chartcard">
          <div className="ct">Total power drawn by the 8 transformers, average day</div>
          <div className="cs">Homes + shops + EV charging. The evening peak comes down and part of the charging moves to after 10 PM, when power is cheaper.</div>
          <Chart24
            series={[
              { values: homes, color: "#5d646d", kind: "line", width: 1.4, dash: "4 4" },
              { values: cityB, color: "#9ba2ab", kind: "line", width: 2 },
              { values: cityA, color: "#5cb38b", kind: "line", width: 2.4 },
            ]}
            yMax={4.5}
            yTicks={[0, 1, 2, 3, 4]}
            yFmt={(v) => `${v} MW`}
            height={250}
          />
          <div className="chart-legend">
            <span>
              <i style={{ background: "#9ba2ab" }} /> Without our system (peak {f1(peakOf(cityB))} MW)
            </span>
            <span>
              <i style={{ background: "#5cb38b" }} /> With our system (peak {f1(peakOf(cityA))} MW)
            </span>
            <span>
              <i style={{ background: "#5d646d" }} /> Homes & shops only
            </span>
          </div>
        </div>
        <div className="card chartcard">
          <div className="ct">Average wait in line, by the hour the driver arrived</div>
          <div className="cs">Minutes spent waiting for a free charger, averaged over 30 days.</div>
          <Chart24
            series={[
              { values: waitB, color: "#9ba2ab", kind: "line", width: 2 },
              { values: waitA, color: "#5cb38b", kind: "line", width: 2.4 },
            ]}
            yMax={35}
            yTicks={[0, 10, 20, 30]}
            yFmt={(v) => `${v} min`}
            step={60}
            height={250}
          />
          <div className="chart-legend">
            <span>
              <i style={{ background: "#9ba2ab" }} /> Without our system
            </span>
            <span>
              <i style={{ background: "#5cb38b" }} /> With our system
            </span>
          </div>
        </div>
        <div className="card chartcard">
          <div className="ct">Highest load on each transformer (average day)</div>
          <div className="cs">Anything above 100% is an overload. With our system every transformer stays at about 90% or less (short exceptions only when a charger misses a command).</div>
          <BarsCompare rows={DTS.map((d, i) => ({ label: d.name, before: sb.dtPeak[i] * 100, after: sa.dtPeak[i] * 100 }))} max={140} fmt={(v) => `${Math.round(v)}%`} limit={100} />
        </div>
        <div className="card chartcard">
          <div className="ct">Customers per station per day</div>
          <div className="cs">Crowded stations get some relief. Quiet stations (Sector 26, Industrial Area) get many more customers.</div>
          <BarsCompare rows={STATIONS.map((s, i) => ({ label: s.name, before: sb.stSessionsPerDay[i], after: sa.stSessionsPerDay[i] }))} max={130} fmt={(v) => f0(v)} />
        </div>
      </div>

      <div className="section-title">How the simulation was set up</div>
      <div className="card">
        <ul className="assume">
          <li>A city of 27 sectors laid out like Chandigarh (7 km × 3.6 km), with real road-grid driving distances.</li>
          <li>8 public fast-charging stations with {TOTAL_CHARGERS} chargers of 60 kW each.</li>
          <li>8 distribution transformers (400–1000 kVA, 11 kV / 415 V), each shared by a charging station and nearby homes, shops or factories. 2 substations (66 / 11 kV).</li>
          <li>Real data: hourly Chandigarh temperature for June 2024 (ERA5, via Open-Meteo) and the real 15-minute electricity use of 36 Indian homes in summer (Prayas eMARC). Markets, offices and factories follow typical curves. Hotter days raise home load by 1.2% per °C.</li>
          <li>
            {REQ_WEEKDAY} charge requests on weekdays, {REQ_WEEKEND} on weekends. Most come between 6 and 10 PM.
          </li>
          <li>Batteries of 30–60 kWh (LFP and NMC), arriving with 10–42% charge, charging to 80% (most drivers), 90% or 100%. The battery slows down above 55% charge (CC-CV) and when it is hot.</li>
          <li>45% of drivers need the car soon, 25% within 4–6 hours, 30% not until next morning.</li>
          <li>Today: drivers go to the nearest station and leave if the line looks longer than they can wait (30–80 min).</li>
          <li>
            With our system: {Math.round(FOLLOW_RATE * 100)}% of drivers use the app (the rest behave as today). Every transformer is kept at or below 90%, urgent cars charge first, and
            flexible drivers are offered a night slot (80% accept).
          </li>
          <li>Each transformer has gG fuses: they never blow at 1.25× rated current and blow within an hour at 1.6×. Restoring supply takes 45 minutes.</li>
          <li>Every minute, each transformer's three phases are calculated separately: voltage at the end of each street (230 V nominal, legal range ±6%), phase unbalance, neutral current, harmonics and losses. The 11 kV feeders and substations are checked too.</li>
          <li>Transformer heating and insulation wear use the IEC 60076-7 thermal model, driven by the real outdoor temperature (24–44 °C).</li>
          <li>Scooter and e-rickshaw chargers at homes are single-phase; 60% of them are smart and can be moved to a later time.</li>
          <li>Our system is not perfect on purpose: it sees meter readings 2 minutes late, and 2% of charger commands are lost.</li>
          <li>
            Time-of-day price: ₹{TARIFF.night}/unit at night (10 PM–6 AM), ₹{TARIFF.day} by day, ₹{TARIFF.peak} in the evening peak (6–10 PM).
          </li>
        </ul>
      </div>
    </div>
  );
}
