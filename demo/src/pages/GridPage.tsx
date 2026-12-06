import { useMemo, useState } from "react";
import type { Clock } from "../App";
import type { SimData } from "../data";
import { PLAYBACK_LABEL } from "../data";
import { DTS, STATIONS, SUBSTATIONS, fmtClock } from "../sim/city";
import { C_BAD, C_GOOD, C_WARN, liveAt, loadWord, stateColor } from "../sim/live";
import { PF, SMART_CAP, V_LOW_LIMIT, type Mode, type Playback } from "../sim/simulate";
import { Chart24 } from "../components/Charts";
import Timeline, { cutsOf } from "../components/Timeline";

const BUS = "#a7aeb6";
const WIRE = "#8b929b";
const ORDER: Record<number, number[]> = { 0: [4, 2, 5, 6], 1: [7, 0, 1, 3] };
const SS_X = [330, 910];
const OFF = [-210, -70, 70, 210];

function House({ x, y, c }: { x: number; y: number; c: string }) {
  return <path d={`M ${x - 8} ${y + 7} V ${y} L ${x} ${y - 7} L ${x + 8} ${y} V ${y + 7} Z`} fill="none" stroke={c} strokeWidth={1.6} strokeLinejoin="round" />;
}
function Plug({ x, y, c }: { x: number; y: number; c: string }) {
  return (
    <g>
      <rect x={x - 7} y={y - 8} width={14} height={16} rx={3} fill="none" stroke={c} strokeWidth={1.6} />
      <path d={`M ${x + 1} ${y - 5} L ${x - 3} ${y + 1} L ${x} ${y + 1} L ${x - 1} ${y + 5} L ${x + 3} ${y - 1} L ${x} ${y - 1} Z`} fill={c} />
    </g>
  );
}

