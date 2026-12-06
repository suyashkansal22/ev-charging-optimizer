"""Power factor and apparent power (kVA) on a distribution transformer.

Why kVA and not kW
------------------
A transformer heats up with the CURRENT in its windings. At a fixed voltage the current
is proportional to apparent power S (kVA), not real power P (kW):

    S = sqrt(P^2 + Q^2),      Q = P * tan(acos(pf))

That is why distribution transformers are rated in kVA (IS 1180: 100, 160, 250, 400,
630 kVA ...). A 400 kVA transformer feeding homes at pf 0.90 is full at 360 kW, not 400.

The C++ engine (engine/src/optimizer.cpp) uses exactly the same formulas; these Python
twins are used by the live-state view and the tests, and are checked against each other.
"""
from __future__ import annotations

import math
from typing import Optional

DEFAULT_CHARGER_PF = 0.98    # modern EV chargers with active power-factor correction
DEFAULT_BASELINE_PF = 0.90   # mixed homes and shops (motors, fans, air conditioners)


def tan_phi(pf: Optional[float], default: float) -> float:
    """Q/P ratio for a power factor. An invalid pf (not in (0, 1]) uses `default`."""
    if pf is None or not (0.0 < pf <= 1.0):
        pf = default
    return math.sqrt(max(0.0, 1.0 - pf * pf)) / pf


def apparent_kva(p_kw: float, q_kvar: float) -> float:
    return math.hypot(p_kw, q_kvar)


def power_factor(p_kw: float, q_kvar: float) -> float:
    """Combined power factor of a load (1.0 for zero load)."""
    s = math.hypot(p_kw, q_kvar)
    return abs(p_kw) / s if s > 0 else 1.0


def kva_headroom_kw(p_kw: float, q_kvar: float, rating_kva: float, k: float) -> float:
    """Largest extra real power p (kW), drawn at Q/P ratio k, that keeps
    (P + p)^2 + (Q + k p)^2 <= rating^2. Exact positive root of a quadratic."""
    a = 1.0 + k * k
    b = 2.0 * (p_kw + k * q_kvar)
    c = p_kw * p_kw + q_kvar * q_kvar - rating_kva * rating_kva
    if c >= 0.0:
        return 0.0
    return max(0.0, (-b + math.sqrt(b * b - 4.0 * a * c)) / (2.0 * a))


def has_kva_rating(rating_kva: Optional[float]) -> bool:
    return rating_kva is not None and math.isfinite(rating_kva) and rating_kva > 0.0
