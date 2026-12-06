"""Travel distance and time from a vehicle to each station — REAL roads when possible.

Primary:  OSRM `table` service (OpenStreetMap road network). One HTTP call returns the
          driving distance and time from the car to every station, and from every station
          to the car's destination (fleet onward leg).
Fallback: straight-line (haversine) distance at a fixed urban speed — the old behaviour —
          used when OSRM is switched off, slow, or unreachable, so a request never fails
          because of routing.

Settings (environment variables):
  ROUTING_MODE    "osrm" (default) or "haversine"
  OSRM_URL        default https://router.project-osrm.org (public demo server: fair use,
                  max ~1 request/second — we cache and throttle). Point it at your own OSRM
                  container for heavy use.
  OSRM_TIMEOUT_S  per-request timeout, default 3 seconds

OSRM's durations assume free-flowing traffic; they are real road geometry, not live
traffic.
"""
from __future__ import annotations

import json
import logging
import math
import os
import threading
import time
import urllib.request
from collections import OrderedDict
from typing import List, Optional, Sequence, Tuple

from .models import RouteInfo, Station, Vehicle

log = logging.getLogger("ev.travel")

ROUTING_MODE = os.getenv("ROUTING_MODE", "osrm").lower()
OSRM_URL = os.getenv("OSRM_URL", "https://router.project-osrm.org").rstrip("/")
OSRM_TIMEOUT_S = float(os.getenv("OSRM_TIMEOUT_S", "3"))
FALLBACK_SPEED_KMH = 30.0          # straight-line fallback (matches routing/route_generator.py)
MIN_INTERVAL_S = 1.0               # public OSRM fair-use: at most ~1 request per second
CACHE_SIZE = 2048
USER_AGENT = "ev-charging-optimizer (student project)"

_cache: "OrderedDict[tuple, list]" = OrderedDict()
_lock = threading.Lock()
_last_call = 0.0


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in km between two lat/lon points."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def _straight(lat1, lon1, lat2, lon2) -> Tuple[float, float]:
    km = haversine_km(lat1, lon1, lat2, lon2)
    return km, km / FALLBACK_SPEED_KMH * 60.0


def _osrm_table(points: Sequence[Tuple[float, float]], sources: Sequence[int],
                destinations: Sequence[int]) -> Optional[Tuple[list, list]]:
    """Call OSRM /table. Returns (distances_m, durations_s) matrices or None on failure."""
    global _last_call
    coords = ";".join(f"{lon:.6f},{lat:.6f}" for lat, lon in points)
    url = (f"{OSRM_URL}/table/v1/driving/{coords}"
           f"?sources={';'.join(map(str, sources))}"
           f"&destinations={';'.join(map(str, destinations))}"
           f"&annotations=distance,duration")
    with _lock:                                    # throttle: one call per MIN_INTERVAL_S
        wait = MIN_INTERVAL_S - (time.monotonic() - _last_call)
        if wait > 0:
            time.sleep(wait)
        _last_call = time.monotonic()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=OSRM_TIMEOUT_S) as resp:
            body = json.loads(resp.read())
        if body.get("code") != "Ok":
            raise ValueError(f"OSRM code {body.get('code')}")
        return body["distances"], body["durations"]
    except Exception as exc:
        log.warning("OSRM table failed, using straight-line fallback: %s", exc)
        return None


def _cache_key(vehicle: Vehicle, stations: Sequence[Station]) -> tuple:
    # ~110 m grid for the car; stations by id + exact position
    dest = (round(vehicle.vehicle_destination_lat, 3), round(vehicle.vehicle_destination_lng, 3)) \
        if vehicle.vehicle_destination_lat is not None and vehicle.vehicle_destination_lng is not None \
        else None
    return (round(vehicle.vehicle_latitude, 3), round(vehicle.vehicle_longitude, 3), dest,
            tuple((s.station_id, s.station_latitude, s.station_longitude) for s in stations))


def _legs(vehicle: Vehicle, stations: Sequence[Station]) -> Tuple[list, str]:
    """[(to_km, to_min, onward_km|None, onward_min|None) per station], plus the source used."""
    has_dest = (vehicle.vehicle_destination_lat is not None
                and vehicle.vehicle_destination_lng is not None)
    n = len(stations)

    if ROUTING_MODE == "osrm" and n:
        key = _cache_key(vehicle, stations)
        with _lock:
            if key in _cache:
                _cache.move_to_end(key)
                return _cache[key], "osrm"
        points = [(vehicle.vehicle_latitude, vehicle.vehicle_longitude)]
        points += [(s.station_latitude, s.station_longitude) for s in stations]
        station_idx = list(range(1, n + 1))
        if has_dest:
            points.append((vehicle.vehicle_destination_lat, vehicle.vehicle_destination_lng))
            sources, dests = [0] + station_idx, station_idx + [n + 1]
        else:
            sources, dests = [0], station_idx
        table = _osrm_table(points, sources, dests)
        if table is not None:
            dist, dur = table
            legs = []
            for j in range(n):
                to_m, to_s = dist[0][j], dur[0][j]
                if to_m is None or to_s is None:          # no road connection found
                    legs = []
                    break
                onward = (None, None)
                if has_dest:
                    om, os_ = dist[j + 1][n], dur[j + 1][n]
                    onward = (om / 1000.0, os_ / 60.0) if om is not None and os_ is not None \
                        else (None, None)
                legs.append((to_m / 1000.0, to_s / 60.0, *onward))
            if legs:
                with _lock:
                    _cache[key] = legs
                    while len(_cache) > CACHE_SIZE:
                        _cache.popitem(last=False)
                return legs, "osrm"

    legs = []
    for s in stations:
        to_km, to_min = _straight(vehicle.vehicle_latitude, vehicle.vehicle_longitude,
                                  s.station_latitude, s.station_longitude)
        onward = (None, None)
        if has_dest:
            onward = _straight(s.station_latitude, s.station_longitude,
                               vehicle.vehicle_destination_lat, vehicle.vehicle_destination_lng)
        legs.append((to_km, to_min, *onward))
    return legs, "haversine"


def routes_for(vehicle: Vehicle, stations: Sequence[Station]) -> Tuple[List[RouteInfo], str]:
    """RouteInfo rows (contract shape) from the car's CURRENT position to every station.

    Returns (routes, source) where source is "osrm" (real roads) or "haversine" (fallback).
    """
    legs, source = _legs(vehicle, stations)
    routes = []
    for s, (to_km, to_min, on_km, on_min) in zip(stations, legs):
        routes.append(RouteInfo(
            vehicle_id=vehicle.vehicle_id, station_id=s.station_id,
            travel_distance_to_station=round(to_km, 3),
            travel_time_to_station=round(to_min, 3),
            travel_distance_from_station_to_destination=None if on_km is None else round(on_km, 3),
            travel_time_from_station_to_destination=None if on_min is None else round(on_min, 3),
        ))
    return routes, source
