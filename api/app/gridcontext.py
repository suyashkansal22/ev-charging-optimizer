"""Grid context the engine needs that is not stored in the seed files.

Today: the THERMAL LIMIT of every kVA-rated transformer for the current ambient
temperature (live Chandigarh weather, see realdata.weather_now). A distribution
transformer's nameplate assumes a reference ambient; on a hotter day its oil and windings
run hotter at the same load, so the load it can carry with normal insulation ageing
falls. The limit comes from the IEC 60076-7 / IS 2026-7 model in grid/thermal.py with
IS 1180 temperature rises.

By default the limit only ever DERATES (cap 1.0 x nameplate). THERMAL_UPRATE_CAP lets it
also uprate on cool days, e.g. 1.2 — the "dynamic transformer rating" practice the
loading guide allows. Everything here is best-effort: no weather -> no thermal limit.
"""
from __future__ import annotations

import logging
import os
from typing import Any, List, Optional, Sequence

from . import realdata
from .grid import thermal
from .grid.power import has_kva_rating

log = logging.getLogger("ev.gridcontext")


def _uprate_cap() -> float:
    try:
        cap = float(os.getenv("THERMAL_UPRATE_CAP", "1.0"))
    except ValueError:
        return 1.0
    return min(max(cap, 0.5), thermal.NORMAL_CYCLIC_LIMITS["current_pu"])


THERMAL_UPRATE_CAP = _uprate_cap()


def ambient_now() -> Optional[float]:
    """Current Chandigarh air temperature in deg C, or None. Never raises."""
    try:
        weather = realdata.weather_now()
        temp = weather.get("temperature_c") if weather else None
        return float(temp) if temp is not None else None
    except Exception as exc:                          # pragma: no cover - defensive
        log.warning("ambient temperature unavailable: %s", exc)
        return None


def slot_count(forecasts: Sequence[Any]) -> int:
    n = 1
    for f in forecasts:
        n = max(n, len(getattr(f, "future_price_per_kwh", None) or []))
    return n


def thermal_limit_pu(rating_kva: float, ambient_c: float,
                     cap_pu: Optional[float] = None) -> float:
    params = thermal.is1180_params(rating_kva)
    return thermal.allowed_load_pu(ambient_c, params,
                                   cap_pu=THERMAL_UPRATE_CAP if cap_pu is None else cap_pu)


def with_thermal_limits(transformers: List[Any], ambient_c: Optional[float],
                        n_slots: int) -> List[Any]:
    """Copies of the transformers with `thermal_limit_pu_by_slot` filled in for every
    kVA-rated transformer that does not already carry one. Unchanged if no ambient."""
    if ambient_c is None:
        return list(transformers)
    out = []
    for t in transformers:
        try:
            if has_kva_rating(t.transformer_rating_kva) and t.thermal_limit_pu_by_slot is None:
                k = round(thermal_limit_pu(t.transformer_rating_kva, ambient_c), 4)
                t = t.model_copy(update={"thermal_limit_pu_by_slot": [k] * max(1, n_slots)})
        except Exception as exc:                      # pragma: no cover - defensive
            log.warning("thermal limit skipped for %s: %s", t.transformer_id, exc)
        out.append(t)
    return out
