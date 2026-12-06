const path = require("path");
const L = require("./lib");
const { P, H2, H3, bullets, numbered, tableBlock, figure, screenshot, code, eq, chapter, plainTitle } = L;
const R = require(path.join(__dirname, "..", "results.json"));

const pct = (a, b) => (((b - a) / b) * 100).toFixed(1);

// ======================================================================= 1
function ch1() {
  return [
    ...chapter(1, "Introduction"),
    P("Electric vehicles (EVs) are becoming common on Indian roads. Electric two- and three-wheelers came first; electric cars, taxis and delivery fleets are now following. Many of these vehicles, particularly fleet vehicles and those without a private parking space, are charged at public charging stations that draw power from the city's low-voltage distribution network."),
    P("This project builds a software system that decides, for every vehicle that asks to charge, **which station it should go to and in which time slot it should plug in**, so that charging stays affordable without overloading the distribution transformers that supply the stations."),

    H2("1.1 Background"),
    P("The last step of the distribution network is the distribution transformer, which steps the 11 kV feeder voltage down to 415 V for a neighbourhood. Its rating is chosen for the expected load of the homes and shops it serves. A public DC fast charger typically delivers 25 to 150 kW, so a station with a few fast chargers is a large new load on that transformer."),
    P("If every driver goes to the nearest station and starts charging immediately, the chargers on one transformer can all be in use at the same moment, and the combined load can exceed the transformer's rating. Studies of residential feeders have shown that uncoordinated charging raises losses and causes overloads and voltage problems that coordinated charging largely avoids [1], [3]. The network can be reinforced, but that is slow and costly. Coordinating *where* and *when* vehicles charge, usually called smart charging, is a cheaper first step [2]."),

    H2("1.2 Problem Statement"),
    P("Given a set of vehicles that want to charge, a set of charging stations and the transformers that feed them, assign each vehicle a station and a starting time slot such that:"),
    ...bullets([
      "the vehicle can reach the station with the energy left in its battery;",
      "the vehicle charges at the lower of the charger's power rating and its own maximum charging power;",
      "no station has more vehicles charging than it has free chargers, in any time slot;",
      "no transformer carries more than its rating (existing load plus EV charging) in any time slot;",
      "vehicles with the least charge, and fleet vehicles with a deadline, are served first; and",
      "among the options that satisfy all of the above, the vehicle gets a convenient station and, where convenience is about equal, the cheapest slot.",
    ]),
    P("The decision must be fast enough for a live request, deterministic (the same input always gives the same answer) and easy to explain to a driver."),

    H2("1.3 Objectives"),
    ...numbered([
      "Define one data contract for vehicles, stations, transformers, routes, price forecasts and assignments, shared by all components.",
      "Build an optimization engine in C++ that never violates reachability, charger or transformer limits in any time slot.",
      "Build a central API service (FastAPI) through which every request and decision flows, with persistence in PostgreSQL and a live state in Redis.",
      "Use real public data where it exists: Indian electricity demand, local weather, substation locations, Indian EV specifications and road travel times.",
      "Build a simulator and a web dashboard to exercise and present the system.",
      "Measure the engine against an uncoordinated baseline, and cover the code with automated tests and continuous integration (CI).",
    ]),

    H2("1.4 Scope and Organisation"),
    P("The project is a working prototype. It covers the decision engine, the API with its database and live-state layers, real-data integration, a simulator, a dashboard and automated tests. It does not communicate with real chargers, handle payments, use live traffic or model feeder voltages. Chandigarh is used as the test city. Station networks and transformer ratings are synthetic, because transformer-level data is not published."),
    P("Chapter 2 reviews related work. Chapter 3 presents the system design and Chapter 4 the methodology and implementation. Chapter 5 covers testing, Chapter 6 the experimental results, and Chapter 7 concludes."),
  ];
}

