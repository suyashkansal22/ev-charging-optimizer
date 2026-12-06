const path = require("path");
const L = require("./lib");
const { P, H2, H3, bullets, numbered, table, tabCaption, chapter, figure, code } = L;
const R = require(path.join(__dirname, "..", "results.json"));

const pct = (a, b) => (((b - a) / b) * 100).toFixed(1);
const maxv = (o) => Math.max(...Object.values(o));

function ch6() {
  return [
    ...chapter(6, "Testing and Validation"),
    P("Because the engine protects physical equipment, testing focused on proving that its hard limits are never broken, and that the rest of the system never turns a supporting-service failure into an error. Testing was done at four levels: unit and property tests of each component, regression tests of the compiled engine, an end-to-end smoke test of the running stack, and continuous integration that runs all of them on every push."),

    H2("6.1 Test Strategy"),
    ...bullets([
      "**Contract tests** check that every object a component emits has exactly the fields of the data contract, with the right types and ranges.",
      "**Invariant tests** check properties that must hold for any input: no transformer overloaded in any slot, no charger double-booked, every vehicle exactly one row, battery targets at least the current level.",
      "**Determinism tests** run the same input twice (or with the same seed) and require identical output, and check that different seeds give different output.",
      "**Resilience tests** replace Redis, PostgreSQL, OSRM or the weather service with a failing stub and check that the API still answers normally.",
      "**Regression tests** reproduce bugs that were found (overlapping multi-slot sessions, double billing) so they cannot return.",
      "**End-to-end test**: `scripts/smoke_test.py` drives the real stack through the API and checks the whole loop.",
    ]),

    H2("6.2 Test Inventory and Results"),
    P("Table 6.1 lists the automated test suites. The Python suites were run for this report inside the project's API Docker image (Python 3.11, compiled engine), without a database or Redis server running."),
    tabCaption("Table 6.1: Automated test suites and results"),
    table(["Suite", "File", "Tests", "Result"], [
      ["Engine regression (compiled C++)", "`engine/tests/test_engine.py`", "6", "6 passed"],
      ["Engine standalone (C++ only)", "`engine/tests/smoke.cpp`", "1 program", "Run in CI"],
      ["API endpoints", "`api/tests/test_api.py`", "10", "6 passed, 4 skipped*"],
      ["Real data and routing", "`api/tests/test_realdata.py`", "15", "15 passed"],
      ["Price forecaster", "`simulator/tests/test_forecaster_shape.py`", "11", "11 passed"],
      ["Grid model", "`simulator/tests/test_grid_invariants.py`", "10", "10 passed"],
      ["Fleet generator", "`simulator/tests/test_vehicle_shape.py`", "14", "14 passed"],
      ["**Total (pytest)**", "", "**66**", "**62 passed, 4 skipped, 0 failed**"],
      ["End-to-end smoke test", "`scripts/smoke_test.py`", "10 checks", "Run in CI against the full stack"],
    ], [2700, 3400, 1000, 1566], { size: 18 }),
    P("*The four skipped tests need a live Redis or PostgreSQL server (live-state publishing, the WebSocket snapshot, billing of live requests and non-billing of batch runs). They skip themselves when the server is absent and run in the full-stack CI job, where `docker compose` provides both services.", { before: 120, run: { size: 20 } }),

    H2("6.3 Selected Test Cases"),
    tabCaption("Table 6.2: Selected test cases"),
    table(["Test", "Input / action", "Expected result"], [
      ["Sessions spanning slots never overload the transformer", "Two cars, each needing 60 kWh at 60 kW (3 slots), one 100 kW transformer", "Sessions do not overlap; they start in slots 0 and 3"],
      ["Sessions never share a charger", "Two long sessions, one charger", "No slot has two sessions on the charger"],
      ["Session ending on a slot boundary", "Session of exactly two slots", "The third slot is not reserved"],
      ["Cheapest slot wins when capacity allows", "One car, flat convenience, falling prices", "Car is assigned the cheapest slot"],
      ["Output is deterministic", "Same world solved twice", "Identical lists"],
      ["One contract-shaped row per vehicle", "Seed world", "Exactly one Assignment per vehicle with the four contract fields"],
      ["Reads do not fail when Redis is down", "Redis client replaced by one that raises", "`/assignments` and `/state/live` return empty results with HTTP 200"],
      ["Live request is persisted and billed", "`POST /requests` for one car", "Request, assignment and billing rows written; `/billing/{id}` shows the charge"],
      ["Batch optimise is recorded but not billed", "`POST /optimize`", "History rows written, no billing rows (double-billing regression)"],
      ["OSRM failure falls back", "Routing server raises", "Haversine routes returned; header `X-Route-Source: haversine`"],
      ["Weather falls back to snapshot", "Network unavailable", "Snapshot weather with `source = snapshot`"],
      ["Overload triggers safety latch", "Grid model at 5 arrivals/h for 168 h", "Stations on overloaded transformers are latched"],
      ["Same seed, same vehicles", "Generator run twice with seed 42", "Identical fleets"],
    ], [2900, 2800, 2966], { size: 17 }),

    H2("6.4 End-to-End Smoke Test"),
    P("`scripts/smoke_test.py` runs against a live stack and checks the whole loop: that `/health` answers; that `/optimize` returns assignments matching the contract, exactly one per seeded vehicle and only to known stations; that `/assignments` returns the same set from Redis; and that `/state/live` holds a snapshot with sane transformer utilisation values. It prints `PASS — the whole loop works end-to-end` only if every check succeeds."),

    H2("6.5 Continuous Integration"),
    P("A GitHub Actions workflow (`.github/workflows/ci.yml`) runs four jobs on every push and pull request:"),
    tabCaption("Table 6.3: CI jobs"),
    table(["Job", "Steps"], [
      ["Engine", "Compile and run the standalone C++ smoke test; build the pybind11 module with CMake; run the engine regression tests"],
      ["API + simulator", "Install pinned dependencies; run all Python tests"],
      ["Dashboard", "`npm ci` with the committed lock file; type-check and build with Vite"],
      ["Full stack", "`docker compose up --build`; wait for the API; run the smoke test; check the dashboard is served; print logs on failure; tear down"],
    ], [1800, 6866], { size: 19 }),
    P("The project's definition of done for any change is that the stack still boots, `POST /optimize` still returns contract-shaped assignments, CI passes, and a test was added or updated.", { before: 160 }),
  ];
}

