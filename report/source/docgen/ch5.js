const L = require("./lib");
const { P, H2, H3, bullets, numbered, table, tabCaption, chapter, figure, code, eq, screenshot } = L;

function ch5() {
  return [
    ...chapter(5, "Methodology and Implementation"),
    P("This chapter explains how each component works. It starts with the mathematical model of the charging problem and the algorithm that solves it, then covers the API service, the real-world data, the simulator, the dashboard and the development process."),

    H2("5.1 Problem Formulation"),
    P("We first state the problem precisely, as an integer program, and then explain why we solve it with a greedy method instead of a general solver."),
    H3("5.1.1 Notation"),
    tabCaption("Table 5.1: Notation"),
    table(["Symbol", "Meaning"], [
      ["*V*, *S*, *T*", "Sets of vehicles, stations and transformers"],
      ["*K* = {0, …, *k*~max~}", "Time slots of the planning window; *H* = window length (min), Δ = *H* / |*K*| = slot length"],
      ["*B*~v~, σ~v~, τ~v~, *p*~v~", "Battery capacity (kWh), current and target state of charge (%), max charging power (kW) of vehicle *v*"],
      ["*P*~s~, *n*~s~, *w*~s~, *t*(*s*)", "Charger power (kW), free chargers, waiting time (min) and transformer of station *s*"],
      ["*C*~t~, *L*~t~", "Capacity and baseline (non-EV) load of transformer *t* (kW)"],
      ["*d*~vs~, θ~vs~, θ′~vs~", "Distance (km) and travel time (min) from *v* to *s*; onward time to the fleet destination"],
      ["π~s,k~", "Forecast price at station *s* in slot *k* (Rs/kWh)"],
      ["*x*~vsk~ ∈ {0, 1}", "Decision: vehicle *v* starts charging at station *s* in slot *k*"],
    ], [2600, 6066], { size: 19 }),
    H3("5.1.2 Derived quantities"),
    P("The energy a vehicle needs, the power it will actually charge at, and the charging duration are:"),
    eq("*E*~v~ = max(0, (τ~v~ − σ~v~) / 100) × *B*~v~", "(5.1)"),
    eq("*p*~vs~ = min(*P*~s~ , *p*~v~)", "(5.2)"),
    eq("*D*~vs~ = 60 × *E*~v~ / *p*~vs~   (minutes)", "(5.3)"),
    P("A session that starts in slot *k* finishes at minute *k*Δ + *D*~vs~ and therefore occupies every slot from *k* up to the last slot it touches:"),
    eq("*e*(*v*, *s*, *k*) = max(*k*, ⌈(*k*Δ + *D*~vs~) / Δ⌉ − 1)", "(5.4)"),
    P("Equation (5.4) is the detail that the first version of our engine got wrong: it reserved capacity only in the start slot, so a 50-minute session in 20-minute slots could overlap with later sessions and overload a transformer in the second and third slots. The corrected engine reserves every slot from *k* to *e* (Fig. 5.1)."),
    ...figure("slots", "Fig. 5.1: A session reserves power and a charger in every slot it spans", 6.0),
    H3("5.1.3 Constraints"),
    P("Using the indicator **1**[*k*′ ≤ *j* ≤ *e*(*v*,*s*,*k*′)], which is 1 if a session starting in slot *k*′ is still running in slot *j*, the constraints are:"),
    eq("Σ~s,k~ *x*~vsk~ ≤ 1   for every vehicle *v*", "(5.5)"),
    eq("*x*~vsk~ = 0  unless  (σ~v~ / 100) *B*~v~ ≥ 0.15 × *d*~vs~", "(5.6)"),
    eq("*x*~vsk~ = 0  unless  *k*Δ + *D*~vs~ ≤ *H*", "(5.7)"),
    eq("Σ~v~ Σ~k′~ **1**[*k*′ ≤ *j* ≤ *e*] *x*~vsk′~ ≤ *n*~s~   for every station *s* and slot *j*", "(5.8)"),
    eq("*L*~t~ + Σ~s: t(s)=t~ Σ~v~ Σ~k′~ **1**[*k*′ ≤ *j* ≤ *e*] *p*~vs~ *x*~vsk′~ ≤ *C*~t~   for every *t*, *j*", "(5.9)"),
    P("Constraint (5.5) gives each vehicle at most one session. (5.6) is reachability, using an assumed consumption of 0.15 kWh per km. (5.7) requires the charge to finish inside the planning window. (5.8) and (5.9) are the charger and transformer limits in every slot, which are the constraints that protect the grid."),
    H3("5.1.4 Objective"),
    P("The project's agreed priority order is **time, then convenience, then cost**. Urgent vehicles are served first; for each vehicle the preferred option minimises the convenience cost"),
    eq("*c*~vs~ = θ~vs~ + *w*~s~ + θ′~vs~", "(5.10)"),
    P("and, among options whose convenience is within two minutes of the best, the energy cost"),
    eq("cost~vsk~ = *E*~v~ × π~s,k~", "(5.11)"),
    P("Written as a single integer program, this is a generalised assignment problem with time-coupled capacity constraints. Such problems are NP-hard [9], and solving them exactly needs a mixed-integer solver whose running time is hard to predict. For a system that must answer a live request quickly and identically every time, we chose a greedy algorithm that enforces (5.5) to (5.9) *strictly* and approximates the objective by processing vehicles in priority order."),

    H2("5.2 The Optimization Engine"),
    P("The engine is about 300 lines of C++17 (`engine/src/optimizer.cpp`). It exposes one function with a frozen signature:"),
    ...code(`std::vector<Assignment> solve(const std::vector<Vehicle>&     vehicles,
                              const std::vector<Station>&     stations,
                              const std::vector<Transformer>& transformers,
                              const std::vector<RouteInfo>&   routes,
                              const std::vector<Forecast>&    forecasts);`),
    H3("5.2.1 Algorithm"),
    P("Fig. 5.2 shows the steps and the listing below gives the pseudocode."),
    ...figure("engine_flow", "Fig. 5.2: Flow of the greedy, grid-aware engine", 5.4),
    ...code(`SOLVE(vehicles, stations, transformers, routes, forecasts):
  S  <- max length of any forecast price list      // number of slots
  Δ  <- horizon_mins / S                            // slot length
  for each transformer t, slot j:  headroom[t][j] <- max(0, C_t - L_t)
  for each station s, slot j:      free[s][j]     <- available_chargers_s
  Q  <- max-heap of vehicles by urgency
        urgency(v) = (100 - battery%) + (1000 if v has a fleet deadline)
        ties broken by smaller vehicle_id
  while Q not empty:
      v <- pop(Q);  best <- none
      for each station s, slot k:
          p <- min(P_s, p_v);  finish <- kΔ + 60·E_v/p;  e <- last slot touched
          feasible <- reachable(v,s) and p >= 0.5 kW and finish <= H
                      and for all j in k..e: free[s][j] >= 1
                                             and headroom[t(s)][j] >= p
          if feasible and BETTER(candidate, best): best <- candidate
          remember least-bad candidate as fallback
      if best exists:
          for j in best.k .. best.e:  free[s][j] -= 1;  headroom[t(s)][j] -= p
          emit (v, best.s, best.k, E_v·price)
      else:
          emit fallback row (vehicle queues; no grid power is reserved)

BETTER(a, b):   // tiered comparison
  if |a.convenience - b.convenience| > 2 min: return a.convenience < b.convenience
  if a.cost != b.cost:                        return a.cost < b.cost
  if a.slot != b.slot:                        return a.slot < b.slot
  return a.station_index < b.station_index`),
    H3("5.2.2 Design decisions"),
    ...bullets([
      "**Time as a gate, not a weight.** Urgency decides the *order* in which vehicles are served, and the completion check (5.7) decides which options are allowed. Neither is traded off against money, which keeps the behaviour easy to explain: a car on 9% battery is never pushed back to save a rupee.",
      "**Convenience before cost, with a tolerance.** Stations within two minutes of the most convenient one are treated as equally convenient, and then the cheapest slot wins. This is where the time-of-use price optimisation happens.",
      "**Every vehicle gets a row.** If no option is feasible (the vehicle cannot reach any station, or the grid is saturated), the engine still returns its least-bad option so that the API contract (one assignment per vehicle) holds, but it reserves no power for it. The vehicle is effectively told to wait.",
      "**Determinism.** Every comparison has an explicit tie-break, ending with the station's index, so the same input always gives the same output. This is checked by a regression test.",
      "**Separate per-slot state.** Headroom and free chargers are tracked as two-dimensional arrays (transformer × slot, station × slot), and look-ups use hash maps, so each check is O(1).",
    ]),
    tabCaption("Table 5.2: Engine constants"),
    table(["Constant", "Value", "Meaning"], [
      ["`KWH_PER_KM`", "0.15", "Energy use assumed for the reachability check"],
      ["`CONVENIENCE_TOL`", "2.0 min", "Stations this close in convenience are tied; cost decides"],
      ["`WAIT_W`", "1.0", "Weight of station waiting time in convenience"],
      ["`MIN_POWER`", "0.5 kW", "Below this a charger cannot usefully charge"],
      ["Fallback slot length", "30 min", "Used only if a forecast has no horizon"],
    ], [2300, 1300, 5066], { size: 19 }),
    H3("5.2.3 Complexity"),
    P("Ordering the vehicles costs O(*N* log *N*). For each of the *N* vehicles the engine evaluates *M* stations × *S* slots, and each candidate checks up to *S* slots it may span, giving O(*N*·*M*·*S*^2^) in the worst case and O(*N*·*M*·*S*) when sessions are short compared with the window. Memory is O(*T*·*S* + *M*·*S* + *N*·*M*) for the per-slot state and the route table. Measured running times are given in Section 7.5.", { before: 160 }),
    H3("5.2.4 Python binding and fallback"),
    P("`engine/bindings/bindings.cpp` uses pybind11 [21] to expose `solve()` as `ev_engine.solve`. The binding reads attributes from any Python object, so it accepts Pydantic models from the API and plain objects from tests alike, and it converts optional fleet fields (Python `None`) to a NaN or empty-string sentinel in C++. The API imports the compiled module and falls back to `engine_stub.py`, a naive nearest-station placeholder with the same signature, only when the module is not built:"),
    ...code(`try:
    import ev_engine as engine          # compiled C++ engine (built into the image)
except ImportError:                     # local development without the build
    from . import engine_stub as engine`),

    H2("5.3 API Service"),
    P("The API (`api/app/main.py`, FastAPI [22]) implements the endpoints of Table 4.5. Three implementation details deserve mention."),
    H3("5.3.1 Live requests over real roads"),
    P("For `POST /requests`, `travel.py` asks the OSRM `table` service [15] for the driving distance and time from the vehicle to every station, and, for fleet vehicles, from every station to the destination, all in a single HTTP request. Results are cached (about 110 m grid for the car position, up to 2,048 entries) and calls are throttled to one per second to respect the public server's fair-use policy. If OSRM is switched off, slow (3-second timeout) or unreachable, the module falls back to great-circle (haversine) distance at an assumed urban speed of 30 km/h, so a request never fails because of routing."),
    H3("5.3.2 Best-effort persistence"),
    P("The `persist_run()` function writes the request → assignment → bill chain in one transaction. Any exception rolls the transaction back and is logged as a warning. Reads from PostgreSQL and Redis follow the same rule and return an empty result instead of an error. This implements NFR-4: an outage of a supporting service degrades the system but never breaks a successful decision."),
    H3("5.3.3 WebSocket push"),
    P("The `/ws/live` handler runs two asynchronous tasks per connection: one forwards a new snapshot whenever Redis publishes on `live_updates`, and the other waits for the browser to disconnect. Whichever finishes first ends the connection; the other is cancelled and awaited before the Redis connection is closed, which avoids leaked connections and 'task exception was never retrieved' errors that appeared in an earlier version."),

    H2("5.4 Real-World Data Integration"),
    P("The simulation is anchored to real data wherever a public source exists. Table 5.3 lists what is real and what is still simulated; every dataset records its source and licence, which the API reports at `GET /context/now`."),
    tabCaption("Table 5.3: Datasets used"),
    table(["Data", "What is real", "What is simulated", "Source and licence"], [
      ["Electricity demand shape", "Hourly demand curve per month, weekday and weekend (Jan 2024 – Jun 2025, 12,984 hours)", "Each transformer's capacity and peak loading", "Grid-India via Mendeley Data [20], CC BY 4.0"],
      ["Heat effect on demand", "+1.23% of mean demand per °C above a 22.5 °C daily mean (R^2^ = 0.57, 541 days)", "–", "Fitted on [20] and Open-Meteo history [17]"],
      ["Weather", "Live Chandigarh temperature (10-min cache); offline snapshot", "–", "Open-Meteo [17], CC BY 4.0"],
      ["Substations", "50 substation locations in the Chandigarh tricity (66 kV / 220 kV where tagged)", "Capacities and loads", "OpenStreetMap [16], ODbL 1.0"],
      ["EV models", "Battery size and max DC power of 7 popular Indian EVs; 2025 brand sales shares", "Each car's position, battery level and trips", "Manufacturer and motoring-press specifications"],
      ["Road routing", "Road distance and free-flow drive time", "Traffic congestion", "OSRM on OpenStreetMap [15], ODbL 1.0"],
    ], [1500, 2900, 1800, 2466], { size: 17 }),
    H3("5.4.1 Demand curve and baseline load"),
    P("The demand dataset gives all-India hourly demand. We normalised each day by its peak hour and averaged by month and by weekday or weekend, giving 24 numbers between 0 and 1 for each of 24 month–day-type combinations (Fig. 5.3). The curve is used as the *shape* of the non-EV load on a transformer, with linear interpolation between hours:", { before: 160 }),
    eq("*L*~t~(time) = *C*~t~ × *u*~peak~ × shape(month, day type, hour) × heat(*T*)", "(5.12)"),
    eq("heat(*T*) = 1 + 0.01226 × max(0, *T* − 22.5 °C)", "(5.13)"),
    P("where *u*~peak~ is an assumed peak utilisation (0.75 by default). The shape and the heat effect are real; the transformer capacity and *u*~peak~ are assumptions, because DISCOMs do not publish transformer data. Fig. 5.3 shows that the winter curve has a deep night-time valley and a late-morning peak, while the May curve is much flatter because air-conditioning keeps demand high through the night."),
    ...figure("demand_shape", "Fig. 5.3: Real hourly demand shape (fraction of the daily peak), all-India, 2024–25", 6.0),
    H3("5.4.2 Indian EV models"),
    tabCaption("Table 5.4: EV models used for the fleet"),
    table(["Model", "Battery (kWh)", "Max DC power (kW)", "Sales weight"], [
      ["Tata Nexon EV 45", "45.0", "60", "0.152"],
      ["Tata Punch EV 35", "35.0", "50", "0.152"],
      ["Tata Tiago EV 24", "24.0", "25", "0.152"],
      ["MG Windsor EV 38", "38.0", "50", "0.165"],
      ["MG ZS EV 50.3", "50.3", "50", "0.165"],
      ["Mahindra BE 6 59", "59.0", "140", "0.108"],
      ["Mahindra BE 6 79", "79.0", "175", "0.108"],
    ], [3300, 1700, 1900, 1766], { size: 19, aligns: [undefined, 2, 2, 2] }),
    P("Weights come from 2025 brand sales shares, split equally across each brand's models, so that a generated fleet has a realistic mix of small city cars and fast-charging SUVs.", { before: 160 }),

    H2("5.5 Simulator"),
    P("The simulator (`simulator/`) generates the inputs that would come from a real charging network. It has three modules, each emitting objects in the exact contract shape, and an orchestrator (`run.py`) that runs them together and can publish vehicles to the live API."),
    H3("5.5.1 Grid model (SimPy)"),
    P("Each station is a SimPy process [14]. Vehicles arrive as a Poisson process (default 0.8 per station per hour); an arriving vehicle starts charging if a charger is free and joins a queue otherwise; charging lasts a normally distributed time (mean 24 minutes, minimum 2). The model advances in one-minute ticks. In each tick it removes finished sessions, promotes queued vehicles to freed chargers, and computes each transformer's load as a synthetic baseline (35% of capacity plus Gaussian morning and evening peaks) plus the power of every charging vehicle. If a transformer exceeds 100% of its capacity, a **safety latch** marks half of the chargers on its stations as unavailable, imitating the load shedding a utility would apply. All randomness comes from a seeded generator, so runs are reproducible."),
    H3("5.5.2 Price forecaster (scikit-learn)"),
    P("Real time-of-use prices per station were not available, so the forecaster first generates 14 days of hourly synthetic prices per station: a station-specific base price, a daily curve with morning and evening peaks and a night-time valley, a small weekend discount, a load-dependent term and Gaussian noise. It then trains one `GradientBoostingRegressor` [11], [12] per station per future slot (80 trees, depth 3, learning rate 0.05) on the features in Table 5.5. Predictions are clipped at a floor of Rs 1/kWh so the engine never sees a negative price."),
    tabCaption("Table 5.5: Forecaster features"),
    table(["Feature", "Description"], [
      ["sin(2π·hour/24), cos(2π·hour/24)", "Hour of day on a circle, so 23:00 and 00:00 are close"],
      ["sin(2π·dow/7), cos(2π·dow/7)", "Day of week on a circle"],
      ["Price lag 1 h (all stations)", "Short-term momentum"],
      ["Price lag 24 h (all stations)", "Same hour yesterday"],
    ], [3500, 5166], { size: 19 }),
    H3("5.5.3 Fleet generator", ),
    P("The vehicle generator places vehicles within 4 km of the station anchors, draws battery levels from a distribution skewed towards low charge (25% critical at 5–25%, 40% low at 15–45%), draws charging profiles from five archetypes (7 kW AC to 150 kW ultra-rapid DC) with small random variation, sets a target 20–60 percentage points above the current level, and marks a configurable fraction (15% by default) as fleet vehicles with a destination and a deadline one to six hours ahead.", { before: 160 }),

    H2("5.6 Dashboard"),
    P("The dashboard is a React 18 and TypeScript single-page application built with Vite and styled with Tailwind CSS. Maps use Leaflet with OpenStreetMap-based tiles; MapLibre is included for the planned 3D grid view. It is served by Nginx in its own container. It has four pages:"),
    ...bullets([
      "**Landing page** (`/`): introduces the system with headline figures (active fleet, grid load, waiting times) and feature cards.",
      "**Operations dashboard** (`/dashboard`): a city map with station and vehicle markers; a sidebar listing vehicles with battery levels; station status with utilisation and price; an information drawer showing a vehicle's assignment (station, slot, cost, wait) or a station's load and queue; simulation controls (play, pause, speed); an event feed; and historical charts of average fleet battery, chargers in use, completed charges and average waiting time.",
      "**Driver dashboard** (`/user`): battery status and remaining range, savings from smart charging, a 24-hour price forecast chart and recent charging sessions.",
      "**Navigation page** (`/user/navigate/:vehicleId/:stationId`): the route to the assigned station with the reserved slot and arrival time.",
    ]),
    P("At the time of writing the dashboard runs its fleet animation on built-in mock data shaped exactly like the API contract; connecting it to `/ws/live` is the next step of the roadmap (Chapter 8). The API and engine are already live and can be explored through the automatically generated OpenAPI documentation at `/docs`."),
    ...screenshot("Landing page (http://localhost:3000/)", "Fig. 5.4: Landing page"),
    ...screenshot("Operations dashboard with map, sidebar and information drawer (http://localhost:3000/dashboard)", "Fig. 5.5: Operations dashboard"),
    ...screenshot("Driver dashboard (http://localhost:3000/user)", "Fig. 5.6: Driver dashboard"),
    ...screenshot("Navigation page with reserved slot", "Fig. 5.7: Driver navigation page"),
    ...screenshot("FastAPI interactive documentation (http://localhost:8000/docs)", "Fig. 5.8: Automatically generated API documentation"),

    H2("5.7 Development Process"),
    P("The project was carried out in phases, tracked with Git and GitHub:"),
    tabCaption("Table 5.6: Project phases"),
    table(["Phase", "Period", "Work done"], [
      ["Walking skeleton", "June 2026", "Data contract, FastAPI stub, Python mock engine, Docker Compose, first Leaflet dashboard"],
      ["Components", "June – July 2026", "C++ engine and binding; PostgreSQL persistence, live requests and WebSocket; Redis live state and routing generator; SimPy grid model, GBRT forecaster and fleet generator; operations and driver dashboards"],
      ["Integration and hardening", "July 2026", "Double-billing fix, live GPS honoured, WebSocket teardown, simulator CLI validation and contract checker"],
      ["Phase 0: housekeeping", "December 2026", "Single dashboard with working maps, CI for engine, Python and dashboard, engine fix to reserve every slot a session spans"],
      ["Real data", "December 2026", "Demand curve, heat model, live weather, substations, Indian EV models and OSRM routing"],
    ], [2000, 1700, 4966], { size: 19 }),
    P("Conventions were written down in a shared `AGENTS.md` file: exact pinned dependency versions, small commits prefixed with the area (for example `engine: reserve every slot a session spans`), no secrets or build output in the repository, a test for every fix, and the rule that a change to a contract field must update all five mirrors in the same commit.", { before: 160 }),
  ];
}

module.exports = { ch5 };
