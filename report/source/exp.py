"""Experiments for the project report. Runs inside the api Docker image (real ev_engine).

Writes /out/results.json and chart PNGs into /out/fig/.
"""
import json, math, sys, time, statistics
from datetime import datetime, timezone
from types import SimpleNamespace as NS

sys.path[:0] = ["/repo", "/repo/simulator", "/repo/api"]
import numpy as np
import ev_engine
from routing.route_generator import haversine_km
from vehicle_generator import VehicleGenCfg, generate_vehicles
from price_forecaster import ForecastCfg, synth_history, forecast as run_forecast, _features, _train_per_slot
import grid_model
from app import realdata

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

OUT = "/out"
FIG = OUT + "/fig"
import os; os.makedirs(FIG, exist_ok=True)

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 9, "axes.titlesize": 10,
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.edgecolor": "#444", "axes.labelcolor": "#222", "xtick.color": "#333",
    "ytick.color": "#333", "legend.frameon": False, "figure.dpi": 200,
})
BLUE, RED, GREY = "#1f4e79", "#b03a2e", "#8c8c8c"

SEED = "/repo/api/seed/"
load = lambda n: json.load(open(SEED + n))
KWH_PER_KM, EPS = 0.15, 1e-9
results = {}


def ns(d):
    return NS(**d)


def mk_vehicle(d):
    base = dict(vehicle_destination_lat=None, vehicle_destination_lng=None,
                vehicle_destination_deadline=None, target_battery_percent=100.0)
    base.update(d)
    return NS(**base)


def routes_for(vehicles, stations, speed=30.0):
    out = []
    for v in vehicles:
        for s in stations:
            km = haversine_km(v.vehicle_latitude, v.vehicle_longitude, s.station_latitude, s.station_longitude)
            out.append(NS(vehicle_id=v.vehicle_id, station_id=s.station_id,
                          travel_distance_to_station=round(km, 3),
                          travel_time_to_station=round(km / speed * 60, 3),
                          travel_distance_from_station_to_destination=None,
                          travel_time_from_station_to_destination=None))
    return out


def world_info(forecasts):
    S = max(len(f.future_price_per_kwh) for f in forecasts)
    H = max(f.horizon_mins for f in forecasts)
    return S, H, H / S


def price_at(fc, sid, slot):
    f = fc[sid]
    p = f.future_price_per_kwh
    return p[slot] if slot < len(p) else p[-1]


def kwh_needed(v):
    return max(0.0, (v.target_battery_percent - v.current_battery_percent) / 100 * v.battery_capacity_kwh)


def span(slot, kwh, power, slot_min):
    finish = slot * slot_min + kwh / power * 60
    end = max(slot, math.ceil(finish / slot_min - EPS) - 1)
    return finish, end


def urgency_order(vehicles):
    def key(v):
        u = 100 - v.current_battery_percent + (1000 if v.vehicle_destination_deadline else 0)
        return (-u, v.vehicle_id)
    return sorted(vehicles, key=key)


