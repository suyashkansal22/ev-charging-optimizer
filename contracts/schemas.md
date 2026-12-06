# Data Contract — the only language the five pieces use to talk

Agree on these EXACT field names. Do not rename them in your own code.

## Vehicle
| field                        | type   | notes                                   |
|------------------------------|--------|-----------------------------------------|
| vehicle_id                   | str    |                                         |
| vehicle_latitude             | float  |                                         |
| vehicle_longitude            | float  |                                         |
| current_battery_percent      | float  | 0-100                                   |
| battery_capacity_kwh         | float  |                                         |
| vehicle_max_charge_power_kw  | float  | caps real charge speed                  |
| target_battery_percent       | float  | RECOMMENDED (default 100) — job size     |
| vehicle_destination_lat      | float? | fleet only                              |
| vehicle_destination_lng      | float? | fleet only                              |
| vehicle_destination_deadline | str?   | ISO time, fleet only                    |

## Station
| field               | type  | notes                              |
|---------------------|-------|------------------------------------|
| station_id          | str   |                                    |
| station_latitude    | float |                                    |
| station_longitude   | float |                                    |
| transformer_id      | str   | FK -> Transformer.transformer_id   |
| number_of_chargers  | int   |                                    |
| available_chargers  | int   |                                    |
| charger_power_kw    | float |                                    |
| queue_length        | int   |                                    |
| estimated_wait_time | float | minutes                            |
| charger_power_factor | float | OPTIONAL (default 0.98) — power factor of the chargers' grid draw |
| available_chargers_by_slot | list[int]? | OPTIONAL — free chargers in each slot (sessions booked earlier). Absent = `available_chargers` in every slot |

## Transformer (grid)
| field                       | type  | notes |
|-----------------------------|-------|-------|
| transformer_id              | str   |       |
| transformer_capacity_kw     | float | legacy kW limit, used only when there is no kVA rating |
| current_transformer_load_kw | float | baseline (non-EV) load |
| transformer_rating_kva      | float? | OPTIONAL nameplate rating in kVA (IS 1180 sizes). When given, the engine limits **apparent power** |
| baseline_power_factor       | float | OPTIONAL (default 0.90) — power factor of the baseline load |
| baseline_load_forecast_kw   | list[float]? | OPTIONAL — baseline load in each slot, kW (non-EV load plus sessions already committed). Absent = `current_transformer_load_kw` in every slot |
| thermal_limit_pu_by_slot    | list[float]? | OPTIONAL — per slot, the load the transformer may carry as a multiple of its kVA rating (IEC 60076-7 thermal model at that slot's ambient). Absent = 1.0; a shorter list repeats its last value |

## RouteInfo (traffic, via maps API) — one row per (vehicle, station) pair
| field                                       | type   | notes      |
|---------------------------------------------|--------|------------|
| vehicle_id                                  | str    |            |
| station_id                                  | str    |            |
| travel_distance_to_station                  | float  | km         |
| travel_time_to_station                      | float  | minutes    |
| travel_distance_from_station_to_destination | float? | fleet only |
| travel_time_from_station_to_destination     | float? | fleet only |

## Forecast (pricing, via ML)
| field                 | type        | notes                       |
|-----------------------|-------------|-----------------------------|
| station_id            | str         |                             |
| current_price_per_kwh | float       |                             |
| future_price_per_kwh  | list[float] | one entry per upcoming slot |
| horizon_mins          | int         |                             |

## Assignment (the engine's answer)
| field      | type  | notes                 |
|------------|-------|-----------------------|
| vehicle_id | str   |                       |
| station_id | str   |                       |
| time_slot  | int   | which slot to plug in |
| est_cost   | float |                       |

---
### Modelling notes
1. **transformer_id lives on BOTH Station (as a foreign key) and Transformer.**
   Your list puts it under grid params, but the engine also needs to know which
   station draws from which transformer — that link is the Station.transformer_id.
2. **target_battery_percent is not in the base list but is needed**: without a
   target the engine cannot know how much energy each car wants, so it cannot
   compute cost, charge time, or feasibility. It defaults to 100 here.
3. **Transformers are limited in kVA, not kW.** A transformer heats with its current,
   which is proportional to apparent power S = sqrt(P^2 + Q^2), where Q = P * tan(acos(pf)).
   With `transformer_rating_kva` set, the engine keeps
   sqrt((P_base + P_ev)^2 + (Q_base + Q_ev)^2) <= rating in every slot, using
   `baseline_power_factor` for the existing load and each station's `charger_power_factor`.
   Without a rating it falls back to `transformer_capacity_kw - current_transformer_load_kw`.
4. **The kVA limit moves with the weather.** A transformer's temperature, not its
   nameplate, is what limits it. The API fills `thermal_limit_pu_by_slot` from live
   Chandigarh temperature using the IEC 60076-7 / IS 2026-7 thermal model with IS 1180
   temperature rises (`api/app/grid/thermal.py`): the highest load that keeps the winding
   hot spot at 98 C, where insulation ages at its normal rate. By default it only derates
   (never above nameplate); `THERMAL_UPRATE_CAP` (e.g. 1.2) allows uprating on cool days.
5. **Batteries do not charge at constant power.** Above 80 % state of charge (constant-
   voltage phase) power falls linearly to 10 % of maximum at 100 %, and chargers are about
   95 % efficient, so the transformer supplies power / 0.95. The engine reserves, in each
   slot a session spans, the grid power at the start of that slot
   (`api/app/grid/charging.py` and its C++ twin). `est_cost` is priced on the energy
   delivered into the battery.
