const L = require("./lib");
const { P, H2, H3, bullets, numbered, table, tabCaption, chapter, figure, code } = L;

function ch3() {
  return [
    ...chapter(3, "Requirements and System Analysis"),
    P("Before designing the system we listed who would use it, what it must do, and the qualities it must have. This chapter records those requirements; Chapter 6 checks the implementation against them."),

    H2("3.1 Stakeholders"),
    ...bullets([
      "**Driver (private EV owner or taxi driver):** wants to be told where to charge and when, with an estimate of the cost, without a long detour or wait.",
      "**Fleet operator (delivery or ride-hailing):** has vehicles with destinations and deadlines; wants every vehicle charged in time at the lowest total cost.",
      "**Charging-point operator:** wants chargers used well and queues kept short.",
      "**Distribution company (DISCOM) / grid operator:** wants no transformer overloaded, and wants to see where and when the grid is under stress.",
    ]),

    H2("3.2 Functional Requirements"),
    tabCaption("Table 3.1: Functional requirements"),
    table(["ID", "Requirement", "Implemented in"], [
      ["FR-1", "Accept a live charging request for one vehicle and return its station, time slot and estimated cost.", "`POST /requests`"],
      ["FR-2", "Re-plan the whole fleet in one batch.", "`POST /optimize`"],
      ["FR-3", "Never assign a vehicle to a station it cannot reach with its current charge.", "Engine (reachability gate)"],
      ["FR-4", "Never exceed a station's free chargers or a transformer's capacity in any time slot.", "Engine (per-slot reservation)"],
      ["FR-5", "Serve the most urgent vehicles first (lowest battery, fleet deadline).", "Engine (priority queue)"],
      ["FR-6", "Use real road distances and travel times, with an offline fallback.", "`travel.py` (OSRM / haversine)"],
      ["FR-7", "Use a forecast of future prices per station.", "Price forecaster, `Forecast` contract"],
      ["FR-8", "Store every request, decision and bill permanently.", "PostgreSQL tables"],
      ["FR-9", "Publish a dashboard-ready live snapshot after every decision and push it to open dashboards.", "Redis + `/ws/live`"],
      ["FR-10", "Report the real-world context: weather, demand curve and data provenance.", "`GET /context/now`"],
      ["FR-11", "Show stations, vehicles, assignments and grid load on a map.", "React dashboard"],
      ["FR-12", "Generate synthetic grid states, prices and vehicles for testing.", "`simulator/`"],
    ], [800, 5400, 2466], { size: 19 }),

    H2("3.3 Non-Functional Requirements"),
    tabCaption("Table 3.2: Non-functional requirements"),
    table(["ID", "Quality", "Requirement"], [
      ["NFR-1", "Correctness", "Hard limits (reachability, chargers, transformer capacity) are never violated, in any slot."],
      ["NFR-2", "Determinism", "Identical input always gives identical output; every comparison in the engine has an explicit tie-break."],
      ["NFR-3", "Performance", "A single live request is answered well within a second; a batch of thousands of vehicles within seconds."],
      ["NFR-4", "Resilience", "A Redis or PostgreSQL outage, or an unreachable OSRM or weather server, must never turn a successful request into an HTTP 500 error."],
      ["NFR-5", "Maintainability", "One data contract shared by all components; field names never renamed silently."],
      ["NFR-6", "Portability", "The whole stack starts with one command (`docker compose up --build`) on Windows, macOS or Linux."],
      ["NFR-7", "Testability", "Every component has automated tests; CI runs them on every push."],
      ["NFR-8", "Transparency", "Every real dataset carries its source and licence; simulated values are labelled as such."],
    ], [900, 1500, 6266], { size: 19 }),

    H2("3.4 Hardware and Software Requirements"),
    tabCaption("Table 3.3: Software stack"),
    table(["Layer", "Technology (version)", "Purpose"], [
      ["Optimization engine", "C++17, CMake, pybind11 2.13.6", "Fast, deterministic solver compiled as the `ev_engine` Python module"],
      ["API service", "Python 3.11, FastAPI 0.111, Pydantic, Uvicorn", "REST and WebSocket endpoints, orchestration"],
      ["Database", "PostgreSQL 16, SQLAlchemy", "Permanent history of requests, assignments and billing"],
      ["Live state", "Redis 7 (key-value + pub/sub)", "Latest snapshot for the dashboard, update notifications"],
      ["Simulator", "SimPy, scikit-learn, NumPy", "Grid model, price forecaster, vehicle generator"],
      ["Routing", "OSRM table API; haversine fallback", "Road distance and travel time"],
      ["Dashboard", "React 18, TypeScript 5.6, Vite 5, Tailwind CSS, Leaflet / MapLibre", "Landing page, operations map, driver pages"],
      ["Deployment", "Docker, Docker Compose, Nginx", "One-command stack"],
      ["Quality", "pytest, GitHub Actions", "Automated tests and continuous integration"],
    ], [1800, 3300, 3566], { size: 19 }),
    P("**Hardware.** Development and all experiments in this report were done on an ordinary laptop (Intel Core i5-8265U, 4 cores at 1.6 GHz, 12 GB RAM, Windows 11) running Docker Desktop. The stack needs about 1 GB of RAM when running. No GPU is needed: the forecaster trains in seconds on a CPU.", { before: 160 }),

    H2("3.5 Feasibility"),
    ...bullets([
      "**Technical:** every component uses mature open-source tools. The only non-trivial build step, compiling the C++ engine into a Python module, is automated in the Docker image and in CI.",
      "**Economic:** all software and data are free. The public OSRM server is used within its fair-use limit (at most one request per second, with caching); heavier use can run a private OSRM container.",
      "**Operational:** the API is the single entry point, so a real charging network could be connected later by replacing the simulator with live station data, without changing the engine or the dashboard.",
    ]),
  ];
}

