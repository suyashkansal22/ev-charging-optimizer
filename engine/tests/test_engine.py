"""Regression tests for the compiled C++ engine (`ev_engine`).

Build the module first (CI does this), then run with it on the path:

    cmake -S engine -B engine/build -Dpybind11_DIR="$(python -m pybind11 --cmakedir)"
    cmake --build engine/build
    PYTHONPATH=engine/build python -m pytest engine/tests

Skipped automatically when the module isn't built.
"""
from types import SimpleNamespace as NS

import pytest

ev_engine = pytest.importorskip("ev_engine")

SLOTS = 6
HORIZON = 120          # minutes -> 20-minute slots


def car(vid, power=60, cap=100, now=20, target=80):
    return NS(vehicle_id=vid, vehicle_latitude=0.0, vehicle_longitude=0.0,
              current_battery_percent=now, battery_capacity_kwh=cap,
              vehicle_max_charge_power_kw=power, target_battery_percent=target,
              vehicle_destination_lat=None, vehicle_destination_lng=None,
              vehicle_destination_deadline=None)


def world(cars, chargers=2, charger_kw=60, tx_cap=100, tx_base=0, prices=None):
    stations = [NS(station_id="S1", station_latitude=0.0, station_longitude=0.0,
                   transformer_id="T1", number_of_chargers=chargers,
                   available_chargers=chargers, charger_power_kw=charger_kw,
                   queue_length=0, estimated_wait_time=0)]
    transformers = [NS(transformer_id="T1", transformer_capacity_kw=tx_cap,
                       current_transformer_load_kw=tx_base)]
    routes = [NS(vehicle_id=c.vehicle_id, station_id="S1", travel_distance_to_station=1.0,
                 travel_time_to_station=2.0, travel_distance_from_station_to_destination=None,
                 travel_time_from_station_to_destination=None) for c in cars]
    forecasts = [NS(station_id="S1", current_price_per_kwh=10.0,
                    future_price_per_kwh=prices or [10.0] * SLOTS, horizon_mins=HORIZON)]
    return cars, stations, transformers, routes, forecasts


def slots_used(start, minutes):
    """Slots a session starting at `start` and lasting `minutes` draws power in."""
    slot_len = HORIZON / SLOTS
    end_min = start * slot_len + minutes
    last = -(-end_min // slot_len) - 1          # ceil(end/slot_len) - 1
    return set(range(start, int(last) + 1))


def by_vehicle(rows):
    return {r["vehicle_id"]: r for r in rows}


def test_sessions_spanning_slots_never_overload_the_transformer():
    # Two cars, each 60 kWh at 60 kW = 60 min = 3 slots, on a 100 kW transformer.
    # Any overlap would put 120 kW on it. Before the fix the engine started car 2 one
    # slot after car 1 (only the start slot was reserved) -> 120 kW in slots 1-2.
    rows = by_vehicle(ev_engine.solve(*world([car("V1"), car("V2")])))
    a = slots_used(rows["V1"]["time_slot"], 60)
    b = slots_used(rows["V2"]["time_slot"], 60)
    assert not (a & b), f"sessions overlap in slots {sorted(a & b)}"
    assert {rows["V1"]["time_slot"], rows["V2"]["time_slot"]} == {0, 3}


def test_sessions_spanning_slots_never_share_a_single_charger():
    # Plenty of grid, but one charger: two 40-minute sessions (2 slots each).
    cars = [car("V1", now=20, target=60), car("V2", now=20, target=60)]   # 40 kWh @ 60 kW
    rows = by_vehicle(ev_engine.solve(*world(cars, chargers=1, tx_cap=1000)))
    a = slots_used(rows["V1"]["time_slot"], 40)
    b = slots_used(rows["V2"]["time_slot"], 40)
    assert not (a & b)


def test_session_ending_on_a_slot_boundary_does_not_reserve_the_next_slot():
    # 20 kWh @ 60 kW = exactly one 20-minute slot, one charger: back-to-back is fine.
    cars = [car("V1", now=20, target=40), car("V2", now=20, target=40)]
    rows = by_vehicle(ev_engine.solve(*world(cars, chargers=1, tx_cap=1000)))
    assert sorted(r["time_slot"] for r in rows.values()) == [0, 1]


def test_cheapest_slot_wins_when_capacity_allows():
    prices = [12.0, 11.0, 6.0, 9.0, 10.0, 12.0]
    rows = ev_engine.solve(*world([car("V1", now=20, target=40)], tx_cap=1000, prices=prices))
    assert rows[0]["time_slot"] == 2
    assert rows[0]["est_cost"] == pytest.approx(20 * 6.0)


def test_output_is_deterministic():
    w = world([car(f"V{i}", now=10 + i) for i in range(6)], chargers=3, tx_cap=200)
    assert ev_engine.solve(*w) == ev_engine.solve(*w)


def test_every_vehicle_gets_exactly_one_contract_shaped_row():
    cars = [car(f"V{i}") for i in range(5)]
    rows = ev_engine.solve(*world(cars))
    assert sorted(r["vehicle_id"] for r in rows) == sorted(c.vehicle_id for c in cars)
    for r in rows:
        assert set(r) == {"vehicle_id", "station_id", "time_slot", "est_cost"}
        assert 0 <= r["time_slot"] < SLOTS


# ---- kVA rating and power factor (transformers are limited by apparent power) --------

import pathlib  # noqa: E402
import sys  # noqa: E402

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))   # repo root
from api.app.grid.power import kva_headroom_kw, tan_phi  # noqa: E402