def evaluate_smart(vehicles, stations, transformers, routes, forecasts, asg):
    """Replay the engine's commits to label each row served (charging) or queued."""
    S, H, slot_min = world_info(forecasts)
    stn = {s.station_id: s for s in stations}
    fc = {f.station_id: f for f in forecasts}
    rt = {(r.vehicle_id, r.station_id): r for r in routes}
    by = {a["vehicle_id"]: a for a in asg}
    nslots = S
    head = {t.transformer_id: [t.transformer_capacity_kw - t.current_transformer_load_kw] * nslots for t in transformers}
    ev = {t.transformer_id: [0.0] * nslots for t in transformers}
    free = {s.station_id: [s.available_chargers] * nslots for s in stations}
    rows = []
    for v in urgency_order(vehicles):
        a = by[v.vehicle_id]; s = stn[a["station_id"]]; slot = a["time_slot"]
        r = rt.get((v.vehicle_id, s.station_id))
        kwh = kwh_needed(v); p = min(s.charger_power_kw, v.vehicle_max_charge_power_kw)
        reach = r is not None and v.current_battery_percent / 100 * v.battery_capacity_kwh + EPS >= r.travel_distance_to_station * KWH_PER_KM
        served = False
        if reach and kwh > EPS and p >= 0.5:
            finish, end = span(slot, kwh, p, slot_min)
            end = min(end, S - 1)
            if finish <= H + EPS and all(free[s.station_id][k] >= 1 and head[s.transformer_id][k] + EPS >= p for k in range(slot, end + 1)):
                served = True
                for k in range(slot, end + 1):
                    free[s.station_id][k] -= 1; head[s.transformer_id][k] -= p; ev[s.transformer_id][k] += p
        rows.append(dict(vid=v.vehicle_id, served=served, kwh=kwh, cost=a["est_cost"],
                         travel=r.travel_time_to_station if r else None, slot=slot, station=s.station_id))
    return rows, ev


def evaluate_naive(vehicles, stations, transformers, routes, forecasts):
    """Uncoordinated baseline: nearest station, plug in as soon as a charger is free, no grid check."""
    S, H, slot_min = world_info(forecasts)
    stn = {s.station_id: s for s in stations}
    fc = {f.station_id: f for f in forecasts}
    rt = {(r.vehicle_id, r.station_id): r for r in routes}
    LONG = 400
    ev = {t.transformer_id: [0.0] * LONG for t in transformers}
    free = {s.station_id: [s.available_chargers] * LONG for s in stations}
    rows = []
    # first-come first-served in the order requests arrive (input order)
    for v in vehicles:
        cands = [(rt[(v.vehicle_id, s.station_id)].travel_time_to_station, s.station_id) for s in stations
                 if (v.vehicle_id, s.station_id) in rt]
        tt, sid = min(cands); s = stn[sid]
        kwh = kwh_needed(v); p = min(s.charger_power_kw, v.vehicle_max_charge_power_kw)
        slot = 0
        while True:
            finish, end = span(slot, kwh, p, slot_min)
            if all(free[sid][k] >= 1 for k in range(slot, end + 1)):
                break
            slot += 1
        for k in range(slot, end + 1):
            free[sid][k] -= 1; ev[s.transformer_id][k] += p
        rows.append(dict(vid=v.vehicle_id, served=finish <= H + EPS, kwh=kwh, cost=round(kwh * price_at(fc, sid, slot), 2),
                         travel=tt, slot=slot, station=sid, finish=finish))
    return rows, ev


def summarise(rows, ev, transformers, S):
    caps = {t.transformer_id: (t.transformer_capacity_kw, t.current_transformer_load_kw) for t in transformers}
    peak, over = {}, 0
    for tid, (cap, base) in caps.items():
        loads = [base + x for x in ev[tid]]
        used = [l for i, l in enumerate(loads) if i < S or ev[tid][i] > 0]
        peak[tid] = round(100 * max(used) / cap, 1)
        over += sum(1 for l in used if l > cap + 1e-6)
    served = [r for r in rows if r["served"]]
    e = sum(r["kwh"] for r in served)
    return dict(n=len(rows), served=len(served), energy_kwh=round(e, 1),
                avg_price=round(sum(r["cost"] for r in served) / e, 2) if e else None,
                mean_travel=round(statistics.mean(r["travel"] for r in served), 1) if served else None,
                peak_util=peak, overload_slots=over)


