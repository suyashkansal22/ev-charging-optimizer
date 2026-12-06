"""API behaviour tests: contract shapes, resilience, persistence and the live push."""
import json
import uuid

from app import livestate, main
from conftest import requires_postgres, requires_redis

ASSIGNMENT_FIELDS = {"vehicle_id": str, "station_id": str, "time_slot": int, "est_cost": (int, float)}


def _is_assignment(row: dict) -> bool:
    return set(row) >= set(ASSIGNMENT_FIELDS) and all(
        isinstance(row[k], t) for k, t in ASSIGNMENT_FIELDS.items())


def _live_vehicle(**overrides) -> dict:
    v = {"vehicle_id": f"TEST-{uuid.uuid4().hex[:8]}",
         "vehicle_latitude": 30.741, "vehicle_longitude": 76.769,
         "current_battery_percent": 25, "battery_capacity_kwh": 60,
         "vehicle_max_charge_power_kw": 50, "target_battery_percent": 80}
    v.update(overrides)
    return v


# ---- always-on: these must pass with or without Redis/Postgres -------------------

def test_health_answers(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_seed_returns_world(client):
    body = client.get("/seed").json()
    assert body["vehicles"] and body["stations"] and body["transformers"]


def test_optimize_returns_one_valid_assignment_per_vehicle(client):
    seed = client.get("/seed").json()
    resp = client.post("/optimize")
    assert resp.status_code == 200
    rows = resp.json()["assignments"]

    assert all(_is_assignment(a) for a in rows)
    assert sorted(a["vehicle_id"] for a in rows) == sorted(v["vehicle_id"] for v in seed["vehicles"])
    station_ids = {s["station_id"] for s in seed["stations"]}
    assert all(a["station_id"] in station_ids for a in rows)
    assert all(a["est_cost"] >= 0 for a in rows)


def test_live_request_returns_an_assignment(client):
    v = _live_vehicle()
    resp = client.post("/requests", json=v)
    assert resp.status_code == 200
    row = resp.json()
    assert _is_assignment(row)
    assert row["vehicle_id"] == v["vehicle_id"]


def test_live_request_rejects_bad_payload(client):
    resp = client.post("/requests", json={"vehicle_id": "missing-fields"})
    assert resp.status_code == 422


def test_reads_do_not_500_when_redis_is_down(client, monkeypatch):
    class DeadRedis:
        def __getattr__(self, name):
            def boom(*a, **k):
                raise ConnectionError("redis down")
            return boom

    monkeypatch.setattr(main, "r", DeadRedis())
    assert client.get("/assignments").json() == {"assignments": []}
    assert client.get("/state/live").status_code == 200
    assert client.post("/optimize").status_code == 200     # writes are best-effort
    assert client.get("/health").json()["redis"] is False


# ---- Redis-backed: live state + WebSocket push ----------------------------------

@requires_redis
def test_optimize_publishes_live_state(client):
    client.post("/optimize")
    snap = client.get("/state/live").json()
    assert snap["schema_version"] == livestate.SCHEMA_VERSION
    assert snap["generated_at"] is not None
    assert snap["transformers"] and snap["stations"]
    cached = client.get("/assignments").json()["assignments"]
    assert {a["vehicle_id"] for a in cached} == {v["vehicle_id"] for v in snap["vehicles"]}


@requires_redis
def test_websocket_sends_current_snapshot_on_connect(client):
    client.post("/optimize")
    with client.websocket_connect("/ws/live") as ws:
        first = json.loads(ws.receive_text())
    assert first["schema_version"] == livestate.SCHEMA_VERSION
    assert "transformers" in first


# ---- Postgres-backed: request -> assignment -> billing chain -------------------

@requires_postgres
def test_live_request_is_persisted_and_billed(client):
    v = _live_vehicle()
    row = client.post("/requests", json=v).json()

    reqs = client.get("/requests", params={"limit": 20}).json()["requests"]
    mine = [r for r in reqs if r["vehicle_id"] == v["vehicle_id"]]
    assert mine and mine[0]["source"] == "live"

    bill = client.get(f"/billing/{v['vehicle_id']}").json()
    assert bill["charge_count"] == 1
    assert bill["total_due"] == round(row["est_cost"], 2)


@requires_postgres
def test_batch_optimize_is_recorded_but_not_billed(client):
    seed_ids = [v["vehicle_id"] for v in client.get("/seed").json()["vehicles"]]
    before = client.get(f"/billing/{seed_ids[0]}").json()["charge_count"]
    client.post("/optimize")
    after = client.get(f"/billing/{seed_ids[0]}").json()["charge_count"]
    assert after == before

    history = client.get("/history/assignments", params={"limit": 50}).json()
    assert history["count"] > 0