// ======================================================================= 2
function ch2() {
  return [
    ...chapter(2, "Background and Related Work"),
    H2("2.1 EV Charging and the Distribution Grid"),
    P("Clement-Nyns, Haesen and Driesen [1] simulated plug-in hybrid vehicles charging on a residential distribution grid and found that uncoordinated charging increases power losses and voltage deviations, while coordinated charging keeps them within limits. Sortomme et al. [3] showed that coordinating charging to minimise feeder losses also flattens the load curve. Two points from this work shape our design: the binding limit is *power at a given time* rather than daily energy, and it is *local* to each transformer, so stations that share a transformer must be considered together."),

    H2("2.2 Smart-Charging Approaches"),
    P("García-Villalobos et al. [2] classify smart charging by who decides and what is optimised. In **centralised** schemes an operator collects the needs of all vehicles and solves one optimization problem; network limits can be enforced directly, but every vehicle must report to the operator [3]. In **decentralised** schemes each vehicle reacts to a broadcast signal, usually a price. Ma, Callaway and Hiskens [4] showed that a large EV population responding to such signals can fill the overnight valley in demand, and Gan, Topcu and Low [5] gave a decentralised protocol that converges to the optimal valley-filling schedule. Decentralised methods scale well but enforce a particular transformer's limit only indirectly."),
    P("This project follows the centralised approach. The API acts as the operator, and the decision covers both the station and the time slot."),

    H2("2.3 Techniques Used"),
    ...bullets([
      "**Assignment under capacity limits.** Assigning vehicles to (station, slot) pairs with charger and transformer capacities is a form of the generalised assignment problem, which is NP-hard [6]. Exact methods use mixed-integer programming; greedy methods process items in priority order using a priority queue [7]. They are not optimal but are fast and deterministic.",
      "**Forecasting.** Gradient-boosted regression trees (GBRT) [8], available in scikit-learn [9], capture daily and weekly cycles well. The usual baseline is *persistence*, which assumes the next value equals the current one [10].",
      "**Simulation.** Discrete-event simulation is the standard way to model queueing systems such as charging stations [11]. SimPy is a Python library for it [12].",
      "**Routing and open data.** OSRM computes driving distances and times on OpenStreetMap data and returns a full matrix in one request [13]. OpenStreetMap also maps many substations [14], and Open-Meteo provides free weather data [15].",
    ]),

    H2("2.4 Gap Addressed"),
    P("Station-recommendation methods rarely consider the transformer behind each station, while grid-side scheduling usually assumes the vehicle is already plugged in. This project chooses the station and the slot together under per-slot transformer limits, and it does so inside a complete, reproducible system. It also handles a detail that is easy to miss: a session longer than one slot uses a charger and draws power in *every* slot it spans."),
  ];
}

// ======================================================================= 3
function ch3() {
  return [
    ...chapter(3, "System Design"),
    H2("3.1 Architecture"),
    P("The system is built around one loop: a vehicle **requests** a charge, the system **checks** the grid and prices, the engine **decides**, the decision is **stored**, and the result is **shown**. One rule keeps the loop clean: vehicles and the dashboard never call the engine directly; everything goes through the API service. Figure 3.1 shows the components."),
    ...figure("architecture", "Figure 3.1", "System architecture", 5.7),
    P("* The dashboard currently runs on mock data shaped like the API contract; connecting it to the WebSocket is future work.", { align: L.d.AlignmentType.CENTER, run: { size: 19, italics: true }, after: 200 }),
    ...bullets([
      "**API service** (`api/`): FastAPI endpoints with Pydantic validation; `travel.py` for routing, `realdata.py` for weather and demand data, `livestate.py` for building the dashboard snapshot.",
      "**Engine** (`engine/`): a C++17 library compiled into the Python module `ev_engine`, exposing one function, `solve()`. If the module is not built, the API falls back to a simple Python stub with the same signature.",
      "**Stores**: PostgreSQL holds the permanent history; Redis holds the latest snapshot and a publish/subscribe channel used by the WebSocket endpoint.",
      "**Deployment**: Docker Compose runs four containers (dashboard, API, PostgreSQL, Redis) with one command. The API image compiles the engine in a separate build stage, so the runtime image has no compiler.",
    ]),

    H2("3.2 Data Contract"),
    P("The project began with five people working on five components, so the first decision was a fixed set of field names for every object that crosses a component boundary (`contracts/schemas.md`). The contract is mirrored in the Pydantic models, the C++ structs, the pybind11 binding and the Python stub, and the project rule is that all five copies change together. Table 3.1 summarises it."),
    ...tableBlock("Table 3.1", "Objects in the data contract", ["Object", "Key fields", "Purpose"], [
      ["Vehicle", "position, `current_battery_percent`, `battery_capacity_kwh`, `vehicle_max_charge_power_kw`, `target_battery_percent`; optional destination and deadline (fleet)", "Who needs a charge, and how much"],
      ["Station", "position, `transformer_id`, `number_of_chargers`, `available_chargers`, `charger_power_kw`, `queue_length`, `estimated_wait_time`", "Where charging is possible"],
      ["Transformer", "`transformer_capacity_kw`, `current_transformer_load_kw`", "The grid limit"],
      ["RouteInfo", "distance and time from vehicle to station; optional onward leg", "One row per vehicle–station pair"],
      ["Forecast", "`current_price_per_kwh`, `future_price_per_kwh[ ]`, `horizon_mins`", "Price per upcoming slot"],
      ["Assignment", "`vehicle_id`, `station_id`, `time_slot`, `est_cost`", "The engine's decision"],
    ], [1500, 4800, 2366], { size: 19, rules: true }),
    P("`transformer_id` appears on both Station and Transformer on purpose: the station's copy tells the engine which stations share a transformer. The number and length of time slots come from the forecast; six prices over 120 minutes give six 20-minute slots."),

    H2("3.3 Persistence and Live State"),
    P("PostgreSQL stores a chain of three tables (Figure 3.2): a request, the assignment made for it, and a bill. Only live requests (`POST /requests`) are billed; batch re-planning (`POST /optimize`) is recorded without a bill, so re-planning never charges a driver twice. Each run is written in one transaction, and a database error is rolled back and logged instead of failing the request."),
    ...figure("er", "Figure 3.2", "Tables of the persistence layer", 5.6),
    P("After each batch optimization the API builds a snapshot with the projected EV load and utilisation of every transformer per slot, the load of every station and each vehicle's assignment, and writes it to Redis. A small message on the `live_updates` channel tells each open WebSocket connection to forward the new snapshot."),

    H2("3.4 API"),
    ...tableBlock("Table 3.2", "Main API endpoints", ["Method", "Path", "Purpose"], [
      ["POST", "`/requests`", "One vehicle asks to charge; routed over real roads; stored and billed"],
      ["POST", "`/optimize`", "Re-plan the seed fleet; publish the live snapshot; store history (not billed)"],
      ["GET", "`/state/live`, `/assignments`", "Latest snapshot and assignments from Redis"],
      ["GET", "`/history/assignments`, `/requests`, `/billing/{id}`", "History from PostgreSQL"],
      ["GET", "`/context/now`", "Live weather, real demand curve for the next 24 h, data sources"],
      ["WS", "`/ws/live`", "Pushes the snapshot on connect and on every update"],
    ], [900, 3300, 4466], { size: 19, rules: true }),
  ];
}

