"""Real-world data the simulation is anchored to (see data/README.md for provenance).

  * demand_shape(when)        — REAL hourly demand shape (Grid-India, 2024-25), 0..1
  * heat_multiplier(temp_c)   — REAL-data-derived extra demand per degree of heat
  * baseline_load_kw(...)     — a transformer's non-EV load: simulated capacity x real shape
  * weather_now()             — REAL live Chandigarh weather (Open-Meteo), snapshot fallback
  * substations()             — REAL substation locations (OpenStreetMap)
  * ev_models()               — REAL Indian EV specs + 2025 sales-share weights

Everything here is best-effort and offline-safe: a missing network never raises; the
weather falls back to the committed snapshot and says so in its "source" field.

Settings: DATA_DIR (default: the repo's data/ folder, or /data inside the api image),
WEATHER_MODE = "live" (default) or "snapshot" (never touch the network — tests, offline demos).
"""
from __future__ import annotations

import json
import logging
import os
import pathlib
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any, Dict, List, Optional

log = logging.getLogger("ev.realdata")

IST = timezone(timedelta(hours=5, minutes=30))
CHANDIGARH = (30.7333, 76.7794)


def _default_data_dir() -> pathlib.Path:
    # repo layout: <root>/api/app/realdata.py -> <root>/data ; in the image: /app/app -> /data
    return pathlib.Path(__file__).resolve().parents[2] / "data"


DATA_DIR = pathlib.Path(os.getenv("DATA_DIR") or _default_data_dir())
WEATHER_MODE = os.getenv("WEATHER_MODE", "live").lower()
WEATHER_TTL_S = 600                     # Open-Meteo updates every 15 min; refetch every 10
WEATHER_TIMEOUT_S = 3.0
WEATHER_URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
               "&current=temperature_2m,relative_humidity_2m,weather_code"
               "&timezone=Asia%2FKolkata")


@lru_cache(maxsize=None)
def _load(rel: str) -> Dict[str, Any]:
    return json.loads((DATA_DIR / rel).read_text(encoding="utf-8"))


# ---- demand ------------------------------------------------------------------

def demand_profile() -> Dict[str, Any]:
    return _load("grid/demand_profile_india.json")


def demand_shape(when: datetime) -> float:
    """Real demand at `when` as a fraction of that day's peak (0..1).

    Uses the month and weekday/weekend curve, interpolating linearly between hours so the
    value moves smoothly minute by minute. `when` is converted to IST.
    """
    t = when.astimezone(IST) if when.tzinfo else when.replace(tzinfo=IST)
    daytype = "weekend" if t.weekday() >= 5 else "weekday"
    shape = demand_profile()["months"][str(t.month)][daytype]["shape"]
    h = t.hour + t.minute / 60.0 + t.second / 3600.0
    i = int(h) % 24
    frac = h - int(h)
    return shape[i] + (shape[(i + 1) % 24] - shape[i]) * frac


def heat_multiplier(temp_c: Optional[float]) -> float:
    """Extra demand from heat, fitted on real data: +x% per degree C above the base."""
    if temp_c is None:
        return 1.0
    sens = demand_profile()["temperature_sensitivity"]
    return 1.0 + sens["pct_of_mean_demand_per_c"] / 100.0 * max(0.0, temp_c - sens["base_c"])


def baseline_load_kw(capacity_kw: float, when: datetime, temp_c: Optional[float] = None,
                     peak_utilisation: float = 0.75) -> float:
    """Non-EV load on a transformer at `when`.

    The transformer's capacity and how loaded it is at its daily peak (`peak_utilisation`)
    are SIMULATED assumptions; the shape over the day and the heat effect are REAL.
    """
    return capacity_kw * peak_utilisation * demand_shape(when) * heat_multiplier(temp_c)


# ---- weather -----------------------------------------------------------------

_weather_cache: Dict[str, Any] = {}
_weather_lock = threading.Lock()


def _snapshot_weather() -> Optional[Dict[str, Any]]:
    try:
        snap = _load("weather/chandigarh_snapshot.json")
    except Exception:
        return None
    cur = snap["current"]
    return {"temperature_c": cur.get("temperature_2m"),
            "relative_humidity_pct": cur.get("relative_humidity_2m"),
            "weather_code": cur.get("weather_code"),
            "observed_at": cur.get("time"),
            "source": "snapshot",
            "fetched_at": snap.get("fetched_at")}


def weather_now() -> Optional[Dict[str, Any]]:
    """Current Chandigarh weather. Live from Open-Meteo (cached 10 min); falls back to the
    committed snapshot. `source` is "open-meteo" or "snapshot". Never raises."""
    if WEATHER_MODE != "live":
        return _snapshot_weather()
    with _weather_lock:
        cached = _weather_cache.get("value")
        if cached and time.monotonic() - _weather_cache["at"] < WEATHER_TTL_S:
            return cached
    try:
        url = WEATHER_URL.format(lat=CHANDIGARH[0], lon=CHANDIGARH[1])
        req = urllib.request.Request(url, headers={"User-Agent": "ev-charging-optimizer"})
        with urllib.request.urlopen(req, timeout=WEATHER_TIMEOUT_S) as resp:
            cur = json.loads(resp.read())["current"]
        value = {"temperature_c": cur.get("temperature_2m"),
                 "relative_humidity_pct": cur.get("relative_humidity_2m"),
                 "weather_code": cur.get("weather_code"),
                 "observed_at": cur.get("time"),
                 "source": "open-meteo",
                 "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        with _weather_lock:
            _weather_cache.update(value=value, at=time.monotonic())
        return value
    except Exception as exc:
        log.warning("live weather unavailable, using snapshot: %s", exc)
        return _snapshot_weather()


# ---- grid assets and vehicles ------------------------------------------------

def substations() -> List[Dict[str, Any]]:
    return _load("grid/substations_osm.json")["substations"]


def ev_models() -> List[Dict[str, Any]]:
    return _load("vehicles/ev_models_india.json")["models"]


def provenance() -> Dict[str, Dict[str, str]]:
    """Short source/licence line for every dataset — for an 'about the data' panel."""
    dp = demand_profile()
    return {
        "demand_profile": {"what": "Hourly demand shape + heat sensitivity",
                           "source": dp["source"]["publisher"], "license": dp["source"]["license"],
                           "real": "shape and heat effect are real; transformer scale is simulated"},
        "weather": {"what": "Chandigarh temperature", "source": "Open-Meteo",
                    "license": "CC BY 4.0", "real": "live"},
        "substations": {"what": "Substation locations", "source": "OpenStreetMap contributors",
                        "license": "ODbL 1.0", "real": "locations real; capacities simulated"},
        "ev_models": {"what": "Indian EV battery sizes and DC charging limits",
                      "source": "Manufacturer and motoring-press specs",
                      "license": "facts, hand-curated",
                      "real": "specs and sales shares real; individual cars simulated"},
        "transformer_standards": {"what": "Distribution transformer ratings, losses and "
                                          "temperature rises (IS 1180); thermal model "
                                          "(IEC 60076-7 / IS 2026-7)",
                                  "source": "Bureau of Indian Standards",
                                  "license": "facts from published standards",
                                  "real": "standard values; each transformer's rating is "
                                          "simulated"},
        "routing": {"what": "Road distance and drive time", "source": "OSRM on OpenStreetMap",
                    "license": "ODbL 1.0", "real": "real roads, free-flow speeds (no live traffic)"},
    }