# ---------------------------------------------------------------- A. seed scenario
V = [mk_vehicle(d) for d in load("vehicles.json")]
ST = [ns(d) for d in load("stations.json")]
TX = [ns(d) for d in load("transformers.json")]
RT = [ns(dict(travel_distance_from_station_to_destination=None, travel_time_from_station_to_destination=None, **d)) for d in load("routes.json")]
FC = [ns(d) for d in load("forecasts.json")]
asg = ev_engine.solve(V, ST, TX, RT, FC)
srows, sev = evaluate_smart(V, ST, TX, RT, FC, asg)
nrows, nev = evaluate_naive(V, ST, TX, RT, FC)
S = world_info(FC)[0]
results["seed"] = dict(assignments=asg, smart_rows=srows, naive_rows=nrows,
                       smart=summarise(srows, sev, TX, S), naive=summarise(nrows, nev, TX, S),
                       smart_ev=sev, naive_ev={k: v[:S] for k, v in nev.items()})

# ---------------------------------------------------------------- B. scaling with generated fleets
fc_cfg = ForecastCfg(station_ids=["ST-1", "ST-2", "ST-3"], horizon_mins=240, slot_minutes=20)
FC12 = [ns(f) for f in run_forecast(fc_cfg.station_ids, fc_cfg)]
results["forecast12"] = [f.__dict__ for f in FC12]
S12 = 12
NOW = datetime(2026, 11, 20, 18, 0, tzinfo=timezone.utc)
scal = []
for n in [10, 25, 50, 100, 200]:
    vs = [mk_vehicle(d) for d in generate_vehicles(VehicleGenCfg(count=n, rng_seed=42), now=NOW)]
    rts = routes_for(vs, ST)
    a = ev_engine.solve(vs, ST, TX, rts, FC12)
    sr, se = evaluate_smart(vs, ST, TX, rts, FC12, a)
    nr, ne = evaluate_naive(vs, ST, TX, rts, FC12)
    rec = dict(n=n, smart=summarise(sr, se, TX, S12), naive=summarise(nr, ne, TX, S12))
    if n == 25:
        rec["smart_ev"] = se; rec["naive_ev"] = {k: v[:30] for k, v in ne.items()}
        last = max(i for k in ne for i, x in enumerate(ne[k]) if x > 0)
        rec["naive_last_slot"] = last
    scal.append(rec)
results["scaling"] = scal

# ---------------------------------------------------------------- C. time of day with the real demand curve
tod = []
vs50 = [mk_vehicle(d) for d in generate_vehicles(VehicleGenCfg(count=50, rng_seed=42), now=NOW)]
rts50 = routes_for(vs50, ST)
CAPS = {"TX-A": 250.0, "TX-B": 160.0}
for label, hh in [("03:00", 3), ("10:00", 10), ("14:00", 14), ("19:00", 19), ("23:00", 23)]:
    when = datetime(2025, 5, 14, hh, 0, tzinfo=realdata.IST)   # a weekday in May
    txs = [NS(transformer_id=k, transformer_capacity_kw=c,
              current_transformer_load_kw=round(realdata.baseline_load_kw(c, when, temp_c=None, peak_utilisation=0.80), 1))
           for k, c in CAPS.items()]
    a = ev_engine.solve(vs50, ST, txs, rts50, FC12)
    sr, se = evaluate_smart(vs50, ST, txs, rts50, FC12, a)
    tod.append(dict(time=label, shape=round(realdata.demand_shape(when), 3),
                    base={t.transformer_id: t.current_transformer_load_kw for t in txs},
                    headroom=round(sum(CAPS[t.transformer_id] - t.current_transformer_load_kw for t in txs), 1),
                    **summarise(sr, se, txs, S12)))
results["time_of_day"] = tod

# ---------------------------------------------------------------- D. runtime at city scale (50 real substations)
subs = realdata.substations()
CST = [NS(station_id=f"S{i:02d}", station_latitude=s["latitude"], station_longitude=s["longitude"], transformer_id=f"T{i:02d}",
          number_of_chargers=4, available_chargers=4, charger_power_kw=60.0, queue_length=0, estimated_wait_time=0)
       for i, s in enumerate(subs)]
