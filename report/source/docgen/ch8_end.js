const L = require("./lib");
const { d, P, H2, H3, bullets, numbered, table, tabCaption, chapter, code, frontHeading, FONT, runs } = L;
const { Paragraph, TextRun, AlignmentType } = d;

function ch8() {
  return [
    ...chapter(8, "Conclusion and Future Scope"),
    H2("8.1 Conclusion"),
    P("This project set out to show that a simple, transparent coordination layer can let many electric vehicles charge from a city's existing distribution network without overloading it. We designed and built a complete working system for that purpose:"),
    ...bullets([
      "a **data contract** that every component shares, mirrored in Markdown, Pydantic, C++ and the binding layer;",
      "a **C++17 optimization engine** that assigns each vehicle a station and a time slot, serves the most urgent vehicles first, prefers convenient stations and cheap slots, and never violates reachability, charger or transformer limits in any slot a session spans;",
      "a **FastAPI service** that routes vehicles over real roads, stores every request, decision and bill in PostgreSQL, publishes a live snapshot through Redis and pushes it over a WebSocket, and keeps working when any supporting service fails;",
      "a **real-data layer** built on Grid-India demand, Open-Meteo weather, OpenStreetMap substations, Indian EV specifications and OSRM routing;",
      "a **simulator** with a SimPy grid model, a gradient-boosted price forecaster and a fleet generator;",
      "a **React dashboard** for operators and drivers; and",
      "**66 automated tests**, an end-to-end smoke test and a four-job CI pipeline, with the whole stack started by one command.",
    ]),
    P("In our experiments the uncoordinated policy pushed the busiest transformer to between 162% and 207% of its rating, while the engine kept every transformer at or below 100% in every slot, charged more vehicles when there was spare capacity, and lowered the average energy price paid by 0.1% to 9.6%. The engine plans 4,000 vehicles across 50 stations in about 1.2 seconds on a laptop. We also found and fixed a subtle but serious modelling error, reserving capacity only in the slot in which a session starts, which shows the value of testing physical invariants directly."),
    P("The main lesson is that the hard part of smart charging is not a clever objective function but getting the constraints exactly right and enforcing them everywhere; once that is done, even a simple greedy rule gives most of the benefit and stays easy to explain."),

    H2("8.2 Limitations"),
    ...bullets([
      "**Synthetic grid parameters.** Transformer ratings, baseline loading and station networks are assumptions, because transformer-level data is not public.",
      "**Synthetic prices.** The forecaster is trained on generated prices; real exchange (IEX) or DISCOM time-of-day tariffs are not yet used.",
      "**Fixed planning window.** A vehicle whose charge cannot finish inside the window (typically a slow AC charger) is never scheduled, even if it could charge partially.",
      "**Single baseline per transformer.** The engine receives one baseline load per transformer for the whole window; the real demand curve changes from slot to slot.",
      "**Greedy, not optimal.** Serving vehicles strictly one at a time can leave capacity unused that a joint optimisation would fill.",
      "**Dashboard on mock data.** The dashboard does not yet consume the live WebSocket feed.",
      "**No live traffic or charger communication.** Travel times assume free-flowing traffic, and stations are not connected through OCPP.",
    ]),

    H2("8.3 Future Scope"),
    P("The project's roadmap, written down in `AGENTS.md`, turns the prototype into a live, city-scale demonstration:"),
    ...numbered([
      "**Engine correctness:** a per-slot baseline load (from the real demand curve) and per-slot charger availability as inputs; an explicit `assigned` / `queued` status in the Assignment contract; and real deadline urgency for fleet vehicles instead of a fixed bonus.",
      "**World loop:** a simulated clock inside the API that spawns vehicles, moves them along their routes, charges them, tracks the committed grid load and re-plans with the engine, together with a *naive* shadow world for side-by-side comparison and controls to change the scenario.",
      "**Live grid view:** a MapLibre 3D map fed by `/ws/live`, with transformer load shown as columns, feeder lines, moving cars, a KPI header, a smart-versus-naive toggle and a load timeline.",
      "**Demo hardening:** a one-command demo with a fixed seed and a README with an animated walkthrough.",
    ]),
    P("Beyond the roadmap, worthwhile extensions are:"),
    ...bullets([
      "**Better optimisation:** formulate the batch problem as a MILP or min-cost flow and use it to measure how far the greedy schedule is from optimal; or use the greedy schedule as a warm start for a local search.",
      "**Partial charging and rolling horizons:** allow sessions to stop at the end of the window and continue in the next plan.",
      "**Real prices and stations:** IEX day-ahead prices or published DISCOM time-of-day tariffs; real station locations from Open Charge Map.",
      "**Grid physics:** add a simple power-flow model to check feeder voltages, not only transformer loading, and model transformer thermal ageing directly.",
      "**Vehicle-to-grid:** let parked vehicles feed power back at the evening peak.",
      "**Integration with chargers:** speak OCPP [18] so the engine's decisions can start and limit real charging sessions, and add authentication and payments for a production deployment.",
    ]),
  ];
}

