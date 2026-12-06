"""Naive vs smart charging over a full day — the electrical engineering results.

Simulates one 24-hour day on the seed network (three IS 1180 transformers, three
stations), minute by minute, under three policies:

  no_ev  — the transformers' baseline load only (reference);
  naive  — every car drives to the NEAREST station and plugs in the moment a charger is
           free, charging at full power (what happens with no coordination);
  smart  — the C++ engine (ev_engine) plans every 10 minutes for the cars that asked in
           the last 10 minutes (rolling horizon: 2 h in 10-minute slots, starting 20 min
           ahead so every car can drive there first). It sees each transformer's kVA
           rating, baseline load per slot, sessions already booked, and the IEC 60076-7
           thermal limit for each slot's ambient temperature.

For every transformer and minute it records P, Q, kVA loading, IEC 60076-7 top-oil and
hot-spot temperature and ageing, and an LV load flow (voltages, losses). Per policy it
reports the metrics a distribution engineer uses: peak kVA, minutes over nameplate and
over the thermal limit, load factor, peak-to-average ratio, hottest hot spot, loss of
insulation life, lowest customer voltage and minutes outside +/-6 %, energy losses — and
what drivers experience: waiting time, cost, energy delivered.

REAL inputs: hourly temperature for the two design days (Open-Meteo), the hourly demand
shape and its heat sensitivity (Grid-India), EV battery sizes / DC limits and sales mix,
IS 1180 transformer data. ASSUMED inputs (stated in the output): how many cars arrive and
when, their state of charge, the transformers' peak loading, the ToD tariff level.

Run (needs the compiled engine, e.g. in the CI container or the API image):
    PYTHONPATH=engine/build python scripts/grid_study.py
Writes results/grid_study/: summary.json, a summary table (README.md) and one minute-by-
minute CSV per scenario and policy (read by matlab/run_validation.m).
"""
from __future__ import annotations

import argparse
import csv
import heapq
import json
import math
import os
import pathlib
import random
import statistics
import sys
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Tuple

os.environ.setdefault("WEATHER_MODE", "snapshot")     # the study never needs the network
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from api.app import realdata                                      # noqa: E402
from api.app.grid import charging, feeder, thermal                # noqa: E402
from api.app.grid.power import (DEFAULT_BASELINE_PF, DEFAULT_CHARGER_PF,  # noqa: E402
                                kva_headroom_kw, tan_phi)
from api.app.models import (Forecast, RouteInfo, Station, Transformer,  # noqa: E402
                            Vehicle)
from api.app.travel import FALLBACK_SPEED_KMH, haversine_km       # noqa: E402

try:
    import ev_engine                                               # the real C++ engine
except ImportError:                                                # pragma: no cover
    sys.exit("grid_study needs the compiled engine: build it and put engine/build on "
             "PYTHONPATH (see AGENTS.md).")

OUT_DIR = ROOT / "results" / "grid_study"
DAY_MIN = 24 * 60
SLOT_MIN = 10                  # planning slot
HORIZON_SLOTS = 12             # 2 h look-ahead, as in the live app
LEAD_MIN = 20                  # plans start 20 min ahead: time to drive to the station
END_MIN = DAY_MIN + 6 * 60     # keep simulating after midnight so late sessions finish

# ---- assumptions (all reported in summary.json) -----------------------------------------
# Peak non-EV loading of each transformer on a normal-temperature day, as a fraction of its
# kVA rating; heat adds to it through the real demand-temperature fit.
PEAK_BASELINE_PU = {"TX-A": 0.78, "TX-B": 0.80}
HUB_AUX_KW = {"TX-C": 15.0}    # the hub's own transformer: lighting, cooling, controls
# When cars ask to charge (share per hour of day, IST): public charging rises through the
# morning, dips mid-afternoon and peaks in the evening on the way home.
ARRIVAL_WEIGHTS = [0.3, 0.2, 0.1, 0.1, 0.1, 0.2, 0.5, 1.0, 1.6, 2.0, 2.2, 2.2,
                   2.0, 1.8, 1.6, 1.6, 2.0, 2.6, 3.2, 3.4, 3.0, 2.2, 1.4, 0.8]
