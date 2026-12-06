"""Low-voltage network load flow: voltages and losses behind a distribution transformer.

Method
------
Backward/forward sweep (BFS), the standard load-flow method for RADIAL distribution
feeders, on a balanced three-phase network in per unit (base: transformer rating, 400 V):

    1. start with every node at the source voltage;
    2. backward sweep: load current at each node I = conj(S / V); add currents up the
       tree so each branch carries everything downstream of it;
    3. forward sweep: V_child = V_parent - Z_branch * I_branch, from the source outwards;
    4. repeat until no voltage changes by more than 1e-9 pu.

Loads are constant power (an EV charger draws its set power whatever the voltage), which
is the conservative case for voltage drop. Validated in api/tests/test_feeder.py against
the exact closed-form two-bus solution, and independently in matlab/ with a
Newton-Raphson load flow.

Network (data/grid/lv_network.json)
-----------------------------------
    11 kV source --[transformer: IS 1180 %Z, R from copper loss]-- LV bus (400 V)
        LV bus --[95 mm2 ABC, 8 x 40 m]-- residential feeder  (x 4, baseline load)
        LV bus --[240 mm2 XLPE, 120 m]-- charging station      (one cable per station)

The point it makes: EV charging lowers the voltage for the NEIGHBOURS too, because all
feeders share the transformer's impedance.
"""
from __future__ import annotations

import json
import math
import pathlib
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Dict, List, Optional, Sequence, Tuple

from .power import DEFAULT_BASELINE_PF, DEFAULT_CHARGER_PF, tan_phi
from .thermal import _is1180_table

_DATA_FILE = "grid/lv_network.json"


@lru_cache(maxsize=1)
def network_config() -> dict:
    here = pathlib.Path(__file__).resolve().parents[3] / "data" / _DATA_FILE
    for path in (here, pathlib.Path("/data") / _DATA_FILE):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
    raise FileNotFoundError(f"{_DATA_FILE} not found")


# ---- generic radial solver -------------------------------------------------------------

class NotConverged(RuntimeError):
    """The sweep did not converge: the load is beyond what the network can deliver."""


def solve_radial(parent: Sequence[int], z_pu: Sequence[complex], s_pu: Sequence[complex],
                 v_source: complex = 1.0 + 0j, tol: float = 1e-9,
                 max_iter: int = 200) -> Tuple[List[complex], List[complex], int]:
    """Backward/forward sweep on a radial network.

    Node 0 is the source (fixed voltage). For node i >= 1, parent[i] < i is the node it
    hangs from, z_pu[i] the impedance of the branch from the parent, and s_pu[i] the
    complex power the node's load draws. Returns (node voltages, branch currents where
    entry i is the current INTO node i's branch, iterations).
    """
    n = len(parent)
    if not (len(z_pu) == len(s_pu) == n):
        raise ValueError("parent, z_pu and s_pu must have the same length")
    for i in range(1, n):
        if not 0 <= parent[i] < i:
            raise ValueError("nodes must be numbered so every parent comes first")
    v = [v_source] * n
    current = [0j] * n
    for it in range(1, max_iter + 1):
        current = [0j] * n
        for i in range(n - 1, 0, -1):                       # backward sweep
            current[i] += (s_pu[i] / v[i]).conjugate()
            current[parent[i]] += current[i]
        change = 0.0
        for i in range(1, n):                               # forward sweep
            new = v[parent[i]] - z_pu[i] * current[i]
            change = max(change, abs(new - v[i]))
            v[i] = new
        if not all(math.isfinite(abs(x)) for x in v) or min(abs(x) for x in v) < 0.3:
            raise NotConverged("voltage collapse")
        if change < tol:
            return v, current, it
    raise NotConverged(f"no convergence in {max_iter} iterations")


# ---- the network behind one distribution transformer ------------------------------------

def transformer_impedance_pu(rating_kva: float) -> complex:
    """Series impedance of an IS 1180 transformer on its own base: Z% from the standard,
    R% = copper loss / rating, X% = sqrt(Z%^2 - R%^2)."""
    table = _is1180_table()
    if not table:
        return complex(0.01, 0.0439)                        # 4.5 %, R 1 %: fallback
    row = min(table, key=lambda r: abs(r["rating_kva"] - rating_kva))
    loss = row["max_total_loss_w"]["1"]
    pk_w = (loss["total_loss_w_at_100pct"] - loss["total_loss_w_at_50pct"]) / 0.75
    z = row["impedance_pct"] / 100.0
    r = pk_w / (rating_kva * 1000.0)
    return complex(r, math.sqrt(max(0.0, z * z - r * r)))