def kva_world(cars, *, rating=None, base=60.0, base_pf=0.8, charger_pf=0.98,
              chargers=2, charger_kw=60, tx_cap=200):
    cars, stations, transformers, routes, forecasts = world(
        cars, chargers=chargers, charger_kw=charger_kw, tx_cap=tx_cap, tx_base=base)
    stations[0].charger_power_factor = charger_pf
    transformers[0].transformer_rating_kva = rating
    transformers[0].baseline_power_factor = base_pf
    return cars, stations, transformers, routes, forecasts


def one_slot_cars(n):
    return [car(f"V{i}", now=20, target=40) for i in range(n)]   # 20 kWh @ 60 kW = 1 slot


def test_kva_rating_binds_where_the_kw_rule_would_not():
    # Baseline 60 kW at pf 0.8 (45 kvar). Two 60 kW chargers at once = 180 kW:
    # fine for a 200 kW "capacity" but 189 kVA on a 150 kVA transformer.
    legacy = ev_engine.solve(*kva_world(one_slot_cars(2), rating=None))
    assert [r["time_slot"] for r in legacy] == [0, 0]
    rated = ev_engine.solve(*kva_world(one_slot_cars(2), rating=150.0))
    assert sorted(r["time_slot"] for r in rated) == [0, 1]