// ======================================================================= 4
function ch4() {
  return [
    ...chapter(4, "Methodology and Implementation"),
    H2("4.1 Problem Formulation"),
    P("Let *V*, *S* and *T* be the vehicles, stations and transformers, and let the planning window of *H* minutes be divided into slots of length Δ. Vehicle *v* has battery capacity *B*~v~, current and target charge σ~v~ and τ~v~ (%), and maximum charging power *p*~v~. Station *s* has charger power *P*~s~, *n*~s~ free chargers and transformer *t*(*s*); transformer *t* has capacity *C*~t~ and existing load *L*~t~. The energy needed, the actual charging power and the charging time are:"),
    eq("*E*~v~ = max(0, τ~v~ − σ~v~) / 100 × *B*~v~        *p*~vs~ = min(*P*~s~, *p*~v~)        *D*~vs~ = 60 *E*~v~ / *p*~vs~", "(4.1)"),
    P("A session that starts in slot *k* ends at minute *k*Δ + *D*~vs~, so it occupies every slot from *k* to"),
    eq("*e* = max(*k*, ⌈(*k*Δ + *D*~vs~) / Δ⌉ − 1)", "(4.2)"),
    P("An earlier version of the engine reserved capacity only in the start slot, so a 50-minute session in 20-minute slots could overlap later sessions and overload a transformer. The current engine reserves every slot from *k* to *e* (Figure 4.1), and a regression test guards this."),
    ...figure("slots", "Figure 4.1", "A charging session reserves power and a charger in every slot it spans", 5.6),
    P("With a binary decision *x*~vsk~ (vehicle *v* starts at station *s* in slot *k*), the hard constraints are: at most one session per vehicle; reachability, (σ~v~/100)*B*~v~ ≥ 0.15 *d*~vs~ for travel distance *d*~vs~ in km; completion inside the window, *k*Δ + *D*~vs~ ≤ *H*; and, for every slot *j*,"),
    eq("Σ (sessions at *s* running in slot *j*) ≤ *n*~s~", "(4.3)"),
    eq("*L*~t~ + Σ (power of sessions on *t* running in slot *j*) ≤ *C*~t~", "(4.4)"),
    P("Solved exactly, this is a generalised assignment problem with time-coupled capacities, which is NP-hard [6]. Because the system must answer live requests quickly and identically every time, we use a greedy algorithm that enforces every hard constraint strictly and orders its choices by the agreed priority: **time, then convenience, then cost**."),

    H2("4.2 Optimization Engine"),
    P("The engine (`engine/src/optimizer.cpp`, about 300 lines of C++17) implements the following procedure."),
    ...code(`SOLVE(vehicles, stations, transformers, routes, forecasts)
  S <- number of forecast slots;  Δ <- horizon / S
  headroom[t][j] <- max(0, C_t - L_t);  free[s][j] <- available chargers at s
  Q <- vehicles ordered by urgency = (100 - battery %) + 1000 if fleet deadline
  for each vehicle v taken from Q:
      for each station s and start slot k:
          p <- min(P_s, p_v);  e <- last slot the session touches
          feasible if  v can reach s,  p >= 0.5 kW,  it finishes within H,
                   and for every j in k..e:
                       free[s][j] >= 1  and  headroom[t(s)][j] >= p
          keep the best feasible option by:
              convenience (travel + wait + onward leg; ties within 2 min)
              then cost (energy x slot price), then earlier slot, then station index
      if a feasible option exists:
          reserve p and one charger in slots k..e;  output (v, s, k, cost)
      else:
          output a best-effort row that reserves nothing (the vehicle waits)`),
    ...bullets([
      "**Time is a gate, not a weight.** Urgency fixes the order in which vehicles are served and the completion check removes options; neither is traded against price.",
      "**Convenience first, then cost.** Stations within two minutes of the most convenient one count as equal, and the cheapest slot among them wins. This is where time-of-use prices are used.",
      "**One row per vehicle.** If nothing is feasible the vehicle still receives a row, as the contract requires, but no grid capacity is reserved for it.",
      "**Determinism.** Every comparison has an explicit tie-break, so identical input gives identical output.",
    ]),
    P("Ordering costs O(*N* log *N*); evaluating options costs O(*N*·*M*·*S*) for *N* vehicles, *M* stations and *S* slots, times the number of slots a session spans. The engine is exposed to Python with pybind11 [16], which reads fields from any Python object, so it accepts the API's Pydantic models and plain test objects alike."),

    H2("4.3 API Service"),
    ...bullets([
      "**Real roads with a fallback.** For a live request, `travel.py` asks the OSRM table service for distance and time from the vehicle to every station in one call. Results are cached, calls are limited to one per second for the public server, and the timeout is 3 seconds. If OSRM is unavailable the module uses straight-line (haversine) distance at 30 km/h. The response header `X-Route-Source` reports which was used.",
      "**Best-effort storage.** Any PostgreSQL or Redis error is logged and the request still succeeds; reads return empty results instead of errors.",
      "**WebSocket push.** Each `/ws/live` connection runs one task that forwards snapshots and one that watches for the client leaving. Whichever ends first cancels the other before the Redis connection is closed.",
    ]),

    H2("4.4 Real-World Data"),
    P("The simulation uses real public data where it exists (Table 4.1). Each dataset records its source and licence, and `GET /context/now` reports them."),
    ...tableBlock("Table 4.1", "Real and simulated inputs", ["Input", "Real", "Simulated", "Source"], [
      ["Demand shape", "Hourly all-India demand, Jan 2024 – Jun 2025 (12,984 h), as 24 values per month and day type", "Transformer ratings and loading", "Grid-India via Mendeley Data [17]"],
      ["Heat effect", "+1.23% of mean demand per °C above a 22.5 °C daily mean (R^2^ = 0.57, 541 days)", "–", "Fitted on [17] and Open-Meteo history [15]"],
      ["Weather", "Live Chandigarh temperature (offline snapshot as fallback)", "–", "Open-Meteo [15]"],
      ["Substations", "50 substation locations in the Chandigarh tricity", "Capacities and loads", "OpenStreetMap [14]"],
      ["EV models", "Battery size and maximum DC power of 7 Indian models, weighted by 2025 brand sales share", "Individual cars and trips", "Manufacturer and press specifications"],
      ["Routing", "Road distance and free-flow drive time", "Traffic", "OSRM [13]"],
    ], [1350, 3600, 1650, 2066], { size: 18, rules: true }),
    P("The demand curve gives the *shape* of a transformer's non-EV load over the day. With a simulated capacity *C* and peak utilisation *u* (0.75 by default), the baseline load is *C* × *u* × shape(month, day type, hour) × (1 + 0.0123 × max(0, *T* − 22.5)), with temperature *T* in °C. Figure 4.2 shows that the winter curve has a deep night-time valley while the May curve stays high through the night. The API exposes this model through `/context/now`; the engine's transformer inputs still come from the seed data, and connecting the two is future work."),
    ...figure("demand_shape", "Figure 4.2", "Real hourly demand shape as a fraction of the daily peak (all-India, 2024–25)", 5.4),

    H2("4.5 Simulator"),
    ...bullets([
      "**Grid model (SimPy).** Each station is a process with Poisson arrivals (0.8 per hour by default), a queue and charging times drawn from a normal distribution (mean 24 min). Each one-minute tick sums a synthetic baseline (35% of capacity plus morning and evening peaks) and the power of every charging vehicle. When a transformer exceeds its rating, a safety latch takes half of its stations' chargers out of service.",
      "**Price forecaster (scikit-learn).** Real station prices were not available, so 14 days of hourly synthetic prices are generated per station (daily curve, weekend discount, load term, noise). One GBRT model (80 trees, depth 3) per station and future slot is trained on hour-of-day and day-of-week encodings and 1-hour and 24-hour price lags. Predictions are floored at Rs 1/kWh.",
      "**Fleet generator.** Places vehicles within ±4 km (north–south and east–west) of a station, draws battery levels skewed towards low charge, five charger profiles from 7 kW AC to 150 kW DC, targets 20–60 points above the current level, and marks 15% as fleet vehicles with a deadline one to six hours ahead.",
    ]),
    P("All three use seeded random generators, so runs are reproducible. The simulator writes contract-shaped files and can post generated vehicles to `/requests`; the API itself still reads its stations, transformers and forecasts from seed files."),

    H2("4.6 Dashboard"),
    P("The dashboard is a React 18 and TypeScript application built with Vite. The operations page shows stations and vehicles on a Leaflet map with OpenStreetMap tiles, together with station status, assignment details, simulation controls, an event feed and history charts. The driver dashboard shows battery status, a 24-hour price chart, recent sessions and a MapLibre map, and a separate page shows navigation to the assigned station. At present the dashboard uses mock data in the contract's shape."),
    ...screenshot("Operations dashboard: http://localhost:3000/dashboard", "Figure 4.3", "Operations dashboard", 3300),
    ...screenshot("Driver dashboard: http://localhost:3000/user", "Figure 4.4", "Driver dashboard", 3300),
  ];
}

