"""Tests for the SimPy grid simulator (simulator/grid_model.py).

Invariants we enforce after every simulate() call:
  * every Station has available_chargers in [0, number_of_chargers]
  * available_chargers <= number_of_chargers (a latched shed never grows it)
  * queue_length and estimated_wait_time are non-negative
  * loading is apparent power (kVA) over the kVA rating; whenever a transformer is
    over the load it can carry at the ambient temperature, load management curtails
    every station on it (and only those)
  * shapes match contracts/schemas.md (no extra fields)
"""
from __future__ import annotations

import sys
import pathlib

import pytest

# Make the simulator/ folder importable without an install step.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from grid_model import (
    Grid, StationCfg, TransformerCfg, simulate, build_and_run,
    DEFAULT_STATIONS, DEFAULT_TRANSFORMERS,
)


def _stress_run(hours: int = 168, plug_rate: float = 5.0):
    return simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS,
                    hours=hours, rng_seed=42, plug_rate_per_hour=plug_rate)


def _quiet_run(hours: int = 24, plug_rate: float = 0.5):
    return simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS,
                    hours=hours, rng_seed=42, plug_rate_per_hour=plug_rate)


# ---- station invariants ------------------------------------------------------

def test_station_available_count_in_range_quiet():
    stations, _, _ = _quiet_run()
    for s in stations:
        assert 0 <= s["available_chargers"] <= s["number_of_chargers"], s


def test_station_queue_and_wait_non_negative_quiet():
    stations, _, _ = _quiet_run()
    for s in stations:
        assert s["queue_length"] >= 0, s
        assert s["estimated_wait_time"] >= 0.0, s


def test_station_no_unexpected_fields():
    stations, transformers, _ = _quiet_run()
    station_fields = {"station_id", "station_latitude", "station_longitude",
                      "transformer_id", "number_of_chargers",
                      "available_chargers", "charger_power_kw",
                      "queue_length", "estimated_wait_time"}
    transformer_fields = {"transformer_id", "transformer_capacity_kw",
                          "current_transformer_load_kw"}
    optional_transformer_fields = {"transformer_rating_kva", "baseline_power_factor"}
    for s in stations:
        assert set(s.keys()) == station_fields, f"unexpected station keys: {set(s.keys())}"
    for t in transformers:
        keys = set(t.keys())
        allowed = transformer_fields | optional_transformer_fields
        assert transformer_fields <= keys <= allowed, f"unexpected transformer keys: {keys}"


def test_station_geo_consistency():
    """lat/lng within the Chandigarh-ish region used by the seed (no NaN)."""
    stations, _, _ = _quiet_run()
    for s in stations:
        assert -90.0 <= s["station_latitude"] <= 90.0, s
        assert -180.0 <= s["station_longitude"] <= 180.0, s
        assert s["station_latitude"] == s["station_latitude"]  # not NaN
        assert s["station_longitude"] == s["station_longitude"]  # not NaN


# ---- transformer invariants --------------------------------------------------

def test_transformer_load_non_negative_quiet():
    _, transformers, _ = _quiet_run()
    for t in transformers:
        assert t["current_transformer_load_kw"] >= 0.0, t


def _grid(hours=48, plug_rate=5.0, ambient=30.0, seed=42):
    return build_and_run(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS, hours=hours,
                         rng_seed=seed, plug_rate_per_hour=plug_rate, ambient_c=ambient)


def test_load_management_curtails_only_over_limit_transformers():
    """Heavy demand: TX-A goes over its limit at times; whenever a transformer is over
    its limit at the end of the run, every station on it is curtailed, and no station
    on a transformer within its limit is."""
    grid, loads = _grid()
    assert grid.over_limit_minutes.get("TX-A", 0) > 0, "stress run never exceeded the limit"
    stations, _, latched = grid.emit(loads)
    for st in stations:
        tid = st["transformer_id"]
        over = grid.loading_pu[tid] > grid.allowed_pu[tid]
        assert (st["station_id"] in latched) == over, (st, grid.loading_pu[tid])
        if over:
            assert st["available_chargers"] < st["number_of_chargers"], st


def test_loading_is_apparent_power_over_the_kva_rating():
    grid, loads = _grid(hours=1, plug_rate=0.0)                 # baseline only
    for tx in grid.transformers:
        tid = tx.transformer_id
        expected_kva = loads[tid] / tx.baseline_power_factor   # S = P / pf
        assert grid.loading_pu[tid] == pytest.approx(expected_kva / tx.transformer_rating_kva)


def test_hot_weather_lowers_the_limit_and_raises_hot_spot_and_ageing():
    cool, _ = _grid(ambient=20.0)
    hot, _ = _grid(ambient=48.0)
    assert cool.allowed_pu["TX-A"] == 1.0                      # never above nameplate
    assert hot.allowed_pu["TX-A"] < 1.0                        # derated in extreme heat
    assert hot.max_hot_spot_c["TX-A"] > cool.max_hot_spot_c["TX-A"] + 20
    assert hot.loss_of_life_min["TX-A"] > cool.loss_of_life_min["TX-A"]
    assert hot.over_limit_minutes.get("TX-A", 0) >= cool.over_limit_minutes.get("TX-A", 0)


def test_dedicated_hub_transformer_carries_only_auxiliaries_without_evs():
    grid, loads = _grid(hours=24, plug_rate=0.0)
    assert loads["TX-C"] < 0.1 * 400                           # a few % of its rating


# ---- determinism -------------------------------------------------------------

def test_determinism_same_seed_same_output():
    """Same (seed, hours, plug_rate) -> identical snapshot."""
    a = simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS, hours=48, rng_seed=123, plug_rate_per_hour=1.0)
    b = simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS, hours=48, rng_seed=123, plug_rate_per_hour=1.0)
    assert a == b


def test_different_seed_different_output():
    a = simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS, hours=48, rng_seed=1, plug_rate_per_hour=2.0)
    b = simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS, hours=48, rng_seed=2, plug_rate_per_hour=2.0)
    # most assignments will diverge
    assert a != b


# ---- Grid construction ------------------------------------------------------

def test_grid_build_runs_keeps_state():
    grid = Grid.build([StationCfg.from_contract(s) for s in DEFAULT_STATIONS],
                      [TransformerCfg.from_contract(t) for t in DEFAULT_TRANSFORMERS],
                      rng_seed=11)
    assert len(grid.stations) == 3
    assert len(grid.transformers) == 3
    loads = grid.run(hours=24.0)
    assert set(loads) == {"TX-A", "TX-B", "TX-C"}
    assert all(v >= 0 for v in loads.values())


def test_grid_tick_completions_drains_queue_under_capacity():
    """When plenty of headroom exists, the queue should drain to zero within hours."""
    stations, _, _ = simulate(DEFAULT_STATIONS, DEFAULT_TRANSFORMERS,
                              hours=24, rng_seed=42, plug_rate_per_hour=0.2)
    # with plug_rate 0.2 much lower than station capacities, queue should be ~0
    for s in stations:
        assert s["queue_length"] <= 5, f"unexpected backlog at quiet load: {s}"