function ch4() {
  return [
    ...chapter(4, "System Design"),
    P("This chapter describes the structure of the system: the overall loop, the components and how they talk, the shared data contract, the database and live-state design, the API and the deployment. Implementation details follow in Chapter 5."),

    H2("4.1 The Optimization Loop"),
    P("The whole system is organised around one loop, shown in Fig. 4.1. A vehicle makes a **request**; the system **checks** the grid and prices; the engine **decides**; the decision is **stored**; and the result is **shown** on the dashboard."),
    ...figure("loop", "Fig. 4.1: The request–decide–show loop at the heart of the system", 6.2),
    P("A single design rule keeps the loop clean: **vehicles and the dashboard never call the optimization engine directly.** Everything flows through the FastAPI service. The dashboard is a read-only consumer of the API and never runs optimization in the browser. This makes the API the one place where inputs are validated, decisions are logged and the live state is published."),

    H2("4.2 System Architecture"),
    P("Fig. 4.2 shows the components and their connections. The system has three tiers: clients at the top, the API service in the middle, and the engine and data stores at the bottom, with external data sources feeding the API."),
    ...figure("architecture", "Fig. 4.2: System architecture", 6.0),
    ...bullets([
      "**Clients.** A driver's app or vehicle sends `POST /requests`. The operations dashboard reads the live state over REST and a WebSocket. The simulator can publish synthetic vehicles to the same endpoint.",
      "**API service** (`api/`). FastAPI endpoints validate input with Pydantic models; `travel.py` computes routes; `realdata.py` provides weather, demand and data provenance; `livestate.py` turns each decision into a dashboard-ready snapshot.",
      "**Engine** (`engine/`). A C++17 library compiled into a Python module, `ev_engine`, with a single function, `solve()`. If the module has not been built (for example on a laptop without a compiler), the API falls back to a simple Python stub with the same signature.",
      "**PostgreSQL** keeps the permanent history; **Redis** keeps the latest snapshot and a publish/subscribe channel that tells WebSocket connections when a new snapshot is ready.",
    ]),

    H2("4.3 The Data Contract"),
    P("Five people originally worked on five components, so the first design decision was to agree on exact field names for every object that crosses a component boundary. The contract lives in `contracts/schemas.md` and is mirrored in five places that must change together: the markdown file, the Pydantic models (`api/app/models.py`), the C++ structs (`engine/include/optimizer.hpp`), the pybind11 marshalling code, and the Python fallback engine. Fields are never renamed; new fields are added as optional so older callers keep working."),
    tabCaption("Table 4.1: Vehicle"),
    table(["Field", "Type", "Meaning"], [
      ["`vehicle_id`", "string", "Unique identifier"],
      ["`vehicle_latitude`, `vehicle_longitude`", "float", "Current position"],
      ["`current_battery_percent`", "float", "State of charge, 0–100"],
      ["`battery_capacity_kwh`", "float", "Usable battery size"],
      ["`vehicle_max_charge_power_kw`", "float", "Maximum power the car accepts; caps the real charging speed"],
      ["`target_battery_percent`", "float", "Desired state of charge (default 100); defines the size of the job"],
      ["`vehicle_destination_lat/lng`", "float, optional", "Fleet only: where the vehicle must go after charging"],
      ["`vehicle_destination_deadline`", "ISO time, optional", "Fleet only: deadline; marks the vehicle as top priority"],
    ], [3300, 1500, 3866], { size: 19 }),
    tabCaption("Table 4.2: Station and Transformer"),
    table(["Object", "Field", "Meaning"], [
      ["Station", "`station_id`, `station_latitude`, `station_longitude`", "Identity and position"],
      ["Station", "`transformer_id`", "Foreign key to the transformer that feeds the station"],
      ["Station", "`number_of_chargers`, `available_chargers`", "Installed and currently free chargers"],
      ["Station", "`charger_power_kw`", "Rated power of each charger"],
      ["Station", "`queue_length`, `estimated_wait_time`", "Current queue and wait in minutes"],
      ["Transformer", "`transformer_id`", "Identifier"],
      ["Transformer", "`transformer_capacity_kw`", "Rated capacity"],
      ["Transformer", "`current_transformer_load_kw`", "Existing non-EV (baseline) load"],
    ], [1400, 3700, 3566], { size: 19 }),
    tabCaption("Table 4.3: RouteInfo, Forecast and Assignment"),
    table(["Object", "Field", "Meaning"], [
      ["RouteInfo", "`vehicle_id`, `station_id`", "One row per (vehicle, station) pair"],
      ["RouteInfo", "`travel_distance_to_station`, `travel_time_to_station`", "km and minutes"],
      ["RouteInfo", "`travel_*_from_station_to_destination`", "Optional onward leg for fleet vehicles"],
      ["Forecast", "`station_id`, `current_price_per_kwh`", "Price now (Rs/kWh)"],
      ["Forecast", "`future_price_per_kwh`, `horizon_mins`", "One price per upcoming slot; span of the forecast"],
      ["Assignment", "`vehicle_id`, `station_id`", "The decision: where to go"],
      ["Assignment", "`time_slot`, `est_cost`", "When to plug in (slot index) and the estimated cost (Rs)"],
    ], [1400, 3900, 3366], { size: 19 }),
    P("Two modelling choices are worth noting. First, `transformer_id` appears on both Station and Transformer on purpose: the station's copy is the foreign key that tells the engine which stations share a transformer. Second, `target_battery_percent` was added to the original field list because without a target the engine cannot know how much energy a vehicle needs, and so cannot compute charging time, cost or feasibility.", { before: 160 }),
    P("The number and length of time slots are not separate fields: they are derived from the forecast. If a forecast has six future prices over 120 minutes, the planning window has six slots of 20 minutes each."),

    H2("4.4 Database Design"),
    P("PostgreSQL stores the permanent history as a chain of three tables (Fig. 4.3). A **charge request** records that a vehicle asked to charge; an **assignment** records what the engine decided for that request; a **billing** record records the amount owed. Foreign keys make every bill traceable to the decision and the original request."),
    ...figure("er", "Fig. 4.3: Entity–relationship diagram of the persistence layer", 6.0),
    P("A `source` column distinguishes live requests (`POST /requests`) from batch re-planning runs (`POST /optimize`). Only live requests are billed. An earlier version billed batch runs too, which charged a driver again every time the fleet was re-planned; this double-billing bug was found in review and fixed by writing bills only for real charge commitments. All rows of one run are written in a single transaction, and any database error is rolled back and logged rather than raised, so an outage can never fail the request itself."),

    H2("4.5 Live-State Design"),
    P("After every decision the API builds a **snapshot** of everything the map needs, pre-computed so that the dashboard can stay a simple renderer, and writes it to Redis. The snapshot contains, per station, the projected EV load in each slot and the peak chargers in use; per transformer, the EV load, total load and utilisation percentage in each slot; per vehicle, its assignment, battery level, urgency and travel time; and the price series of each station. Its shape is documented in `contracts/livestate.md` and versioned with a `schema_version` field."),
    tabCaption("Table 4.4: Redis keys and channels"),
    table(["Name", "Type", "Written by", "Read by"], [
      ["`latest_assignments`", "string (JSON list)", "`POST /optimize`", "`GET /assignments`"],
      ["`live_state`", "string (JSON snapshot)", "`POST /optimize`", "`GET /state/live`, WebSocket"],
      ["`live_updates`", "pub/sub channel", "`POST /optimize`", "`/ws/live` subscribers"],
    ], [2300, 2000, 2000, 2366], { size: 19 }),
    P("The `live_updates` message carries no data; it only says that a fresh snapshot is available. Each WebSocket connection subscribes to the channel, re-reads `live_state` when nudged and forwards it to the browser. A newly opened dashboard is sent the current snapshot immediately, so it is never blank.", { before: 160 }),

    H2("4.6 API Design"),
    tabCaption("Table 4.5: API endpoints"),
    table(["Method", "Path", "Purpose"], [
      ["GET", "`/health`", "Liveness check; reports whether Redis is reachable"],
      ["GET", "`/seed`", "The seed world (vehicles, stations, transformers)"],
      ["POST", "`/optimize`", "Re-plan the seed fleet; publish live state; record history (not billed)"],
      ["POST", "`/requests`", "One live vehicle asks to charge; routed over real roads; persisted and billed"],
      ["GET", "`/requests`", "Demand log, newest first"],
      ["GET", "`/assignments`", "Latest assignments from Redis"],
      ["GET", "`/state/live`", "Latest dashboard snapshot"],
      ["GET", "`/history/assignments`", "Permanent assignment history from PostgreSQL"],
      ["GET", "`/billing/{vehicle_id}`", "Total owed and every charge for one driver"],
      ["GET", "`/context/now`", "Live weather, real demand curve for the next 24 h, heat effect, data provenance"],
      ["WS", "`/ws/live`", "Push the live snapshot to the dashboard on every update"],
    ], [900, 2500, 5266], { size: 19 }),
    P("Fig. 4.4 traces a live request. The response carries an `X-Route-Source` header that says whether real road routing (`osrm`) or the straight-line fallback (`haversine`) was used, so the caller always knows how good the travel times are.", { before: 160 }),
    ...figure("sequence", "Fig. 4.4: Sequence of a live charging request (POST /requests)", 6.0),

    H2("4.7 Deployment Design"),
    P("The system runs as four Docker containers defined in one `docker-compose.yml` file (Fig. 4.5). The API image is built in two stages: the first installs a C++ compiler and CMake and builds the engine; the second copies only the compiled module into a slim Python image, so the runtime image contains no compiler. PostgreSQL has a health check, and the API waits for it before starting. Real-world datasets are mounted read-only into the API container."),
    ...figure("deployment", "Fig. 4.5: Deployment with Docker Compose", 6.0),
  ];
}

module.exports = { ch3, ch4 };
