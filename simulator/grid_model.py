"""SimPy grid simulator — emits `Transformer` and `Station` state
in the exact shapes from `contracts/schemas.md` (Person 4 owns this).

What it models
--------------
* **Transformer loading and temperature** — every transformer's *baseline* (non-EV)
  load follows a synthetic 24-hour curve (low overnight, two commute peaks). EV draws
  from the stations it feeds are summed on top each tick, as real AND reactive power,
  so loading is apparent power (kVA) over the kVA rating. Each minute the IEC 60076-7
  thermal model (api/app/grid/thermal.py, IS 1180 rises) advances the top-oil and
  hot-spot temperatures and accumulates insulation loss of life.
* **Charge-point load management** — when a transformer's loading exceeds what it can
  carry at today's ambient temperature without ageing faster than normal, the charge
  point operator's controller (OCPP smart charging) curtails half of the chargers on it
  until loading falls back. Utilities do not shed individual chargers; operators do.
* **Station agent** — SimPy process per station. `available_chargers` decrements
  as virtual vehicles plug in and recovers when they finish (or abandon). Queue
  depth drives `queue_length` and `estimated_wait_time`.
* **Determinism** — every random source uses an injected `Random(seed)`
  so tests and CI get the same numbers every run.

Output shape
------------
After `simulate(...)` returns, we walk the SimPy state once more and emit one
`Station` and one `Transformer` per configured asset, with `current_connected_kw`
folded into `current_transformer_load_kw` (the field the engine and the
dashboard's heatmap already consume — see `contracts/schemas.md` and
`api/app/livestate.py`).

CLI
---
    python simulator/grid_model.py --hours 24 --seed 42
    python simulator/grid_model.py --hours 168 --seed 7 --out simulator/output/
"""
from __future__ import annotations

import argparse
import json
import math
import pathlib
import random
import sys
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple

import simpy

# The electrical models live in the API package so the API, the simulator and the
# analysis scripts all use one implementation.
_REPO_ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))
from api.app.grid import thermal  # noqa: E402
from api.app.grid.power import (DEFAULT_BASELINE_PF, DEFAULT_CHARGER_PF,  # noqa: E402
                                has_kva_rating, tan_phi)

# ---- model constants (documented so the numbers are reproducible) -----------
TICK_SECONDS = 60.0           # 1 simulated minute per env tick
OVERLOAD_THRESHOLD = 1.00     # kW utilisation limit for transformers WITHOUT a kVA rating
OVERLOAD_LATCH_FRACTION = 0.5 # load management curtails this fraction of chargers
DEFAULT_AMBIENT_C = 30.0      # air temperature for the thermal model, deg C
DEFAULT_AVG_SERVICE_MINUTES = 24.0  # how long a "virtual EV" occupies a charger

# Reasonable urban baseline curve: low at night, two commute peaks
def _baseline_curve_kw(capacity_kw: float, hour_of_day: float) -> float:
    """Synthetic non-EV load: 35 % of capacity base + two commute peaks."""
    base = 0.35 * capacity_kw
    morning = 0.30 * capacity_kw * math.exp(-((hour_of_day - 9.0) ** 2) / 1.5)
    evening = 0.45 * capacity_kw * math.exp(-((hour_of_day - 19.0) ** 2) / 2.0)
    return max(0.0, base + morning + evening)


@dataclass
class StationCfg:
    station_id: str
    station_latitude: float
    station_longitude: float
    transformer_id: str
    number_of_chargers: int
    charger_power_kw: float
    charger_power_factor: float = DEFAULT_CHARGER_PF

    @classmethod
    def from_contract(cls, s: Dict[str, Any]) -> "StationCfg":
        return cls(
            station_id=s["station_id"],
            station_latitude=float(s["station_latitude"]),
            station_longitude=float(s["station_longitude"]),
            transformer_id=s["transformer_id"],
            number_of_chargers=int(s["number_of_chargers"]),
            charger_power_kw=float(s["charger_power_kw"]),
            charger_power_factor=float(s.get("charger_power_factor", DEFAULT_CHARGER_PF)),
        )