const REFS = [
  'K. Clement-Nyns, E. Haesen and J. Driesen, "The impact of charging plug-in hybrid electric vehicles on a residential distribution grid," *IEEE Transactions on Power Systems*, vol. 25, no. 1, pp. 371–380, 2010.',
  'J. García-Villalobos, I. Zamora, J. I. San Martín, F. J. Asensio and V. Aperribay, "Plug-in electric vehicles in electric distribution networks: A review of smart charging approaches," *Renewable and Sustainable Energy Reviews*, vol. 38, pp. 717–731, 2014.',
  'E. Sortomme, M. M. Hindi, S. D. J. MacPherson and S. S. Venkata, "Coordinated charging of plug-in hybrid electric vehicles to minimize distribution system losses," *IEEE Transactions on Smart Grid*, vol. 2, no. 1, pp. 198–205, 2011.',
  'Z. Ma, D. S. Callaway and I. A. Hiskens, "Decentralized charging control of large populations of plug-in electric vehicles," *IEEE Transactions on Control Systems Technology*, vol. 21, no. 1, pp. 67–78, 2013.',
  'Q. Gong, S. Midlam-Mohler, V. Marano and G. Rizzoni, "Study of PEV charging on residential distribution transformer life," *IEEE Transactions on Smart Grid*, vol. 3, no. 1, pp. 404–412, 2012.',
  'L. Gan, U. Topcu and S. H. Low, "Optimal decentralized protocol for electric vehicle charging," *IEEE Transactions on Power Systems*, vol. 28, no. 2, pp. 940–951, 2013.',
  'Ministry of Power, Government of India, *Guidelines for Installation and Operation of Electric Vehicle Charging Infrastructure*, New Delhi, 2024.',
  'A. S. Al-Ogaili et al., "Review on scheduling, clustering, and forecasting strategies for controlling electric vehicle charging: Challenges and recommendations," *IEEE Access*, vol. 7, pp. 128353–128371, 2019.',
  'S. Martello and P. Toth, *Knapsack Problems: Algorithms and Computer Implementations*. Chichester: John Wiley & Sons, 1990 (Chapter 7, the generalized assignment problem).',
  'R. J. Hyndman and G. Athanasopoulos, *Forecasting: Principles and Practice*, 3rd ed. Melbourne: OTexts, 2021. [Online]. Available: https://otexts.com/fpp3/',
  'J. H. Friedman, "Greedy function approximation: A gradient boosting machine," *The Annals of Statistics*, vol. 29, no. 5, pp. 1189–1232, 2001.',
  'F. Pedregosa et al., "Scikit-learn: Machine learning in Python," *Journal of Machine Learning Research*, vol. 12, pp. 2825–2830, 2011.',
  'J. Banks, J. S. Carson, B. L. Nelson and D. M. Nicol, *Discrete-Event System Simulation*, 5th ed. Upper Saddle River, NJ: Pearson, 2010.',
  'SimPy Team, "SimPy: Discrete event simulation for Python," documentation. [Online]. Available: https://simpy.readthedocs.io/',
  'D. Luxen and C. Vetter, "Real-time routing with OpenStreetMap data," in *Proc. 19th ACM SIGSPATIAL International Conference on Advances in Geographic Information Systems*, Chicago, 2011, pp. 513–516.',
  'OpenStreetMap contributors, OpenStreetMap database, licensed under ODbL 1.0. [Online]. Available: https://www.openstreetmap.org/copyright',
  'Open-Meteo, "Free weather API," licensed under CC BY 4.0. [Online]. Available: https://open-meteo.com/',
  'Open Charge Alliance, *Open Charge Point Protocol (OCPP) 2.0.1 Specification*, 2020. [Online]. Available: https://openchargealliance.org/',
  'T. H. Cormen, C. E. Leiserson, R. L. Rivest and C. Stein, *Introduction to Algorithms*, 3rd ed. Cambridge, MA: MIT Press, 2009 (Chapter 16, greedy algorithms; Chapter 6, heaps and priority queues).',
  '"Electricity demand, solar and wind generation data of India at 1-hour interval" (January 2024 – June 2025, source: Grid-India), Mendeley Data, version 2, licensed under CC BY 4.0. DOI: 10.17632/y58jknpgs8.2.',
  'W. Jakob, J. Rhinelander and D. Moldovan, "pybind11: Seamless operability between C++11 and Python," 2017. [Online]. Available: https://github.com/pybind/pybind11',
  'S. Ramírez, "FastAPI," documentation. [Online]. Available: https://fastapi.tiangolo.com/',
  'International Energy Agency, *Global EV Outlook 2024: Moving Towards Increased Affordability*. Paris: IEA, 2024.',
  'R. T. Fielding, "Architectural styles and the design of network-based software architectures," Ph.D. dissertation, University of California, Irvine, 2000.',
  'M. Kleppmann, *Designing Data-Intensive Applications*. Sebastopol, CA: O\'Reilly Media, 2017.',
];

