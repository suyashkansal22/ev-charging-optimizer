"""How an EV battery actually charges: CC-CV taper and charger efficiency.

Lithium-ion cells charge at constant current (full power) until about 80 % state of
charge, then at constant voltage, where the current — and so the power — falls away.
Model (closed form, so it is exact and cheap):

    P(soc) = P_max                                     soc <= 80 %
    P(soc) = P_max * (1 - a * (soc - 80)),             soc  > 80 %
    a      = (1 - 0.10) / (100 - 80)                   -> 10 % of P_max at 100 %

P_max = min(charger rating, car's maximum charging power), on the battery side. The
charger's power electronics are about 95 % efficient, so the TRANSFORMER supplies
P / 0.95. The engine (engine/src/optimizer.cpp) uses the same formulas and reserves,
in every slot a session spans, the grid power at the start of that slot (the highest
in the slot, since power only falls).

Time to charge, from integrating dt = (cap / 100) d(soc) / P(soc):
    constant-power part : (s1 - s0) / 100 * cap / P_max
    taper part          : cap / (100 * P_max * a) * ln(u0 / u1),  u = 1 - a (soc - 80)
"""
from __future__ import annotations

import math
from typing import List

TAPER_KNEE_PCT = 80.0          # constant-power region ends here
TAPER_END_FRACTION = 0.10      # power at 100 % as a fraction of P_max
CHARGER_EFFICIENCY = 0.95      # grid (AC) -> battery; DC fast chargers are ~94-96 %
TAPER_SLOPE = (1.0 - TAPER_END_FRACTION) / (100.0 - TAPER_KNEE_PCT)   # per % of SoC


def battery_power_kw(soc: float, p_max: float) -> float:
    if soc <= TAPER_KNEE_PCT:
        return p_max
    return p_max * (1.0 - TAPER_SLOPE * (min(soc, 100.0) - TAPER_KNEE_PCT))


def grid_power_kw(soc: float, p_max: float) -> float:
    """Power drawn from the transformer at this state of charge."""
    return battery_power_kw(soc, p_max) / CHARGER_EFFICIENCY


def charge_minutes(soc0: float, soc1: float, cap_kwh: float, p_max: float) -> float:
    """Minutes to charge from soc0 % to soc1 %."""
    soc1 = min(soc1, 100.0)
    if soc1 <= soc0 or cap_kwh <= 0 or p_max <= 0:
        return 0.0
    minutes = 0.0
    if soc0 < TAPER_KNEE_PCT:
        end = min(soc1, TAPER_KNEE_PCT)
        minutes += (end - soc0) / 100.0 * cap_kwh / p_max * 60.0
        soc0 = end
    if soc1 > soc0:
        u0 = 1.0 - TAPER_SLOPE * (soc0 - TAPER_KNEE_PCT)
        u1 = 1.0 - TAPER_SLOPE * (soc1 - TAPER_KNEE_PCT)
        minutes += cap_kwh / (100.0 * p_max * TAPER_SLOPE) * math.log(u0 / u1) * 60.0
    return minutes


def soc_after(soc0: float, minutes: float, cap_kwh: float, p_max: float) -> float:
    """State of charge after charging for `minutes` from soc0 (no target cap)."""
    if minutes <= 0 or cap_kwh <= 0 or p_max <= 0:
        return soc0
    if soc0 < TAPER_KNEE_PCT:
        to_knee = (TAPER_KNEE_PCT - soc0) / 100.0 * cap_kwh / p_max * 60.0
        if minutes <= to_knee:
            return soc0 + minutes / 60.0 * p_max / cap_kwh * 100.0
        minutes -= to_knee
        soc0 = TAPER_KNEE_PCT
    u0 = 1.0 - TAPER_SLOPE * (soc0 - TAPER_KNEE_PCT)
    u = u0 * math.exp(-minutes / 60.0 * 100.0 * p_max * TAPER_SLOPE / cap_kwh)
    return min(100.0, TAPER_KNEE_PCT + (1.0 - u) / TAPER_SLOPE)


def grid_profile_kw(soc0: float, soc1: float, cap_kwh: float, p_max: float,
                    start_slot: int, slot_minutes: float, n_slots: int) -> List[float]:
    """Grid power reserved in each slot (length n_slots) for a session that starts at
    the beginning of `start_slot`: the power at the start of each slot it spans, zero
    elsewhere. Matches the engine's reservation; a session running past the horizon is
    cut at the horizon."""
    out = [0.0] * n_slots
    total = charge_minutes(soc0, soc1, cap_kwh, p_max)
    if total <= 0 or slot_minutes <= 0 or not (0 <= start_slot < n_slots):
        return out
    for k in range(start_slot, n_slots):
        offset = (k - start_slot) * slot_minutes
        if offset >= total - 1e-9:
            break
        out[k] = grid_power_kw(soc_after(soc0, offset, cap_kwh, p_max), p_max)
    return out
