const L = require("./lib");
const { P, H2, H3, bullets, numbered, table, tabCaption, chapter, d } = L;

function ch1() {
  return [
    ...chapter(1, "Introduction"),
    P("Road transport in India is starting to move from petrol and diesel to electricity. Two- and three-wheelers led the change, and electric cars, taxis and delivery fleets are now following, helped by falling battery prices and government schemes such as FAME-II and PM E-DRIVE [23]. Each of these vehicles has to be recharged, and much of that charging, especially for fleets and for people without a private parking space, happens at public charging stations connected to the city's low-voltage distribution network."),
    P("This report describes a minor project in which we designed and built a software system that decides, for every electric vehicle that asks to charge, **which station it should go to and when it should plug in**, so that charging stays cheap for the driver without overloading the local power transformers."),

    H2("1.1 Background"),
    P("A city's electricity reaches consumers through a chain of substations. At the last step, a distribution transformer, typically rated between 100 kVA and 1 MVA, steps the 11 kV feeder voltage down to 415 V for a neighbourhood. These transformers are sized for the existing load of homes and shops, with a margin for growth. Charging an EV is a large load by these standards: a home wall-box draws 3.3 to 11 kW, a public DC fast charger 25 to 60 kW, and newer chargers 120 kW or more. A small charging hub with four fast chargers can therefore add 200 to 500 kW to a transformer that was planned for a few hundred kilowatts in total."),
    P("Charging demand is also uneven in time. Drivers tend to charge in the evening after work, which in most Indian cities is also when household demand peaks. If many vehicles arrive at the same station together, or at stations that share a transformer, the combined load can exceed the transformer's rating. Short overloads are tolerated, but repeated overloading raises the winding temperature, ages the insulation and can trip protection, cutting supply for everyone on that transformer [1], [2]."),
    P("There are two ways to deal with this. The utility can reinforce the network by replacing transformers and cables, which is effective but slow and costly. Alternatively, the charging load can be *coordinated*: vehicles that are not in a hurry can be sent to a station on a less loaded transformer or asked to start a little later, when prices are lower and capacity is free. This second approach, usually called **smart charging**, is the subject of this project."),

    H2("1.2 Problem Statement"),
    P("Given a set of electric vehicles that want to charge, a set of charging stations, and the distribution transformers that feed those stations, assign each vehicle to a station and a starting time slot such that:"),
    ...bullets([
      "every vehicle that is sent to a station can actually reach it with its remaining battery;",
      "the vehicle charges at the lower of the charger's rating and the vehicle's own maximum charging power;",
      "no station has more vehicles charging at once than it has free chargers, in any time slot;",
      "no transformer carries more than its rated capacity (its existing non-EV load plus all EV charging) in any time slot;",
      "vehicles with the lowest battery, or with a delivery deadline, are served first; and",
      "among the options that satisfy all of the above, the vehicle is sent to a convenient station and, where it makes little difference to convenience, to the cheapest time slot.",
    ]),
    P("The decision must be quick enough to answer a live request from a driver, deterministic (the same input must always give the same answer), and explainable to a non-specialist. The system around the decision must store every request and decision, and show the state of the grid on a live map."),

    H2("1.3 Motivation"),
    P("Three observations motivated the project."),
    ...numbered([
      "**The grid problem is local.** National generation capacity is not the bottleneck for EV charging in the near term; the 415 V transformer at the end of the street is. Studies of residential feeders have shown that even moderate EV adoption causes transformer overloads and voltage problems when charging is uncoordinated [1], [3].",
      "**Coordination is cheaper than reinforcement.** A large part of EV charging is flexible. A taxi that has 40% battery left can wait 20 minutes or drive two extra kilometres. Using this flexibility costs very little and can postpone network upgrades [2], [4].",
      "**The pieces exist but are rarely put together.** Road routing, price forecasting, grid models and scheduling algorithms are each well studied, but student and open-source projects usually treat them separately. We wanted to build one working loop, from the driver's request to a decision shown on a map, and to measure what the coordination actually achieves.",
    ]),

    H2("1.4 Objectives"),
    P("The objectives of the project were to:"),
    ...numbered([
      "Define a single, explicit **data contract** for vehicles, stations, transformers, routes, price forecasts and assignments, shared by every component.",
      "Build a **grid-aware optimization engine** in C++ that assigns each vehicle a station and a time slot without ever violating reachability, charger or transformer limits in any slot.",
      "Build a **central API service** (FastAPI) through which all requests and decisions flow, with persistence in PostgreSQL, a live state in Redis and push updates over a WebSocket.",
      "Anchor the simulation to **real-world data**: Indian electricity demand, local weather, substation locations, Indian EV specifications and real road travel times.",
      "Build a **simulator** (grid model, price forecaster and fleet generator) to test the system without real vehicles.",
      "Build a **web dashboard** for grid operators and drivers.",
      "**Evaluate** the engine against an uncoordinated baseline and measure its speed, and support everything with automated tests and continuous integration.",
    ]),

    H2("1.5 Scope of the Project"),
    P("The project is a working prototype, not a deployed product. Its scope is:"),
    ...bullets([
      "**In scope:** the decision engine and its constraints; the API, database and live-state layers; integration of public real-world datasets; a simulator for grid state, prices and vehicles; a dashboard; automated tests, an end-to-end smoke test and a Docker-based one-command deployment.",
      "**Out of scope:** communication with real chargers (for example over OCPP [18]); payment processing; live traffic; electrical power-flow analysis of the feeder (voltages, losses); and real tariff data from a distribution company. These are discussed as future work in Chapter 8.",
    ]),
    P("The test city is Chandigarh, chosen because it is where the project was carried out. The station network and transformer ratings used in the experiments are synthetic, because distribution companies do not publish transformer-level data."),

    H2("1.6 Organisation of the Report"),
    P("The rest of this report is organised as follows. **Chapter 2** reviews the literature on EV charging and the distribution grid, smart charging methods, and the forecasting and simulation techniques used. **Chapter 3** sets out the requirements. **Chapter 4** presents the system design: architecture, data contract, database and API. **Chapter 5** describes the methodology and implementation of each component, with the optimization model at its centre. **Chapter 6** covers testing. **Chapter 7** presents the experimental results and discusses them. **Chapter 8** concludes and lists future work. The appendices give the API reference, setup instructions, the repository layout and the division of work."),
  ];
}