CTX = [NS(transformer_id=f"T{i:02d}", transformer_capacity_kw=400.0, current_transformer_load_kw=250.0) for i in range(len(subs))]
CFC = [NS(station_id=s.station_id, current_price_per_kwh=9.0, future_price_per_kwh=FC12[i % 3].future_price_per_kwh,
          horizon_mins=240) for i, s in enumerate(CST)]
rt_times = []
for n in [100, 250, 500, 1000, 2000, 4000]:
    anchors = [dict(station_id=s.station_id, station_latitude=s.station_latitude, station_longitude=s.station_longitude) for s in CST]
    vs = [mk_vehicle(d) for d in generate_vehicles(VehicleGenCfg(count=n, rng_seed=7, station_anchors=anchors), now=NOW)]
    rts = routes_for(vs, CST)
    ts = []
    for _ in range(3):
        t0 = time.perf_counter(); a = ev_engine.solve(vs, CST, CTX, rts, CFC); ts.append(time.perf_counter() - t0)
    t0 = time.perf_counter(); ev_engine.solve(vs, CST, CTX, rts, CFC);
    sr, se = evaluate_smart(vs, CST, CTX, rts, CFC, a)
    rt_times.append(dict(n=n, m=len(CST), slots=12, pairs=len(rts), seconds=round(statistics.median(ts), 4),
                         served=sum(r["served"] for r in sr)))
    print("runtime", rt_times[-1], flush=True)
results["runtime"] = rt_times
results["substation_count"] = len(subs)

# determinism check
a1 = ev_engine.solve(V, ST, TX, RT, FC); a2 = ev_engine.solve(V, ST, TX, RT, FC)
results["deterministic"] = a1 == a2

# ---------------------------------------------------------------- E. forecaster hold-out accuracy
cfgF = ForecastCfg(station_ids=["ST-1", "ST-2", "ST-3"], days_history=16)
t, d, prices = synth_history(cfgF)
split = 24 * 14
models = _train_per_slot(prices[:split], t[:split], d[:split], 6, cfgF.station_ids, rng_seed=42)
mae_model, mae_persist = [], []
for slot in range(6):
    X, y = _features(t, d, prices, slot)
    Xte, yte = X[split:], y[split:]
    pm = np.column_stack([models[slot][j].predict(Xte) for j in range(3)])
    persist = Xte[:, 4:7]       # lag-1h price columns = "price stays the same"
    mae_model.append(round(float(np.mean(np.abs(pm - yte))), 3))
    mae_persist.append(round(float(np.mean(np.abs(persist - yte))), 3))
# one-day trace for ST-1, slot 0
X0, y0 = _features(t, d, prices, 0)
trace_pred = models[0][0].predict(X0[split:split + 48]).tolist()
trace_true = y0[split:split + 48, 0].tolist()
results["forecaster"] = dict(mae_model=mae_model, mae_persistence=mae_persist,
                             train_hours=split, test_hours=int(len(t) - split))

# ---------------------------------------------------------------- F. SimPy grid model over 24 h
def grid_profile(rate, seed=42, hours=24):
    sc = [grid_model.StationCfg.from_contract(s) for s in grid_model.DEFAULT_STATIONS]
    tc = [grid_model.TransformerCfg.from_contract(x) for x in grid_model.DEFAULT_TRANSFORMERS]
    g = grid_model.Grid.build(sc, tc, rng_seed=seed, plug_rate_per_hour=rate)
    prof = {x.transformer_id: [] for x in tc}; latched_minutes = 0
    for step in range(int(hours * 60)):
        g.env.run(until=g.env.now + 60)
        for s in g.stations: s._tick_completions()
        hod = (step / 60.0) % 24
        loads = {}
        for x in tc:
            base = grid_model._baseline_curve_kw(x.transformer_capacity_kw, hod)
            evl = sum(len(s.charging) * s.cfg.charger_power_kw for s in g.station_by_tx.get(x.transformer_id, []))
            loads[x.transformer_id] = base + evl
            prof[x.transformer_id].append(round(100 * (base + evl) / x.transformer_capacity_kw, 1))
        g._recount_latches(loads)
        latched_minutes += sum(1 for s in g.stations if s.latched)
    done = sum(s.completed for s in g.stations)
    return prof, latched_minutes, done

