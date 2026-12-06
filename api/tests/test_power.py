"""Power factor / kVA maths (api/app/grid/power.py) and the seed grid it is applied to."""
import json
import math
import pathlib

import pytest

from app import livestate
from app.grid.power import (apparent_kva, kva_headroom_kw, power_factor, tan_phi)
from app.models import Station, Transformer

SEED = pathlib.Path(__file__).resolve().parents[1] / "seed"
IS_1180_RATINGS_KVA = {16, 25, 63, 100, 160, 200, 250, 315, 400, 500, 630, 1000}


def test_tan_phi_known_values_and_fallback():
    assert tan_phi(1.0, 0.9) == 0.0
    assert tan_phi(0.8, 0.9) == pytest.approx(0.75)          # 3-4-5 triangle
    assert tan_phi(0.0, 0.8) == pytest.approx(0.75)          # invalid -> default
    assert tan_phi(None, 0.8) == pytest.approx(0.75)


def test_apparent_power_and_power_factor():
    assert apparent_kva(80, 60) == pytest.approx(100)
    assert power_factor(80, 60) == pytest.approx(0.8)
    assert power_factor(0, 0) == 1.0


@pytest.mark.parametrize("P,Q,S,k", [(250, 106.5, 400, 0.2), (150, 81, 250, 0.2),
                                     (0, 0, 100, 0.0), (60, 45, 150, 0.2031)])
def test_kva_headroom_is_the_exact_limit(P, Q, S, k):
    p = kva_headroom_kw(P, Q, S, k)
    assert math.hypot(P + p, Q + k * p) == pytest.approx(S, rel=1e-9)   # exactly at rating
    # and brute force agrees: slightly more would overload
    assert math.hypot(P + p + 0.01, Q + k * (p + 0.01)) > S


def test_kva_headroom_is_zero_when_already_overloaded():
    assert kva_headroom_kw(400, 200, 400, 0.2) == 0.0


def _seed(name):
    return json.loads((SEED / name).read_text())


def test_seed_grid_is_electrically_realistic():
    txs = {t["transformer_id"]: Transformer(**t) for t in _seed("transformers.json")}
    stations = [Station(**s) for s in _seed("stations.json")]
    for t in txs.values():
        assert t.transformer_rating_kva in IS_1180_RATINGS_KVA        # standard sizes
        assert 0.8 <= t.baseline_power_factor <= 1.0
        base_kva = t.current_transformer_load_kw / t.baseline_power_factor
        assert base_kva < t.transformer_rating_kva                    # not overloaded idle
    for s in stations:
        assert s.transformer_id in txs
    # The 2 x 150 kW fast-charging hub has a dedicated transformer, as utilities require
    # for large DC loads, and nothing else hangs off it.
    hub = next(s for s in stations if s.charger_power_kw >= 150)
    assert [s.station_id for s in stations if s.transformer_id == hub.transformer_id] \
        == [hub.station_id]
    tx = txs[hub.transformer_id]
    full = hub.number_of_chargers * hub.charger_power_kw
    q = (tx.current_transformer_load_kw * tan_phi(tx.baseline_power_factor, 0.9)
         + full * tan_phi(hub.charger_power_factor, 0.98))
    assert apparent_kva(tx.current_transformer_load_kw + full, q) < tx.transformer_rating_kva


def test_live_state_reports_kva_loading_against_the_rating():
    txs = [Transformer(**t) for t in _seed("transformers.json")]
    snap = livestate.build_live_state([], [Station(**s) for s in _seed("stations.json")],
                                      txs, [], [], [])
    assert snap["schema_version"] == livestate.SCHEMA_VERSION
    rows = {r["transformer_id"]: r for r in snap["transformers"]}
    a = rows["TX-A"]
    assert a["limit_basis"] == "kva" and a["rating_kva"] == 400.0
    expected_kva = 250 / 0.92                                         # S = P / pf
    assert a["total_kva_by_slot"][0] == pytest.approx(expected_kva, abs=0.1)
    assert a["utilisation_by_slot_pct"][0] == pytest.approx(100 * expected_kva / 400, abs=0.1)
    assert a["power_factor_by_slot"][0] == pytest.approx(0.92, abs=1e-3)


def test_live_state_keeps_the_kw_rule_without_a_rating():
    t = Transformer(transformer_id="T", transformer_capacity_kw=200,
                    current_transformer_load_kw=100)
    row = livestate.build_live_state([], [], [t], [], [], [])["transformers"][0]
    assert row["limit_basis"] == "kw" and row["rating_kva"] is None
    assert row["utilisation_by_slot_pct"][0] == 50.0
    assert row["headroom_kw"] == 100.0
