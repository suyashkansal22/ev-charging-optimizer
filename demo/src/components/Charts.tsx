// Simple SVG charts. All charts here are 24-hour charts (x = time of day).

export interface Series {
  values: ArrayLike<number>;
  color: string;
  label?: string;
  kind: "area" | "line";
  dash?: string;
  width?: number;
  opacity?: number;
}

export interface RefLine {
  y: number;
  label: string;
  color: string;
  dash?: string;
}

const hourLabel = (h: number) => (h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`);

function sample(v: ArrayLike<number>, step: number): number[] {
  const out: number[] = [];
  for (let m = 0; m < v.length; m += step) {
    let s = 0;
    let n = 0;
    for (let k = m; k < Math.min(v.length, m + step); k++) {
      s += v[k];
      n++;
    }
    out.push(s / n);
  }
  out.push(v[v.length - 1]);
  return out;
}

export function Chart24({
  series,
  stackAreas = true,
  yMax,
  yTicks,
  yFmt = (v) => String(v),
  refLines = [],
  cursor,
  width = 640,
  height = 240,
  step = 5,
  shadePeak = true,
}: {
  series: Series[];
  stackAreas?: boolean;
  yMax: number;
  yTicks: number[];
  yFmt?: (v: number) => string;
  refLines?: RefLine[];
  cursor?: number;
  width?: number;
  height?: number;
  step?: number;
  shadePeak?: boolean;
}) {
  const padL = 46;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const iw = width - padL - padR;
  const ih = height - padT - padB;
  const x = (m: number) => padL + (m / 1440) * iw;
  const y = (v: number) => padT + ih - (Math.min(v, yMax) / yMax) * ih;

  const areas = series.filter((s) => s.kind === "area");
  const lines = series.filter((s) => s.kind === "line");
  const sampled = areas.map((s) => sample(s.values, step));
  const n = sampled[0]?.length ?? 0;
  const cum: number[][] = [];
  sampled.forEach((arr, i) => {
    cum.push(arr.map((v, k) => v + (stackAreas && i > 0 ? cum[i - 1][k] : 0)));
  });
  const mx = (k: number) => x(Math.min(1440, k * step));

  return (
    <svg viewBox={`0 0 ${width} ${height}`}>
      {shadePeak && <rect x={x(1080)} y={padT} width={x(1320) - x(1080)} height={ih} fill="#ffffff" opacity={0.03} />}
      {shadePeak && (
        <text x={(x(1080) + x(1320)) / 2} y={padT + 12} textAnchor="middle" fontSize={10} fill="#80878f">
          Evening peak
        </text>
      )}
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={padL} x2={width - padR} y1={y(v)} y2={y(v)} stroke="#23272d" strokeWidth={1} />
          <text x={padL - 7} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#80878f" className="num">
            {yFmt(v)}
          </text>
        </g>
      ))}
      {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
        <text key={h} x={x(h * 60)} y={height - 6} textAnchor="middle" fontSize={10} fill="#80878f">
          {hourLabel(h)}
        </text>
      ))}
      {cum.map((arr, i) => {
        const base = stackAreas && i > 0 ? cum[i - 1] : null;
        let d = `M ${mx(0)} ${y(arr[0])}`;
        for (let k = 1; k < n; k++) d += ` L ${mx(k)} ${y(arr[k])}`;
        if (base) for (let k = n - 1; k >= 0; k--) d += ` L ${mx(k)} ${y(base[k])}`;
        else d += ` L ${mx(n - 1)} ${y(0)} L ${mx(0)} ${y(0)}`;
        return <path key={i} d={d + " Z"} fill={areas[i].color} opacity={areas[i].opacity ?? 0.85} />;
      })}
      {lines.map((s, i) => {
        const arr = sample(s.values, step);
        let d = `M ${mx(0)} ${y(arr[0])}`;
        for (let k = 1; k < arr.length; k++) d += ` L ${mx(k)} ${y(arr[k])}`;
        return <path key={"l" + i} d={d} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dash} strokeLinejoin="round" opacity={s.opacity ?? 1} />;
      })}
      {refLines.map((r) => (
        <g key={r.label}>
          <line x1={padL} x2={width - padR} y1={y(r.y)} y2={y(r.y)} stroke={r.color} strokeWidth={1.2} strokeDasharray={r.dash ?? "5 4"} />
          <text x={padL + 6} y={y(r.y) - 5} fontSize={10} fill={r.color} fontWeight={600}>
            {r.label}
          </text>
        </g>
      ))}
      {cursor !== undefined && (
        <g>
          <line x1={x(cursor)} x2={x(cursor)} y1={padT} y2={padT + ih} stroke="#e3e6ea" strokeWidth={1} opacity={0.55} />
          <circle cx={x(cursor)} cy={padT} r={2.5} fill="#e3e6ea" />
        </g>
      )}
    </svg>
  );
}

export function BarsCompare({
  rows,
  max,
  fmt,
  width = 640,
  limit,
}: {
  rows: { label: string; before: number; after: number }[];
  max: number;
  fmt: (v: number) => string;
  width?: number;
  limit?: number;
}) {
  const rowH = 34;
  const padL = 118;
  const padR = 52;
  const iw = width - padL - padR;
  const height = rows.length * rowH + 8 + (limit ? 14 : 0);
  return (
    <svg viewBox={`0 0 ${width} ${height}`}>
      {limit !== undefined && (
        <g>
          <line x1={padL + (limit / max) * iw} x2={padL + (limit / max) * iw} y1={2} y2={height - 14} stroke="#e0675e" strokeDasharray="4 4" strokeWidth={1.2} />
          <text x={padL + (limit / max) * iw} y={height - 3} textAnchor="middle" fontSize={10} fill="#e0675e" fontWeight={600}>
            {fmt(limit)} = safe limit
          </text>
        </g>
      )}
      {rows.map((r, i) => {
        const y0 = 4 + i * rowH;
        const wb = (r.before / max) * iw;
        const wa = (r.after / max) * iw;
        return (
          <g key={r.label}>
            <text x={padL - 10} y={y0 + 18} textAnchor="end" fontSize={12} fill="#c3c8ce">
              {r.label}
            </text>
            <rect x={padL} y={y0 + 5} width={Math.max(1, wb)} height={10} rx={2} fill="#5d646d" />
            <rect x={padL} y={y0 + 17} width={Math.max(1, wa)} height={10} rx={2} fill="#5cb38b" />
            <text x={padL + wb + 6} y={y0 + 13.5} fontSize={10.5} fill="#9ba2ab" className="num">
              {fmt(r.before)}
            </text>
            <text x={padL + wa + 6} y={y0 + 25.5} fontSize={10.5} fill="#e3e6ea" fontWeight={600} className="num">
              {fmt(r.after)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