function references() {
  return [
    ...frontHeading("References"),
    ...REFS.map((r, i) => new Paragraph({
      children: [new TextRun({ text: `[${i + 1}]\t`, font: FONT, size: 22 }), ...runs(r, { size: 22 })],
      tabStops: [{ type: "left", position: 560 }], indent: { left: 560, hanging: 560 },
      alignment: AlignmentType.LEFT, spacing: { after: 100, line: 300 },
    })),
  ];
}

function appendices() {
  return [
    ...frontHeading("Appendix A: API Request and Response Examples"),
    P("**Live charging request.** A vehicle at 18% battery asks to charge to 80%:", { keepNext: true }),
    ...code(`POST /requests
Content-Type: application/json

{
  "vehicle_id": "EV-101",
  "vehicle_latitude": 30.7280,  "vehicle_longitude": 76.7920,
  "current_battery_percent": 18,
  "battery_capacity_kwh": 50,
  "target_battery_percent": 80,
  "vehicle_max_charge_power_kw": 50
}`),
    P("**Response.** The vehicle is told which station to go to, when to plug in, and the estimated cost. The header records how travel times were computed:", { keepNext: true }),
    ...code(`HTTP/1.1 200 OK
X-Route-Source: osrm

{ "vehicle_id": "EV-101", "station_id": "ST-2", "time_slot": 4, "est_cost": 297.6 }`),
    P("**Live-state snapshot (abridged).** Returned by `GET /state/live` and pushed over `/ws/live`:", { keepNext: true }),
    ...code(`{
  "schema_version": 1,
  "generated_at": "2026-12-05T12:00:00+00:00",
  "meta": { "slot_count": 6, "horizon_mins": 120, "slot_minutes": 20.0,
            "vehicle_count": 5, "station_count": 3, "transformer_count": 2,
            "total_est_cost": 1327.8 },
  "transformers": [
    { "transformer_id": "TX-A", "capacity_kw": 250.0, "baseline_load_kw": 180.0,
      "headroom_kw": 70.0,
      "utilisation_by_slot_pct": [ ... one value per slot ... ],
      "peak_utilisation_pct": ... }
  ],
  "stations": [ ... ], "vehicles": [ ... ], "prices": { ... }
}`),

    ...frontHeading("Appendix B: Installation and Running"),
    P("**Requirements:** Docker Desktop (or Docker Engine with Compose), Git, and optionally Python 3.11 and Node 20 for running components outside Docker."),
    P("**Start the whole system:**", { keepNext: true }),
    ...code(`git clone <repository-url>
cd ev-charging-optimizer
docker compose up --build`),
    P("Then open the dashboard at `http://localhost:3000` (operations map at `/dashboard`), the interactive API documentation at `http://localhost:8000/docs`, and the health check at `http://localhost:8000/health`."),
    P("**End-to-end check** (with the stack running):", { keepNext: true }),
    ...code(`python scripts/smoke_test.py`),
    P("**Component tests without the stack:**", { keepNext: true }),
    ...code(`# Engine (needs g++):
g++ -std=c++17 -Iengine/include engine/src/optimizer.cpp \\
    engine/tests/smoke.cpp -o smoke && ./smoke

# Python tests:
pip install -r api/requirements.txt -r simulator/requirements.txt \\
    pytest httpx
python -m pytest api/tests simulator/tests

# Dashboard:
cd dashboard && npm ci && npm run build`),
    P("**Simulator:**", { keepNext: true }),
    ...code(`# grid state, forecasts and vehicles -> simulator/output/
python simulator/run.py --mode all

# stream generated vehicles to POST /requests on the running API
python simulator/run.py --mode demo --publish`),
    P("**Settings (environment variables):** `ROUTING_MODE` = `osrm` or `haversine`; `OSRM_URL`; `WEATHER_MODE` = `live` or `snapshot`; `DATA_DIR`; `DATABASE_URL`; `REDIS_URL`."),

    ...frontHeading("Appendix C: Repository Structure"),
    ...code(`ev-charging-optimizer/
├── api/                  FastAPI service
│   ├── app/              main, models, engine_stub, livestate,
│   │                     db, db_models, realdata, travel
│   ├── seed/             seed world (vehicles, stations, ...)
│   └── tests/            API and real-data tests
├── engine/               C++17 optimizer
│   ├── include/          optimizer.hpp (structs, solve())
│   ├── src/              optimizer.cpp (the solver)
│   ├── bindings/         bindings.cpp (pybind11 module)
│   └── tests/            smoke.cpp, test_engine.py
├── simulator/            grid model, forecaster, fleet, run.py
├── routing/              route_generator.py (haversine)
├── dashboard/            React + Vite app
├── data/                 real datasets + provenance README
├── contracts/            schemas.md, livestate.md
├── scripts/              smoke_test.py, fetch_*.py
├── .github/workflows/    ci.yml
├── docker-compose.yml
└── AGENTS.md, README.md`),

    ...frontHeading("Appendix D: Division of Work"),
    P("The project was started by a team of five, each owning one component, and was later consolidated and extended. The table below summarises the main contributions as recorded in the project's version history; the team may adjust it before submission."),
    tabCaption("Table D.1: Division of work"),
    table(["Member", "Main contributions"], [
      ["Suyash Kansal", "Walking skeleton and data contract; Docker Compose setup; C++ optimization engine and pybind11 binding; Redis live-state layer and route generator; first React Leaflet dashboard; integration and review of pull requests"],
      ["Mayank Singla", "React Leaflet dashboard; interactive fleet simulation dashboard"],
      ["Bhavya Gupta", "PostgreSQL persistence, live request endpoint and WebSocket push; double-billing and WebSocket fixes; Phase 0 consolidation (single dashboard, CI, engine slot-span fix); real-world data integration (demand, weather, substations, EV models, OSRM)"],
      ["Abhishek Dogra", "SimPy grid model with overload safety latch; scikit-learn price forecaster; fleet generator; simulator orchestrator, contract validator and tests"],
      ["Jaskeerat Singh", "Driver (user) dashboard pages: status, price forecast chart, charging history and navigation"],
      ["All members", "Design discussions, testing, documentation and this report"],
    ], [2200, 6466], { size: 19 }),
  ];
}

module.exports = { ch8, references, appendices, REFS };
