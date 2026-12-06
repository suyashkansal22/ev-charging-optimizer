import { Gauge, Route, Smartphone, SlidersHorizontal } from "lucide-react";
import { SMART_CAP } from "../sim/simulate";

function BlockDiagram() {
  const box = (x: number, y: number, w: number, h: number, title: string, sub: string, c = "#30353c", tc = "#e3e6ea") => (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={8} fill="#15181c" stroke={c} strokeWidth={1.2} />
      <text x={x + w / 2} y={y + h / 2 - 3} textAnchor="middle" fill={tc} fontSize={14} fontWeight={600}>
        {title}
      </text>
      <text x={x + w / 2} y={y + h / 2 + 15} textAnchor="middle" fill="#9ba2ab" fontSize={11.5}>
        {sub}
      </text>
    </g>
  );
  // power flows in plain grey; our system's information and commands are the green dashed lines
  const power = "#9ba2ab";
  const data = "#5cb38b";
  return (
    <svg viewBox="0 0 1200 380" style={{ width: "100%", height: "auto", display: "block" }}>
      <defs>
        <marker id="ap" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L10 5 L0 10 Z" fill={power} />
        </marker>
        <marker id="ad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 L10 5 L0 10 Z" fill={data} />
        </marker>
      </defs>
      {/* power path */}
      {box(20, 40, 160, 70, "Grid supply", "66 kV")}
      {box(230, 40, 170, 70, "Substation", "66 kV → 11 kV")}
      {box(450, 40, 200, 70, "Area transformer", "11 kV → 415 V")}
      {box(720, 0, 200, 64, "Homes & shops", "normal load, can't change")}
      {box(720, 90, 200, 64, "Charging station", "fast chargers")}
      {box(990, 90, 190, 64, "Electric car", "battery 30–60 kWh")}
      <line x1={180} y1={75} x2={226} y2={75} stroke={power} strokeWidth={2.2} markerEnd="url(#ap)" />
      <line x1={400} y1={75} x2={446} y2={75} stroke={power} strokeWidth={2.2} markerEnd="url(#ap)" />
      <path d="M650 75 H685 V32 H716" fill="none" stroke={power} strokeWidth={2.2} markerEnd="url(#ap)" />
      <path d="M685 75 V122 H716" fill="none" stroke={power} strokeWidth={2.2} markerEnd="url(#ap)" />
      <line x1={920} y1={122} x2={986} y2={122} stroke={power} strokeWidth={2.2} markerEnd="url(#ap)" />

      {/* meter on transformer */}
      <circle cx={550} cy={140} r={16} fill="#15181c" stroke={data} strokeWidth={1.5} />
      <text x={550} y={145} textAnchor="middle" fill={data} fontSize={13.5} fontWeight={600}>
        M
      </text>
      <line x1={550} y1={110} x2={550} y2={124} stroke={data} strokeWidth={1.5} />
      <text x={575} y={145} fill="#9ba2ab" fontSize={11.5}>
        smart meter
      </text>

      {/* controller */}
      <rect x={350} y={250} width={520} height={90} rx={10} fill="#16201b" stroke={data} strokeWidth={1.4} />
      <text x={610} y={285} textAnchor="middle" fill="#e3e6ea" fontSize={16.5} fontWeight={600}>
        Our charging coordinator
      </text>
      <text x={610} y={308} textAnchor="middle" fill="#a9b8b0" fontSize={12.5}>
        every minute it checks: transformer load · station queues · price · deadlines
      </text>
      <text x={610} y={326} textAnchor="middle" fill="#a9b8b0" fontSize={12.5}>
        decides: which station · what time · how fast
      </text>

      {/* data links */}
      <path d="M550 157 V246" fill="none" stroke={data} strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#ad)" />
      <text x={470} y={210} fill={data} fontSize={11.5} fontWeight={500}>
        load reading
      </text>
      <path d="M870 280 H890 V160" fill="none" stroke={data} strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#ad)" />
      <text x={898} y={225} fill={data} fontSize={11.5} fontWeight={500}>
        speed limit for each charger
      </text>
      <path d="M1085 154 V310 H874" fill="none" stroke={data} strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#ad)" />
      <text x={950} y={300} fill={data} fontSize={11.5} fontWeight={500}>
        "I need a charge" (app)
      </text>
      {box(20, 255, 250, 70, "Electricity price", "₹14 night · ₹18 day · ₹22 evening")}
      <path d="M270 290 H346" fill="none" stroke={data} strokeWidth={1.5} strokeDasharray="5 4" markerEnd="url(#ad)" />

      <g transform="translate(20 352)">
        <line x1={0} x2={30} y1={0} y2={0} stroke={power} strokeWidth={2.2} />
        <text x={38} y={4} fill="#9ba2ab" fontSize={12}>
          electric power
        </text>
        <line x1={150} x2={180} y1={0} y2={0} stroke={data} strokeWidth={1.5} strokeDasharray="5 4" />
        <text x={188} y={4} fill="#9ba2ab" fontSize={12}>
          information / commands
        </text>
      </g>
    </svg>
  );
}

