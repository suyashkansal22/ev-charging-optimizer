import { useRef } from "react";
import { Pause, Play } from "lucide-react";
import type { Clock } from "../App";
import { fmtClock } from "../sim/city";

// night is cheapest, evening peak is the expensive, stressed part of the day
const BANDS = [
  { from: 0, to: 360, c: "#1d2530" },
  { from: 360, to: 1080, c: "#262a30" },
  { from: 1080, to: 1320, c: "#4a3a22" },
  { from: 1320, to: 1440, c: "#1d2530" },
];

export default function Timeline({ clock, cuts }: { clock: Clock; cuts: number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const seek = (clientX: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    clock.setT(f * 1439.9);
  };
  const onDown = (e: React.PointerEvent) => {
    seek(e.clientX);
    const move = (ev: PointerEvent) => seek(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const pct = (m: number) => `${(m / 1440) * 100}%`;
  const jump = (m: number) => {
    clock.setT(m);
    clock.setPlaying(true);
  };

  return (
    <div className="timeline">
      <button className="playbtn" onClick={() => clock.setPlaying((p) => !p)} title="Play / pause (space)">
        {clock.playing ? <Pause size={16} fill="#111" strokeWidth={0} /> : <Play size={16} fill="#111" strokeWidth={0} style={{ marginLeft: 2 }} />}
      </button>
      <div className="seg">
        {[
          [2, "Slow"],
          [5, "Normal"],
          [12, "Fast"],
        ].map(([v, l]) => (
          <button key={v} className={clock.speed === v ? "on" : ""} onClick={() => clock.setSpeed(v as number)}>
            {l}
          </button>
        ))}
      </div>
      <div className="track" ref={ref} onPointerDown={onDown}>
        <div className="bands">
          {BANDS.map((b) => (
            <div key={b.from} style={{ width: pct(b.to - b.from), background: b.c }} />
          ))}
        </div>
        {cuts.map((m, i) => (
          <div key={i} className="cut" style={{ left: pct(m) }} title={`Power cut at ${fmtClock(m)}`} />
        ))}
        <div className="hours">
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
            <span key={h} style={{ left: pct(h * 60) }}>
              {h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`}
            </span>
          ))}
        </div>
        <div className="knob" style={{ left: pct(clock.t) }} />
      </div>
      <div className="jumps">
        <button onClick={() => jump(9 * 60)}>Morning</button>
        <button onClick={() => jump(18 * 60)}>6 PM</button>
        <button onClick={() => jump(19 * 60 + 30)}>7:30 PM</button>
        <button onClick={() => jump(21 * 60)}>9 PM</button>
        <button onClick={() => jump(22 * 60 + 30)}>Night</button>
      </div>
    </div>
  );
}

export function cutsOf(tripped: Uint8Array[]): number[] {
  const out: number[] = [];
  for (const a of tripped) for (let m = 0; m < a.length; m++) if (a[m] === 1 && (m === 0 || a[m - 1] === 0)) out.push(m);
  return out;
}
