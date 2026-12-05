"""Tests for the real-world data layer (realdata.py) and real-road routing (travel.py).

No network: OSRM and Open-Meteo responses are faked with monkeypatch.
"""
import io
import json
from datetime import datetime

import pytest

from app import realdata, travel
from app.models import Station, Vehicle

IST = realdata.IST


# ---- demand profile -------------------------------------------------------------

def test_demand_profile_covers_every_month_and_daytype():
    months = realdata.demand_profile()["months"]
    assert set(months) == {str(m) for m in range(1, 13)}
    for m in months.values():
        for daytype in ("weekday", "weekend"):
            shape = m[daytype]["shape"]
            assert len(shape) == 24
            assert max(shape) == pytest.approx(1.0)
            assert all(0.3 < x <= 1.0 for x in shape)


def test_demand_shape_follows_the_real_curve_and_interpolates():
    on_hour = datetime(2025, 1, 15, 10, 0, tzinfo=IST)            # a Wednesday
    shape = realdata.demand_profile()["months"]["1"]["weekday"]["shape"]
    assert realdata.demand_shape(on_hour) == pytest.approx(shape[10])
    half = datetime(2025, 1, 15, 10, 30, tzinfo=IST)
    assert realdata.demand_shape(half) == pytest.approx((shape[10] + shape[11]) / 2)
    # real Indian winter pattern: the night trough is well below the daytime peak
    assert realdata.demand_shape(datetime(2025, 1, 15, 3, 0, tzinfo=IST)) < 0.8


def test_heat_multiplier_is_flat_below_base_and_rises_above():
    sens = realdata.demand_profile()["temperature_sensitivity"]
    base, pct = sens["base_c"], sens["pct_of_mean_demand_per_c"]
    assert realdata.heat_multiplier(None) == 1.0
    assert realdata.heat_multiplier(base - 5) == 1.0
    assert realdata.heat_multiplier(base + 10) == pytest.approx(1 + pct / 10)
    assert 0.1 < pct < 5        # sanity: a few percent per degree, not zero, not absurd


def test_baseline_load_stays_under_capacity_on_a_normal_day():
    t = datetime(2025, 3, 12, 19, 0, tzinfo=IST)
    load = realdata.baseline_load_kw(250.0, t, temp_c=20.0)
    assert 0 < load <= 250.0 * 0.75


# ---- substations / EV models / provenance ----------------------------------------

def test_substations_are_real_tricity_locations():
    subs = realdata.substations()
    assert len(subs) >= 10
    for s in subs:
        assert 30.62 <= s["latitude"] <= 30.80 and 76.65 <= s["longitude"] <= 76.92
        assert s["osm_id"].split("/")[0] in {"node", "way", "relation"}


def test_ev_model_weights_sum_to_one_and_specs_are_sane():
    models = realdata.ev_models()
    assert sum(m["weight"] for m in models) == pytest.approx(1.0, abs=1e-3)
    for m in models:
        assert 10 <= m["battery_kwh"] <= 120
        assert 10 <= m["dc_max_kw"] <= 350
        assert m["sources"]


def test_every_dataset_has_provenance():
    for entry in realdata.provenance().values():
        assert entry["source"] and entry["license"] and entry["real"]


# ---- weather -----------------------------------------------------------------------

def test_weather_falls_back_to_snapshot_when_offline(monkeypatch):
    monkeypatch.setattr(realdata, "WEATHER_MODE", "live")
    monkeypatch.setattr(realdata, "_weather_cache", {})

    def no_network(*a, **k):
        raise OSError("offline")
    monkeypatch.setattr(realdata.urllib.request, "urlopen", no_network)
    w = realdata.weather_now()
    assert w["source"] == "snapshot"
    assert isinstance(w["temperature_c"], (int, float))


def test_weather_live_is_parsed_and_cached(monkeypatch):
    monkeypatch.setattr(realdata, "WEATHER_MODE", "live")
    monkeypatch.setattr(realdata, "_weather_cache", {})
    calls = []

    def fake(req, timeout):
        calls.append(req.full_url)
        return io.BytesIO(json.dumps({"current": {
            "time": "2026-05-20T15:00", "temperature_2m": 44.2,
            "relative_humidity_2m": 12, "weather_code": 0}}).encode())
    monkeypatch.setattr(realdata.urllib.request, "urlopen", fake)
    first, second = realdata.weather_now(), realdata.weather_now()
    assert first["source"] == "open-meteo" and first["temperature_c"] == 44.2
    assert second == first and len(calls) == 1          # second call served from cache


