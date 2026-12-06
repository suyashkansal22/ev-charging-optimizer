import { useEffect, useRef, useState } from "react";
import { BarChart3, Cable, Map, Smartphone, Workflow } from "lucide-react";
import { computeAll, type SimData } from "./data";
import LivePage from "./pages/LivePage";
import GridPage from "./pages/GridPage";
import DriverPage from "./pages/DriverPage";
import ResultsPage from "./pages/ResultsPage";
import HowPage from "./pages/HowPage";
import type { Mode } from "./sim/simulate";

type Tab = "live" | "grid" | "driver" | "results" | "how";

const TABS: { id: Tab; label: string; icon: JSX.Element }[] = [
  { id: "live", label: "Live City", icon: <Map size={15} /> },
  { id: "grid", label: "Power Grid", icon: <Cable size={15} /> },
  { id: "driver", label: "Driver's Experience", icon: <Smartphone size={15} /> },
  { id: "results", label: "30-Day Results", icon: <BarChart3 size={15} /> },
  { id: "how", label: "How It Works", icon: <Workflow size={15} /> },
];

export default function App() {
  const [data, setData] = useState<SimData | null>(null);
  const [tab, setTab] = useState<Tab>("live");
  const [mode, setMode] = useState<Mode>("before");
  const [split, setSplit] = useState(false);
  const [t, setT] = useState(17 * 60);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const id = setTimeout(() => {
      setData(computeAll());
      setPlaying(true);
    }, 60);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.5, (now - last) / 1000); // follows real time even if the laptop drops frames
      last = now;
      const nt = tRef.current + dt * speed;
      if (nt >= 1439.9) {
        setT(1439.9);
        setPlaying(false);
        return;
      }
      setT(nt);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  // keyboard: space = play/pause, B = without, A = with
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "b" || e.key === "B") {
        setMode("before");
        setSplit(false);
      } else if (e.key === "a" || e.key === "A") {
        setMode("after");
        setSplit(false);
      } else if (e.key === "s" || e.key === "S") setSplit((x) => !x);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!data) {
    return (
      <div className="loading">
        <div>
          <BrandMark size={34} />
          <b>Simulating 30 days of EV charging in the city…</b>
          about 18,600 charge requests in June 2024, played twice · 8 stations · 8 transformers
        </div>
      </div>
    );
  }

  const showSwitch = tab === "live" || tab === "grid";
  const clock = { t, setT, playing, setPlaying, speed, setSpeed };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-title">Smart EV Charging Coordinator</div>
            <div className="brand-sub">Keeps the city's transformers safe while every car gets charged</div>
          </div>
        </div>
        <nav className="tabs">
          {TABS.map((x) => (
            <button key={x.id} className={`tab ${tab === x.id ? "active" : ""}`} onClick={() => setTab(x.id)}>
              {x.icon}
              {x.label}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        {showSwitch && (
          <div className="modeswitch">
            <button
              className={`before ${mode === "before" && !(split && tab === "live") ? "on" : ""}`}
              onClick={() => {
                setMode("before");
                setSplit(false);
              }}
            >
              <span className="dot before" />
              Without our system
            </button>
            <button
              className={`after ${mode === "after" && !(split && tab === "live") ? "on" : ""}`}
              onClick={() => {
                setMode("after");
                setSplit(false);
              }}
            >
              <span className="dot after" />
              With our system
            </button>
            {tab === "live" && (
              <button className={`split ${split ? "on" : ""}`} onClick={() => setSplit(true)}>
                Side by side
              </button>
            )}
          </div>
        )}
      </header>
      <main className="page" key={tab}>
        {tab === "live" && <LivePage data={data} mode={mode} split={split} clock={clock} />}
        {tab === "grid" && <GridPage data={data} mode={mode} clock={clock} />}
        {tab === "driver" && <DriverPage data={data} />}
        {tab === "results" && <ResultsPage data={data} onRerun={(d) => setData(d)} />}
        {tab === "how" && <HowPage />}
      </main>
    </div>
  );
}

/** The electrical symbol for a transformer: two overlapping coils. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <circle cx={9.5} cy={13} r={6.5} fill="none" stroke="#e3e6ea" strokeWidth={1.6} />
      <circle cx={16.5} cy={13} r={6.5} fill="none" stroke="#5cb38b" strokeWidth={1.6} />
    </svg>
  );
}

export interface Clock {
  t: number;
  setT: (t: number) => void;
  playing: boolean;
  setPlaying: (p: boolean | ((p: boolean) => boolean)) => void;
  speed: number;
  setSpeed: (s: number) => void;
}