// ======================================================================= 5
function ch5() {
  return [
    ...chapter(5, "Testing"),
    P("Because the engine protects physical equipment, testing concentrates on proving that its hard limits always hold and that a failure of a supporting service never turns into an error. The tests check contract shapes, invariants (no overload in any slot, no shared charger, one row per vehicle), determinism, resilience to failed services, and the bugs found during development."),
    ...tableBlock("Table 5.1", "Automated tests (run for this report inside the project's API Docker image)", ["Suite", "Tests", "Result"], [
      ["Engine regression tests (compiled C++ module)", "6", "6 passed"],
      ["API endpoints", "10", "6 passed, 4 skipped*"],
      ["Real data and routing", "15", "15 passed"],
      ["Price forecaster", "11", "11 passed"],
      ["Grid model", "10", "10 passed"],
      ["Fleet generator", "14", "14 passed"],
      ["**Total**", "**66**", "**62 passed, 4 skipped, 0 failed**"],
    ], [5000, 1300, 2366], { size: 20, aligns: [undefined, 1, undefined] }),
    P("*The four skipped tests need live PostgreSQL and Redis servers, which were not running for this run. The CI job for the Python tests starts both services so that these tests can run there.", { run: { size: 21 } }),
    P("Some representative engine tests are listed below."),
    ...bullets([
      "Two cars that each need three slots on a 100 kW transformer must not overlap; they start in slots 0 and 3.",
      "Two 40-minute sessions with one charger must not share any slot.",
      "Two one-slot sessions with one charger may run back to back, in slots 0 and 1.",
      "With prices [12, 11, 6, 9, 10, 12] the car is given slot 2, at a cost of 20 kWh × Rs 6.",
      "The same input solved twice gives identical output.",
    ]),
    P("A standalone C++ test runs the seed scenario with a constraint checker, and `scripts/smoke_test.py` makes 10 checks against the running stack. A GitHub Actions workflow runs four jobs on every push: the engine build and tests, the Python tests, the dashboard build, and the full stack with the smoke test."),
  ];
}

