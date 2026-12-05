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
