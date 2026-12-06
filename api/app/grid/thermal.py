"""Transformer thermal model: top-oil and hot-spot temperature, insulation ageing.

Implements the loading guide for oil-immersed transformers, IEC 60076-7:2005, adopted in
India as IS 2026 (Part 7):2009:

  * difference-equation solution, Annex C (equations C.6 - C.11), valid for any load and
    ambient profile;
  * relative ageing rate V, clause 6.2: 2^((theta_h - 98)/6) for normal kraft paper,
    exp(15000/383 - 15000/(theta_h + 273)) for thermally upgraded paper;
  * loss of life L = sum(V * Dt), clause 6.3 / equation C.13.

Validated in api/tests/test_thermal.py against the standard's own worked example
(Annex C.5: a 2-hour overload, hot-spot and loss-of-life table C.2).

Parameters
----------
Thermal constants (x, y, k11, k21, k22, tau_o, tau_w) are the standard's values for
DISTRIBUTION transformers, ONAN (Table 5 / Annex E Table E.1). The rated temperature
rises come from IS 1180 (Part 1), because Indian distribution transformers are built to
lower rises than IEC's 55 K / 65 K:

    rating <= 200 kVA : top-oil 35 K, winding 40 K
    rating >= 250 kVA : top-oil 40 K, winding 45 K

The hot-spot-to-top-oil gradient follows the standard's definition H * g_r, where g_r is
the average-winding to average-oil gradient. IS 1180 gives top-oil and average-winding
rises only, so the average-oil rise is taken in the same proportion to top-oil rise as in
IEC Table E.1 (44 K / 55 K = 0.8); H = 1.1 (the standard's value for distribution units).
The loss ratio R = load loss / no-load loss is derived from IS 1180's maximum total losses
at 50 % and 100 % load (data/grid/is1180_distribution_transformers.json).

Pure Python on purpose: the API image needs no numpy/scipy.
"""
from __future__ import annotations

import json
import math
import pathlib
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import Iterable, List, Optional, Sequence

REFERENCE_HOT_SPOT_C = 98.0          # V = 1 for non-thermally-upgraded paper (clause 6.2)
REFERENCE_HOT_SPOT_UPGRADED_C = 110.0

# IEC 60076-7 Table 4 — limits for DISTRIBUTION transformers, normal cyclic loading.
NORMAL_CYCLIC_LIMITS = {"current_pu": 1.5, "hot_spot_c": 120.0, "top_oil_c": 105.0}


@dataclass(frozen=True)
class ThermalParams:
    x: float = 0.8              # oil exponent
    y: float = 1.6              # winding exponent
    R: float = 5.0              # load loss / no-load loss at rated current
    tau_o: float = 180.0        # oil time constant, min
    tau_w: float = 4.0          # winding time constant, min
    dtheta_or: float = 55.0     # top-oil rise at rated load, K
    dtheta_hr: float = 23.0     # hot-spot-to-top-oil gradient at rated load (H*g_r), K
    k11: float = 1.0
    k21: float = 1.0
    k22: float = 2.0
    upgraded_paper: bool = False
    label: str = "IEC 60076-7 distribution transformer, ONAN (Annex E, Table E.1)"


IEC_DISTRIBUTION_ONAN = ThermalParams()

_DATA = pathlib.Path(__file__).resolve().parents[3] / "data" / "grid" / \
    "is1180_distribution_transformers.json"


@lru_cache(maxsize=1)
def _is1180_table() -> list:
    for path in (_DATA, pathlib.Path("/data/grid/is1180_distribution_transformers.json")):
        try:
            return json.loads(path.read_text(encoding="utf-8"))["three_phase"]
        except (OSError, ValueError, KeyError):
            continue
    return []