gp = {}
for rate in [0.5, 1, 2, 4]:
    prof, lm, done = grid_profile(rate)
    gp[str(rate)] = dict(peak={k: max(v) for k, v in prof.items()}, latched_station_minutes=lm, completed=done)
    if rate == 2: prof2 = prof
results["grid_sim"] = gp

# ---------------------------------------------------------------- demand data summary
dp = realdata.demand_profile()
results["demand"] = dict(coverage=dp["coverage"], stats=dp["stats_mw"], sens=dp["temperature_sensitivity"])
results["ev_models"] = realdata.ev_models()

json.dump(results, open(OUT + "/results.json", "w"), indent=1, default=str)

# ================================================================= charts
def save(fig, name):
    fig.tight_layout(); fig.savefig(f"{FIG}/{name}.png", dpi=200); plt.close(fig)

# 1. real demand shape
fig, ax = plt.subplots(figsize=(6.2, 2.8))
hrs = list(range(24))
for m, lab, c, ls in [("1", "January (weekday)", GREY, "--"), ("5", "May (weekday)", BLUE, "-"), ("5", "May (weekend)", BLUE, ":")]:
    dt = "weekend" if "weekend" in lab else "weekday"
    ax.plot(hrs, dp["months"][m][dt]["shape"], color=c, ls=ls, lw=1.6, label=lab)
ax.set_xlabel("Hour of day (IST)"); ax.set_ylabel("Demand / daily peak"); ax.set_xticks(range(0, 24, 3))
ax.set_ylim(0.55, 1.03); ax.legend(loc="lower right", ncol=3, fontsize=8); ax.grid(axis="y", color="#e5e5e5")
save(fig, "demand_shape")

# 2. seed scenario transformer load per slot, smart vs naive
def load_plot(sev_, nev_, txs, nslots, name, extra=None):
    fig, axs = plt.subplots(1, len(txs), figsize=(6.4, 2.7), sharey=False)
    for ax, t in zip(axs, txs):
        x = np.arange(nslots)
        sm = [t.current_transformer_load_kw + e for e in sev_[t.transformer_id][:nslots]]
        nv = [t.current_transformer_load_kw + e for e in (nev_[t.transformer_id] + [0] * nslots)[:nslots]]
        ax.bar(x - 0.2, nv, 0.4, color=RED, alpha=0.85, label="Naive (nearest, now)")
        ax.bar(x + 0.2, sm, 0.4, color=BLUE, label="Smart (engine)")
        ax.axhline(t.transformer_capacity_kw, color="#222", lw=1, ls="--")
        ax.text(nslots - 0.5, t.transformer_capacity_kw, " capacity", va="bottom", ha="right", fontsize=7.5)
        ax.axhline(t.current_transformer_load_kw, color=GREY, lw=0.8, ls=":")
        ax.set_title(f"Transformer {t.transformer_id}"); ax.set_xlabel("Time slot")
        ax.set_ylabel("Load (kW)"); ax.set_xticks(x)
        ax.set_ylim(0, max(max(nv), t.transformer_capacity_kw) * 1.15)
    axs[0].legend(loc="upper right", fontsize=7.5)
    save(fig, name)

load_plot(sev, nev, TX, 6, "seed_load")
s25 = [s for s in scal if s["n"] == 25][0]
load_plot(s25["smart_ev"], s25["naive_ev"], TX, 12, "fleet25_load")

