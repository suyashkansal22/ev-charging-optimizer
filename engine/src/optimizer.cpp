#include "optimizer.hpp"
#include <algorithm>
#include <cmath>
#include <queue>
#include <string>
#include <unordered_map>
#include <vector>

// =============================================================================
//  EV Smart-Charging Router — constrained greedy optimizer
//
//  One pass, urgency-ordered, grid-aware. For each charge request we choose a
//  (station, time_slot) that respects every physical limit, ranked by the
//  team's priority order:  TIME  >  CONVENIENCE  >  COST.
//
//    * TIME        — a feasibility GATE: serve the most urgent vehicles first
//                    (lowest battery / nearest deadline) and only accept a slot
//                    the car can actually finish charging in within the
//                    horizon.
//    * CONVENIENCE — among in-time options, prefer near, un-congested stations
//                    (travel time + queue wait, plus the onward leg for
//                    fleets).
//    * COST        — break near-ties by the cheapest forecast slot price; this
//                    is where the time-of-use price optimisation lives.
//
//  Hard constraints (never violated):
//    - reachability: a car must have the range to reach the station;
//    - charge power  = min(charger_power_kw, vehicle_max_charge_power_kw) on the
//      battery side, tapering above 80 % state of charge (CC-CV), and the grid
//      supplies that / 0.95 (charger efficiency) — see api/app/grid/charging.py;
//    - a session RESERVES its grid draw and one charger in EVERY slot it
//      spans (start slot .. the slot charging finishes in), so a start slot is
//      feasible only if the transformer has that much headroom free and a
//      charger is free in each of those slots  ->  per (transformer, slot) the
//      summed draw never exceeds the transformer's limit (the binding one);
//    - that limit is APPARENT power when the transformer's kVA rating is
//      known: sqrt((P_base + P_ev)^2 + (Q_base + Q_ev)^2) <= rating_kva, with
//      Q = P * tan(acos(pf)) for the baseline load and for each charger. A
//      transformer heats with its current, i.e. with kVA, not with kW alone.
//      Without a rating the legacy kW rule applies (capacity - baseline load);
//      the rating can be scaled per slot by thermal_limit_pu_by_slot (the
//      IEC 60076-7 thermal limit for that slot's ambient temperature);
//    - per-station charger availability, per time slot.
//  If nothing is feasible (unreachable / grid saturated) the vehicle still gets
//  a best-effort row, but draws no grid load (it queues — estimated_wait_time).
//
//  Complexity: O(N log N) to order vehicles + O(N · M · S) to evaluate options
//  (N vehicles, M stations, S price slots). Deterministic: every comparison has
//  an explicit tie-break, so identical input always yields identical output.
//
//  Design note: greedy keeps this fast, readable, and deterministic. A provably
//  optimal joint assignment could be modelled as min-cost flow / ILP, but that
//  trades the clarity this project wants for marginal gain at our scale.
// =============================================================================