def no_load_loss_kw(rating_kva: float) -> float:
    """Core (no-load) loss P0 of an IS 1180 Level-1 transformer, kW."""
    table = _is1180_table()
    if not table:
        return 0.0
    row = min(table, key=lambda r: abs(r["rating_kva"] - rating_kva))
    loss = row["max_total_loss_w"]["1"]
    pk_w = (loss["total_loss_w_at_100pct"] - loss["total_loss_w_at_50pct"]) / 0.75
    return (loss["total_loss_w_at_100pct"] - pk_w) / 1000.0


@dataclass
class StationLoad:
    station_id: str
    kw: float
    power_factor: float = DEFAULT_CHARGER_PF
    rated_kw: float = 0.0          # installed charger power, sizes the cable


@dataclass
class FeederResult:
    lv_bus_voltage_pu: float
    min_voltage_pu: float                       # lowest anywhere on the network
    min_residential_voltage_pu: float           # end of the residential feeders
    station_voltage_pu: Dict[str, float]
    transformer_loss_kw: float                  # core + copper
    line_loss_kw: float                         # all LV cables
    voltage_ok: bool                            # every node within the limits
    iterations: int
    node_voltage_pu: List[float] = field(default_factory=list)


def solve_transformer_network(rating_kva: float, baseline_kw: float,
                              baseline_pf: Optional[float],
                              stations: Sequence[StationLoad],
                              cfg: Optional[dict] = None) -> FeederResult:
    """Voltages and losses on the LV network of one transformer (see module docstring)."""
    cfg = cfg or network_config()
    v_base = cfg["nominal_voltage_v"]
    s_base_kva = rating_kva
    z_base = v_base ** 2 / (s_base_kva * 1000.0)            # ohm
    k_base = tan_phi(baseline_pf, DEFAULT_BASELINE_PF)

    parent: List[int] = [0, 0]                              # 0 source, 1 LV bus
    z: List[complex] = [0j, transformer_impedance_pu(rating_kva)]
    s: List[complex] = [0j, 0j]
    res_ends: List[int] = []

    feeders = cfg["residential_feeders"]
    n_feed, n_nodes = int(feeders["count"]), int(feeders["nodes"])
    z_span = complex(feeders["r_ohm_per_km"], feeders["x_ohm_per_km"]) \
        * feeders["span_m"] / 1000.0 / z_base
    if baseline_kw > 0 and n_feed > 0 and n_nodes > 0:
        p_node = baseline_kw / (n_feed * n_nodes) / s_base_kva
        s_node = complex(p_node, p_node * k_base)
        for _ in range(n_feed):
            prev = 1
            for _ in range(n_nodes):
                parent.append(prev)
                z.append(z_span)
                s.append(s_node)
                prev = len(parent) - 1
            res_ends.append(prev)
    elif baseline_kw > 0:                                   # no feeders configured
        s[1] = complex(baseline_kw, baseline_kw * k_base) / s_base_kva

    cable = cfg["station_cable"]
    station_nodes: Dict[str, int] = {}
    for st in stations:
        runs = max(1, math.ceil((st.rated_kw or st.kw) / cable["kw_per_run"] - 1e-9))
        z_cable = complex(cable["r_ohm_per_km"], cable["x_ohm_per_km"]) \
            * cable["length_m"] / 1000.0 / runs / z_base
        k = tan_phi(st.power_factor, DEFAULT_CHARGER_PF)
        parent.append(1)
        z.append(z_cable)
        s.append(complex(st.kw, st.kw * k) / s_base_kva)
        station_nodes[st.station_id] = len(parent) - 1

    v_src = complex(cfg["transformer_no_load_voltage_pu"], 0.0)
    v, current, iterations = solve_radial(parent, z, s, v_src)
    mags = [abs(x) for x in v]
    lo, hi = cfg["voltage_limits_pu"]
    tx_cu = abs(current[1]) ** 2 * z[1].real * s_base_kva
    lines = sum(abs(current[i]) ** 2 * z[i].real for i in range(2, len(v))) * s_base_kva
    loads = mags[1:]
    return FeederResult(
        lv_bus_voltage_pu=mags[1],
        min_voltage_pu=min(loads),
        min_residential_voltage_pu=min((mags[i] for i in res_ends), default=mags[1]),
        station_voltage_pu={sid: mags[i] for sid, i in station_nodes.items()},
        transformer_loss_kw=no_load_loss_kw(rating_kva) + tx_cu,
        line_loss_kw=lines,
        voltage_ok=all(lo - 1e-12 <= m <= hi + 1e-12 for m in loads),
        iterations=iterations,
        node_voltage_pu=mags,
    )