// ======================================================================= 6
function ch6() {
  const seed = R.seed, sc = R.scaling, s25 = sc.find((s) => s.n === 25), rt = R.runtime, fc = R.forecaster, gs = R.grid_sim;
  const order = ["EV-103", "EV-101", "EV-105", "EV-102", "EV-104"];
  const veh = { "EV-101": "18 → 80, 50 kW", "EV-102": "42 → 90, 7 kW", "EV-103": "9 → 70, 120 kW", "EV-104": "55 → 100, 50 kW", "EV-105": "30 → 85, 11 kW" };
  const seedRows = order.map((id) => {
    const a = seed.assignments.find((x) => x.vehicle_id === id), r = seed.smart_rows.find((x) => x.vid === id);
    return [id, veh[id], r.kwh.toFixed(1), a.station_id, String(a.time_slot), a.est_cost.toFixed(2), r.served ? "Scheduled" : "Waits"];
  });
  const f = (s, k) => `${s.naive[k]} / ${s.smart[k]}`;
  const peak = (o) => Math.max(...Object.values(o)).toFixed(1);
  return [
    ...chapter(6, "Results and Discussion"),
    H2("6.1 Experimental Setup"),
    P("The experiments were run for this report with a script that calls the compiled engine from the project's Docker image. The test network is the project's seed network in central Chandigarh: stations ST-1 (four 60 kW chargers, three free) and ST-2 (two 150 kW, both free) on transformer TX-A (250 kW rated, 180 kW existing load), and ST-3 (six 30 kW, one free) on TX-B (160 kW rated, 120 kW existing load). Only 70 kW and 40 kW of capacity are free."),
    P("The engine is compared with an **uncoordinated baseline** written for this report: each vehicle, in input order, goes to the station with the shortest travel time and starts as soon as a charger is free. It respects charger counts but ignores transformer limits and prices. A vehicle counts as *charged* if its session finishes inside the planning window. Generated fleets use the fleet generator (seed 42), straight-line travel times and GBRT price forecasts over a 4-hour window of twelve 20-minute slots."),

    H2("6.2 Seed Scenario"),
    P("The seed scenario has five vehicles and a 2-hour window of six slots. Table 6.1 lists the engine's decisions in the order it served the vehicles."),
    ...tableBlock("Table 6.1", "Engine decisions for the seed scenario", ["Vehicle", "Battery % → target, max power", "kWh", "Station", "Slot", "Cost (Rs)", "Outcome"], seedRows,
      [950, 2550, 750, 900, 650, 1150, 1716], { size: 19, aligns: [undefined, undefined, 2, 1, 1, 2, undefined] }),
    P("EV-103 has the lowest battery (9%) and is served first. ST-2 would be its most convenient station, but its 150 kW charger would draw 120 kW from this car, more than the 70 kW free on TX-A, so the engine sends it to ST-1 at once. EV-101 and EV-104 go to ST-2, where the price falls from Rs 12.0 to Rs 9.2 per kWh over the window, and receive later, cheaper slots. EV-102 and EV-105 accept only 7 and 11 kW, need about 165 and 135 minutes, and cannot finish within 2 hours, so they are told to wait. Under the baseline, EV-101 takes the only free charger at ST-3, the most urgent car EV-103 must wait until slot 4, and only two vehicles finish in the window against three for the engine (53.5 kWh against 90.1 kWh). Neither policy overloads a transformer with only five vehicles."),

    H2("6.3 Growing Fleets"),
    P("Fleets of 10 to 200 vehicles were generated around the same stations. Table 6.2 compares the two policies."),
    ...tableBlock("Table 6.2", "Uncoordinated versus coordinated charging over a 4-hour window (each cell: uncoordinated / coordinated)", ["Vehicles", "Peak load (% of rating)", "Overloaded transformer-slots", "Charged in window", "Average price (Rs/kWh)"],
      sc.map((s) => [String(s.n), `${peak(s.naive.peak_util)} / ${peak(s.smart.peak_util)}`, f(s, "overload_slots"), f(s, "served"), `${s.naive.avg_price.toFixed(2)} / ${s.smart.avg_price.toFixed(2)}`]),
      [1100, 1950, 1950, 1700, 1966], { size: 20, aligns: [1, 1, 1, 1, 1], rules: true }),
    ...numbered([
      `**The baseline overloads the grid even with ten vehicles.** Most vehicles are nearest to ST-1 or ST-2, whose fast chargers exceed TX-A's 70 kW of free capacity; TX-A reaches between ${peak(sc[0].naive.peak_util)}% and ${peak(sc.find((s) => s.n === 50).naive.peak_util)}% of its rating, with up to ${sc.find((s) => s.n === 200).naive.overload_slots} overloaded transformer-slots.`,
      "**The engine never exceeds a rating.** In every case peak load stays at or below 100% and no slot is overloaded.",
      `**With spare capacity the engine charges more vehicles; without it, fewer.** At 10 and 25 vehicles it charges ${sc[0].smart.served} and ${s25.smart.served} against ${sc[0].naive.served} and ${s25.naive.served}, because it spreads vehicles across stations and slots. From 50 vehicles the baseline completes slightly more charges, but only by loading TX-A up to about twice its rating. The engine levels off at 13–14 vehicles, which is what the two transformers' free capacity allows in four hours.`,
      `**Scheduled vehicles pay less.** The average price is ${pct(sc[0].smart.avg_price, sc[0].naive.avg_price)}% to ${pct(s25.smart.avg_price, s25.naive.avg_price)}% lower in most cases and about the same (${pct(sc.find((s) => s.n === 100).smart.avg_price, sc.find((s) => s.n === 100).naive.avg_price)}%) at 100 vehicles. In return, mean travel time rises from about 4–5 to about 7 minutes.`,
    ]),
    ...figure("fleet25_load", "Figure 6.1", "Transformer load per slot for a fleet of 25 vehicles", 6.0),
    ...figure("scaling", "Figure 6.2", "Peak transformer load and number of overloaded transformer-slots against fleet size", 6.0),

    H2("6.4 Speed"),
    P("To measure speed at city scale, one station with four 60 kW chargers was placed at each of the 50 real substation locations, each on its own 400 kW transformer with 250 kW existing load. Table 6.3 gives the median of three runs on a laptop (Intel Core i5-8265U, 12 GB RAM, Docker Desktop on Windows 11), including the conversion of the inputs from Python to C++."),
    ...tableBlock("Table 6.3", "Engine running time (50 stations, 12 slots)", ["Vehicles", "100", "250", "500", "1,000", "2,000", "4,000"], [
      ["solve() time (s)", ...rt.map((r) => r.seconds.toFixed(3))],
      ["Vehicles scheduled", ...rt.map((r) => r.served.toLocaleString("en-US"))],
    ], [2266, 1067, 1067, 1067, 1067, 1067, 1065], { size: 20, aligns: [undefined, 2, 2, 2, 2, 2, 2] }),
    P(`Four thousand vehicles are planned in about ${rt[rt.length - 1].seconds.toFixed(1)} seconds. Above about 2,000 vehicles the stations are full and the number scheduled stops growing.`),

    H2("6.5 Forecaster and Grid Model"),
    P(`Trained on 14 days of synthetic prices and tested on the next 2 days, the forecaster's mean absolute error was Rs ${Math.min(...fc.mae_model).toFixed(2)}–${Math.max(...fc.mae_model).toFixed(2)} per kWh for one to six slots ahead, against Rs ${Math.min(...fc.mae_persistence).toFixed(2)}–${Math.max(...fc.mae_persistence).toFixed(2)} for persistence. Because the prices are synthetic, this shows that the pipeline works, not how well it would predict real tariffs.`),
    P(`Run for 24 simulated hours without coordination, the SimPy grid model drove TX-A to ${gs["0.5"].peak["TX-A"]}% of its rating at 0.5 arrivals per station per hour and ${gs["2"].peak["TX-A"]}% at 2 arrivals per hour. The safety latch acts only after an overload and cannot stop sessions already running, which is why the engine prevents overloads at the planning stage.`),

    H2("6.6 Discussion"),
    P("The results support the main claim: **coordinating where and when vehicles charge keeps every transformer within its rating, while the uncoordinated policy overloads it heavily even with few vehicles.** Coordination also lowers the price paid and, when capacity is available, lets more vehicles charge."),
    P("The trade-offs are also clear. When demand exceeds capacity, the engine schedules fewer vehicles than the baseline appears to serve; the difference is load the transformer cannot carry safely, and those vehicles would be planned in a later window. The greedy method is fast and transparent but not optimal. The transformer ratings, existing loads and prices are assumptions, the window is fixed (so slow AC chargers that need longer are never scheduled), and the experiments use straight-line travel times."),
  ];
}