namespace {

// ---- Tunable modelling constants (the contract omits these, so we name them)
// ----
constexpr double KWH_PER_KM = 0.15; // EV consumption used for the range check
constexpr double WAIT_W =
    1.0; // weight of a station's wait time in "convenience"
constexpr double CONVENIENCE_TOL =
    2.0; // minutes: stations this close tie -> cost decides
constexpr double MIN_POWER =
    0.5; // kW: below this a charger can't meaningfully charge
constexpr double EPS = 1e-9;
// Power factors used when a caller sends an invalid one (not in (0, 1]).
constexpr double DEFAULT_CHARGER_PF = 0.98;  // modern chargers with active PFC
constexpr double DEFAULT_BASELINE_PF = 0.90; // mixed homes/shops (motors, ACs)

// Reactive-to-real power ratio Q/P = tan(acos(pf)). Invalid pf -> `dflt`.
double tanPhi(double pf, double dflt) {
  if (!(pf > 0.0 && pf <= 1.0))
    pf = dflt;
  return std::sqrt(std::max(0.0, 1.0 - pf * pf)) / pf;
}

// ---- Battery charging: CC-CV taper + charger efficiency ----------------------
// Twin of api/app/grid/charging.py (kept identical; tests compare them).
constexpr double TAPER_KNEE_PCT = 80.0;     // constant power up to this SoC
constexpr double TAPER_END_FRACTION = 0.10; // power at 100 % SoC, fraction of max
constexpr double CHARGER_EFFICIENCY = 0.95; // grid AC -> battery
constexpr double TAPER_SLOPE =
    (1.0 - TAPER_END_FRACTION) / (100.0 - TAPER_KNEE_PCT); // per % of SoC

// Battery-side charging power at state of charge `soc` (%), max power pmax.
double batteryPowerKw(double soc, double pmax) {
  if (soc <= TAPER_KNEE_PCT)
    return pmax;
  return pmax * (1.0 - TAPER_SLOPE * (std::min(soc, 100.0) - TAPER_KNEE_PCT));
}

// Minutes to charge from s0 % to s1 % (closed-form integral of the taper).
double chargeMinutes(double s0, double s1, double capKwh, double pmax) {
  s1 = std::min(s1, 100.0);
  if (s1 <= s0 || capKwh <= 0.0 || pmax <= 0.0)
    return 0.0;
  double minutes = 0.0;
  if (s0 < TAPER_KNEE_PCT) {
    const double end = std::min(s1, TAPER_KNEE_PCT);
    minutes += (end - s0) / 100.0 * capKwh / pmax * 60.0;
    s0 = end;
  }
  if (s1 > s0) {
    const double u0 = 1.0 - TAPER_SLOPE * (s0 - TAPER_KNEE_PCT);
    const double u1 = 1.0 - TAPER_SLOPE * (s1 - TAPER_KNEE_PCT);
    minutes += capKwh / (100.0 * pmax * TAPER_SLOPE) * std::log(u0 / u1) * 60.0;
  }
  return minutes;
}

// State of charge (%) after charging `minutes` from s0.
double socAfter(double s0, double minutes, double capKwh, double pmax) {
  if (minutes <= 0.0 || capKwh <= 0.0 || pmax <= 0.0)
    return s0;
  if (s0 < TAPER_KNEE_PCT) {
    const double toKnee = (TAPER_KNEE_PCT - s0) / 100.0 * capKwh / pmax * 60.0;
    if (minutes <= toKnee)
      return s0 + minutes / 60.0 * pmax / capKwh * 100.0;
    minutes -= toKnee;
    s0 = TAPER_KNEE_PCT;
  }
  const double u0 = 1.0 - TAPER_SLOPE * (s0 - TAPER_KNEE_PCT);
  const double u =
      u0 * std::exp(-minutes / 60.0 * 100.0 * pmax * TAPER_SLOPE / capKwh);
  return std::min(100.0, TAPER_KNEE_PCT + (1.0 - u) / TAPER_SLOPE);
}

// Largest extra real power p (kW), drawn at Q/P ratio k, that keeps apparent
// power within the rating:  (P + p)^2 + (Q + k*p)^2 <= S^2  (S in kVA).
// Solved exactly as the positive root of a quadratic in p.
double kvaHeadroomKw(double P, double Q, double S, double k) {
  const double a = 1.0 + k * k;
  const double b = 2.0 * (P + k * Q);
  const double c = P * P + Q * Q - S * S;
  if (c >= 0.0)
    return 0.0; // already at / over the rating: nothing more fits
  const double disc = b * b - 4.0 * a * c; // > 0 because c < 0
  return std::max(0.0, (-b + std::sqrt(disc)) / (2.0 * a));
}

// One scored way to serve a vehicle: plug into `station_idx` at `slot`.
struct Candidate {
  int station_idx = -1;
  int slot = -1;
  int end_slot = -1;     // last slot the session still draws power in (inclusive)
  double power_kw = 0.0; // battery-side max power, min(charger, vehicle)
  double convenience =
      0.0;               // travel + wait (+ fleet onward leg); lower is better
  double cost = 0.0;     // est_cost = kWh * slot price; lower is better
  bool feasible = false; // passed the reachability / charger / grid / time gate
};

// Tiered preference (CONVENIENCE -> COST -> deterministic tie-break). TIME is
// already enforced as a gate before a Candidate is ever marked feasible.
// Returns true iff `a` is strictly preferred over `b`.
bool better(const Candidate &a, const Candidate &b) {
  if (std::fabs(a.convenience - b.convenience) > CONVENIENCE_TOL)
    return a.convenience < b.convenience; // clearly closer/quieter wins
  if (std::fabs(a.cost - b.cost) > EPS)
    return a.cost < b.cost; // else cheapest slot wins
  if (a.slot != b.slot)
    return a.slot < b.slot;             // else earliest slot
  return a.station_idx < b.station_idx; // final stable tie-break
}

double round2(double x) { return std::round(x * 100.0) / 100.0; }

} // namespace