def is1180_loss_ratio(rating_kva: float, efficiency_level: int = 1) -> Optional[float]:
    """R = Pk / P0 from IS 1180's maximum total losses at 50 % and 100 % load, for the
    nearest standard rating. None if the table is unavailable."""
    table = _is1180_table()
    if not table:
        return None
    row = min(table, key=lambda r: abs(r["rating_kva"] - rating_kva))
    loss = row["max_total_loss_w"][str(efficiency_level)]
    pk = (loss["total_loss_w_at_100pct"] - loss["total_loss_w_at_50pct"]) / 0.75
    p0 = loss["total_loss_w_at_100pct"] - pk
    return pk / p0 if p0 > 0 else None


def is1180_params(rating_kva: float) -> ThermalParams:
    """Thermal parameters for an Indian distribution transformer of this rating."""
    small = rating_kva <= 200.0
    top_oil_rise = 35.0 if small else 40.0
    winding_rise = 40.0 if small else 45.0
    avg_oil_rise = top_oil_rise * (44.0 / 55.0)          # IEC Table E.1 proportion
    g_r = winding_rise - avg_oil_rise                    # average winding-to-oil gradient
    R = is1180_loss_ratio(rating_kva) or IEC_DISTRIBUTION_ONAN.R
    return replace(IEC_DISTRIBUTION_ONAN, R=round(R, 3), dtheta_or=top_oil_rise,
                   dtheta_hr=round(1.1 * g_r, 3),
                   label=f"IS 1180 {'<=200' if small else '>=250'} kVA rises "
                         f"({top_oil_rise:.0f} K oil / {winding_rise:.0f} K winding), "
                         f"IEC 60076-7 distribution ONAN dynamics")


# ---- ageing ---------------------------------------------------------------------------

def ageing_rate(theta_h: float, upgraded_paper: bool = False) -> float:
    """Relative ageing rate V (1.0 = normal life), IEC 60076-7 equations (2) and (3)."""
    if upgraded_paper:
        return math.exp(15000.0 / (REFERENCE_HOT_SPOT_UPGRADED_C + 273.0)
                        - 15000.0 / (theta_h + 273.0))
    return 2.0 ** ((theta_h - REFERENCE_HOT_SPOT_C) / 6.0)


# ---- steady state ---------------------------------------------------------------------

def _oil_rise_ultimate(K: float, p: ThermalParams) -> float:
    return ((1.0 + K * K * p.R) / (1.0 + p.R)) ** p.x * p.dtheta_or


def steady_state(K: float, theta_a: float, p: ThermalParams = IEC_DISTRIBUTION_ONAN):
    """(top-oil, hot-spot) temperatures, deg C, after a long time at load factor K."""
    theta_o = theta_a + _oil_rise_ultimate(K, p)
    return theta_o, theta_o + p.dtheta_hr * K ** p.y


def allowed_load_pu(theta_a: float, p: ThermalParams = IEC_DISTRIBUTION_ONAN,
                    hot_spot_limit_c: Optional[float] = None,
                    cap_pu: float = NORMAL_CYCLIC_LIMITS["current_pu"]) -> float:
    """Highest steady load factor (per unit of nameplate) at ambient theta_a that keeps
    the hot spot at or below `hot_spot_limit_c` (default: the temperature at which ageing
    is normal, 98 C / 110 C) and the top oil at or below 105 C, capped at `cap_pu`.
    Steady state ignores the oil's thermal inertia, so this is the conservative answer."""
    if hot_spot_limit_c is None:
        hot_spot_limit_c = (REFERENCE_HOT_SPOT_UPGRADED_C if p.upgraded_paper
                            else REFERENCE_HOT_SPOT_C)

    def ok(K: float) -> bool:
        theta_o, theta_h = steady_state(K, theta_a, p)
        return theta_h <= hot_spot_limit_c and theta_o <= NORMAL_CYCLIC_LIMITS["top_oil_c"]

    if not ok(0.0):
        return 0.0
    if ok(cap_pu):
        return cap_pu
    lo, hi = 0.0, cap_pu
    for _ in range(60):                       # bisection; both temperatures rise with K
        mid = 0.5 * (lo + hi)
        lo, hi = (mid, hi) if ok(mid) else (lo, mid)
    return lo


# ---- dynamics (IEC 60076-7 Annex C difference equations) ------------------------------