// ======================================================================= 7
function ch7() {
  return [
    ...chapter(7, "Conclusion and Future Scope"),
    H2("7.1 Conclusion"),
    P("The project built a complete working system for grid-aware EV charging: a shared data contract; a deterministic C++ engine that chooses a station and a slot for each vehicle without ever violating reachability, charger or transformer limits in any slot a session spans; a FastAPI service that routes over real roads and stores every decision; a layer of real public data; a simulator; a dashboard; and 66 automated tests with CI."),
    P(`In the experiments, the uncoordinated policy loaded the busiest transformer to between 162% and 207% of its rating, while the engine kept every transformer at or below 100% and lowered the average price paid in most cases. It planned 4,000 vehicles across 50 stations in about 1.2 seconds. Development also showed that the hardest part is not the objective but getting the constraints exactly right: reserving capacity only in a session's start slot was a real bug, caught and fixed with a test.`),

    H2("7.2 Limitations"),
    ...bullets([
      "Transformer ratings, existing loads and the station network are assumed; prices are synthetic.",
      "The engine receives one existing load per transformer for the whole window rather than the real per-slot curve.",
      "A session that cannot finish within the window is not scheduled, even partially.",
      "The greedy method is not guaranteed to be optimal.",
      "The dashboard runs on mock data, and stations are not connected to real chargers.",
    ]),

    H2("7.3 Future Scope"),
    ...numbered([
      "Feed the engine a per-slot baseline from the real demand curve and per-slot charger availability, and add an explicit assigned/queued status to the Assignment contract.",
      "Add a simulated clock inside the API that moves vehicles, charges them and re-plans, with a parallel uncoordinated world for live comparison.",
      "Connect the dashboard to `/ws/live` and show transformer load on a 3D map with a coordinated-versus-uncoordinated toggle.",
      "Compare the greedy schedule with an exact mixed-integer solution, and allow partial charging across rolling windows.",
      "Use real tariffs, real station locations, and the OCPP protocol [18] to control real chargers.",
    ]),
  ];
}