std::vector<Assignment> solve(const std::vector<Vehicle> &vehicles,
                              const std::vector<Station> &stations,
                              const std::vector<Transformer> &transformers,
                              const std::vector<RouteInfo> &routes,
                              const std::vector<Forecast> &forecasts) {
  const int N = static_cast<int>(vehicles.size());
  const int M = static_cast<int>(stations.size());
  const int T = static_cast<int>(transformers.size());
  if (N == 0 || M == 0)
    return {};

  // ---- O(1) lookups -------------------------------------------------------
  std::unordered_map<std::string, const Forecast *> forecastByStation;
  for (const auto &f : forecasts)
    forecastByStation[f.station_id] = &f;

  std::unordered_map<std::string, const RouteInfo *>
      routeByPair; // "veh|stn" -> route
  routeByPair.reserve(routes.size() * 2);
  for (const auto &r : routes)
    routeByPair[r.vehicle_id + '|' + r.station_id] = &r;

  std::unordered_map<std::string, int> txIndex; // transformer_id -> row
  for (int t = 0; t < T; ++t)
    txIndex[transformers[t].transformer_id] = t;

  std::vector<int> stationTx(M, -1); // station -> transformer row
  for (int s = 0; s < M; ++s) {
    auto it = txIndex.find(stations[s].transformer_id);
    if (it != txIndex.end())
      stationTx[s] = it->second;
  }

  // ---- Time horizon -> number of price slots S ----------------------------
  int S = 1, horizonMins = 0;
  for (const auto &f : forecasts) {
    S = std::max(S, static_cast<int>(f.future_price_per_kwh.size()));
    horizonMins = std::max(horizonMins, f.horizon_mins);
  }
  if (horizonMins <= 0)
    horizonMins = S * 30; // sane fallback
  const double slotMinutes = static_cast<double>(horizonMins) / S;

  auto priceAt = [&](const std::string &sid, int slot) -> double {
    auto it = forecastByStation.find(sid);
    if (it == forecastByStation.end())
      return 0.0; // no forecast known
    const Forecast &f = *it->second;
    if (slot < static_cast<int>(f.future_price_per_kwh.size()))
      return f.future_price_per_kwh[slot];
    if (!f.future_price_per_kwh.empty())
      return f.future_price_per_kwh.back();
    return f.current_price_per_kwh;
  };

  // ---- Mutable grid state, tracked per time slot --------------------------
  // EV load already committed to each (transformer, slot): real power P and
  // reactive power Q. The baseline (non-EV) load sits underneath it.
  std::vector<std::vector<double>> evP(T, std::vector<double>(S, 0.0));
  std::vector<std::vector<double>> evQ(T, std::vector<double>(S, 0.0));
  std::vector<char> useKva(T, 0);       // limit by kVA rating (else legacy kW)
  std::vector<double> baseK(T, 0.0);    // baseline Q/P ratio
  for (int t = 0; t < T; ++t) {
    const Transformer &tr = transformers[t];
    useKva[t] = std::isfinite(tr.transformer_rating_kva) &&
                tr.transformer_rating_kva > 0.0;
    baseK[t] = tanPhi(tr.baseline_power_factor, DEFAULT_BASELINE_PF);
  }
  // Baseline (non-EV) load in `slot`: the per-slot forecast when one is given
  // (a shorter list repeats its last value), else the current load throughout.
  auto baseP = [&](int t, int slot) -> double {
    const Transformer &tr = transformers[t];
    const std::vector<double> &fc = tr.baseline_load_forecast_kw;
    if (fc.empty())
      return tr.current_transformer_load_kw;
    const double p = fc[std::min(slot, static_cast<int>(fc.size()) - 1)];
    return std::isfinite(p) ? p : tr.current_transformer_load_kw;
  };
  std::vector<double> stationK(M, 0.0); // each station's charger Q/P ratio
  for (int s = 0; s < M; ++s)
    stationK[s] = tanPhi(stations[s].charger_power_factor, DEFAULT_CHARGER_PF);

  // kVA the transformer may carry in `slot`: nameplate x thermal limit (pu).
  auto allowedKva = [&](int t, int slot) -> double {
    const Transformer &tr = transformers[t];
    const std::vector<double> &lim = tr.thermal_limit_pu_by_slot;
    double f = 1.0;
    if (!lim.empty())
      f = lim[std::min(slot, static_cast<int>(lim.size()) - 1)];
    if (!std::isfinite(f))
      f = 1.0;
    return tr.transformer_rating_kva * std::max(0.0, f);
  };

  // kW of charger load (at Q/P ratio k) that still fits on transformer t in
  // `slot`, given the baseline and everything committed so far.
  auto headroomAt = [&](int t, int slot, double k) -> double {
    const Transformer &tr = transformers[t];
    const double p0 = baseP(t, slot);
    if (useKva[t])
      return kvaHeadroomKw(p0 + evP[t][slot], p0 * baseK[t] + evQ[t][slot],
                           allowedKva(t, slot), k);
    return std::max(0.0, tr.transformer_capacity_kw - p0 - evP[t][slot]);
  };
  // Free chargers per (station, slot): the per-slot list when given (a shorter
  // list repeats its last value), else available_chargers in every slot.
  std::vector<std::vector<int>> freeChargers(M, std::vector<int>(S, 0));
  for (int s = 0; s < M; ++s) {
    const std::vector<int> &avail = stations[s].available_chargers_by_slot;
    for (int k = 0; k < S; ++k)
      freeChargers[s][k] = std::max(
          0, avail.empty()
                 ? stations[s].available_chargers
                 : avail[std::min(k, static_cast<int>(avail.size()) - 1)]);
  }

  // Grid power a session draws `offsetMin` minutes after it starts: battery
  // power at the state of charge reached by then, divided by the efficiency.
  // This is the highest draw in a slot that starts at that offset.
  auto gridKwAt = [](const Vehicle &v, double pmax, double offsetMin) {
    const double soc = socAfter(v.current_battery_percent, offsetMin,
                                v.battery_capacity_kwh, pmax);
    return batteryPowerKw(soc, pmax) / CHARGER_EFFICIENCY;
  };

  // ---- Urgency: serve the most desperate vehicle first (max-heap) ---------
  auto urgency = [&](int i) {
    const Vehicle &v = vehicles[i];
    double score = 100.0 - v.current_battery_percent; // emptier => more urgent
    if (!v.vehicle_destination_deadline.empty())
      score += 1000.0; // fleet deadline => top priority
    return score;
  };
  auto lessUrgent = [&](int a, int b) { // max-heap pops most urgent
    double ua = urgency(a), ub = urgency(b);
    if (std::fabs(ua - ub) > EPS)
      return ua < ub;
    return vehicles[a].vehicle_id >
           vehicles[b].vehicle_id; // smaller id served first
  };
  std::priority_queue<int, std::vector<int>, decltype(lessUrgent)> pq(
      lessUrgent);
  for (int i = 0; i < N; ++i)
    pq.push(i);

  // ---- Assign, committing grid load as we go ------------------------------
  std::vector<Assignment> result(N); // indexed by input order
  while (!pq.empty()) {
    const int vi = pq.top();
    pq.pop();
    const Vehicle &v = vehicles[vi];

    const double kwhNeeded =
        std::max(0.0, (v.target_battery_percent - v.current_battery_percent) /
                          100.0 * v.battery_capacity_kwh);
    const double currentEnergy =
        v.current_battery_percent / 100.0 * v.battery_capacity_kwh;
    const bool needsCharge = kwhNeeded > EPS;

    Candidate best; // best feasible option
    Candidate fallback;
    double fbScore = 0;
    bool haveFb = false; // least-bad option

    for (int s = 0; s < M; ++s) {
      const Station &st = stations[s];
      const int tx = stationTx[s];
      auto rit = routeByPair.find(v.vehicle_id + '|' + st.station_id);
      const RouteInfo *rt = (rit == routeByPair.end()) ? nullptr : rit->second;

      const double travelTime =
          rt ? rt->travel_time_to_station : 1e6; // unknown => far
      const double travelDist = rt ? rt->travel_distance_to_station : 1e6;
      const bool reachable =
          rt && currentEnergy + EPS >= travelDist * KWH_PER_KM;

      // Convenience is a station-level quantity (identical across slots).
      double convenience = travelTime + WAIT_W * st.estimated_wait_time;
      if (rt &&
          !std::isnan(
              rt->travel_time_from_station_to_destination)) // fleet onward leg
        convenience += rt->travel_time_from_station_to_destination;

      const double basePower =
          std::min(st.charger_power_kw, v.vehicle_max_charge_power_kw);

      for (int slot = 0; slot < S; ++slot) {
        const double headroom =
            (tx >= 0) ? headroomAt(tx, slot, stationK[s]) : basePower;
        const double cost = kwhNeeded * priceAt(st.station_id, slot);

        Candidate c;
        c.station_idx = s;
        c.slot = slot;
        c.power_kw = basePower;
        c.convenience = convenience;
        c.cost = cost;

        // Best-effort ledger: prefer reachable, then more grid room, then
        // cheaper, then closer. Guarantees every vehicle gets a row.
        double score = (reachable ? 0.0 : 1e9) - headroom + 1e-3 * cost +
                       1e-3 * convenience;
        if (!haveFb || score < fbScore) {
          fbScore = score;
          fallback = c;
          haveFb = true;
        }

        // ---- TIME gate: only truly servable options become "feasible" ----
        if (!reachable)
          continue;
        if (needsCharge) {
          if (basePower < MIN_POWER)
            continue; // can't deliver power
          const double finishMin =
              slot * slotMinutes +
              chargeMinutes(v.current_battery_percent, v.target_battery_percent,
                            v.battery_capacity_kwh, basePower);
          if (finishMin > horizonMins + EPS)
            continue; // can't finish in time
          // The session draws power in every slot from `slot` up to the one
          // it finishes in, so a charger and grid headroom must be free in
          // ALL of them — not just the start slot.
          const int endSlot =
              std::min(S - 1, std::max(slot, static_cast<int>(std::ceil(
                                                  finishMin / slotMinutes - EPS)) -
                                                  1));
          bool fits = true;
          for (int k = slot; k <= endSlot && fits; ++k) {
            if (freeChargers[s][k] < 1)
              fits = false; // every charger busy in slot k
            else if (tx >= 0 && headroomAt(tx, k, stationK[s]) + EPS <
                                    gridKwAt(v, basePower, (k - slot) * slotMinutes))
              fits = false; // grid can't fit this slot's draw
          }
          if (!fits)
            continue;
          c.end_slot = endSlot;
        }
        c.feasible = true;
        if (!best.feasible || better(c, best))
          best = c;
      }
    }

    const Candidate chosen = best.feasible ? best : fallback;

    // Commit grid load only for a genuinely feasible charge. A best-effort
    // fallback draws nothing now (it queues), so the grid is never overloaded.
    if (needsCharge && chosen.feasible) {
      const int s = chosen.station_idx, tx = stationTx[s];
      for (int k = chosen.slot; k <= chosen.end_slot; ++k) {
        if (tx >= 0) { // fits by the gate above
          const double kw = gridKwAt(v, chosen.power_kw,
                                     (k - chosen.slot) * slotMinutes);
          evP[tx][k] += kw;
          evQ[tx][k] += kw * stationK[s];
        }
        if (freeChargers[s][k] > 0)
          freeChargers[s][k] -= 1;
      }
    }

    result[vi] =
        Assignment{v.vehicle_id, stations[chosen.station_idx].station_id,
                   chosen.slot < 0 ? 0 : chosen.slot, round2(chosen.cost)};
  }

  return result;
}
