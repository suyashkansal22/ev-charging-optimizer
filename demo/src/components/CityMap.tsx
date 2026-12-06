import { memo, useMemo } from "react";
import { BLOCK_H, BLOCK_W, COLS, DTS, MAJOR_ROADS, ROWS, SECTORS, STATIONS, SUBSTATIONS } from "../sim/city";
import { mulberry32 } from "../sim/rng";
import { C_BAD, C_GOOD, C_WARN, type LiveState } from "../sim/live";

// Drawn like a dark street map: plain land, lighter roads, quiet labels.
// Colour is kept for things that need attention (overload, power cut, queues).

const U = 100; // svg units per km
const W = COLS * BLOCK_W * U;
const H = ROWS * BLOCK_H * U;
const PAD_X = 18;
const PAD_Y = 16;
// the map is drawn past its frame so the street grid runs on to the edge of the screen, like a real map
const EXT = 900;

export const MAP = {
  land: "#15181b",
  street: "#1a1d21",
  road: "#24282e",
  major: "#343a42",
  park: "#17211b",
  industrial: "#18191e",
  label: "#5a616a",
  roadLabel: "#858c95",
  poi: "#c9ced4",
  chip: "#1c2025",
  chipLine: "#3a4047",
  slotFree: "#2c3137",
  slotBusy: "#d6dbe0",
  car: "#e8ecf0",
  wire: "#6b737d",
};

const sectorOfDt = (i: number) => STATIONS[i].sector;
const HAS_STATION = new Set(STATIONS.map((s) => s.sector));

// feeders leave each substation as a bundle of parallel lines, so they never draw on top of each other
const FEEDER_OFFSET: number[] = (() => {
  const off: number[] = [];
  for (const ss of SUBSTATIONS) {
    const mine = DTS.filter((d) => d.ss === ss.idx);
    mine.forEach((d, k) => (off[d.idx] = (k - (mine.length - 1) / 2) * 4.5));
  }
  return off;
})();

const blockOf = (s: (typeof SECTORS)[number]) => ({
  x: s.col * BLOCK_W * U,
  y: s.row * BLOCK_H * U,
  w: s.colSpan * BLOCK_W * U,
  h: s.rowSpan * BLOCK_H * U,
});

// Inner streets of each sector: a market street across the middle and a few lanes,
// slightly different in every sector so it reads like a planned city, not graph paper.
const STREETS = (() => {
  const r = mulberry32(7);
  const out: { d: string; w: number }[] = [];
  for (const s of SECTORS) {
    const b = blockOf(s);
    if (s.id === "IND") {
      out.push({ d: `M ${b.x} ${b.y + b.h * 0.5} H ${b.x + b.w}`, w: 2.6 });
      out.push({ d: `M ${b.x + b.w * 0.5} ${b.y} V ${b.y + b.h}`, w: 1.8 });
      continue;
    }
    const mid = b.y + b.h * (0.46 + r() * 0.08);
    out.push({ d: `M ${b.x} ${mid} H ${b.x + b.w}`, w: 2.2 });
    for (const fx of [0.3 + r() * 0.06, 0.64 + r() * 0.06]) {
      const x = b.x + b.w * fx;
      if (r() < 0.75) out.push({ d: `M ${x} ${b.y} V ${mid}`, w: 1.3 });
      if (r() < 0.75) out.push({ d: `M ${x} ${mid} V ${b.y + b.h}`, w: 1.3 });
    }
    for (const fy of [0.22 + r() * 0.05, 0.74 + r() * 0.05]) {
      const y = b.y + b.h * fy;
      const a = b.x + b.w * (r() < 0.5 ? 0 : 0.3);
      const e = b.x + b.w * (r() < 0.5 ? 1 : 0.7);
      out.push({ d: `M ${a} ${y} H ${e}`, w: 1 });
    }
  }
  return out;
})();

// Green spaces: the Leisure Valley belt runs north-south through one column of sectors,
// plus a few neighbourhood parks.
const LEISURE_COL = 1;
const PARKS = (() => {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (const s of SECTORS.filter((x) => x.col === LEISURE_COL)) {
    const b = blockOf(s);
    out.push({ x: b.x + b.w * 0.74, y: b.y + 6, w: b.w * 0.2, h: b.h - 12 });
  }
  for (const id of ["9", "20", "33", "29"]) {
    const s = SECTORS.find((x) => x.id === id)!;
    const b = blockOf(s);
    out.push({ x: b.x + b.w * 0.12, y: b.y + b.h * 0.58, w: b.w * 0.24, h: b.h * 0.28 });
  }
  return out;
})();