# 3. scaling: served + peak util
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.7))
ns_ = [s["n"] for s in scal]
axs[0].plot(ns_, [max(s["naive"]["peak_util"].values()) for s in scal], "o-", color=RED, label="Naive")
axs[0].plot(ns_, [max(s["smart"]["peak_util"].values()) for s in scal], "s-", color=BLUE, label="Smart")
axs[0].axhline(100, color="#222", ls="--", lw=1); axs[0].set_xscale("log"); axs[0].set_xticks(ns_); axs[0].set_xticklabels(ns_)
axs[0].set_xlabel("Vehicles requesting a charge"); axs[0].set_ylabel("Peak transformer load (% of capacity)"); axs[0].legend()
axs[1].plot(ns_, [s["naive"]["served"] for s in scal], "o-", color=RED, label="Naive")
axs[1].plot(ns_, [s["smart"]["served"] for s in scal], "s-", color=BLUE, label="Smart")
axs[1].set_xscale("log"); axs[1].set_xticks(ns_); axs[1].set_xticklabels(ns_)
axs[1].set_xlabel("Vehicles requesting a charge"); axs[1].set_ylabel("Charged within 4-hour window")
save(fig, "scaling")

# 4. time of day
fig, ax = plt.subplots(figsize=(6.2, 2.6))
labs = [x["time"] for x in tod]
ax.bar(labs, [x["headroom"] for x in tod], color="#c9d6e3", label="Grid headroom (kW)")
ax2 = ax.twinx(); ax2.plot(labs, [x["served"] for x in tod], "s-", color=BLUE, label="Vehicles scheduled")
ax.set_ylabel("Free capacity on both transformers (kW)"); ax2.set_ylabel("Vehicles scheduled (of 50)")
ax2.spines["right"].set_visible(True); ax.set_xlabel("Request time (weekday, May)")
h1, l1 = ax.get_legend_handles_labels(); h2, l2 = ax2.get_legend_handles_labels(); ax.legend(h1 + h2, l1 + l2, loc="upper left", fontsize=8)
save(fig, "time_of_day")

# 5. runtime
fig, ax = plt.subplots(figsize=(5.6, 2.6))
ax.plot([r["n"] for r in rt_times], [r["seconds"] * 1000 for r in rt_times], "o-", color=BLUE)
ax.set_xlabel("Vehicles (50 stations, 12 slots)"); ax.set_ylabel("solve() time (ms)"); ax.grid(color="#e5e5e5")
save(fig, "runtime")

# 6. forecaster
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.6), gridspec_kw=dict(width_ratios=[1.6, 1]))
axs[0].plot(trace_true, color=GREY, lw=1.4, label="Actual")
axs[0].plot(trace_pred, color=BLUE, lw=1.4, ls="--", label="Predicted")
axs[0].set_xlabel("Hour of hold-out period"); axs[0].set_ylabel("Price (Rs/kWh)"); axs[0].legend(fontsize=8); axs[0].set_title("Station ST-1, next slot")
x = np.arange(6)
axs[1].bar(x - 0.2, mae_persist, 0.4, color=GREY, label="Persistence")
axs[1].bar(x + 0.2, mae_model, 0.4, color=BLUE, label="GBRT")
axs[1].set_xticks(x); axs[1].set_xticklabels([f"+{i}" for i in range(6)]); axs[1].set_xlabel("Slots ahead")
axs[1].set_ylabel("MAE (Rs/kWh)"); axs[1].legend(fontsize=7.5); axs[1].set_title("Hold-out error")
save(fig, "forecaster")

# 7. grid sim profile
fig, ax = plt.subplots(figsize=(6.2, 2.6))
mins = np.arange(len(prof2["TX-A"])) / 60
ax.plot(mins, prof2["TX-A"], color=BLUE, lw=1, label="TX-A (250 kW)")
ax.plot(mins, prof2["TX-B"], color=RED, lw=1, alpha=0.8, label="TX-B (160 kW)")
ax.axhline(100, color="#222", ls="--", lw=1); ax.set_xticks(range(0, 25, 3))
ax.set_xlabel("Simulated hour"); ax.set_ylabel("Load (% of capacity)"); ax.legend(fontsize=8, loc="upper left")
save(fig, "grid_sim")
print("done")