@dataclass
class TransformerCfg:
    transformer_id: str
    transformer_capacity_kw: float
    transformer_rating_kva: Optional[float] = None
    baseline_power_factor: float = DEFAULT_BASELINE_PF
    # Simulator-only (not a contract field): how much of the neighbourhood baseline
    # curve this transformer carries. 1.0 for a shared neighbourhood transformer; a
    # transformer dedicated to a charging hub only feeds the site's auxiliaries.
    baseline_scale: float = 1.0

    @classmethod
    def from_contract(cls, t: Dict[str, Any]) -> "TransformerCfg":
        rating = t.get("transformer_rating_kva")
        return cls(
            transformer_id=t["transformer_id"],
            transformer_capacity_kw=float(t["transformer_capacity_kw"]),
            transformer_rating_kva=float(rating) if rating is not None else None,
            baseline_power_factor=float(t.get("baseline_power_factor", DEFAULT_BASELINE_PF)),
            baseline_scale=float(t.get("baseline_scale", 1.0)),
        )


class _Station:
    """SimPy process that manages plug/unplug events, the queue, and the
    `available_chargers` count for one station.

    State machine
    -------------
    * An arriving virtual vehicle is *admitted*: if a charger is free, start
      charging (a (vid, finish_at) row goes into `self.charging`); otherwise
      append to `self.queue`.
    * Each tick `Grid._tick_completions()` drops any charging vehicle whose
      `finish_at` has elapsed AND, if `self.queue` is non-empty, promotes the
      head of the queue into the freed charger. This is what keeps the queue
      draining instead of stalling forever once load rises.
    * The overload latch (set by `Grid._recount_latches()` per tick) reduces
      `_effective_capacity()` so hot transformers shed chargers — the safety
      proxy that lets the engine and dashboard see realistic "can't plug in"
      behaviour even before any vehicle has run out of road.
    """

    def __init__(self, env: simpy.Environment, cfg: StationCfg,
                 rng: random.Random, plug_rate_per_hour: float,
                 avg_service_minutes: float) -> None:
        self.env = env
        self.cfg = cfg
        self.rng = rng
        self.plug_rate_per_hour = plug_rate_per_hour
        self.avg_service_minutes = avg_service_minutes
        # state
        self.charging: List[Tuple[str, float]] = []   # (vehicle_id, finish_at env-time)
        self.queue: List[str] = []                    # vehicle_ids waiting
        # counters
        self.completed = 0
        self.latched = False
        self.action = env.process(self._run())

    def _run(self) -> "simpy.events.ProcessGenerator":
        """Poisson arrivals in sim-seconds (TICK_SECONDS = 60 -> per-env-unit = 1 minute).
        New arrivals either plug in or queue — they never overwrite the queue.
        A rate of zero means no arrivals (baseline-only runs)."""
        if self.plug_rate_per_hour <= 0:
            return
        while True:
            # expovariate expects rate-per-env-time-unit. env-time = seconds.
            wait_seconds = self.rng.expovariate(self.plug_rate_per_hour / 3600.0)
            yield self.env.timeout(max(1.0, wait_seconds))
            vid = f"sim-{self.rng.randint(1000, 9999)}"
            self._admit(vid)

    def _admit(self, vid: str) -> None:
        if len(self.charging) < self._effective_capacity():
            self._start_charging(vid)
        else:
            self.queue.append(vid)

    def _start_charging(self, vid: str) -> None:
        dwell_min = max(2.0, self.rng.gauss(self.avg_service_minutes, 6.0))
        self.charging.append((vid, self.env.now + dwell_min * 60.0))

    def _effective_capacity(self) -> int:
        """Charger slots available right now (reduced when safety-latched)."""
        if not self.latched:
            return self.cfg.number_of_chargers
        shed = int(math.ceil(self.cfg.number_of_chargers * OVERLOAD_LATCH_FRACTION))
        return max(0, self.cfg.number_of_chargers - shed)

    def _tick_completions(self) -> None:
        """Drop completed charging; promote queued -> charging for any freed slot."""
        still_charging: List[Tuple[str, float]] = []
        for vid, finish_at in self.charging:
            if finish_at <= self.env.now:
                self.completed += 1
                if self.queue:
                    promoted = self.queue.pop(0)
                    self._start_charging(promoted)
            else:
                still_charging.append((vid, finish_at))
        self.charging = still_charging