const WAREHOUSES = (() => {
  const s = SECTORS.find((x) => x.id === "IND")!;
  const b = blockOf(s);
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (const [fx, fy, fw, fh] of [
    [0.08, 0.06, 0.34, 0.12],
    [0.58, 0.06, 0.34, 0.16],
    [0.08, 0.58, 0.36, 0.14],
    [0.56, 0.6, 0.36, 0.1],
    [0.08, 0.8, 0.26, 0.12],
    [0.56, 0.78, 0.36, 0.14],
  ])
    out.push({ x: b.x + b.w * fx, y: b.y + b.h * fy, w: b.w * fw, h: b.h * fh });
  return out;
})();

const halo = (color: string, width = 3) => ({ stroke: color, strokeWidth: width, paintOrder: "stroke" as const, strokeLinejoin: "round" as const });

const StaticCity = memo(function StaticCity({ compact }: { compact: boolean }) {
  const vLines = Array.from({ length: COLS + 19 }, (_, c) => (c - 9) * BLOCK_W * U);
  const hLines = Array.from({ length: ROWS + 21 }, (_, r) => (r - 10) * BLOCK_H * U);
  const ind = SECTORS.find((x) => x.id === "IND")!;
  const indB = blockOf(ind);
  const leisure = blockOf(SECTORS.find((x) => x.col === LEISURE_COL && x.row === 1)!);
  return (
    <g>
      <rect x={-EXT} y={-EXT} width={W + 2 * EXT} height={H + 2 * EXT} fill={MAP.land} />
      <rect x={indB.x} y={indB.y} width={indB.w} height={indB.h} fill={MAP.industrial} />

      {/* inner streets */}
      <g stroke={MAP.street} fill="none" strokeLinecap="round">
        {STREETS.map((s, i) => (
          <path key={i} d={s.d} strokeWidth={s.w} />
        ))}
      </g>
      {WAREHOUSES.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={1.5} fill="#1c1e23" />
      ))}
      {PARKS.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={3} fill={MAP.park} />
      ))}
      {!compact && (
        <text
          transform={`translate(${leisure.x + leisure.w * 0.84 + 2.2} ${leisure.y + leisure.h / 2}) rotate(-90)`}
          textAnchor="middle"
          fill="#4b6553"
          fontSize={6.2}
          fontWeight={500}
          letterSpacing={0.6}
        >
          Leisure Valley
        </text>
      )}

      {/* sector roads, running off the edge of the map like a real map */}
      <g stroke={MAP.road} strokeWidth={6} strokeLinecap="butt">
        {vLines.map((x) => (
          <line key={"v" + x} x1={x} x2={x} y1={-EXT} y2={H + EXT} />
        ))}
        {hLines.map((y) => {
          // the Industrial Area is one big block: no road through its middle
          const cutsInd = Math.abs(y - (ind.row + 1) * BLOCK_H * U) < 0.01;
          if (cutsInd)
            return (
              <g key={"h" + y}>
                <line x1={-EXT} x2={indB.x + 3} y1={y} y2={y} />
                <line x1={W - 3} x2={W + EXT} y1={y} y2={y} />
              </g>
            );
          return <line key={"h" + y} x1={-EXT} x2={W + EXT} y1={y} y2={y} />;
        })}
      </g>

      {/* the two main roads */}
      {MAJOR_ROADS.map((r) => (
        <line
          key={r.name}
          x1={r.x1 === 0 ? -EXT : r.x1 * U}
          x2={r.x2 * U >= W ? W + EXT : r.x2 * U + 3.5}
          y1={r.y * U}
          y2={r.y * U}
          stroke={MAP.major}
          strokeWidth={11}
        />
      ))}
      {MAJOR_ROADS.map((r, i) => (
        <text key={"t" + r.name} x={(i === 0 ? 1.5 : 4.6) * U} y={r.y * U + 2.4} textAnchor="middle" fill={MAP.roadLabel} fontSize={6.6} fontWeight={500} letterSpacing={0.4}>
          {r.name}
        </text>
      ))}

      {/* area names */}
      {SECTORS.filter((s) => !HAS_STATION.has(s.id)).map((s) => {
        const b = blockOf(s);
        const park = s.col === LEISURE_COL;
        return (
          <text
            key={s.id}
            x={b.x + (park ? b.w * 0.4 : b.w / 2)}
            y={b.y + b.h * 0.36}
            textAnchor="middle"
            fill={MAP.label}
            fontSize={compact ? 9 : 8}
            fontWeight={600}
            {...halo(MAP.land, 2.5)}
          >
            {s.label}
          </text>
        );
      })}
    </g>
  );
});

