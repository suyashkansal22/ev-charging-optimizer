"""Redis live-state layer — Person 3 (the connecting glue between API and dashboard).

The optimization loop is:

    REQUEST -> CHECK GRID+PRICES -> DECIDE (engine) -> STORE (here) -> SHOW (dashboard)

This module owns the STORE step's *live state*: after the engine decides, the API
turns the raw assignments into a compact, dashboard-ready snapshot (per-station load,
per-transformer utilisation per time slot, per-vehicle assignment) and pushes it to
Redis. The dashboard (Person 5) reads it back; a future WebSocket (Person 2) can stream
it by subscribing to CHANNEL_UPDATES.

Design rules that keep the seams clean:
  * The Redis KEY / CHANNEL names below are the contract — see contracts/livestate.md.
    Nobody hard-codes these strings elsewhere; import them from here.
  * build_live_state() is a PURE function (no Redis, no I/O) so it is trivially testable
    and can run in the standalone smoke test.
  * publish() is BEST-EFFORT: if Redis is down it logs and returns False instead of
    raising, so a Redis outage can never turn a successful /optimize into a 500.
"""
from __future__ import annotations

import json
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .grid import charging, feeder, thermal
from .grid.power import (DEFAULT_BASELINE_PF, DEFAULT_CHARGER_PF, apparent_kva,
                         has_kva_rating, kva_headroom_kw, power_factor, tan_phi)

log = logging.getLogger("ev.livestate")

# ---- Redis contract (documented in contracts/livestate.md) ---------------------
KEY_LATEST_ASSIGNMENTS = "latest_assignments"  # list[Assignment]; read by GET /assignments
KEY_LIVE_STATE = "live_state"                  # the full snapshot below; read by GET /state/live
CHANNEL_UPDATES = "live_updates"               # pub/sub: a small nudge on every optimize

SCHEMA_VERSION = 4   # 2: kVA / power factor; 3: thermal view; 4: LV network view


def _num(x: float, ndigits: int = 2) -> float:
    """Round for display and guarantee a JSON-friendly finite float."""
    try:
        v = round(float(x), ndigits)
    except (TypeError, ValueError):
        return 0.0
    return v if v == v and v not in (float("inf"), float("-inf")) else 0.0


def _get(obj: Any, field: str, default: Any = None) -> Any:
    """Read a field whether obj is a dict (engine output) or an attr-object (Pydantic)."""
    if isinstance(obj, dict):
        return obj.get(field, default)
    return getattr(obj, field, default)