function ch2() {
  return [
    ...chapter(2, "Literature Review"),
    P("This chapter summarises earlier work that this project builds on. It covers the effect of EV charging on distribution networks, the main families of smart-charging methods, the optimization techniques behind them, and the forecasting and simulation tools used to evaluate them. It ends by identifying the gap this project addresses."),

    H2("2.1 Impact of EV Charging on Distribution Networks"),
    P("One of the earliest detailed studies, by Clement-Nyns, Haesen and Driesen [1], simulated plug-in hybrid vehicles charging on a residential distribution grid in Belgium. They showed that uncoordinated charging, where every vehicle starts charging as soon as it is plugged in, raises power losses and causes voltage deviations that exceed limits at higher adoption levels, and that coordinating the charging largely removes these problems. Later studies reached similar conclusions for transformer loading: because EV charging tends to coincide with the evening residential peak, transformer overloads appear well before the total energy demand of EVs becomes large [3], [5]."),
    P("Two points from this literature matter for our design. First, the binding constraint is usually **power at a specific time** (kW in a time window), not total energy. A model that only checks daily energy would miss the problem. Second, the constraint is **local**: it applies per transformer, so stations that share a transformer must be considered together."),

    H2("2.2 Smart Charging Approaches"),
    P("García-Villalobos et al. [2] reviewed smart charging approaches and classified them by who makes the decision (centralised or decentralised) and what is being optimised (cost, losses, peak load, or renewable use). We summarise the main families below."),
    H3("2.2.1 Centralised scheduling"),
    P("A single operator, often called an aggregator, collects the requirements of all vehicles and solves one optimization problem for all of them. Sortomme et al. [3] minimised feeder losses this way and showed that minimising losses also flattens the load curve. Centralised methods can enforce hard network limits directly and give the best results when information is complete, but they need communication with every vehicle and the problem size grows with the fleet."),
    H3("2.2.2 Decentralised and price-based control"),
    P("In decentralised schemes, each vehicle decides its own charging profile in response to a signal, usually a price, broadcast by the operator. Ma, Callaway and Hiskens [4] showed that a large population of EVs responding to such signals can converge to a 'valley-filling' profile that fills the overnight dip in demand. Gan, Topcu and Low [6] proposed a decentralised protocol that provably reaches the optimal valley-filling schedule. These methods scale well and protect privacy, but they enforce local transformer limits only indirectly, through the price."),
    H3("2.2.3 Time-of-use and tariff-driven charging"),
    P("The simplest form of smart charging is a time-of-use tariff: electricity is cheaper at off-peak hours, and drivers or chargers shift their charging accordingly. Indian distribution companies and the Ministry of Power's charging-infrastructure guidelines already encourage time-of-day tariffs for EV charging [7]. Tariffs alone can, however, create a new peak when everybody shifts to the start of the cheap period, which is why they are usually combined with explicit scheduling."),
    H3("2.2.4 Routing to stations"),
    P("For public charging, *where* a vehicle charges is as important as *when*. Work on charging-station recommendation combines travel time, queue length and price to choose a station for each vehicle; Al-Ogaili et al. [8] review scheduling, clustering and forecasting strategies, including station selection. Most of these methods do not include the transformer limits of the stations they choose between."),
    ...[tabCaption("Table 2.1: Comparison of smart-charging approaches")],
    table(["Approach", "Decides", "Enforces transformer limit", "Strengths", "Weaknesses"], [
      ["Uncoordinated (plug and charge)", "Driver", "No", "Simple, no infrastructure", "Overloads at moderate adoption [1]"],
      ["Time-of-use tariff", "Driver, via price", "No (indirect)", "Easy to deploy", "Can create a new peak at tariff change"],
      ["Decentralised price signals [4], [6]", "Each vehicle", "Indirect", "Scales well, private", "Local limits not guaranteed"],
      ["Centralised optimization [3]", "Operator", "Yes", "Best schedules, hard limits", "Needs data from all vehicles, heavier computation"],
      ["Station recommendation [8]", "Operator / app", "Usually no", "Considers travel and queues", "Ignores grid state"],
      ["**This project**", "Operator (API)", "**Yes, per slot**", "Joint station and slot choice, fast, deterministic", "Greedy, not proven optimal"],
    ], [1900, 1200, 1300, 2000, 2266], { size: 18 }),

    H2("2.3 Optimization Techniques"),
    P("Assigning vehicles to (station, time slot) pairs under charger and transformer capacity limits is a form of the **generalised assignment problem**, which is NP-hard [9]. Exact approaches formulate it as a mixed-integer linear program (MILP) and solve it with branch-and-bound solvers; this is common in research papers but needs a commercial or heavyweight solver, and solution times grow unpredictably with fleet size. Relaxations to linear programs or min-cost network flow give fast lower bounds but may need rounding."),
    P("**Greedy heuristics** process vehicles one at a time in a priority order and give each the best option still available. They do not guarantee optimality, but they are fast, simple to explain and, importantly for an online system, deterministic [19]. Priority-queue based greedy schedulers are widely used in practice, for example in earliest-deadline-first scheduling. We chose a greedy, urgency-ordered method with strict feasibility checks and explain the trade-off in Section 5.2."),

    H2("2.4 Forecasting Electricity Prices and Load"),
    P("Smart charging needs some idea of future prices or load. Classical methods such as exponential smoothing and ARIMA models work well for smooth series [10]. Tree-based ensemble methods, in particular **gradient-boosted regression trees** (GBRT) introduced by Friedman [11], handle non-linear effects such as daily and weekly cycles well and need little feature scaling. They are available in standard libraries such as scikit-learn [12]. A common baseline for judging any forecast is *persistence*, which simply assumes that the next value equals the current one [10]."),

    H2("2.5 Discrete-Event Simulation"),
    P("Real EV fleets and transformer telemetry are rarely available to students, so the system has to be tested in simulation. Discrete-event simulation models a system as a sequence of events (a vehicle arrives, starts charging, finishes) and is the standard tool for queueing systems such as charging stations [13]. **SimPy** is an open-source Python library for process-based discrete-event simulation [14], which we use for the grid and station model."),

    H2("2.6 Routing and Open Geographic Data"),
    P("Travel time to each candidate station is an input to the decision. Commercial map APIs need keys and have usage costs. **OSRM** (Open Source Routing Machine) computes shortest driving routes on OpenStreetMap data using contraction hierarchies and can return a full distance and duration matrix in one request [15]. OpenStreetMap also contains the locations of many electrical substations [16], and Open-Meteo provides free weather data [17]."),

    H2("2.7 Research Gap"),
    P("From the review we identified the following gap. Methods that choose a *station* for a vehicle usually ignore the *transformer* behind the station, while grid-focused scheduling methods usually assume the vehicle is already plugged in at a fixed location. Few works treat the station choice and the time-slot choice together under per-slot transformer limits, and fewer still provide a complete, runnable system, from an incoming request to a stored decision and a live map, that others can inspect and reproduce. A subtle but important detail is also often glossed over: a charging session that lasts longer than one time slot occupies a charger and draws power in *every* slot it spans, not just the slot in which it starts."),
    P("This project addresses that gap with a deliberately simple but strict engine, embedded in a complete, open and reproducible system that uses real data where it is available."),
  ];
}

module.exports = { ch1, ch2 };