function SingleLine({ pb, t, selected, onSelect }: { pb: Playback; t: number; selected: number; onSelect: (i: number) => void }) {
  const s = liveAt(pb, t);
  return (
    <svg viewBox="0 0 1240 560">
      <text x={60} y={30} fill="#c3c8ce" fontSize={12.5} fontWeight={600}>
        66 kV grid supply
      </text>
      <text x={178} y={30} fill="#80878f" fontSize={11.5}>
        from the state transmission network
      </text>
      <line x1={60} x2={1180} y1={46} y2={46} stroke={BUS} strokeWidth={3.5} strokeLinecap="round" />
      {SUBSTATIONS.map((ss, si) => {
        const cx = SS_X[si];
        const mw = ORDER[si].reduce((a, i) => a + (s.dtTripped[i] ? 0 : s.dtBase[i] + s.dtEV[i]), 0) / 1000;
        return (
          <g key={ss.id}>
            <line x1={cx} x2={cx} y1={46} y2={74} stroke={BUS} strokeWidth={2} />
            <rect x={cx - 7} y={74} width={14} height={14} fill="#15181c" stroke={BUS} strokeWidth={1.5} />
            <line x1={cx} x2={cx} y1={88} y2={96} stroke={BUS} strokeWidth={2} />
            <circle cx={cx} cy={112} r={16} fill="none" stroke={BUS} strokeWidth={1.8} />
            <circle cx={cx} cy={134} r={16} fill="none" stroke={BUS} strokeWidth={1.8} />
            <line x1={cx} x2={cx} y1={150} y2={172} stroke={WIRE} strokeWidth={2} />
            <text x={cx + 30} y={110} fill="#e3e6ea" fontSize={14} fontWeight={600}>
              {ss.name}
            </text>
            <text x={cx + 30} y={127} fill="#9ba2ab" fontSize={11.5}>
              66 kV → 11 kV · {ss.mva} MVA
            </text>
            <text x={cx + 30} y={145} fill="#c3c8ce" fontSize={12} className="num">
              Supplying {mw.toFixed(2)} MW now
            </text>
            <line x1={cx - 250} x2={cx + 250} y1={172} y2={172} stroke={WIRE} strokeWidth={3} strokeLinecap="round" />
            <text x={cx - 250} y={164} fill="#80878f" fontSize={10.5}>
              11 kV bus
            </text>
            {ORDER[si].map((i, k) => {
              const d = DTS[i];
              const x = cx + OFF[k];
              const K = s.dtLoading[i];
              const tr = s.dtTripped[i];
              const c = stateColor(K, tr);
              const over = tr || K > 1;
              const word = loadWord(K, tr);
              const wordCol = over ? C_BAD : K > 0.905 ? C_WARN : C_GOOD;
              const sel = selected === i;
              const v = s.dtVolt[i];
              return (
                <g key={d.id} className="dtcard" onClick={() => onSelect(i)}>
                  <line x1={x} x2={x} y1={172} y2={196} stroke={WIRE} strokeWidth={1.6} />
                  <rect x={x - 5} y={196} width={10} height={10} fill={tr ? C_BAD : "#15181c"} stroke={tr ? C_BAD : WIRE} strokeWidth={1.3} />
                  <line x1={x} x2={x} y1={206} y2={228} stroke={c} strokeWidth={1.6} />
                  <circle cx={x} cy={239} r={11} fill="none" stroke={c} strokeWidth={1.6} />
                  <circle cx={x} cy={255} r={11} fill="none" stroke={c} strokeWidth={1.6} />
                  <text x={x + 17} y={251} fill="#80878f" fontSize={10}>
                    11 kV / 415 V
                  </text>
                  <line x1={x} x2={x} y1={266} y2={284} stroke={c} strokeWidth={1.6} strokeDasharray={tr ? "3 3" : undefined} />
                  <line x1={x - 30} x2={x + 30} y1={284} y2={284} stroke={c} strokeWidth={2} strokeDasharray={tr ? "3 3" : undefined} />
                  <line x1={x - 24} x2={x - 24} y1={284} y2={296} stroke={c} strokeWidth={1.3} />
                  <line x1={x + 24} x2={x + 24} y1={284} y2={296} stroke={c} strokeWidth={1.3} />
                  <House x={x - 24} y={305} c={tr ? "#6e3631" : "#9ba2ab"} />
                  <Plug x={x + 24} y={305} c={tr ? "#6e3631" : "#9ba2ab"} />
                  <text x={x - 24} y={326} textAnchor="middle" fill="#80878f" fontSize={9.5}>
                    Homes
                  </text>
                  <text x={x + 24} y={326} textAnchor="middle" fill="#80878f" fontSize={9.5}>
                    Chargers
                  </text>

                  <rect className="dtbg" x={x - 66} y={338} width={132} height={206} rx={8} fill={sel ? "#1b1f24" : "#15181c"} stroke={sel ? "#9ba2ab" : over ? "#7a3833" : "#2a2f35"} strokeWidth={sel ? 1.5 : 1} />
                  <text x={x} y={359} textAnchor="middle" fill="#e3e6ea" fontSize={13} fontWeight={600}>
                    {d.id} · {d.area}
                  </text>
                  <text x={x} y={374} textAnchor="middle" fill="#80878f" fontSize={10.5}>
                    {d.ratingKVA} kVA · {STATIONS[i].chargers} chargers
                  </text>
                  <text x={x} y={408} textAnchor="middle" fill={over ? C_BAD : K > 0.905 ? C_WARN : "#e3e6ea"} fontSize={tr ? 19 : 28} fontWeight={600} className="num">
                    {tr ? "No power" : `${Math.round(K * 100)}%`}
                  </text>
                  <rect x={x - 52} y={419} width={104} height={4} rx={2} fill="#262a30" />
                  <rect x={x - 52} y={419} width={tr ? 0 : Math.min(104, (K / 1.4) * 104)} height={4} rx={2} fill={over ? C_BAD : K > 0.905 ? C_WARN : "#8b929b"} />
                  <line x1={x - 52 + 104 / 1.4} x2={x - 52 + 104 / 1.4} y1={416} y2={426} stroke="#c3c8ce" strokeWidth={1} opacity={0.6} />
                  <text x={x - 54} y={446} fill="#9ba2ab" fontSize={10.5}>
                    Homes
                  </text>
                  <text x={x + 54} y={446} textAnchor="end" fill="#c3c8ce" fontSize={10.5} className="num">
                    {Math.round(s.dtBase[i])} kW
                  </text>
                  <text x={x - 54} y={462} fill="#9ba2ab" fontSize={10.5}>
                    EV charging
                  </text>
                  <text x={x + 54} y={462} textAnchor="end" fill="#c3c8ce" fontSize={10.5} className="num">
                    {Math.round(s.dtEV[i])} kW
                  </text>
                  <text x={x - 54} y={478} fill="#9ba2ab" fontSize={10.5}>
                    Voltage
                  </text>
                  <text x={x + 54} y={478} textAnchor="end" fill={!tr && v < V_LOW_LIMIT ? C_BAD : "#c3c8ce"} fontSize={10.5} fontWeight={!tr && v < V_LOW_LIMIT ? 600 : 400} className="num">
                    {tr ? "0 V" : `${Math.round(v)} V`}
                  </text>
                  <text x={x - 54} y={494} fill="#9ba2ab" fontSize={10.5}>
                    Winding temp
                  </text>
                  <text x={x + 54} y={494} textAnchor="end" fill={s.dtHot[i] > 110 ? C_BAD : "#c3c8ce"} fontSize={10.5} className="num">
                    {Math.round(s.dtHot[i])} °C
                  </text>
                  <line x1={x - 54} x2={x + 54} y1={507} y2={507} stroke="#23272d" />
                  <circle cx={x - 6 - word.length * 3} cy={524} r={3.2} fill={wordCol} />
                  <text x={x + 2} y={528} textAnchor="middle" fill={over ? C_BAD : "#c3c8ce"} fontSize={11.5} fontWeight={600}>
                    {word}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

function dayStats(pb: Playback, i: number) {
  let peak = 0;
  let over = 0;
  let minV = 999;
  let hot = 0;
  let cut = 0;
  for (let m = 0; m < 1440; m++) {
    const K = pb.dtLoading[i][m];
    if (K > peak) peak = K;
    if (K > 1) over++;
    if (pb.dtTripped[i][m]) cut++;
    else if (pb.dtVolt[i][m] < minV) minV = pb.dtVolt[i][m];
    if (pb.dtHot[i][m] > hot) hot = pb.dtHot[i][m];
  }
  return { peak, over, minV, hot, cut };
}

function DtDayChart({ pb, i, mode, t }: { pb: Playback; i: number; mode: Mode; t: number }) {
  const d = DTS[i];
  const toPct = (kw: number) => (kw / PF / d.ratingKVA) * 100;
  const homes = useMemo(() => Array.from(pb.dtBasekW[i], toPct), [pb, i]);
  const ev = useMemo(() => Array.from(pb.dtEVkW[i], toPct), [pb, i]);
  const st = useMemo(() => dayStats(pb, i), [pb, i]);
  const col = mode === "before" ? "#9ba2ab" : C_GOOD;
  return (
    <div className="card chartcard">
      <div className="ct">
        <span className={`dot ${mode}`} />
        {mode === "before" ? "Without our system" : "With our system"}
      </div>
      <div className="cs">
        {d.name}: load through the day, as % of its {d.ratingKVA} kVA rating
      </div>
      <Chart24
        series={[
          { values: homes, color: "#343a42", kind: "area", label: "Homes", opacity: 1 },
          { values: ev, color: col, kind: "area", label: "EV charging", opacity: mode === "before" ? 0.55 : 0.7 },
        ]}
        yMax={145}
        yTicks={[0, 25, 50, 75, 100, 125]}
        yFmt={(v) => `${v}%`}
        refLines={[
          { y: 100, label: "100% = safe limit of the transformer", color: C_BAD },
          ...(mode === "after" ? [{ y: SMART_CAP * 100, label: "", color: C_GOOD, dash: "2 4" }] : []),
        ]}
        cursor={t}
        height={250}
      />
      <div className="chart-legend">
        <span>
          <i style={{ background: "#343a42", height: 8 }} /> Homes & shops
        </span>
        <span>
          <i style={{ background: col, opacity: mode === "before" ? 0.55 : 0.7, height: 8 }} /> EV charging
        </span>
        {mode === "after" && (
          <span>
            <i style={{ background: "transparent", borderTop: `2px dotted ${C_GOOD}`, height: 0 }} /> 90% ceiling our system keeps
          </span>
        )}
      </div>
      <div className="sumrow" style={{ gridTemplateColumns: "repeat(4,1fr)", marginTop: 12 }}>
        <div>
          <b className={`num ${st.peak > 1 ? "c-bad" : ""}`}>{Math.round(st.peak * 100)}%</b>
          <span>highest load</span>
        </div>
        <div>
          <b className={`num ${st.over > 0 ? "c-bad" : ""}`}>{(st.over / 60).toFixed(1)} h</b>
          <span>overloaded</span>
        </div>
        <div>
          <b className={`num ${st.minV < V_LOW_LIMIT ? "c-bad" : ""}`}>{Math.round(st.minV)} V</b>
          <span>lowest voltage</span>
        </div>
        <div>
          <b className={`num ${st.cut > 0 ? "c-bad" : ""}`}>{st.cut > 0 ? `${st.cut} min` : "None"}</b>
          <span>power cut</span>
        </div>
      </div>
    </div>
  );
}

export default function GridPage({ data, mode, clock }: { data: SimData; mode: Mode; clock: Clock }) {
  const [sel, setSel] = useState(0);
  const pb = mode === "before" ? data.before.playback : data.after.playback;
  const cuts = useMemo(() => cutsOf(pb.dtTripped), [pb]);
  return (
    <div className="content" style={{ maxWidth: 1360 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 420 }}>
          <h1 className="h1">The power grid behind the chargers</h1>
          <p className="lead">
            Power comes from the 66 kV grid, is stepped down to 11 kV at two substations, then to 415 V at eight neighbourhood transformers. Each transformer feeds{" "}
            <b>both the homes around it and a charging station</b>. Click any transformer to see its whole day.
          </p>
        </div>
        <div style={{ padding: "4px 2px", textAlign: "right" }}>
          <div style={{ fontSize: 26, fontWeight: 600 }} className="num">
            {fmtClock(clock.t)}
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            {PLAYBACK_LABEL} · {mode === "before" ? "without our system" : "with our system"}
          </div>
        </div>
      </div>
      <div className="card sld-card" style={{ marginTop: 14 }}>
        <SingleLine pb={pb} t={clock.t} selected={sel} onSelect={setSel} />
      </div>
      <div style={{ marginTop: 10 }}>
        <Timeline clock={clock} cuts={cuts} />
      </div>
      <div className="section-title">
        {DTS[sel].name}: the same day, both ways ({DTS[sel].homesLabel} + {STATIONS[sel].chargers} fast chargers)
      </div>
      <div className="grid2">
        <DtDayChart pb={data.before.playback} i={sel} mode="before" t={clock.t} />
        <DtDayChart pb={data.after.playback} i={sel} mode="after" t={clock.t} />
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
        <b style={{ color: "#c3c8ce" }}>How to read it:</b> the dark grey area is what homes and shops use. Normal life, we cannot change it. The lighter area on top is EV charging. When the
        total goes above the red line the transformer is overloaded: it overheats, voltage drops, and if it lasts long enough the fuse blows. Our system fills the space
        under the line and moves the rest of the charging to the night.
      </p>
    </div>
  );
}