ARRIVAL_SOC_RANGE = (12.0, 45.0)
TARGETS = [(80.0, 0.70), (90.0, 0.20), (100.0, 0.10)]
CITY_BOX = {"lat": (30.715, 30.750), "lon": (76.755, 76.805)}   # around the stations
DEFAULT_CARS = 110
SEED = 7


# ---- inputs --------------------------------------------------------------------------

def load_json(rel: str):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


@dataclass
class Car:
    car_id: str
    request_min: int
    lat: float
    lon: float
    soc0: float
    target: float
    cap_kwh: float
    dc_max_kw: float
    model: str


@dataclass
class Session:
    car: Car
    station_id: str
    start_min: int
    p_max: float                       # battery side, min(charger, car)
    minutes: float                     # charging time
    arrival_min: float

    @property
    def end_min(self) -> float:
        return self.start_min + self.minutes


def make_cars(n: int, seed: int) -> List[Car]:
    rng = random.Random(seed)
    models = realdata.ev_models()
    weights = [m["weight"] for m in models]
    cars = []
    for i in range(n):
        hour = rng.choices(range(24), weights=ARRIVAL_WEIGHTS)[0]
        minute = hour * 60 + rng.randrange(60)
        m = rng.choices(models, weights=weights)[0]
        target = rng.choices([t for t, _ in TARGETS], weights=[w for _, w in TARGETS])[0]
        cars.append(Car(car_id=f"EV-{i + 1:03d}", request_min=minute,
                        lat=rng.uniform(*CITY_BOX["lat"]), lon=rng.uniform(*CITY_BOX["lon"]),
                        soc0=round(rng.uniform(*ARRIVAL_SOC_RANGE), 1), target=target,
                        cap_kwh=float(m["battery_kwh"]), dc_max_kw=float(m["dc_max_kw"]),
                        model=m["model"]))
    cars.sort(key=lambda c: (c.request_min, c.car_id))
    return cars


def travel(car: Car, st: dict) -> Tuple[float, float]:
    km = haversine_km(car.lat, car.lon, st["station_latitude"], st["station_longitude"])
    return km, km / FALLBACK_SPEED_KMH * 60.0