function pillSize(chargers: number) {
  const perRow = 4;
  const rows = Math.ceil(chargers / perRow);
  return { w: perRow * 6.5 + 6, h: rows * 8 + 6, rows, perRow };
}

interface Props {
  live: LiveState;
  compact?: boolean;
}

export default function CityMap({ live, compact = false }: Props) {
  const dark = useMemo(() => {
    const set = new Set<string>();
    live.dtTripped.forEach((tr, i) => tr && set.add(sectorOfDt(i)));
    return set;
  }, [live.dtTripped]);
  const darkHomes: Record<string, string> = {};
  DTS.forEach((d, i) => (darkHomes[sectorOfDt(i)] = `${d.homes} ${d.profile === "res" ? "homes" : d.profile === "ind" ? "factories" : "shops"}`));

  return (
    <svg viewBox={`${-PAD_X} ${-PAD_Y} ${W + 2 * PAD_X} ${H + 2 * PAD_Y}`} preserveAspectRatio="xMidYMid meet" style={{ overflow: "visible" }}>
      <defs>
        <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" stroke="#2a2f35" strokeWidth="1.4" />
        </pattern>
      </defs>

      <StaticCity compact={compact} />

      {/* areas in a power cut go dark */}
      {SECTORS.filter((s) => dark.has(s.id)).map((s) => {
        const b = blockOf(s);
        const x = b.x + 4;
        const y = b.y + 4;
        const w = b.w - 8;
        const h = b.h - 8;
        const label = `Power cut · ${darkHomes[s.id]} dark`;
        const lw = label.length * 4.1 + 14;
        return (
          <g key={"d" + s.id}>
            <rect x={x} y={y} width={w} height={h} fill="#060708" opacity={0.72} />
            <rect x={x} y={y} width={w} height={h} fill="none" stroke={C_BAD} strokeWidth={1} strokeDasharray="4 3" opacity={0.85} />
            <g transform={`translate(${x + w / 2} ${b.y + b.h})`}>
              <rect x={-lw / 2} y={-7.5} width={lw} height={15} rx={3} fill="#231516" stroke="#7a3833" strokeWidth={0.8} />
              <text y={2.6} textAnchor="middle" fill="#f2a29b" fontSize={7.2} fontWeight={600}>
                {label}
              </text>
            </g>
          </g>
        );
      })}

      {/* 11 kV power lines: substation -> transformer. Grey unless something is wrong. */}
      {DTS.map((d, i) => {
        const ss = SUBSTATIONS[d.ss];
        const K = live.dtLoading[i];
        const tr = live.dtTripped[i];
        const fy = ss.pos.y * U + FEEDER_OFFSET[i];
        const path = `M ${ss.pos.x * U} ${fy} H ${d.pos.x * U + FEEDER_OFFSET[i] * 0.6} V ${d.pos.y * U}`;
        const over = K > 1 || tr;
        return (
          <path
            key={"f" + i}
            d={path}
            fill="none"
            stroke={over ? C_BAD : MAP.wire}
            strokeOpacity={over ? 0.6 : 0.5}
            strokeWidth={1.2}
            strokeDasharray={tr ? "3 3" : undefined}
            strokeLinejoin="round"
          />
        );
      })}

      {/* substations: a fenced compound with the transformer symbol */}
      {SUBSTATIONS.map((s) => (
        <g key={s.id} transform={`translate(${s.pos.x * U} ${s.pos.y * U})`}>
          <rect x={-16} y={-11} width={32} height={22} rx={2} fill="#1b1e22" stroke="#484f58" strokeWidth={0.9} />
          <rect x={-16} y={-11} width={32} height={22} rx={2} fill="url(#hatch)" />
          <circle cx={-3.2} cy={0} r={5} fill="#1b1e22" stroke="#c3c9d0" strokeWidth={1.2} />
          <circle cx={3.2} cy={0} r={5} fill="none" stroke="#c3c9d0" strokeWidth={1.2} />
          <text y={21} textAnchor="middle" fill={MAP.poi} fontSize={compact ? 8.6 : 8} fontWeight={600} {...halo(MAP.land)}>
            {s.name}
          </text>
          {!compact && (
            <text y={30} textAnchor="middle" fill="#7a818a" fontSize={6.4} {...halo(MAP.land)}>
              66 / 11 kV
            </text>
          )}
        </g>
      ))}

      {/* charging stations */}
      {STATIONS.map((s, i) => {
        const { w, h, perRow } = pillSize(s.chargers);
        const x = s.pos.x * U - w / 2;
        const y = s.pos.y * U - h / 2;
        const tr = live.dtTripped[s.dt];
        const busy = live.charging[i];
        const q = live.queued[i];
        return (
          <g key={s.id}>
            <rect x={x} y={y} width={w} height={h} rx={3} fill={tr ? "#191314" : MAP.chip} stroke={tr ? "#6e3631" : MAP.chipLine} strokeWidth={0.9} />
            {Array.from({ length: s.chargers }, (_, k) => {
              const cx = x + 3.5 + (k % perRow) * 6.5;
              const cy = y + 3.5 + Math.floor(k / perRow) * 8;
              const on = k < busy;
              return <rect key={k} x={cx} y={cy} width={4.5} height={6} rx={0.8} fill={on ? (tr ? "#5b3330" : MAP.slotBusy) : MAP.slotFree} />;
            })}
            <text x={s.pos.x * U} y={y + h + 9} textAnchor="middle" fill={MAP.poi} fontSize={compact ? 8.4 : 7.6} fontWeight={600} {...halo(MAP.land)}>
              {s.name}
            </text>
            {/* cars waiting in line */}
            {q.slice(0, 15).map((c, k) => (
              <circle key={c.req.id} cx={x + w + 5 + (k % 3) * 5.6} cy={y + 3 + Math.floor(k / 3) * 5.6} r={2.3} fill={C_WARN} stroke={MAP.land} strokeWidth={0.7} />
            ))}
            {q.length > 0 && (
              <text x={x + w + 21} y={y + 5.4} fill="#ddb06a" fontSize={6.8} fontWeight={600} {...halo(MAP.land, 2.4)}>
                {q.length} waiting
              </text>
            )}
          </g>
        );
      })}

      {/* neighbourhood transformers: a small label with a status dot */}
      {DTS.map((d, i) => {
        const K = live.dtLoading[i];
        const tr = live.dtTripped[i];
        const over = tr || K > 1;
        const near = !over && K > 0.905;
        const cx = d.pos.x * U;
        const cy = d.pos.y * U;
        const pct = tr ? "Off" : `${Math.round(K * 100)}%`;
        const dot = over ? C_BAD : near ? C_WARN : C_GOOD;
        return (
          <g key={d.id} transform={`translate(${cx} ${cy})`}>
            <rect x={-22} y={-7.5} width={44} height={15} rx={3} fill={over ? "#2a1a1a" : MAP.chip} stroke={over ? "#9a4740" : MAP.chipLine} strokeWidth={0.9} />
            <circle cx={-16} cy={0} r={2.3} fill={dot} />
            <text x={-11.5} y={2.5} fill="#9aa1aa" fontSize={6.8} fontWeight={600}>
              {d.id}
            </text>
            <text x={18.5} y={2.6} textAnchor="end" fill={over ? "#f4aaa3" : near ? "#e6c27f" : "#e3e6ea"} fontSize={7.4} fontWeight={600}>
              {pct}
            </text>
          </g>
        );
      })}

      {/* cars on the road */}
      {live.driving.map((c) => (
        <circle key={c.id} cx={c.p.x * U} cy={c.p.y * U} r={2.9} fill={MAP.car} stroke={MAP.land} strokeWidth={0.9} />
      ))}
      {live.leaving.map((c) => {
        const s = STATIONS[c.station];
        const { w, h } = pillSize(s.chargers);
        const x = s.pos.x * U - w / 2 - 7 - (c.id % 3) * 4;
        const y = s.pos.y * U - h / 2 + (c.id % 4) * 5;
        return <circle key={"x" + c.id} cx={x} cy={y} r={2.6} fill={C_BAD} opacity={Math.max(0, 1 - c.age / 5)} />;
      })}
    </svg>
  );
}