function ch7() {
  const seed = R.seed;
  const sc = R.scaling;
  const s25 = sc.find((s) => s.n === 25);
  const tod = R.time_of_day;
  const rt = R.runtime;
  const fc = R.forecaster;
  const gs = R.grid_sim;

  const seedAsgRows = seed.assignments.map((a) => {
    const sr = seed.smart_rows.find((r) => r.vid === a.vehicle_id);
    const v = { "EV-101": "18 → 80, 50 kW", "EV-102": "42 → 90, 7 kW", "EV-103": "9 → 70, 120 kW", "EV-104": "55 → 100, 50 kW", "EV-105": "30 → 85, 11 kW" }[a.vehicle_id];
    return [a.vehicle_id, v, sr.kwh.toFixed(1), a.station_id, String(a.time_slot), a.est_cost.toFixed(2), sr.served ? "Scheduled" : "Queued (cannot finish in 2 h)"];
  });
  const order = ["EV-103", "EV-101", "EV-105", "EV-102", "EV-104"];
  seedAsgRows.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));

  const cmpRow = (label, s, n, fmt = (x) => x) => [label, fmt(n), fmt(s)];
  const ss = seed.smart, sn = seed.naive;

  return [
    ...chapter(7, "Results and Discussion"),
    P("This chapter reports what the system achieves. We compare the engine against an uncoordinated baseline on a small hand-made scenario and on generated fleets of increasing size, examine how the time of day changes the available capacity, measure the engine's speed, and evaluate the price forecaster and the grid simulator."),

    H2("7.1 Experimental Setup"),
    ...bullets([
      "**Engine:** the compiled C++ `ev_engine` module from the project's Docker image (Release build), called from Python.",
      "**Test network:** the seed network of three stations in central Chandigarh: ST-1 (4 chargers of 60 kW, 3 free), ST-2 (2 of 150 kW, both free) and ST-3 (6 of 30 kW, 1 free, 4 queued). ST-1 and ST-2 share transformer TX-A (250 kW, 180 kW baseline load); ST-3 is fed by TX-B (160 kW, 120 kW baseline). The free capacity is therefore only 70 kW and 40 kW.",
      "**Baseline policy (naive):** every vehicle drives to the station with the shortest travel time and plugs in as soon as a charger is free, in the order requests arrive. It respects charger counts but ignores transformer limits and prices. This models today's behaviour of a driver using an ordinary map app.",
      "**Smart policy:** the engine's assignments. A vehicle counts as *scheduled* only if its session passes every hard check; vehicles that receive a best-effort row draw no power and are counted as queued.",
      "**Metrics:** peak transformer loading (% of rating) over all slots; the number of overloaded transformer-slots (pairs of transformer and slot above 100%); vehicles that complete charging inside the planning window; energy delivered; and the average price paid per kWh by those vehicles.",
      "**Fleets:** generated by the project's fleet generator with seed 42; travel times by the haversine model (30 km/h) so results do not depend on a network service; prices from the GBRT forecaster over a 4-hour window of twelve 20-minute slots.",
    ]),

    H2("7.2 Seed Scenario"),
    P("The seed scenario has five vehicles and a 2-hour window of six 20-minute slots. Table 7.1 shows the engine's decisions in the order it served the vehicles."),
    tabCaption("Table 7.1: Engine decisions for the seed scenario (in order of urgency)"),
    table(["Vehicle", "Battery % → target, max power", "kWh needed", "Station", "Slot", "Est. cost (Rs)", "Outcome"], seedAsgRows,
      [900, 2150, 900, 850, 600, 1100, 2166], { size: 17, aligns: [undefined, undefined, 2, 1, 1, 2, undefined] }),
    P("The decisions are easy to follow. EV-103, on 9% battery, is the most urgent and is served first. ST-2 would be its most convenient station, but its 150 kW charger would draw 120 kW from this car, more than the 70 kW TX-A has free, so the engine sends it immediately (slot 0) to ST-1, whose 60 kW chargers fit within the limit. This is the transformer constraint at work. EV-101 (18%) and EV-104 are sent to ST-2, whose price falls from Rs 12.0 to Rs 9.2 per kWh over the window, so they are given later, cheaper slots. EV-102 and EV-105 can only accept 7 kW and 11 kW; they need 165 and 135 minutes respectively, longer than the 2-hour window, so no slot passes the completion check and they are told to wait. Their rows still appear, as the contract requires, but reserve no grid power.", { before: 160 }),
    tabCaption("Table 7.2: Seed scenario, smart versus naive"),
    table(["Metric", "Naive", "Smart"], [
      cmpRow("Vehicles charged within the 2-hour window", ss.served, sn.served),
      cmpRow("Energy delivered within the window (kWh)", ss.energy_kwh, sn.energy_kwh),
      cmpRow("Peak loading of TX-A (%)", ss.peak_util["TX-A"], sn.peak_util["TX-A"]),
      cmpRow("Peak loading of TX-B (%)", ss.peak_util["TX-B"], sn.peak_util["TX-B"]),
      cmpRow("Overloaded transformer-slots", ss.overload_slots, sn.overload_slots),
      cmpRow("Average price paid (Rs/kWh)", ss.avg_price, sn.avg_price),
    ], [5000, 1800, 1866], { size: 19, aligns: [undefined, 1, 1] }),
    P(`With only five vehicles neither policy overloads a transformer, but the difference in *who* gets charged is already visible. Under the naive policy EV-101 goes to ST-3, the closest station, takes its only free 30 kW charger, and the most urgent car, EV-103, finds the charger busy and cannot start until slot 4, so it does not finish within the window. The engine serves EV-103 first and charges ${ss.served} vehicles (${ss.energy_kwh} kWh) against ${sn.served} (${sn.energy_kwh} kWh). The naive average price is slightly lower here only because the vehicles it did charge used the cheap ST-3; the two averages cover different vehicles and are not directly comparable. Fig. 7.1 shows the load on each transformer per slot.`, { before: 160 }),
    ...figure("seed_load", "Fig. 7.1: Seed scenario: transformer load per slot (dashed line: rating; dotted line: baseline load)", 6.2),

    H2("7.3 Smart versus Naive Charging with Growing Fleets"),
    P("To see what happens as demand grows, we generated fleets of 10 to 200 vehicles around the same three stations and planned a 4-hour window. Table 7.3 summarises the results."),
    tabCaption("Table 7.3: Smart versus naive charging for growing fleets (4-hour window)"),
    table(["Vehicles", "Policy", "Peak TX-A (%)", "Peak TX-B (%)", "Overloaded slots", "Charged in window", "Energy (kWh)", "Avg price (Rs/kWh)"],
      sc.flatMap((s) => [
        [String(s.n), "Naive", s.naive.peak_util["TX-A"].toFixed(1), s.naive.peak_util["TX-B"].toFixed(1), String(s.naive.overload_slots), String(s.naive.served), s.naive.energy_kwh.toFixed(1), s.naive.avg_price.toFixed(2)],
        ["", "Smart", s.smart.peak_util["TX-A"].toFixed(1), s.smart.peak_util["TX-B"].toFixed(1), String(s.smart.overload_slots), String(s.smart.served), s.smart.energy_kwh.toFixed(1), s.smart.avg_price.toFixed(2)],
      ]), [900, 800, 1050, 1050, 1150, 1150, 1100, 1466], { size: 17, aligns: [1, 1, 2, 2, 2, 2, 2, 2] }),
    P("Four findings stand out.", { before: 160 }),
    ...numbered([
      `**The naive policy overloads the grid even at small fleet sizes.** With only ten vehicles, TX-A reaches ${sc[0].naive.peak_util["TX-A"]}% of its rating, because ST-1 and ST-2 are the closest stations for most vehicles and their fast chargers (60 and 150 kW) dwarf the 70 kW of free capacity. At 50 vehicles the peak reaches ${sc.find(s=>s.n===50).naive.peak_util["TX-A"]}%, and at 200 vehicles ${sc.find(s=>s.n===200).naive.overload_slots} transformer-slots are overloaded.`,
      "**The engine never overloads a transformer.** In every scenario, peak loading stays at or below 100% and there are no overloaded slots. Peak loading close to 100% is the intended behaviour: the engine fills the available capacity as tightly as the charger powers allow.",
      `**The engine charges more vehicles when the grid has spare capacity, and fewer when it does not.** At 10 and 25 vehicles the engine charges ${sc[0].smart.served} and ${s25.smart.served} vehicles against ${sc[0].naive.served} and ${s25.naive.served}, because it spreads vehicles across stations and slots instead of letting them queue at the nearest one. From 50 vehicles upwards the naive policy completes slightly more charges, but only by drawing up to twice the transformer's rating; that extra energy is exactly the energy the transformer cannot safely deliver. Once capacity is exhausted, the number of vehicles the engine can schedule levels off at about 13 to 14, which is what two transformers with 110 kW of combined headroom can support in four hours.`,
      `**Scheduled vehicles pay less.** The average price paid by vehicles the engine scheduled was ${pct(sc[0].smart.avg_price, sc[0].naive.avg_price)}% lower at 10 vehicles, ${pct(s25.smart.avg_price, s25.naive.avg_price)}% lower at 25 and ${pct(sc.find(s=>s.n===200).smart.avg_price, sc.find(s=>s.n===200).naive.avg_price)}% lower at 200, because the engine moves flexible vehicles into cheaper slots. The cost is a longer drive: the mean travel time of scheduled vehicles rose from about 4–5 minutes to about 7 minutes, the price of using a less loaded station.`,
    ]),
    ...figure("fleet25_load", "Fig. 7.2: Transformer load per slot for a fleet of 25 vehicles", 6.2),
    P(`Fig. 7.2 shows the 25-vehicle case slot by slot. Under the naive policy TX-A carries ${Math.round(180 + s25.naive_ev["TX-A"][0])} kW in the first slot, ${(100 * (180 + s25.naive_ev["TX-A"][0]) / 250).toFixed(0)}% of its 250 kW rating, as everyone plugs in at once, and the load then falls away. The engine holds TX-A just below its rating for the whole window. TX-B never exceeds its rating under either policy, because its single free 30 kW charger fits inside its 40 kW of free capacity. Fig. 7.3 summarises all fleet sizes.`),
    ...figure("scaling", "Fig. 7.3: Peak transformer loading and number of overloaded transformer-slots versus fleet size", 6.2),

    H2("7.4 Effect of the Time of Day"),
    P("Next we used the real demand curve (Section 5.4.1) to set each transformer's baseline load at the time of the request, for a weekday in May with an assumed 80% peak utilisation, and planned the same 50-vehicle fleet at five times of day."),
    tabCaption("Table 7.4: Available capacity and vehicles scheduled by time of day (50 vehicles, weekday in May)"),
    table(["Time", "Demand shape", "Baseline TX-A (kW)", "Baseline TX-B (kW)", "Free capacity (kW)", "Vehicles scheduled", "Peak loading (%)"],
      tod.map((t) => [t.time, t.shape.toFixed(3), t.base["TX-A"].toFixed(1), t.base["TX-B"].toFixed(1), t.headroom.toFixed(1), String(t.served), maxv(t.peak_util).toFixed(1)]),
      [900, 1100, 1300, 1300, 1300, 1300, 1466], { size: 17, aligns: [1, 2, 2, 2, 2, 2, 2] }),
    P(`Free capacity ranges from ${Math.min(...tod.map(t=>t.headroom)).toFixed(0)} kW in the early afternoon to ${Math.max(...tod.map(t=>t.headroom)).toFixed(0)} kW at 3 a.m., a difference of about ${(100*(Math.max(...tod.map(t=>t.headroom))-Math.min(...tod.map(t=>t.headroom)))/Math.min(...tod.map(t=>t.headroom))).toFixed(0)}%. In every case the engine keeps peak loading below 100%. The number of vehicles scheduled changes only a little (13 to 14), because in this small network the few free chargers, not the transformers, become the binding limit once a handful of fast chargers are running. The May curve is also unusually flat (Fig. 5.3): air-conditioning keeps night-time demand at 87% of the daily peak. In winter the night-time valley falls to about 67% of the peak, which would roughly double the free capacity at night. The experiment confirms that the engine adapts to the real load at the time of the request; it also shows that the benefit of shifting charging to the night depends strongly on the season.`, { before: 160 }),
    ...figure("time_of_day", "Fig. 7.4: Free transformer capacity and vehicles scheduled at different times of day", 6.0),

    H2("7.5 Scalability"),
    P("To measure speed at city scale we placed one station with four 60 kW chargers at each of the 50 real substation locations from OpenStreetMap, each on its own 400 kW transformer with 250 kW of baseline load, and timed `solve()` for fleets of 100 to 4,000 vehicles over 12 slots. Times are the median of three runs on the laptop described in Section 3.4 and include converting all inputs from Python objects to C++ structures."),
    tabCaption("Table 7.5: Engine running time at city scale (50 stations, 12 slots)"),
    table(["Vehicles", "Route rows (vehicle × station)", "solve() time (s)", "Vehicles scheduled"],
      rt.map((r) => [r.n.toLocaleString("en-IN"), r.pairs.toLocaleString("en-IN"), r.seconds.toFixed(3), r.served.toLocaleString("en-IN")]),
      [1600, 2900, 2000, 2166], { size: 19, aligns: [2, 2, 2, 2] }),
    P(`A live request for one vehicle takes well under a millisecond in the engine; the response time of \`POST /requests\` is dominated by the call to the routing server. Re-planning a fleet of 1,000 vehicles takes about ${rt.find(r=>r.n===1000).seconds.toFixed(1)} s and 4,000 vehicles about ${rt.find(r=>r.n===4000).seconds.toFixed(1)} s, which is fast enough to re-plan a city-sized fleet every few minutes. Beyond about 1,500 vehicles the 50 stations are saturated (at most about 750 four-hour sessions fit), so additional vehicles are queued.`, { before: 160 }),
    ...figure("runtime", "Fig. 7.5: Engine running time versus fleet size", 5.0),

    H2("7.6 Price Forecaster Accuracy"),
    P(`We trained the forecaster on 14 days (${fc.train_hours} hours) of synthetic price history for the three stations and tested it on the following 2 days (${fc.test_hours} hours), which it had not seen. The baseline is persistence, which assumes the price stays at its last value.`),
    tabCaption("Table 7.6: Mean absolute error on the hold-out period (Rs/kWh)"),
    table(["Slots ahead", ...fc.mae_model.map((_, i) => `+${i}`)], [
      ["Persistence", ...fc.mae_persistence.map((x) => x.toFixed(3))],
      ["GBRT forecaster", ...fc.mae_model.map((x) => x.toFixed(3))],
      ["Improvement", ...fc.mae_model.map((x, i) => `${pct(x, fc.mae_persistence[i])}%`)],
    ], [2266, 1067, 1067, 1067, 1067, 1067, 1065], { size: 19, aligns: [undefined, 2, 2, 2, 2, 2, 2] }),
    P("The forecaster's error stays at about Rs 0.27 per kWh for every horizon, while persistence gets worse the further ahead it looks, so the gain grows from about 32% for the next slot to about 56% four and five slots ahead (Fig. 7.6). This is expected, because the forecaster learns the daily cycle that persistence ignores. We stress that these figures are measured on *synthetic* prices generated from known curves; they show that the pipeline works, not how well it would predict a real tariff or exchange price.", { before: 160 }),
    ...figure("forecaster", "Fig. 7.6: Forecast against actual price for ST-1, and hold-out error by horizon", 6.2),

    H2("7.7 Uncontrolled Load in the Grid Simulator"),
    P("Finally we ran the SimPy grid model for 24 simulated hours with vehicles arriving at random, without any coordination, at four arrival rates."),
    tabCaption("Table 7.7: Uncontrolled charging in the SimPy grid model (24 h)"),
    table(["Arrivals per station per hour", "Peak TX-A (%)", "Peak TX-B (%)", "Station-minutes latched", "Charges completed"],
      Object.entries(gs).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([k, v]) => [k, v.peak["TX-A"].toFixed(1), v.peak["TX-B"].toFixed(1), v.latched_station_minutes.toLocaleString("en-IN"), String(v.completed)]),
      [2400, 1400, 1400, 1900, 1566], { size: 19, aligns: [1, 2, 2, 2, 2] }),
    P(`Even at one arrival every two hours per station, TX-A peaks at ${gs["0.5"].peak["TX-A"]}% of its rating, because one or two fast-charging sessions on top of the evening baseline are enough to exceed it. The safety latch, which sheds half of the chargers once a transformer is overloaded, does trip (for ${gs["2"].latched_station_minutes.toLocaleString("en-IN")} station-minutes at two arrivals per hour), but it reacts only *after* the overload and cannot stop sessions that are already running, so loading still reaches ${gs["2"].peak["TX-A"]}% (Fig. 7.7). This illustrates why reactive protection alone is not enough and why the planning step in the engine, which prevents the overload before any car plugs in, is needed.`, { before: 160 }),
    ...figure("grid_sim", "Fig. 7.7: Transformer loading over 24 h with uncontrolled arrivals (2 per station per hour)", 6.2),

    H2("7.8 Discussion"),
    P("The results support the main claim of the project: **coordinating where and when vehicles charge keeps every transformer within its rating, while the uncoordinated policy overloads it heavily even with a few vehicles.** They also show that coordination gives a modest saving in energy cost and, when there is spare capacity, lets more vehicles charge because they are spread across stations instead of queuing at the nearest one."),
    P("The results also make the trade-offs clear. When demand exceeds what the transformers can carry, the engine schedules fewer vehicles than the naive policy *appears* to serve; the difference is load that the grid cannot actually supply without damage. In practice those vehicles would be given a later slot in the next planning window. Scheduled vehicles drive about two to three minutes further on average. The greedy method is fast and transparent but not optimal: processing vehicles strictly by urgency can leave capacity unused that a joint optimisation could fill. We judged that acceptable for a system that must explain its decisions to drivers, but we list exact and hybrid methods as future work."),
    P("Several limitations affect how far the numbers can be generalised. Transformer ratings and baseline loads are assumptions; prices are synthetic; the planning window is fixed at two or four hours, so slow AC chargers that need longer are never scheduled; and the haversine travel times used in the experiments ignore road layout (the live API uses real roads through OSRM). These limitations are discussed further in Chapter 8."),
  ];
}

module.exports = { ch6, ch7 };