def build_live_state(vehicles: List[Any],
                     stations: List[Any],
                     transformers: List[Any],
                     routes: List[Any],
                     forecasts: List[Any],
                     assignments: List[Dict[str, Any]],
                     ambient_c: Optional[float] = None) -> Dict[str, Any]:
    """Fold the engine's answer + the world it saw into one dashboard-ready snapshot.

    Everything the map needs, pre-computed so the dashboard stays a dumb renderer:
      - stations[]     : projected peak EV draw, chargers used, price now
      - transformers[] : per-slot EV load / total load / utilisation %, peak utilisation
      - vehicles[]     : assigned station+slot, cost, battery %, urgency, travel time
      - prices{}       : per-station future price series (for a cost chart)
      - meta           : slot count, horizon, totals, timestamp, schema version

    Note: the per-slot loads here are a *projection* for visualisation (sum of each
    assigned car's rated draw). The engine is the authority on feasibility; this view
    just makes "which transformer is getting hot" legible on the map.
    """
    veh = {_get(v, "vehicle_id"): v for v in vehicles}
    stn = {_get(s, "station_id"): s for s in stations}
    txf = {_get(t, "transformer_id"): t for t in transformers}
    fc = {_get(f, "station_id"): f for f in forecasts}
    route = {(_get(r, "vehicle_id"), _get(r, "station_id")): r for r in routes}

    # How many time slots is the world quantised into?
    slot_count = 1
    horizon_mins = 0
    for f in forecasts:
        slot_count = max(slot_count, len(_get(f, "future_price_per_kwh", []) or []))
        horizon_mins = max(horizon_mins, int(_get(f, "horizon_mins", 0) or 0))
    if horizon_mins <= 0:
        horizon_mins = slot_count * 30
    slot_minutes = horizon_mins / slot_count

    def station_tx(sid: str) -> Optional[str]:
        s = stn.get(sid)
        return _get(s, "transformer_id") if s else None

    # ---- accumulate projected EV draw per (station|transformer, slot) -----------
    station_slot_kw: Dict[str, List[float]] = defaultdict(lambda: [0.0] * slot_count)
    station_slot_chargers: Dict[str, List[int]] = defaultdict(lambda: [0] * slot_count)
    tx_slot_kw: Dict[str, List[float]] = defaultdict(lambda: [0.0] * slot_count)
    tx_slot_kvar: Dict[str, List[float]] = defaultdict(lambda: [0.0] * slot_count)

    vehicle_rows: List[Dict[str, Any]] = []
    total_cost = 0.0

    for a in assignments:
        vid = _get(a, "vehicle_id")
        sid = _get(a, "station_id")
        slot = int(_get(a, "time_slot", 0) or 0)
        est = float(_get(a, "est_cost", 0.0) or 0.0)
        total_cost += est

        v = veh.get(vid)
        s = stn.get(sid)
        draw = 0.0
        profile = [0.0] * slot_count
        energy_kwh = minutes = 0.0
        if v and s:
            draw = min(float(_get(s, "charger_power_kw", 0.0)),
                       float(_get(v, "vehicle_max_charge_power_kw", 0.0)))
            cur = float(_get(v, "current_battery_percent", 0.0))
            tgt = float(_get(v, "target_battery_percent", 100.0))
            cap = float(_get(v, "battery_capacity_kwh", 0.0))
            energy_kwh = max(0.0, (min(tgt, 100.0) - cur) / 100.0 * cap)
            minutes = charging.charge_minutes(cur, tgt, cap, draw)
            # the session's grid draw in EVERY slot it spans (taper + efficiency)
            profile = charging.grid_profile_kw(cur, tgt, cap, draw, slot,
                                               slot_minutes, slot_count)

        if 0 <= slot < slot_count and s is not None:
            k_ratio = tan_phi(_get(s, "charger_power_factor", None), DEFAULT_CHARGER_PF)
            tx = station_tx(sid)
            for k, kw in enumerate(profile):
                if kw <= 0.0:
                    continue
                station_slot_kw[sid][k] += kw
                station_slot_chargers[sid][k] += 1
                if tx is not None:
                    tx_slot_kw[tx][k] += kw
                    tx_slot_kvar[tx][k] += kw * k_ratio

        r = route.get((vid, sid))
        cur_batt = float(_get(v, "current_battery_percent", 0.0)) if v else 0.0
        tgt_batt = float(_get(v, "target_battery_percent", 100.0)) if v else 100.0
        vehicle_rows.append({
            "vehicle_id": vid,
            "station_id": sid,
            "time_slot": slot,
            "est_cost": _num(est),
            "assigned_draw_kw": _num(draw, 1),                  # battery side, max
            "grid_draw_kw": _num(max(profile) if profile else 0.0, 1),   # peak from grid
            "charge_minutes": _num(minutes, 1),
            "energy_kwh": _num(energy_kwh, 2),                  # into the battery
            "grid_energy_kwh": _num(energy_kwh / charging.CHARGER_EFFICIENCY, 2),
            "current_battery_percent": _num(cur_batt, 1),
            "target_battery_percent": _num(tgt_batt, 1),
            "urgency": _num(100.0 - cur_batt, 1),           # emptier = more urgent
            "is_fleet": bool(_get(v, "vehicle_destination_deadline")) if v else False,
            "travel_time_to_station": _num(_get(r, "travel_time_to_station", 0.0) or 0.0, 1),
        })

    # ---- station view -----------------------------------------------------------
    station_rows: List[Dict[str, Any]] = []
    for sid, s in stn.items():
        loads = station_slot_kw.get(sid, [0.0] * slot_count)
        used = station_slot_chargers.get(sid, [0] * slot_count)
        f = fc.get(sid)
        station_rows.append({
            "station_id": sid,
            "transformer_id": _get(s, "transformer_id"),
            "latitude": _get(s, "station_latitude"),
            "longitude": _get(s, "station_longitude"),
            "available_chargers": _get(s, "available_chargers"),
            "number_of_chargers": _get(s, "number_of_chargers"),
            "queue_length": _get(s, "queue_length"),
            "estimated_wait_time": _get(s, "estimated_wait_time"),
            "current_price_per_kwh": _get(f, "current_price_per_kwh") if f else None,
            "peak_projected_load_kw": _num(max(loads) if loads else 0.0, 1),
            "peak_chargers_in_use": max(used) if used else 0,
            "load_by_slot_kw": [_num(x, 1) for x in loads],
        })

    # ---- transformer view (the grid-stress heatmap) -----------------------------
    transformer_rows: List[Dict[str, Any]] = []
    for tid, t in txf.items():
        cap = float(_get(t, "transformer_capacity_kw", 0.0))
        base = float(_get(t, "current_transformer_load_kw", 0.0))
        rating = _get(t, "transformer_rating_kva", None)
        base_pf = _get(t, "baseline_power_factor", None)
        base_q = base * tan_phi(base_pf, DEFAULT_BASELINE_PF)
        ev = tx_slot_kw.get(tid, [0.0] * slot_count)
        ev_q = tx_slot_kvar.get(tid, [0.0] * slot_count)
        total_by_slot = [base + e for e in ev]
        kva_by_slot = [apparent_kva(base + e, base_q + q) for e, q in zip(ev, ev_q)]
        pf_by_slot = [power_factor(base + e, base_q + q) for e, q in zip(ev, ev_q)]
        if has_kva_rating(rating):
            # Loading is apparent power over the kVA nameplate (what heats the windings).
            limit_basis = "kva"
            util_by_slot = [_num(100.0 * s / float(rating), 1) for s in kva_by_slot]
            headroom = kva_headroom_kw(base, base_q, float(rating),
                                       tan_phi(DEFAULT_CHARGER_PF, DEFAULT_CHARGER_PF))
        else:
            limit_basis = "kw"
            util_by_slot = [(_num(100.0 * tot / cap, 1) if cap > 0 else 0.0)
                            for tot in total_by_slot]
            headroom = max(0.0, cap - base)
        transformer_rows.append({
            "transformer_id": tid,
            "capacity_kw": _num(cap, 1),
            "rating_kva": _num(rating, 1) if has_kva_rating(rating) else None,
            "limit_basis": limit_basis,
            "baseline_power_factor": _num(base_pf if base_pf is not None
                                          else DEFAULT_BASELINE_PF, 3),
            "baseline_load_kw": _num(base, 1),
            "headroom_kw": _num(headroom, 1),
            "ev_load_by_slot_kw": [_num(x, 1) for x in ev],
            "total_load_by_slot_kw": [_num(x, 1) for x in total_by_slot],
            "total_kva_by_slot": [_num(x, 1) for x in kva_by_slot],
            "power_factor_by_slot": [_num(x, 3) for x in pf_by_slot],
            "utilisation_by_slot_pct": util_by_slot,
            "peak_utilisation_pct": max(util_by_slot) if util_by_slot else 0.0,
            "thermal": _thermal_view(t, rating, base, base_q, kva_by_slot, ambient_c,
                                     horizon_mins / slot_count if slot_count else 0.0),
            "network": _network_view(tid, rating, base, base_pf, stn, station_slot_kw,
                                     slot_count),
        })

    prices = {
        _get(f, "station_id"): {
            "current_price_per_kwh": _get(f, "current_price_per_kwh"),
            "future_price_per_kwh": list(_get(f, "future_price_per_kwh", []) or []),
            "horizon_mins": _get(f, "horizon_mins"),
        }
        for f in forecasts
    }

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "meta": {
            "slot_count": slot_count,
            "horizon_mins": horizon_mins,
            "slot_minutes": _num(horizon_mins / slot_count, 1) if slot_count else 0.0,
            "vehicle_count": len(assignments),
            "station_count": len(station_rows),
            "transformer_count": len(transformer_rows),
            "total_est_cost": _num(total_cost),
        },
        "vehicles": vehicle_rows,
        "stations": station_rows,
        "transformers": transformer_rows,
        "prices": prices,
        "assignments": list(assignments),   # raw engine output, unchanged, for convenience
    }


