"""CC-CV charging model (api/app/grid/charging.py)."""
import pytest

from app import livestate
from app.grid import charging as ch
from app.models import Forecast, Station, Vehicle


def _numeric_minutes(s0, s1, cap, pmax, dt=0.0005):
    t, soc = 0.0, s0
    while soc < min(s1, 100.0):
        soc += 100.0 * ch.battery_power_kw(soc, pmax) / cap * dt / 60.0
        t += dt
    return t


def test_power_curve():
    assert ch.battery_power_kw(50, 60) == 60                      # constant power
    assert ch.battery_power_kw(80, 60) == 60                      # knee
    assert ch.battery_power_kw(90, 60) == pytest.approx(60 * 0.55)
    assert ch.battery_power_kw(100, 60) == pytest.approx(6.0)     # 10 % at full
    assert ch.grid_power_kw(50, 57) == pytest.approx(60.0)        # 57 / 0.95


@pytest.mark.parametrize("s0,s1", [(20, 60), (20, 80), (20, 90), (60, 100), (85, 95)])
def test_closed_form_time_matches_numerical_integration(s0, s1):
    assert ch.charge_minutes(s0, s1, 50, 50) == pytest.approx(
        _numeric_minutes(s0, s1, 50, 50), abs=0.01)


def test_constant_power_region_is_energy_over_power():
    assert ch.charge_minutes(20, 80, 60, 60) == pytest.approx(36.0)   # 36 kWh @ 60 kW


def test_taper_makes_the_last_20_percent_slow():
    first = ch.charge_minutes(60, 80, 60, 60)
    last = ch.charge_minutes(80, 100, 60, 60)
    assert first == pytest.approx(12.0)
    assert last > 2.5 * first


@pytest.mark.parametrize("s0,minutes", [(10, 5), (10, 40), (70, 25), (85, 10)])
def test_soc_after_inverts_charge_minutes(s0, minutes):
    soc = ch.soc_after(s0, minutes, 50, 40)
    assert ch.charge_minutes(s0, soc, 50, 40) == pytest.approx(minutes, abs=1e-9)


def test_grid_profile_reserves_each_spanned_slot_from_its_start_power():
    # 60 kWh pack, 60 -> 100 % at 60 kW: 12 min flat + ~30.7 min taper = 3 slots of 20 min
    prof = ch.grid_profile_kw(60, 100, 60, 60, 1, 20.0, 6)
    assert prof[0] == 0.0 and prof[4:] == [0.0, 0.0]
    assert prof[1] == pytest.approx(60 / 0.95)                    # starts at full power
    soc_20 = ch.soc_after(60, 20, 60, 60)
    assert prof[2] == pytest.approx(ch.grid_power_kw(soc_20, 60))
    assert prof[1] > prof[2] > prof[3] > 0


def test_live_state_spreads_sessions_over_slots_with_efficiency():
    v = Vehicle(vehicle_id="V", vehicle_latitude=0, vehicle_longitude=0,
                current_battery_percent=20, battery_capacity_kwh=60,
                vehicle_max_charge_power_kw=60, target_battery_percent=80)
    s = Station(station_id="S", station_latitude=0, station_longitude=0, transformer_id="T",
                number_of_chargers=1, available_chargers=1, charger_power_kw=60,
                queue_length=0, estimated_wait_time=0)
    f = Forecast(station_id="S", current_price_per_kwh=10, future_price_per_kwh=[10] * 6,
                 horizon_mins=120)
    snap = livestate.build_live_state([v], [s], [], [], [f],
                                      [{"vehicle_id": "V", "station_id": "S",
                                        "time_slot": 0, "est_cost": 360}])
    row = snap["stations"][0]
    assert row["load_by_slot_kw"][:2] == [pytest.approx(63.2, abs=0.05)] * 2   # 36 min
    assert row["load_by_slot_kw"][2:] == [0.0] * 4
    veh = snap["vehicles"][0]
    assert veh["charge_minutes"] == 36.0 and veh["energy_kwh"] == 36.0
    assert veh["grid_energy_kwh"] == pytest.approx(36 / 0.95, abs=0.01)