# ---- routing -----------------------------------------------------------------------

def _car(**kw):
    v = dict(vehicle_id="V1", vehicle_latitude=30.741, vehicle_longitude=76.769,
             current_battery_percent=30, battery_capacity_kwh=40,
             vehicle_max_charge_power_kw=50)
    v.update(kw)
    return Vehicle(**v)


STATIONS = [
    Station(station_id="A", station_latitude=30.7333, station_longitude=76.7794, transformer_id="T",
            number_of_chargers=2, available_chargers=2, charger_power_kw=60, queue_length=0,
            estimated_wait_time=0),
    Station(station_id="B", station_latitude=30.7194, station_longitude=76.8000, transformer_id="T",
            number_of_chargers=2, available_chargers=2, charger_power_kw=60, queue_length=0,
            estimated_wait_time=0),
]


@pytest.fixture
def osrm(monkeypatch):
    """Fake OSRM: records requests, answers with a fixed table."""
    monkeypatch.setattr(travel, "ROUTING_MODE", "osrm")
    monkeypatch.setattr(travel, "MIN_INTERVAL_S", 0.0)
    monkeypatch.setattr(travel, "_cache", travel.OrderedDict())
    state = {"calls": [], "fail": False}

    def fake(req, timeout):
        state["calls"].append(req.full_url)
        if state["fail"]:
            raise OSError("osrm down")
        n_src = req.full_url.split("sources=")[1].split("&")[0].count(";") + 1
        n_dst = req.full_url.split("destinations=")[1].split("&")[0].count(";") + 1
        dist = [[1870.0 + 1000 * i + 10 * j for j in range(n_dst)] for i in range(n_src)]
        dur = [[150.0 + 60 * i + j for j in range(n_dst)] for i in range(n_src)]
        return io.BytesIO(json.dumps({"code": "Ok", "distances": dist, "durations": dur}).encode())
    monkeypatch.setattr(travel.urllib.request, "urlopen", fake)
    return state


def test_osrm_road_distances_are_used(osrm):
    routes, source = travel.routes_for(_car(), STATIONS)
    assert source == "osrm"
    assert routes[0].travel_distance_to_station == pytest.approx(1.87)
    assert routes[0].travel_time_to_station == pytest.approx(2.5)
    assert routes[1].travel_distance_to_station == pytest.approx(1.88)
    assert routes[0].travel_time_from_station_to_destination is None


def test_osrm_fills_the_fleet_onward_leg_in_the_same_call(osrm):
    car = _car(vehicle_destination_lat=30.70, vehicle_destination_lng=76.75,
               vehicle_destination_deadline="2026-12-05T20:00:00+05:30")
    routes, _ = travel.routes_for(car, STATIONS)
    assert len(osrm["calls"]) == 1
    # station A is source row 1 -> destination column 2 (after the two stations)
    assert routes[0].travel_distance_from_station_to_destination == pytest.approx((1870 + 1000 + 20) / 1000)


def test_osrm_results_are_cached(osrm):
    travel.routes_for(_car(), STATIONS)
    travel.routes_for(_car(vehicle_latitude=30.7411), STATIONS)   # same ~110 m cell
    assert len(osrm["calls"]) == 1


def test_osrm_failure_falls_back_to_straight_line(osrm):
    osrm["fail"] = True
    routes, source = travel.routes_for(_car(), STATIONS)
    assert source == "haversine"
    straight = travel.haversine_km(30.741, 76.769, 30.7333, 76.7794)
    assert routes[0].travel_distance_to_station == pytest.approx(straight, abs=1e-3)


# ---- API endpoints --------------------------------------------------------------------

def test_context_now_endpoint(client):
    body = client.get("/context/now").json()
    assert body["weather"]["source"] in {"snapshot", "open-meteo"}
    assert 0 < body["demand"]["shape_now"] <= 1
    assert len(body["demand"]["next_24h"]) == 24
    assert body["counts"]["substations"] > 0 and body["counts"]["ev_models"] > 0
    assert {"demand_profile", "weather", "substations", "ev_models", "routing"} <= set(body["provenance"])


def test_live_request_reports_its_route_source(client):
    v = _car(vehicle_id="ROUTE-SRC").model_dump()
    resp = client.post("/requests", json=v)
    assert resp.status_code == 200
    assert resp.headers["X-Route-Source"] in {"osrm", "haversine"}