def _thermal_view(t: Any, rating: Any, base_kw: float, base_kvar: float,
                  kva_by_slot: List[float], ambient_c: Optional[float],
                  slot_minutes: float) -> Optional[Dict[str, Any]]:
    """Projected transformer temperatures over the horizon (IEC 60076-7 model).

    Starts from steady state at the baseline load and today's ambient, then applies each
    slot's projected kVA. None when there is no kVA rating or no ambient temperature.
    """
    if not has_kva_rating(rating) or ambient_c is None or slot_minutes <= 0:
        return None
    rating = float(rating)
    params = thermal.is1180_params(rating)
    load_pu = [s / rating for s in kva_by_slot]
    run = thermal.run_profile(load_pu, float(ambient_c), slot_minutes, params,
                              start_load_pu=apparent_kva(base_kw, base_kvar) / rating)
    limits = _get(t, "thermal_limit_pu_by_slot", None)
    if not limits:
        limits = [thermal.allowed_load_pu(float(ambient_c), params, cap_pu=1.0)]
    allowed = [float(limits[min(i, len(limits) - 1)]) for i in range(len(kva_by_slot))]
    return {
        "model": params.label,
        "ambient_c": _num(ambient_c, 1),
        "allowed_load_pu_by_slot": [_num(x, 3) for x in allowed],
        "load_pu_by_slot": [_num(x, 3) for x in load_pu],
        "top_oil_c_by_slot": [_num(x, 1) for x in run.top_oil_c],       # end of each slot
        "hot_spot_c_by_slot": [_num(x, 1) for x in run.hot_spot_c],
        "ageing_rate_by_slot": [_num(x, 3) for x in run.ageing_rate],   # 1.0 = normal
        "loss_of_life_min": _num(run.loss_of_life_min, 2),              # over the horizon
        "horizon_min": _num(slot_minutes * len(kva_by_slot), 1),        # = normal ageing
        "limits": dict(thermal.NORMAL_CYCLIC_LIMITS),
    }


