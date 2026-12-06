# Live-State Contract — Redis (owned by Person 3)

Companion to `schemas.md`. That file is the contract for the **request/response** objects
(`Vehicle`, `Station`, … `Assignment`). This file is the contract for the **live state** the
API pushes to Redis after every optimize, and that the dashboard reads back.

> Source of truth for the key names and JSON shape is `api/app/livestate.py`. Import the
> key/channel constants from there — never hard-code the strings.

---

## Redis keys & channels

| name                     | constant                          | type   | written by        | read by                     |
|--------------------------|-----------------------------------|--------|-------------------|-----------------------------|
| `latest_assignments`     | `livestate.KEY_LATEST_ASSIGNMENTS`| string | `POST /optimize`  | `GET /assignments`          |
| `live_state`             | `livestate.KEY_LIVE_STATE`        | string | `POST /optimize`  | `GET /state/live`, dashboard|
| `live_updates`           | `livestate.CHANNEL_UPDATES`       | pub/sub| `POST /optimize`  | future WebSocket (Person 2) |

- `latest_assignments` — JSON `list[Assignment]` (the raw engine output). Kept for
  backwards-compatibility; unchanged from day 1.
- `live_state` — JSON of the **snapshot** documented below.
- `live_updates` — a tiny JSON nudge published on every optimize
  (`{"type":"optimize","at":<iso>,"vehicle_count":<int>}`). It carries **no data**; it
  only tells a subscriber "there's a fresh `live_state`, go read it". This is the seam a
  WebSocket push (Person 2's task) subscribes to so the dashboard updates without polling.

Writes are **best-effort**: if Redis is down, `POST /optimize` still returns `200` with the
assignments — it just skips the cache. Reads return an empty envelope, never an error.

---

## `live_state` snapshot shape

Everything the map needs, pre-computed so the dashboard stays a dumb renderer.

```jsonc
{
  "schema_version": 4,
  "generated_at": "2026-07-06T12:00:00+00:00",   // ISO-8601 UTC, or null if never run

  "meta": {
    "slot_count": 6,            // number of time slots (from the forecast horizon)
    "horizon_mins": 120,
    "slot_minutes": 20.0,       // horizon_mins / slot_count
    "vehicle_count": 5,
    "station_count": 3,
    "transformer_count": 2,
    "total_est_cost": 1324.68   // sum of every assignment's est_cost
  },

  "vehicles": [                 // one row per assignment
    {
      "vehicle_id": "EV-101",
      "station_id": "ST-3",     // where the engine sent it
      "time_slot": 0,           // when to plug in
      "est_cost": 241.80,
      "assigned_draw_kw": 30.0, // min(charger_power_kw, vehicle_max_charge_power_kw)
      "grid_draw_kw": 31.6,     // peak power from the transformer (charger 95 % efficient)
      "charge_minutes": 62.0,   // CC-CV: full power to 80 %, tapering above
      "energy_kwh": 31.0,       // into the battery
      "grid_energy_kwh": 32.63, // drawn from the grid
      "current_battery_percent": 18.0,
      "target_battery_percent": 80.0,
      "urgency": 82.0,          // 100 - current_battery_percent (emptier = higher)
      "is_fleet": false,        // has a destination deadline
      "travel_time_to_station": 2.4
    }
  ],

  "stations": [
    {
      "station_id": "ST-2",
      "transformer_id": "TX-A",
      "latitude": 30.7411, "longitude": 76.7689,
      "available_chargers": 2, "number_of_chargers": 2,
      "queue_length": 0, "estimated_wait_time": 0,
      "current_price_per_kwh": 12.0,
      "peak_projected_load_kw": 50.0,   // busiest slot's EV draw
      "peak_chargers_in_use": 1,
      "load_by_slot_kw": [0.0, 7.0, 0.0, 50.0, 11.0, 0.0]   // length == slot_count
    }
  ],

  "transformers": [             // the grid-stress heatmap
    {
      "transformer_id": "TX-A",
      "capacity_kw": 368.0,               // legacy kW limit (used only without a rating)
      "rating_kva": 400.0,                // nameplate kVA, or null if not given
      "limit_basis": "kva",               // "kva" (rating given) or "kw" (legacy rule)
      "baseline_power_factor": 0.92,
      "baseline_load_kw": 250.0,          // non-EV load
      "headroom_kw": 127.5,               // kW of chargers (pf 0.98) that still fit
      "ev_load_by_slot_kw":    [0.0, 60.0, 0.0, 120.0, 60.0, 0.0],
      "total_load_by_slot_kw": [250.0, 310.0, 250.0, 370.0, 310.0, 250.0], // baseline + EV
      "total_kva_by_slot":     [271.7, 331.9, 271.7, 392.5, 331.9, 271.7], // sqrt(P^2+Q^2)
      "power_factor_by_slot":  [0.92, 0.934, 0.92, 0.943, 0.934, 0.92],
      "utilisation_by_slot_pct": [67.9, 83.0, 67.9, 98.1, 83.0, 67.9],     // kVA / rating
      "peak_utilisation_pct": 98.1,
      "thermal": {                        // IEC 60076-7 projection; null without rating/ambient
        "model": "IS 1180 >=250 kVA rises (40 K oil / 45 K winding), IEC 60076-7 ...",
        "ambient_c": 31.0,
        "allowed_load_pu_by_slot": [1.0, 1.0, 1.0, 1.0, 1.0, 1.0],  // thermal limit / nameplate
        "load_pu_by_slot":         [0.679, 0.83, 0.679, 0.981, 0.83, 0.679],
        "top_oil_c_by_slot":       [55.3, 56.0, 56.0, 57.4, 57.9, 57.7],  // end of slot
        "hot_spot_c_by_slot":      [63.0, 66.5, 63.8, 71.0, 68.7, 65.5],  // winding, C
        "ageing_rate_by_slot":     [0.018, 0.026, 0.019, 0.044, 0.034, 0.023], // 1 = normal
        "loss_of_life_min": 3.18,          // insulation life used over the horizon...
        "horizon_min": 120.0,              // ...compared with this much at normal ageing
        "limits": {"current_pu": 1.5, "hot_spot_c": 120.0, "top_oil_c": 105.0}
      },
      "network": {                        // LV load flow per slot (grid/feeder.py); null w/o rating
        "voltage_limits_pu": [0.94, 1.06],              // +/-6 % of 400 V
        "lv_bus_voltage_pu_by_slot": [1.0081, ...],     // transformer LV terminals
        "min_voltage_pu_by_slot": [0.977, ...],         // lowest node anywhere
        "min_residential_voltage_pu_by_slot": [0.977, ...],  // far end of house feeders
        "station_voltage_pu_by_slot": {"ST-1": [1.0081, ...]},
        "transformer_loss_kw_by_slot": [1.89, ...],     // core + copper
        "line_loss_kw_by_slot": [5.95, ...],            // all LV cables
        "voltage_ok_by_slot": [true, ...],
        "converged": true                              // false = load beyond the network
      }
    }
  ],

  "prices": {                   // per-station forecast series, for a cost chart
    "ST-2": { "current_price_per_kwh": 12.0,
              "future_price_per_kwh": [12.0, 11.5, 10.8, 10.0, 9.6, 9.2],
              "horizon_mins": 120 }
  },

  "assignments": [ /* the raw list[Assignment], unchanged, for convenience */ ]
}
```

### Notes for the dashboard (Person 5)
- Colour stations by `peak_projected_load_kw` (or per-slot with a time scrubber over
  `load_by_slot_kw`). Colour transformers by `utilisation_by_slot_pct` — that's the
  "is the grid getting hot?" signal.
- Transformer loading is **kVA / rating** when `limit_basis` is `"kva"` (what heats the
  windings), and kW / `capacity_kw` for transformers without a kVA rating.
- `network` shows what EV charging does to the neighbours' voltage: colour the feeders by
  `min_residential_voltage_pu_by_slot` against `voltage_limits_pu`.
- `thermal` turns loading into temperature: colour by `hot_spot_c_by_slot` against
  `limits.hot_spot_c` (120 C), and show `loss_of_life_min / horizon_min` as "ageing x normal".
- Every `*_by_slot*` array has length `meta.slot_count`; index them by a vehicle's
  `time_slot`.
- The load numbers are a **projection for visualisation**: each assigned session's grid
  draw (CC-CV taper, 95 % charger efficiency) in every slot it spans, summed. The engine is the authority on feasibility; this view just makes
  grid stress legible.

### Notes for the API (Person 2)
- To add the WebSocket push: subscribe to `live_updates`; on each message, read
  `live_state` and forward it to connected clients. The content is already built — you only
  own the transport.
- If you later persist to PostgreSQL, keep writing `live_state` too; the dashboard depends
  on it.

### Changing this shape
Bump `SCHEMA_VERSION` in `livestate.py`, update this file, and tell Person 5. The dashboard
should read `schema_version` and degrade gracefully on mismatch.
