"""LV network load flow (api/app/grid/feeder.py)."""
import cmath
import math

import pytest

from app import livestate
from app.grid import feeder as fd


def _two_bus_exact(v1, z, s):
    """|V2| for a load S behind impedance Z, from the exact receiving-end quadratic
    |V2|^4 - (|V1|^2 - 2(RP + XQ)) |V2|^2 + |Z|^2 |S|^2 = 0."""
    b = abs(v1) ** 2 - 2 * (z.real * s.real + z.imag * s.imag)
    return math.sqrt((b + math.sqrt(b * b - 4 * abs(z) ** 2 * abs(s) ** 2)) / 2)


@pytest.mark.parametrize("z,s", [(0.01 + 0.05j, 0.8 + 0.3j), (0.05 + 0.02j, 0.5 + 0.1j),
                                 (0.02 + 0.04j, 1.2 + 0.6j)])
def test_two_bus_matches_the_closed_form(z, s):
    v, _, _ = fd.solve_radial([0, 0], [0j, z], [0j, s], 1.0 + 0j)
    assert abs(v[1]) == pytest.approx(_two_bus_exact(1.0, z, s), abs=1e-8)


def test_power_balance_source_equals_loads_plus_losses():
    parent = [0, 0, 1, 2, 1, 4]
    z = [0j, 0.01 + 0.04j, 0.02 + 0.01j, 0.02 + 0.01j, 0.03 + 0.01j, 0.01 + 0.005j]
    s = [0j, 0.1 + 0.05j, 0.2 + 0.1j, 0.15 + 0.05j, 0.1 + 0.02j, 0.25 + 0.1j]
    v, i, _ = fd.solve_radial(parent, z, s, 1.02 + 0j)
    source = v[0] * i[1].conjugate()
    losses = sum(abs(i[k]) ** 2 * z[k] for k in range(1, len(v)))
    assert source == pytest.approx(sum(s) + losses, abs=1e-8)
    # and each load really gets its power: S = V * conj(I_load)
    for k in (3, 5):                                   # leaf nodes: branch current = load
        assert v[k] * i[k].conjugate() == pytest.approx(s[k], abs=1e-8)


def test_nodes_must_be_ordered_parent_first():
    with pytest.raises(ValueError):
        fd.solve_radial([0, 2, 0], [0j, 0.1j, 0.1j], [0j, 0.1, 0.1])


def test_impossible_load_is_reported_not_returned():
    with pytest.raises(fd.NotConverged):
        fd.solve_radial([0, 0], [0j, 0.2 + 0.4j], [0j, 3.0 + 1.0j])


def test_is1180_transformer_impedance():
    z = fd.transformer_impedance_pu(400)
    assert abs(z) == pytest.approx(0.045)               # 4.5 % (IS 1180)
    assert z.real == pytest.approx((3450 - 1225) / 0.75 / 400_000)   # copper loss share
    assert fd.no_load_loss_kw(400) == pytest.approx((3450 - (3450 - 1225) / 0.75) / 1000)


def test_ev_charging_lowers_the_neighbours_voltage():
    quiet = fd.solve_transformer_network(400, 250, 0.92, [fd.StationLoad("S", 0, 0.98, 240)])
    busy = fd.solve_transformer_network(400, 250, 0.92, [fd.StationLoad("S", 190, 0.98, 240)])
    assert busy.min_residential_voltage_pu < quiet.min_residential_voltage_pu   # shared Z
    assert busy.station_voltage_pu["S"] < quiet.station_voltage_pu["S"]
    assert busy.transformer_loss_kw > quiet.transformer_loss_kw
    assert quiet.voltage_ok
    assert 0.94 < busy.min_voltage_pu < quiet.min_voltage_pu < 1.025


def test_transformer_copper_loss_is_pk_times_load_squared():
    r = fd.solve_transformer_network(400, 0, 1.0, [fd.StationLoad("S", 200, 1.0, 300)])
    pk = (3450 - 1225) / 0.75 / 1000
    s_pu = abs(complex(200 + r.line_loss_kw, 0)) / 400 / r.lv_bus_voltage_pu   # current pu
    assert r.transformer_loss_kw - fd.no_load_loss_kw(400) == pytest.approx(
        pk * s_pu ** 2, rel=0.01)


def test_overloaded_network_violates_the_voltage_limit():
    r = fd.solve_transformer_network(250, 330, 0.85, [fd.StationLoad("S", 150, 0.98, 180)])
    assert not r.voltage_ok and r.min_voltage_pu < 0.94


def test_live_state_network_view_for_the_seed():
    import json
    import pathlib
    from app.models import Station, Transformer
    seed = pathlib.Path(__file__).resolve().parents[1] / "seed"
    txs = [Transformer(**t) for t in json.loads((seed / "transformers.json").read_text())]
    sts = [Station(**s) for s in json.loads((seed / "stations.json").read_text())]
    snap = livestate.build_live_state([], sts, txs, [], [], [])
    a = {t["transformer_id"]: t for t in snap["transformers"]}["TX-A"]["network"]
    assert a["converged"] and a["voltage_limits_pu"] == [0.94, 1.06]
    assert set(a["station_voltage_pu_by_slot"]) == {"ST-1"}
    assert 0.94 < a["min_voltage_pu_by_slot"][0] < a["lv_bus_voltage_pu_by_slot"][0] < 1.06
    assert a["voltage_ok_by_slot"] == [True]