def _network_view(tid: str, rating: Any, base_kw: float, base_pf: Optional[float],
                  stn: Dict[str, Any], station_slot_kw: Dict[str, List[float]],
                  slot_count: int) -> Optional[Dict[str, Any]]:
    """LV network load flow per slot: voltages along the feeders and losses
    (grid/feeder.py). None without a kVA rating or if the network data is missing."""
    if not has_kva_rating(rating):
        return None
    mine = [(sid, s) for sid, s in stn.items() if _get(s, "transformer_id") == tid]
    view: Dict[str, Any] = {"lv_bus_voltage_pu_by_slot": [], "min_voltage_pu_by_slot": [],
                            "min_residential_voltage_pu_by_slot": [],
                            "station_voltage_pu_by_slot": {sid: [] for sid, _ in mine},
                            "transformer_loss_kw_by_slot": [], "line_loss_kw_by_slot": [],
                            "voltage_ok_by_slot": [], "converged": True}
    try:
        view["voltage_limits_pu"] = list(feeder.network_config()["voltage_limits_pu"])
        for k in range(slot_count):
            loads = [feeder.StationLoad(
                sid, station_slot_kw.get(sid, [0.0] * slot_count)[k],
                float(_get(s, "charger_power_factor", DEFAULT_CHARGER_PF) or DEFAULT_CHARGER_PF),
                float(_get(s, "number_of_chargers", 0) or 0)
                * float(_get(s, "charger_power_kw", 0.0) or 0.0)) for sid, s in mine]
            res = feeder.solve_transformer_network(float(rating), base_kw, base_pf, loads)
            view["lv_bus_voltage_pu_by_slot"].append(_num(res.lv_bus_voltage_pu, 4))
            view["min_voltage_pu_by_slot"].append(_num(res.min_voltage_pu, 4))
            view["min_residential_voltage_pu_by_slot"].append(
                _num(res.min_residential_voltage_pu, 4))
            for sid, v in res.station_voltage_pu.items():
                view["station_voltage_pu_by_slot"][sid].append(_num(v, 4))
            view["transformer_loss_kw_by_slot"].append(_num(res.transformer_loss_kw, 2))
            view["line_loss_kw_by_slot"].append(_num(res.line_loss_kw, 2))
            view["voltage_ok_by_slot"].append(res.voltage_ok)
    except feeder.NotConverged:
        view["converged"] = False
    except (OSError, KeyError, ValueError) as exc:          # network data unavailable
        log.warning("LV network view skipped for %s: %s", tid, exc)
        return None
    return view


def publish(r: Any,
            assignments: List[Dict[str, Any]],
            snapshot: Dict[str, Any]) -> bool:
    """Best-effort write of the live state to Redis. Never raises.

    Writes three things:
      SET  KEY_LATEST_ASSIGNMENTS  (kept for backwards-compat: GET /assignments reads it)
      SET  KEY_LIVE_STATE          (the full snapshot: GET /state/live reads it)
      PUB  CHANNEL_UPDATES         (a tiny nudge so a WebSocket can push without polling)

    Returns True on success, False if Redis was unavailable.
    """
    try:
        r.set(KEY_LATEST_ASSIGNMENTS, json.dumps(assignments))
        r.set(KEY_LIVE_STATE, json.dumps(snapshot))
        r.publish(CHANNEL_UPDATES, json.dumps({
            "type": "optimize",
            "at": snapshot.get("generated_at"),
            "vehicle_count": snapshot.get("meta", {}).get("vehicle_count"),
        }))
        return True
    except Exception as exc:  # redis down / connection refused / etc.
        log.warning("live-state publish skipped (Redis unavailable): %s", exc)
        return False


def read_live_state(r: Any) -> Optional[Dict[str, Any]]:
    """Read the latest snapshot back. Returns None if absent or Redis is down."""
    try:
        raw = r.get(KEY_LIVE_STATE)
        return json.loads(raw) if raw else None
    except Exception as exc:
        log.warning("live-state read failed (Redis unavailable): %s", exc)
        return None