const REFS = [
  'K. Clement-Nyns, E. Haesen and J. Driesen, "The impact of charging plug-in hybrid electric vehicles on a residential distribution grid," *IEEE Transactions on Power Systems*, vol. 25, no. 1, pp. 371–380, 2010.',
  'J. García-Villalobos, I. Zamora, J. I. San Martín, F. J. Asensio and V. Aperribay, "Plug-in electric vehicles in electric distribution networks: A review of smart charging approaches," *Renewable and Sustainable Energy Reviews*, vol. 38, pp. 717–731, 2014.',
  'E. Sortomme, M. M. Hindi, S. D. J. MacPherson and S. S. Venkata, "Coordinated charging of plug-in hybrid electric vehicles to minimize distribution system losses," *IEEE Transactions on Smart Grid*, vol. 2, no. 1, pp. 198–205, 2011.',
  'Z. Ma, D. S. Callaway and I. A. Hiskens, "Decentralized charging control of large populations of plug-in electric vehicles," *IEEE Transactions on Control Systems Technology*, vol. 21, no. 1, pp. 67–78, 2013.',
  'L. Gan, U. Topcu and S. H. Low, "Optimal decentralized protocol for electric vehicle charging," *IEEE Transactions on Power Systems*, vol. 28, no. 2, pp. 940–951, 2013.',
  'S. Martello and P. Toth, *Knapsack Problems: Algorithms and Computer Implementations*. Chichester: John Wiley & Sons, 1990.',
  'T. H. Cormen, C. E. Leiserson, R. L. Rivest and C. Stein, *Introduction to Algorithms*, 3rd ed. Cambridge, MA: MIT Press, 2009.',
  'J. H. Friedman, "Greedy function approximation: A gradient boosting machine," *The Annals of Statistics*, vol. 29, no. 5, pp. 1189–1232, 2001.',
  'F. Pedregosa et al., "Scikit-learn: Machine learning in Python," *Journal of Machine Learning Research*, vol. 12, pp. 2825–2830, 2011.',
  'R. J. Hyndman and G. Athanasopoulos, *Forecasting: Principles and Practice*, 3rd ed. Melbourne: OTexts, 2021.',
  'J. Banks, J. S. Carson, B. L. Nelson and D. M. Nicol, *Discrete-Event System Simulation*, 5th ed. Upper Saddle River, NJ: Pearson, 2010.',
  'SimPy, "Discrete event simulation for Python," documentation. Available: https://simpy.readthedocs.io/',
  'D. Luxen and C. Vetter, "Real-time routing with OpenStreetMap data," in *Proc. 19th ACM SIGSPATIAL International Conference on Advances in Geographic Information Systems*, 2011, pp. 513–516.',
  'OpenStreetMap contributors, OpenStreetMap, licensed under ODbL 1.0. Available: https://www.openstreetmap.org/copyright',
  'Open-Meteo, "Free weather API," licensed under CC BY 4.0. Available: https://open-meteo.com/',
  'pybind11, "Seamless operability between C++11 and Python," documentation. Available: https://pybind11.readthedocs.io/',
  '"Electricity demand, solar and wind generation data of India at 1-hour interval" (source: Grid-India), Mendeley Data, version 2, CC BY 4.0. DOI: 10.17632/y58jknpgs8.2',
  'Open Charge Alliance, *Open Charge Point Protocol (OCPP) 2.0.1*. Available: https://openchargealliance.org/',
];