@dataclass
class Grid:
    """Holds the configured assets, the running SimPy env, and the per-tick
    transformer loads. Built once; `run()` ticks it forward; `emit()` snapshots
    the final state in the contracts/schemas.md shape."""
    stations: List[_Station]
    transformers: List[TransformerCfg]
    station_by_tx: Dict[str, List[_Station]]
    env: simpy.Environment
    rng: random.Random
    ambient_c: float = DEFAULT_AMBIENT_C
    # per transformer, updated every tick
    loading_pu: Dict[str, float] = field(default_factory=dict)    # kVA/rating (or kW/cap)
    allowed_pu: Dict[str, float] = field(default_factory=dict)    # limit at this ambient
    over_limit_minutes: Dict[str, int] = field(default_factory=dict)
    thermal_state: Dict[str, "thermal.ThermalState"] = field(default_factory=dict)
    max_hot_spot_c: Dict[str, float] = field(default_factory=dict)
    loss_of_life_min: Dict[str, float] = field(default_factory=dict)
    minutes_simulated: int = 0

    @classmethod
    def build(cls, station_cfgs: Sequence[StationCfg], transformer_cfgs: Sequence[TransformerCfg],
              *, rng_seed: int = 42, plug_rate_per_hour: float = 0.8,
              avg_service_minutes: float = DEFAULT_AVG_SERVICE_MINUTES,
              ambient_c: float = DEFAULT_AMBIENT_C) -> "Grid":
        env = simpy.Environment()
        rng = random.Random(rng_seed)
        stations = [_Station(env, s, rng, plug_rate_per_hour, avg_service_minutes)
                    for s in station_cfgs]
        by_tx: Dict[str, List[_Station]] = {}
        for st in stations:
            by_tx.setdefault(st.cfg.transformer_id, []).append(st)
        return cls(stations=stations, transformers=list(transformer_cfgs),
                   station_by_tx=by_tx, env=env, rng=rng, ambient_c=ambient_c)

    def _allowed(self, tx: TransformerCfg) -> float:
        """Load (pu of nameplate) the transformer may carry at this ambient without
        ageing faster than normal — never above nameplate."""
        if not has_kva_rating(tx.transformer_rating_kva):
            return OVERLOAD_THRESHOLD
        params = thermal.is1180_params(tx.transformer_rating_kva)
        return thermal.allowed_load_pu(self.ambient_c, params, cap_pu=1.0)

    def _update_transformer(self, tx: TransformerCfg, base_kw: float) -> float:
        """Add the EV draw to the baseline, advance the thermal model one tick, and
        return the transformer's real power (kW)."""
        tid = tx.transformer_id
        ev_kw = ev_kvar = 0.0
        for st in self.station_by_tx.get(tid, []):
            kw = len(st.charging) * st.cfg.charger_power_kw
            ev_kw += kw
            ev_kvar += kw * tan_phi(st.cfg.charger_power_factor, DEFAULT_CHARGER_PF)
        p_kw = base_kw + ev_kw
        if has_kva_rating(tx.transformer_rating_kva):
            q_kvar = base_kw * tan_phi(tx.baseline_power_factor, DEFAULT_BASELINE_PF) + ev_kvar
            k = math.hypot(p_kw, q_kvar) / tx.transformer_rating_kva
            params = thermal.is1180_params(tx.transformer_rating_kva)
            state = self.thermal_state.get(tid) or thermal.initial_state(k, self.ambient_c, params)
            state = thermal.step(state, k, self.ambient_c, TICK_SECONDS / 60.0, params)
            self.thermal_state[tid] = state
            self.max_hot_spot_c[tid] = max(self.max_hot_spot_c.get(tid, -273.0), state.theta_h)
            self.loss_of_life_min[tid] = (self.loss_of_life_min.get(tid, 0.0)
                                          + thermal.ageing_rate(state.theta_h) * TICK_SECONDS / 60.0)
        else:
            k = p_kw / (tx.transformer_capacity_kw or 1.0)
        self.loading_pu[tid] = k
        self.allowed_pu[tid] = self._allowed(tx)
        if k > self.allowed_pu[tid]:
            self.over_limit_minutes[tid] = self.over_limit_minutes.get(tid, 0) + 1
        return p_kw

    def _recount_latches(self) -> None:
        """Each tick: load management curtails stations on over-limit transformers."""
        for tx in self.transformers:
            tid = tx.transformer_id
            hot = self.loading_pu.get(tid, 0.0) > self.allowed_pu.get(tid, OVERLOAD_THRESHOLD)
            for st in self.station_by_tx.get(tid, []):
                st.latched = hot

    def run(self, hours: float) -> Dict[str, float]:
        """Advance the env for `hours` simulated hours and return final tx loads."""
        total_steps = max(1, int(hours * 3600.0 / TICK_SECONDS))
        # Manual discrete-time loop: we let SimPy processes fire whenever their
        # timeout elapses, but we own the tick to compute loads deterministically.
        # Each step advances the env by TICK_SECONDS.
        tx_loads: Dict[str, float] = {}
        for step in range(total_steps):
            self.env.run(until=self.env.now + TICK_SECONDS)
            for st in self.stations:
                st._tick_completions()
            hour_of_day = (step * TICK_SECONDS / 3600.0) % 24.0
            for tx in self.transformers:
                base = _baseline_curve_kw(tx.transformer_capacity_kw, hour_of_day) \
                    * tx.baseline_scale
                tx_loads[tx.transformer_id] = self._update_transformer(tx, base)
            self._recount_latches()
            self.minutes_simulated += int(TICK_SECONDS / 60)
        return tx_loads

    def emit(self, tx_loads: Dict[str, float]) -> Tuple[List[Dict[str, Any]],
                                                        List[Dict[str, Any]],
                                                        List[str]]:
        """Return `(stations, transformers, latched_station_ids)` where the
        first two match `contracts/schemas.md`. The third item is internal
        so the CLI/orchestrator can report (but never serialise) which
        stations the overload latch has shed."""
        station_rows: List[Dict[str, Any]] = []
        latched: List[str] = []
        for st in self.stations:
            in_use = len(st.charging)
            cap = st._effective_capacity()
            avail = max(0, cap - in_use)
            # estimated_wait_time = (queue / cap) * avg_service_time, clamped
            est_wait = (len(st.queue) / cap * DEFAULT_AVG_SERVICE_MINUTES) if cap else float("inf")
            if st.latched:
                latched.append(st.cfg.station_id)
            station_rows.append({
                "station_id": st.cfg.station_id,
                "station_latitude": st.cfg.station_latitude,
                "station_longitude": st.cfg.station_longitude,
                "transformer_id": st.cfg.transformer_id,
                "number_of_chargers": st.cfg.number_of_chargers,
                "available_chargers": avail,
                "charger_power_kw": st.cfg.charger_power_kw,
                "queue_length": len(st.queue),
                "estimated_wait_time": round(est_wait, 2) if math.isfinite(est_wait) else 0.0,
            })
        transformer_rows: List[Dict[str, Any]] = []
        for tx in self.transformers:
            row = {
                "transformer_id": tx.transformer_id,
                "transformer_capacity_kw": tx.transformer_capacity_kw,
                "current_transformer_load_kw": round(tx_loads.get(tx.transformer_id, 0.0), 2),
            }
            if has_kva_rating(tx.transformer_rating_kva):       # optional contract fields
                row["transformer_rating_kva"] = tx.transformer_rating_kva
                row["baseline_power_factor"] = tx.baseline_power_factor
            transformer_rows.append(row)
        return station_rows, transformer_rows, latched