@dataclass
class ThermalState:
    theta_o: float         # top-oil temperature, C
    dtheta_h1: float       # first hot-spot rise term, K
    dtheta_h2: float       # second hot-spot rise term, K

    @property
    def dtheta_h(self) -> float:
        return self.dtheta_h1 - self.dtheta_h2

    @property
    def theta_h(self) -> float:
        return self.theta_o + self.dtheta_h


def initial_state(K: float, theta_a: float,
                  p: ThermalParams = IEC_DISTRIBUTION_ONAN) -> ThermalState:
    """Steady-state initial conditions (time derivatives zero), Annex C.5 step 3."""
    return ThermalState(theta_o=theta_a + _oil_rise_ultimate(K, p),
                        dtheta_h1=p.k21 * K ** p.y * p.dtheta_hr,
                        dtheta_h2=(p.k21 - 1.0) * K ** p.y * p.dtheta_hr)


def step(state: ThermalState, K: float, theta_a: float, dt: float,
         p: ThermalParams = IEC_DISTRIBUTION_ONAN) -> ThermalState:
    """One time step of equations C.6 - C.9 (dt in minutes, at most tau_w / 2)."""
    d_o = dt / (p.k11 * p.tau_o) * (_oil_rise_ultimate(K, p) - (state.theta_o - theta_a))
    d_h1 = dt / (p.k22 * p.tau_w) * (p.k21 * p.dtheta_hr * K ** p.y - state.dtheta_h1)
    d_h2 = dt / ((1.0 / p.k22) * p.tau_o) * ((p.k21 - 1.0) * p.dtheta_hr * K ** p.y
                                            - state.dtheta_h2)
    return ThermalState(state.theta_o + d_o, state.dtheta_h1 + d_h1, state.dtheta_h2 + d_h2)


@dataclass
class ThermalRun:
    top_oil_c: List[float]        # value at the END of each input interval
    hot_spot_c: List[float]
    ageing_rate: List[float]      # V at the end of each interval
    loss_of_life_min: float       # sum of V * dt over the run (equation C.13)
    final_state: ThermalState


def simulate(load_pu: Sequence[float], ambient_c: Sequence[float], dt_min: float,
             p: ThermalParams = IEC_DISTRIBUTION_ONAN,
             state: Optional[ThermalState] = None) -> ThermalRun:
    """Run the model over a load/ambient profile sampled every `dt_min` minutes.

    Interval n uses load_pu[n] and ambient_c[n], as in the standard's example. Intervals
    longer than tau_w / 2 are split into equal sub-steps so the solution stays accurate;
    outputs are still one value per input interval. If `state` is None the transformer
    starts in steady state at the first load and ambient.
    """
    if len(load_pu) != len(ambient_c):
        raise ValueError("load_pu and ambient_c must have the same length")
    if dt_min <= 0:
        raise ValueError("dt_min must be positive")
    if state is None:
        state = initial_state(load_pu[0] if load_pu else 0.0,
                              ambient_c[0] if ambient_c else 20.0, p)
    n_sub = max(1, math.ceil(dt_min / (p.tau_w / 2.0) - 1e-9))
    h = dt_min / n_sub
    oil, hot, rate = [], [], []
    life = 0.0
    for K, theta_a in zip(load_pu, ambient_c):
        for _ in range(n_sub):
            state = step(state, K, theta_a, h, p)
            life += ageing_rate(state.theta_h, p.upgraded_paper) * h
        oil.append(state.theta_o)
        hot.append(state.theta_h)
        rate.append(ageing_rate(state.theta_h, p.upgraded_paper))
    return ThermalRun(oil, hot, rate, life, state)


def run_profile(load_pu: Iterable[float], ambient_c: float, minutes_each: float,
                p: ThermalParams, start_load_pu: float) -> ThermalRun:
    """Convenience: constant ambient, steady state at `start_load_pu` beforehand."""
    loads = list(load_pu)
    return simulate(loads, [ambient_c] * len(loads), minutes_each, p,
                    initial_state(start_load_pu, ambient_c, p))