function references() {
  const { Paragraph, TextRun, AlignmentType } = L.d;
  return [
    ...plainTitle("References"),
    ...REFS.map((r, i) => new Paragraph({
      children: [new TextRun({ text: `[${i + 1}]\t`, font: L.FONT, size: 21 }), ...L.runs(r, { size: 21 })],
      tabStops: [{ type: "left", position: 540 }], indent: { left: 540, hanging: 540 },
      alignment: AlignmentType.LEFT, spacing: { after: 50, line: 252 },
    })),
  ];
}

function appendix() {
  return [
    ...plainTitle("Appendix: Running the Project"),
    P("With Docker installed, the whole system starts with one command from the repository root:"),
    ...code(`docker compose up --build`),
    P("The dashboard is then at `http://localhost:3000` (operations map at `/dashboard`) and the interactive API documentation at `http://localhost:8000/docs`. The end-to-end check and the component tests are run with:"),
    ...code(`python scripts/smoke_test.py                      # against the running stack
python -m pytest api/tests simulator/tests        # Python tests
cd dashboard && npm ci && npm run build           # dashboard build`),
    P("A live charging request and its response look like this:"),
    ...code(`POST /requests
{ "vehicle_id": "EV-101", "vehicle_latitude": 30.7280, "vehicle_longitude": 76.7920,
  "current_battery_percent": 18, "battery_capacity_kwh": 50,
  "target_battery_percent": 80, "vehicle_max_charge_power_kw": 50 }

200 OK    X-Route-Source: osrm
{ "vehicle_id": "EV-101", "station_id": "...", "time_slot": ..., "est_cost": ... }`),
  ];
}

module.exports = { ch1, ch2, ch3, ch4, ch5, ch6, ch7, references, appendix };