def test_python_and_cpp_agree_on_how_many_sessions_fit():
    # The engine may run exactly floor(headroom / grid draw) sessions at once, where the
    # headroom comes from the Python twin of the engine's quadratic.
    for rating in (150.0, 200.0, 250.0, 320.0):
        room = kva_headroom_kw(60.0, 60.0 * tan_phi(0.8, 0.9), rating, tan_phi(0.98, 0.98))
        fit = int(room // (60.0 / 0.95))           # each session draws 60 kW / efficiency
        rows = ev_engine.solve(*kva_world(one_slot_cars(6), rating=rating, chargers=6,
                                          tx_cap=10_000))
        in_slot0 = sum(1 for r in rows if r["time_slot"] == 0)
        assert in_slot0 == min(6, fit), (rating, room, in_slot0)


def test_unity_power_factor_kva_rule_equals_the_kw_rule():
    cars = [car(f"V{i}", now=10 + 7 * i) for i in range(5)]
    kw = ev_engine.solve(*kva_world(cars, rating=None, base=40.0, tx_cap=130))
    kva = ev_engine.solve(*kva_world(cars, rating=130.0, base=40.0, base_pf=1.0,
                                     charger_pf=1.0, tx_cap=130))
    assert kw == kva


def test_invalid_power_factor_falls_back_to_the_default():
    good = ev_engine.solve(*kva_world(one_slot_cars(3), rating=150.0, base_pf=0.9,
                                      charger_pf=0.98))
    bad = ev_engine.solve(*kva_world(one_slot_cars(3), rating=150.0, base_pf=0.0,
                                     charger_pf=7.0))
    assert good == bad


# ---- thermal limit per slot (IEC 60076-7 derating on hot days) -----------------------

def test_thermal_limit_scales_the_kva_rating_per_slot():
    # 200 kVA, baseline 60 kW at pf 0.8. At 1.0 pu two 60 kW sessions fit together;
    # a 0.75 pu thermal limit in slot 0 leaves room for only one there.
    two = ev_engine.solve(*kva_world(one_slot_cars(2), rating=200.0, tx_cap=10_000))
    assert [r["time_slot"] for r in two] == [0, 0]
    w = kva_world(one_slot_cars(2), rating=200.0, tx_cap=10_000)
    w[2][0].thermal_limit_pu_by_slot = [0.75, 1.0]           # shorter list: last value repeats
    derated = ev_engine.solve(*w)
    assert sorted(r["time_slot"] for r in derated) == [0, 1]


def test_thermal_limit_of_one_is_the_same_as_none():
    a = ev_engine.solve(*kva_world(one_slot_cars(4), rating=180.0, tx_cap=10_000))
    w = kva_world(one_slot_cars(4), rating=180.0, tx_cap=10_000)
    w[2][0].thermal_limit_pu_by_slot = [1.0] * SLOTS
    assert ev_engine.solve(*w) == a


# ---- realistic charging: CC-CV taper and charger efficiency --------------------------

from api.app.grid import charging  # noqa: E402


def test_taper_above_80_percent_makes_sessions_longer():
    # 60 -> 100 % on a 60 kWh pack at 60 kW: 12 min at full power, then ~31 min of
    # taper = 3 slots (a constant-power model would say 24 min = 2 slots).
    minutes = charging.charge_minutes(60, 100, 60, 60)
    assert 40 < minutes < 60
    cars = [car("V1", cap=60, now=60, target=100), car("V2", cap=60, now=60, target=100)]
    rows = ev_engine.solve(*world(cars, chargers=1, tx_cap=1000))
    assert sorted(r["time_slot"] for r in rows) == [0, 3]


def test_transformer_supplies_charger_losses_too():
    # Two 60 kW sessions draw 2 x 60 / 0.95 = 126 kW from the grid: too much for a
    # 120 kW limit, although the batteries only receive 120 kW.
    rows = ev_engine.solve(*world(one_slot_cars(2), chargers=2, tx_cap=120))
    assert sorted(r["time_slot"] for r in rows) == [0, 1]
    rows = ev_engine.solve(*world(one_slot_cars(2), chargers=2, tx_cap=127))
    assert [r["time_slot"] for r in rows] == [0, 0]


# ---- per-slot baseline and charger availability (rolling-horizon planning) ----------

def test_baseline_forecast_per_slot_is_respected():
    # 200 kW limit; baseline 150 kW now, falling to 50 kW from slot 1: a 63 kW (grid)
    # session cannot start now but fits from slot 1.
    w = world(one_slot_cars(1), tx_cap=200, tx_base=150)
    assert ev_engine.solve(*w)[0]["time_slot"] == 0          # infeasible -> best effort
    w[2][0].baseline_load_forecast_kw = [150.0, 50.0]        # last value repeats
    assert ev_engine.solve(*w)[0]["time_slot"] == 1


def test_charger_availability_per_slot_is_respected():
    w = world(one_slot_cars(1), chargers=1, tx_cap=1000)
    w[1][0].available_chargers_by_slot = [0, 0, 1]           # booked for slots 0 and 1
    assert ev_engine.solve(*w)[0]["time_slot"] == 2