class World:
    """The network, the day's weather, baseline loads and prices, minute by minute."""

    def __init__(self, scenario: str):
        self.scenario = scenario
        self.stations = load_json("api/seed/stations.json")
        self.transformers = load_json("api/seed/transformers.json")
        self.st = {s["station_id"]: s for s in self.stations}
        self.tx = {t["transformer_id"]: t for t in self.transformers}
        day = load_json("data/weather/chandigarh_design_days.json")["days"][scenario]
        self.date = datetime.fromisoformat(day["date"]).replace(tzinfo=realdata.IST)
        hourly = day["hourly_temperature_c"]
        self.daily_mean_c = day["mean_c"]
        # ambient per minute: linear between hourly values (hour 24 = hour 0 again)
        self.ambient = [hourly[(m // 60) % 24] + (hourly[(m // 60 + 1) % 24]
                        - hourly[(m // 60) % 24]) * (m % 60) / 60.0 for m in range(END_MIN)]
        self.baseline = {tid: [self._baseline_kw(tid, m) for m in range(END_MIN)]
                         for tid in self.tx}
        tariff = load_json("data/tariff/tod_tariff.json")
        self.tariff = tariff
        self.price = {sid: [self._price(sid, m) for m in range(END_MIN)] for sid in self.st}
        self.params = {tid: thermal.is1180_params(t["transformer_rating_kva"])
                       for tid, t in self.tx.items()}
        self.allowed = {tid: [thermal.allowed_load_pu(a, self.params[tid], cap_pu=1.0)
                              for a in self.ambient] for tid in self.tx}

    def _baseline_kw(self, tid: str, minute: int) -> float:
        if tid in HUB_AUX_KW:
            return HUB_AUX_KW[tid]
        t = self.tx[tid]
        when = self.date + timedelta(minutes=minute)
        kw_at_rating = t["transformer_rating_kva"] * t["baseline_power_factor"]
        # REAL shape for this month/day type and REAL heat effect for this day's mean
        return realdata.baseline_load_kw(kw_at_rating, when, self.daily_mean_c,
                                         peak_utilisation=PEAK_BASELINE_PU[tid])

    def tod_multiplier(self, minute: int) -> float:
        h = (minute % DAY_MIN) / 60.0

        def inside(w):
            a = int(w["start"][:2]) + int(w["start"][3:]) / 60
            b = int(w["end"][:2]) + int(w["end"][3:]) / 60
            return a <= h < b
        if inside(self.tariff["solar_hours"]):
            return self.tariff["solar_hours"]["multiplier"]
        if inside(self.tariff["peak_hours"]):
            return self.tariff["peak_hours"]["multiplier"]
        return 1.0

    def _price(self, sid: str, minute: int) -> float:
        return (self.tariff["normal_rate_inr_per_kwh"] * self.tod_multiplier(minute)
                + self.tariff["station_service_charge_inr_per_kwh"][sid])


def session_minute_kw(s: Session) -> Dict[int, float]:
    """Grid kW the session draws in each minute it runs (energy in the minute / 1 min)."""
    out: Dict[int, float] = {}
    first, last = s.start_min, math.ceil(s.end_min - 1e-9)
    soc_prev = s.car.soc0
    for m in range(first, last):
        t1 = min(m + 1 - s.start_min, s.minutes)
        soc = charging.soc_after(s.car.soc0, t1, s.car.cap_kwh, s.p_max)
        kwh = (soc - soc_prev) / 100.0 * s.car.cap_kwh
        out[m] = kwh * 60.0 / charging.CHARGER_EFFICIENCY
        soc_prev = soc
    return out


def make_session(car: Car, sid: str, start: int, w: World, arrival: float) -> Session:
    p_max = min(w.st[sid]["charger_power_kw"], car.dc_max_kw)
    return Session(car, sid, start, p_max,
                   charging.charge_minutes(car.soc0, car.target, car.cap_kwh, p_max), arrival)


# ---- policies --------------------------------------------------------------------------

def run_naive(cars: List[Car], w: World) -> List[Session]:
    """Nearest station, plug in as soon as a charger is free (FIFO queue)."""
    free_at = {sid: [0.0] * s["number_of_chargers"] for sid, s in w.st.items()}
    sessions = []
    arrivals = []
    for car in cars:
        sid = min(w.st, key=lambda k: (travel(car, w.st[k])[1], k))
        arrivals.append((car.request_min + travel(car, w.st[sid])[1], car.car_id, car, sid))
    for arrival, _, car, sid in sorted(arrivals):
        heap = free_at[sid]
        earliest = heapq.heappop(heap)
        start = math.ceil(max(arrival, earliest) - 1e-9)
        s = make_session(car, sid, start, w, arrival)
        heapq.heappush(heap, s.end_min)
        sessions.append(s)
    return sessions


def run_smart(cars: List[Car], w: World) -> Tuple[List[Session], int]:
    """Rolling-horizon planning with the C++ engine every SLOT_MIN minutes."""
    booked: List[Session] = []
    ev_kw = {tid: [0.0] * END_MIN for tid in w.tx}      # committed EV grid kW per minute
    pending: List[Car] = []
    queue = list(cars)
    late_arrivals = 0
    for t in range(0, END_MIN - LEAD_MIN - HORIZON_SLOTS * SLOT_MIN, SLOT_MIN):
        while queue and queue[0].request_min <= t:
            pending.append(queue.pop(0))
        if not pending:
            if not queue:
                break
            continue
        t0 = t + LEAD_MIN
        slots = [(t0 + k * SLOT_MIN, t0 + (k + 1) * SLOT_MIN) for k in range(HORIZON_SLOTS)]
        # inputs for the engine
        vehicles = [Vehicle(vehicle_id=c.car_id, vehicle_latitude=c.lat, vehicle_longitude=c.lon,
                            current_battery_percent=c.soc0, battery_capacity_kwh=c.cap_kwh,
                            vehicle_max_charge_power_kw=c.dc_max_kw, target_battery_percent=c.target)
                    for c in pending]
        stations = []
        for sid, s in w.st.items():
            busy = [sum(1 for b in booked if b.station_id == sid
                        and b.start_min < hi and b.end_min > lo) for lo, hi in slots]
            free = [max(0, s["number_of_chargers"] - x) for x in busy]
            stations.append(Station(**{**s, "available_chargers": free[0],
                                       "available_chargers_by_slot": free,
                                       "queue_length": 0, "estimated_wait_time": 0.0}))
        transformers = []
        base_fc: Dict[str, List[float]] = {}
        for tid, tr in w.tx.items():
            base_fc[tid] = [max(w.baseline[tid][m] + ev_kw[tid][m] for m in range(lo, hi))
                            for lo, hi in slots]
            limit = [min(w.allowed[tid][m] for m in range(lo, hi)) for lo, hi in slots]
            transformers.append(Transformer(**{**tr, "current_transformer_load_kw": base_fc[tid][0],
                                               "baseline_load_forecast_kw": base_fc[tid],
                                               "thermal_limit_pu_by_slot": limit}))
        routes = []
        for c in pending:
            for sid, s in w.st.items():
                km, mins = travel(c, s)
                routes.append(RouteInfo(vehicle_id=c.car_id, station_id=sid,
                                        travel_distance_to_station=km,
                                        travel_time_to_station=mins))
        forecasts = [Forecast(station_id=sid, current_price_per_kwh=w.price[sid][t0],
                              future_price_per_kwh=[w.price[sid][lo] for lo, _ in slots],
                              horizon_mins=HORIZON_SLOTS * SLOT_MIN) for sid in w.st]
        rows = {r["vehicle_id"]: r for r in ev_engine.solve(vehicles, stations, transformers,
                                                            routes, forecasts)}
        # Accept the engine's FEASIBLE rows. Its best-effort rows (nothing fitted) are
        # recognised by re-checking the same limits in the engine's own order, and those
        # cars ask again next round.
        accepted = _accept(pending, rows, w, stations, transformers, slots, base_fc)
        for c, s in accepted:
            if s.arrival_min > s.start_min + 1e-9:
                late_arrivals += 1
            booked.append(s)
            tid = w.st[s.station_id]["transformer_id"]
            for m, kw in session_minute_kw(s).items():
                if m < END_MIN:
                    ev_kw[tid][m] += kw
        done = {c.car_id for c, _ in accepted}
        pending = [c for c in pending if c.car_id not in done]
    return booked, late_arrivals


def _accept(pending, rows, w, stations, transformers, slots, base_fc):
    st_by_id = {s.station_id: s for s in stations}
    free = {s.station_id: list(s.available_chargers_by_slot) for s in stations}
    tx_by_id = {t.transformer_id: t for t in transformers}
    evp = {tid: [0.0] * HORIZON_SLOTS for tid in tx_by_id}
    evq = {tid: [0.0] * HORIZON_SLOTS for tid in tx_by_id}
    # the engine's order: most urgent (emptiest) first, ties by vehicle id
    order = sorted(pending, key=lambda c: (-(100.0 - c.soc0), c.car_id))
    accepted = []
    for c in order:
        r = rows.get(c.car_id)
        if r is None:
            continue
        sid, slot = r["station_id"], int(r["time_slot"])
        st = st_by_id[sid]
        tid = st.transformer_id
        tr = tx_by_id[tid]
        p_max = min(st.charger_power_kw, c.dc_max_kw)
        minutes = charging.charge_minutes(c.soc0, c.target, c.cap_kwh, p_max)
        if p_max < 0.5 or slot * SLOT_MIN + minutes > HORIZON_SLOTS * SLOT_MIN + 1e-9:
            continue
        end_slot = min(HORIZON_SLOTS - 1, max(slot, math.ceil((slot * SLOT_MIN + minutes)
                                                             / SLOT_MIN - 1e-9) - 1))
        k_st = tan_phi(st.charger_power_factor, DEFAULT_CHARGER_PF)
        k_b = tan_phi(tr.baseline_power_factor, DEFAULT_BASELINE_PF)
        need = {k: charging.grid_power_kw(charging.soc_after(c.soc0, (k - slot) * SLOT_MIN,
                                                             c.cap_kwh, p_max), p_max)
                for k in range(slot, end_slot + 1)}
        ok = True
        for k in range(slot, end_slot + 1):
            p0 = base_fc[tid][k]
            room = kva_headroom_kw(p0 + evp[tid][k], p0 * k_b + evq[tid][k],
                                   tr.transformer_rating_kva * tr.thermal_limit_pu_by_slot[k],
                                   k_st)
            if free[sid][k] < 1 or room + 1e-6 < need[k]:
                ok = False
                break
        if not ok:
            continue
        for k in range(slot, end_slot + 1):
            free[sid][k] -= 1
            evp[tid][k] += need[k]
            evq[tid][k] += need[k] * k_st
        arrival = c.request_min + travel(c, w.st[sid])[1]
        accepted.append((c, make_session(c, sid, slots[slot][0], w, arrival)))
    return accepted


# ---- evaluation ------------------------------------------------------------------------

def evaluate(policy: str, sessions: List[Session], cars: List[Car], w: World) -> dict:
    ev_p = {tid: [0.0] * END_MIN for tid in w.tx}
    ev_q = {tid: [0.0] * END_MIN for tid in w.tx}
    st_kw = {sid: [0.0] * END_MIN for sid in w.st}
    for s in sessions:
        tid = w.st[s.station_id]["transformer_id"]
        k = tan_phi(w.st[s.station_id].get("charger_power_factor"), DEFAULT_CHARGER_PF)
        for m, kw in session_minute_kw(s).items():
            if m < END_MIN:
                ev_p[tid][m] += kw
                ev_q[tid][m] += kw * k
                st_kw[s.station_id][m] += kw
    series: Dict[str, Dict[str, list]] = {}
    tx_metrics = {}
    lo, hi = feeder.network_config()["voltage_limits_pu"]
    for tid, tr in w.tx.items():
        rating = tr["transformer_rating_kva"]
        k_b = tan_phi(tr["baseline_power_factor"], DEFAULT_BASELINE_PF)
        P = [w.baseline[tid][m] + ev_p[tid][m] for m in range(DAY_MIN)]
        Q = [w.baseline[tid][m] * k_b + ev_q[tid][m] for m in range(DAY_MIN)]
        S = [math.hypot(p, q) for p, q in zip(P, Q)]
        K = [s / rating for s in S]
        run = thermal.simulate(K, w.ambient[:DAY_MIN], 1.0, w.params[tid])
        mine = [sid for sid, s in w.st.items() if s["transformer_id"] == tid]
        v_min, v_bus, v_res, loss_tx, loss_line = [], [], [], [], []
        for m in range(DAY_MIN):
            res = feeder.solve_transformer_network(
                rating, w.baseline[tid][m], tr["baseline_power_factor"],
                [feeder.StationLoad(sid, st_kw[sid][m], w.st[sid].get("charger_power_factor",
                                                                       DEFAULT_CHARGER_PF),
                                    w.st[sid]["number_of_chargers"]
                                    * w.st[sid]["charger_power_kw"]) for sid in mine])
            v_min.append(res.min_voltage_pu)
            v_bus.append(res.lv_bus_voltage_pu)
            v_res.append(res.min_residential_voltage_pu)
            loss_tx.append(res.transformer_loss_kw)
            loss_line.append(res.line_loss_kw)
        mean_p = statistics.fmean(P)
        allowed = w.allowed[tid][:DAY_MIN]
        tx_metrics[tid] = {
            "rating_kva": rating,
            "peak_kva": round(max(S), 1),
            "peak_loading_pu": round(max(K), 3),
            "minutes_over_nameplate": sum(1 for k in K if k > 1.0 + 1e-9),
            "minutes_over_thermal_limit": sum(1 for k, a in zip(K, allowed) if k > a + 1e-9),
            "peak_kw": round(max(P), 1),
            "mean_kw": round(mean_p, 1),
            "load_factor": round(mean_p / max(P), 3),
            "peak_to_average": round(max(P) / mean_p, 3),
            "ev_energy_kwh": round(sum(ev_p[tid][:DAY_MIN]) / 60.0, 1),
            "max_top_oil_c": round(max(run.top_oil_c), 1),
            "max_hot_spot_c": round(max(run.hot_spot_c), 1),
            "loss_of_life_min": round(run.loss_of_life_min, 1),
            "ageing_vs_normal": round(run.loss_of_life_min / DAY_MIN, 3),
            "min_voltage_pu": round(min(v_min), 4),
            "min_residential_voltage_pu": round(min(v_res), 4),
            "minutes_voltage_outside_limits": sum(1 for v in v_min if v < lo - 1e-12),
            "transformer_loss_kwh": round(sum(loss_tx) / 60.0, 2),
            "line_loss_kwh": round(sum(loss_line) / 60.0, 2),
        }
        series[tid] = {"p_kw": P, "q_kvar": Q, "s_kva": S, "k_pu": K, "allowed_pu": allowed,
                       "top_oil_c": run.top_oil_c,
                       "hot_spot_c": run.hot_spot_c, "ageing_rate": run.ageing_rate,
                       "lv_bus_v_pu": v_bus, "min_v_pu": v_min, "min_res_v_pu": v_res,
                       "tx_loss_kw": loss_tx, "line_loss_kw": loss_line}
    waits = [s.start_min - s.arrival_min for s in sessions]
    energy = [(min(s.car.target, 100.0) - s.car.soc0) / 100.0 * s.car.cap_kwh for s in sessions]
    cost = 0.0
    solar = peak = 0.0
    for s in sessions:
        for m, kw in session_minute_kw(s).items():
            kwh_batt = kw / 60.0 * charging.CHARGER_EFFICIENCY
            cost += kwh_batt * w.price[s.station_id][m]
            mult = w.tod_multiplier(m)
            solar += kwh_batt if mult < 1.0 else 0.0
            peak += kwh_batt if mult > 1.0 else 0.0
    total_kwh = sum(energy)
    service = {
        "cars": len(cars),
        "cars_served": len(sessions),
        "energy_delivered_kwh": round(total_kwh, 1),
        "mean_wait_min": round(statistics.fmean(waits), 1) if waits else 0.0,
        "p95_wait_min": round(sorted(waits)[int(0.95 * (len(waits) - 1))], 1) if waits else 0.0,
        "max_wait_min": round(max(waits), 1) if waits else 0.0,
        "driver_cost_inr": round(cost, 0),
        "cost_per_kwh_inr": round(cost / total_kwh, 2) if total_kwh else 0.0,
        "share_energy_in_solar_hours": round(solar / total_kwh, 3) if total_kwh else 0.0,
        "share_energy_in_peak_hours": round(peak / total_kwh, 3) if total_kwh else 0.0,
        "sessions_per_station": {sid: sum(1 for s in sessions if s.station_id == sid)
                                 for sid in w.st},
    }
    total_losses = sum(m["transformer_loss_kwh"] + m["line_loss_kwh"] for m in tx_metrics.values())
    return {"policy": policy, "transformers": tx_metrics, "service": service,
            "network_losses_kwh": round(total_losses, 1), "series": series}


def write_csv(path: pathlib.Path, result: dict, w: World) -> None:
    cols = ["p_kw", "q_kvar", "s_kva", "k_pu", "allowed_pu", "top_oil_c", "hot_spot_c",
            "ageing_rate", "lv_bus_v_pu", "min_v_pu", "min_res_v_pu", "tx_loss_kw",
            "line_loss_kw"]
    tids = list(w.tx)
    with path.open("w", newline="", encoding="utf-8") as fh:
        wr = csv.writer(fh)
        wr.writerow(["minute", "ambient_c"] + [f"{t}_{c}" for t in tids for c in cols])
        for m in range(DAY_MIN):
            row = [m, f"{w.ambient[m]:.3f}"]
            for t in tids:
                row += [f"{result['series'][t][c][m]:.6g}" for c in cols]
            wr.writerow(row)


def markdown(summary: dict) -> str:
    lines = ["# Grid study: naive vs smart charging", "",
             "Generated by `scripts/grid_study.py` — do not edit by hand.", ""]
    for sc, res in summary["scenarios"].items():
        lines += [f"## {sc.title()} — {res['date']} (ambient {res['ambient_min_c']}"
                  f"–{res['ambient_max_c']} °C), {res['cars']} cars", ""]
        pol = ["no_ev", "naive", "smart"]
        for tid in res["policies"]["naive"]["transformers"]:
            lines += [f"**{tid}** ({res['policies']['naive']['transformers'][tid]['rating_kva']:.0f} kVA)", "",
                      "| metric | no EVs | naive | smart |", "|---|---:|---:|---:|"]
            for key, label in [("peak_kva", "peak kVA"), ("peak_loading_pu", "peak loading (pu)"),
                               ("minutes_over_nameplate", "minutes over nameplate"),
                               ("minutes_over_thermal_limit", "minutes over thermal limit"),
                               ("load_factor", "load factor"), ("peak_to_average", "peak/average"),
                               ("max_hot_spot_c", "hottest hot spot (°C)"),
                               ("loss_of_life_min", "insulation life used (min/day)"),
                               ("ageing_vs_normal", "ageing vs normal"),
                               ("min_residential_voltage_pu", "lowest house voltage (pu)"),
                               ("minutes_voltage_outside_limits", "minutes below 0.94 pu"),
                               ("transformer_loss_kwh", "transformer losses (kWh)"),
                               ("line_loss_kwh", "LV line losses (kWh)")]:
                vals = [res["policies"][p]["transformers"][tid][key] for p in pol]
                lines.append(f"| {label} | " + " | ".join(str(v) for v in vals) + " |")
            lines.append("")
        lines += ["**Drivers**", "", "| metric | naive | smart |", "|---|---:|---:|"]
        for key, label in [("cars_served", "cars served"),
                           ("energy_delivered_kwh", "energy delivered (kWh)"),
                           ("mean_wait_min", "mean wait (min)"), ("p95_wait_min", "95th % wait (min)"),
                           ("max_wait_min", "longest wait (min)"),
                           ("cost_per_kwh_inr", "average price (₹/kWh)"),
                           ("share_energy_in_solar_hours", "energy in solar hours"),
                           ("share_energy_in_peak_hours", "energy in peak hours")]:
            lines.append(f"| {label} | {res['policies']['naive']['service'][key]} | "
                         f"{res['policies']['smart']['service'][key]} |")
        lines += ["", f"Sessions per station — naive: "
                  f"{res['policies']['naive']['service']['sessions_per_station']}, smart: "
                  f"{res['policies']['smart']['service']['sessions_per_station']}", ""]
    if summary.get("sensitivity"):
        lines += ["## Sensitivity: cars per day (summer)", "",
                  "| cars | policy | worst minutes over thermal limit | hottest hot spot (°C) | "
                  "life used (min) | lowest voltage (pu) | mean wait (min) |",
                  "|---:|---|---:|---:|---:|---:|---:|"]
        for row in summary["sensitivity"]:
            lines.append(f"| {row['cars']} | {row['policy']} | {row['minutes_over_thermal_limit']} | "
                         f"{row['max_hot_spot_c']} | {row['loss_of_life_min']} | "
                         f"{row['min_voltage_pu']} | {row['mean_wait_min']} |")
        lines.append("")
    lines += ["## Assumptions", ""] + [f"- **{k}**: {v}" for k, v in summary["assumptions"].items()]
    return "\n".join(lines) + "\n"


def run_scenario(scenario: str, n_cars: int, seed: int, keep_series: bool = True) -> dict:
    w = World(scenario)
    cars = make_cars(n_cars, seed)
    naive = run_naive(cars, w)
    smart, late = run_smart(cars, w)
    out = {"date": w.date.date().isoformat(), "cars": n_cars,
           "ambient_min_c": round(min(w.ambient[:DAY_MIN]), 1),
           "ambient_max_c": round(max(w.ambient[:DAY_MIN]), 1),
           "smart_late_arrivals": late, "policies": {}}
    for name, sessions in (("no_ev", []), ("naive", naive), ("smart", smart)):
        res = evaluate(name, sessions, cars, w)
        if keep_series:
            OUT_DIR.mkdir(parents=True, exist_ok=True)
            write_csv(OUT_DIR / f"{scenario}_{name}_timeseries.csv", res, w)
        res.pop("series")
        out["policies"][name] = res
    return out


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cars", type=int, default=DEFAULT_CARS, help="cars per day")
    ap.add_argument("--seed", type=int, default=SEED)
    ap.add_argument("--sensitivity", default="70,110,150",
                    help="comma-separated car counts for the summer sensitivity table ('' = skip)")
    args = ap.parse_args(argv)
    summary = {
        "generated_by": "scripts/grid_study.py",
        "engine": getattr(ev_engine, "__name__", "ev_engine"),
        "scenarios": {},
        "assumptions": {
            "cars_per_day": args.cars, "random_seed": args.seed,
            "arrival_share_by_hour": ARRIVAL_WEIGHTS,
            "arrival_state_of_charge_pct": list(ARRIVAL_SOC_RANGE),
            "target_state_of_charge": TARGETS,
            "peak_baseline_loading_pu_before_heat": PEAK_BASELINE_PU,
            "hub_auxiliary_load_kw": HUB_AUX_KW,
            "planning": f"every {SLOT_MIN} min, {HORIZON_SLOTS} slots of {SLOT_MIN} min, "
                        f"starting {LEAD_MIN} min ahead; baseline per slot known (no forecast "
                        f"error)",
            "naive": "nearest station by travel time, plug in when a charger is free (FIFO)",
            "thermal_limit": "load keeping the hot spot at 98 C in steady state at each "
                             "minute's ambient, capped at nameplate (IEC 60076-7, IS 1180 rises)",
            "travel": f"straight-line distance at {FALLBACK_SPEED_KMH:.0f} km/h",
            "tariff": "data/tariff/tod_tariff.json (illustrative level, 2023 ToD-rule structure)",
        },
    }
    for scenario in ("summer", "winter"):
        print(f"running {scenario} ({args.cars} cars)...", flush=True)
        summary["scenarios"][scenario] = run_scenario(scenario, args.cars, args.seed)
    sens = []
    for n in [int(x) for x in args.sensitivity.split(",") if x.strip()]:
        print(f"sensitivity: summer, {n} cars...", flush=True)
        res = run_scenario("summer", n, args.seed, keep_series=False)
        for pol in ("naive", "smart"):
            txs = res["policies"][pol]["transformers"].values()
            sens.append({"cars": n, "policy": pol,
                         "minutes_over_thermal_limit": max(t["minutes_over_thermal_limit"] for t in txs),
                         "max_hot_spot_c": max(t["max_hot_spot_c"] for t in txs),
                         "loss_of_life_min": round(sum(t["loss_of_life_min"] for t in txs), 1),
                         "min_voltage_pu": min(t["min_voltage_pu"] for t in txs),
                         "mean_wait_min": res["policies"][pol]["service"]["mean_wait_min"]})
    summary["sensitivity"] = sens
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    (OUT_DIR / "README.md").write_text(markdown(summary), encoding="utf-8")
    print(f"wrote {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