def build_and_run(stations_in: Sequence[Dict[str, Any]],
                  transformers_in: Sequence[Dict[str, Any]],
                  *, hours: float = 24.0, rng_seed: int = 42,
                  plug_rate_per_hour: float = 0.8,
                  avg_service_minutes: float = DEFAULT_AVG_SERVICE_MINUTES,
                  ambient_c: float = DEFAULT_AMBIENT_C) -> Tuple["Grid", Dict[str, float]]:
    """Build the grid, run it, and return it with the final loads (for reporting)."""
    grid = Grid.build([StationCfg.from_contract(s) for s in stations_in],
                      [TransformerCfg.from_contract(t) for t in transformers_in],
                      rng_seed=rng_seed, plug_rate_per_hour=plug_rate_per_hour,
                      avg_service_minutes=avg_service_minutes, ambient_c=ambient_c)
    return grid, grid.run(hours)


def simulate(stations_in: Sequence[Dict[str, Any]],
             transformers_in: Sequence[Dict[str, Any]],
             *, hours: float = 24.0, rng_seed: int = 42,
             plug_rate_per_hour: float = 0.8,
             avg_service_minutes: float = DEFAULT_AVG_SERVICE_MINUTES,
             ambient_c: float = DEFAULT_AMBIENT_C
             ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[str]]:
    """One-call entry point — used by both CLI and the orchestrator.

    Returns `(stations, transformers, latched_station_ids)`. Only the first
    two are serialised into JSON; the third is operational metadata so the
    operator can see which stations the overload latch has shed."""
    grid, loads = build_and_run(stations_in, transformers_in, hours=hours,
                                rng_seed=rng_seed, plug_rate_per_hour=plug_rate_per_hour,
                                avg_service_minutes=avg_service_minutes,
                                ambient_c=ambient_c)
    return grid.emit(loads)