export default function HowPage() {
  return (
    <div className="content">
      <h1 className="h1">How it works</h1>
      <p className="lead">
        The problem: the same neighbourhood transformer feeds the homes <i>and</i> the charging station. In the evening everyone cooks, runs ACs and plugs in their car at the same
        time, and the transformer gets overloaded. Our system is a coordinator that sits between drivers, chargers and the grid. It needs no new cables and no bigger
        transformers.
      </p>

      <div className="flowsteps">
        <div className="card fstep">
          <div className="n">1</div>
          <h3>
            <Smartphone size={16} /> Driver asks
          </h3>
          <p>In the app: battery level, and when the car is needed again.</p>
        </div>
        <div className="card fstep">
          <div className="n">2</div>
          <h3>
            <Gauge size={16} /> System checks
          </h3>
          <p>Spare capacity on every transformer (from its meter), the line at every station, and the price at each hour.</p>
        </div>
        <div className="card fstep">
          <div className="n">3</div>
          <h3>
            <Route size={16} /> System decides
          </h3>
          <p>Which station to go to, and when. Drivers who are not in a hurry are offered a cheaper night slot.</p>
        </div>
        <div className="card fstep">
          <div className="n">4</div>
          <h3>
            <SlidersHorizontal size={16} /> Chargers follow
          </h3>
          <p>Every minute each charger gets a speed limit, so the transformer never goes above {Math.round(SMART_CAP * 100)}% of its rating.</p>
        </div>
      </div>

      <div className="section-title">The electrical picture</div>
      <div className="card" style={{ padding: "18px 18px 10px" }}>
        <BlockDiagram />
      </div>

      <div className="section-title">Three simple rules the system follows</div>
      <div className="rules">
        <div className="card rule">
          <b>1. Never load a transformer above {Math.round(SMART_CAP * 100)}%.</b>
          <p>The 10% margin keeps voltage healthy and the transformer cool, and there is never a fuse-blow or power cut.</p>
        </div>
        <div className="card rule">
          <b>2. The driver in a hurry goes first.</b>
          <p>When power is tight, cars that have more time charge a little slower. Urgent cars always get full speed.</p>
        </div>
        <div className="card rule">
          <b>3. Not in a hurry? Charge at night.</b>
          <p>Night power is cheaper (₹14 instead of ₹22 per unit). Homes still use a lot of power late at night in summer, so night slots are spread out between 10 PM and 2 AM and every transformer's limit is still checked.</p>
        </div>
      </div>

      <div className="section-title">What is needed to build it for real</div>
      <div className="rules">
        <div className="card rule">
          <b>A meter on each transformer</b>
          <p>Smart meters on distribution transformers are already being installed across India under the government's RDSS scheme.</p>
        </div>
        <div className="card rule">
          <b>Chargers that accept a speed limit</b>
          <p>Fast chargers already support remote control through the open OCPP standard, so no hardware change is needed.</p>
        </div>
        <div className="card rule">
          <b>One server and a phone app</b>
          <p>The coordinator itself is software. It makes a full plan for hundreds of cars in under a second.</p>
        </div>
      </div>
    </div>
  );
}