# ---- CLI ---------------------------------------------------------------------

DEFAULT_STATIONS: List[Dict[str, Any]] = [
    {"station_id": "ST-1", "station_latitude": 30.7333, "station_longitude": 76.7794,
     "transformer_id": "TX-A", "number_of_chargers": 4, "charger_power_kw": 60.0,
     "charger_power_factor": 0.98},
    {"station_id": "ST-2", "station_latitude": 30.7411, "station_longitude": 76.7689,
     "transformer_id": "TX-C", "number_of_chargers": 2, "charger_power_kw": 150.0,
     "charger_power_factor": 0.99},
    {"station_id": "ST-3", "station_latitude": 30.7194, "station_longitude": 76.8000,
     "transformer_id": "TX-B", "number_of_chargers": 6, "charger_power_kw": 30.0,
     "charger_power_factor": 0.98},
]
# Same network as api/seed: IS 1180 ratings; the fast-charging hub (ST-2) has its own
# transformer, which carries only the site's auxiliaries besides the chargers.
DEFAULT_TRANSFORMERS: List[Dict[str, Any]] = [
    {"transformer_id": "TX-A", "transformer_capacity_kw": 368.0,
     "transformer_rating_kva": 400.0, "baseline_power_factor": 0.92},
    {"transformer_id": "TX-B", "transformer_capacity_kw": 220.0,
     "transformer_rating_kva": 250.0, "baseline_power_factor": 0.88},
    {"transformer_id": "TX-C", "transformer_capacity_kw": 380.0,
     "transformer_rating_kva": 400.0, "baseline_power_factor": 0.95, "baseline_scale": 0.05},
]


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="Run the SimPy grid simulator.")
    ap.add_argument("--hours", type=float, default=24.0,
                    help="number of simulated hours (default 24)")
    ap.add_argument("--seed", type=int, default=42, help="RNG seed for determinism")
    ap.add_argument("--plug-rate", type=float, default=0.8,
                    help="vehicles arriving per station per hour (Poisson)")
    ap.add_argument("--ambient", type=float, default=DEFAULT_AMBIENT_C,
                    help=f"air temperature in deg C (default {DEFAULT_AMBIENT_C})")
    ap.add_argument("--out", metavar="DIR",
                    help="if given, write transformers.json and stations.json into DIR")
    args = ap.parse_args(argv)

    grid, loads = build_and_run(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS,
                                hours=args.hours, rng_seed=args.seed,
                                plug_rate_per_hour=args.plug_rate, ambient_c=args.ambient)
    stations, transformers, latched = grid.emit(loads)
    print(f"hours simulated : {args.hours}")
    print(f"seed            : {args.seed}")
    print(f"ambient         : {args.ambient} C")
    for t in transformers:
        tid = t["transformer_id"]
        line = (f"transformer {tid}: load={t['current_transformer_load_kw']:.1f} kW, "
                f"loading {100 * grid.loading_pu.get(tid, 0.0):.1f} % "
                f"(limit {100 * grid.allowed_pu.get(tid, 1.0):.1f} %), "
                f"over limit {grid.over_limit_minutes.get(tid, 0)} min")
        if tid in grid.max_hot_spot_c:
            ageing = grid.loss_of_life_min[tid] / max(1, grid.minutes_simulated)
            line += (f"; max hot-spot {grid.max_hot_spot_c[tid]:.1f} C, "
                     f"ageing {ageing:.3f}x normal")
        print(line)
    latched_set = set(latched)
    for s in stations:
        flag = " CURTAILED" if s["station_id"] in latched_set else ""
        print(f"station {s['station_id']}: free={s['available_chargers']}/{s['number_of_chargers']}"
              f" queue={s['queue_length']}{flag}")
    if latched_set:
        print(f"load management curtailing: {sorted(latched_set)}"
              f" ({len(latched_set)} station(s) running half their chargers)")

    if args.out:
        outdir = pathlib.Path(args.out)
        outdir.mkdir(parents=True, exist_ok=True)
        (outdir / "stations.json").write_text(json.dumps(stations, indent=2) + "\n")
        (outdir / "transformers.json").write_text(json.dumps(transformers, indent=2) + "\n")
        print(f"wrote {len(stations)} stations, {len(transformers)} transformers -> {outdir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
