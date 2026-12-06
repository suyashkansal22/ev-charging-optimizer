# Electrical engineering model — what the project now considers

This is the summary for the project report: every electrical factor the system models,
where each value comes from, how it is verified, and the headline results. Code paths are
given so each claim can be checked.

## 1. Transformers are limited in kVA, with power factor

*Code:* `api/app/grid/power.py`, `engine/src/optimizer.cpp` · *Commit:* `b344730`

- A transformer heats with its **current**, which follows **apparent power**
  S = √(P² + Q²), Q = P·tan(cos⁻¹ pf). The engine keeps
  √((P_base + P_EV)² + (Q_base + Q_EV)²) ≤ kVA rating **in every time slot**. The
  headroom is solved exactly from a quadratic.
- Power factor per load: homes and shops 0.88–0.95, EV chargers 0.98–0.99 (active PFC).
- Seed network uses **IS 1180 standard ratings** (400 / 250 / 400 kVA). The 2 × 150 kW
  fast-charging hub has a **dedicated transformer**, as utilities require for large DC loads.
- *Verified:* unity-pf kVA mode gives identical results to the kW rule. The C++ checker
  independently recomputes P, Q and kVA for every slot.

## 2. Transformer temperature and insulation ageing (IEC 60076-7 / IS 2026-7)

*Code:* `api/app/grid/thermal.py` · *Commit:* `6bde936`

- Loading guide for oil-immersed transformers, **IEC 60076-7:2005 = IS 2026 (Part 7):2009**:
  Annex C difference equations for **top-oil** and **winding hot-spot** temperature,
  **relative ageing rate** V = 2^((θh − 98)/6) (doubles every 6 K above 98 °C), and
  **loss of life** L = Σ V·Δt.
- Parameters: the standard's distribution-transformer ONAN column (x = 0.8, y = 1.6,
  τo = 180 min, τw = 4 min, k11/k21/k22 = 1/1/2) with **IS 1180 temperature rises**
  (40 K top-oil / 45 K winding for ≥ 250 kVA; 35 K / 40 K up to 200 kVA). The loss ratio R
  comes from IS 1180's maximum losses at 50 % and 100 % load.
- **Weather-dependent rating:** live Chandigarh temperature sets each transformer's
  thermal limit, i.e. the load that keeps the hot spot at 98 °C (normal ageing). A 400 kVA
  IS 1180 unit keeps full rating up to ≈ 43.7 °C ambient and is derated above that.
- Limits checked (IEC 60076-7 Table 4, distribution, normal cyclic loading):
  1.5 pu current, 120 °C hot spot, 105 °C top oil.
- *Verified against the standard itself:* reproduces the worked example in Annex C.5
  (41 steps of a 2 h overload) to within **0.05 °C**, and its loss of life to **8 850.7 vs
  8 851 min**. Also reproduces the ageing-rate table (Table 2).

## 3. How batteries really charge

*Code:* `api/app/grid/charging.py` (+ C++ twin) · *Commit:* `3786a7f`

- **CC-CV taper:** full power up to 80 % state of charge, then falling linearly to 10 % of
  full power at 100 %. Closed-form time and state-of-charge formulas.
- **Charger efficiency 95 %:** the transformer supplies battery power / 0.95.
- The engine reserves the true grid draw in each slot of a session. The C++ checker
  re-derives it by numerical integration, an independent method.

## 4. Voltages and losses on the LV network (load flow)

*Code:* `api/app/grid/feeder.py`, `data/grid/lv_network.json` · *Commit:* `894240c`

- **Backward/forward sweep load flow** (the standard method for radial distribution
  feeders) in per unit, constant-power loads.
- Network behind each transformer: 11 kV source → transformer impedance (IS 1180: 4.5 %,
  R from copper loss, X = √(Z² − R²)) → 400 V bus → four 95 mm² ABC house feeders
  (8 × 40 m) + a dedicated 240 mm² XLPE cable to each station.
- Reports node voltages against **±6 % of the declared 400 V** (0.94–1.06 pu), plus
  transformer (core + copper) and line losses.
- Shows that EV charging lowers the **neighbours'** voltage through the shared transformer
  impedance.
- *Verified:* exact two-bus closed form, power balance (source = loads + losses), copper
  loss = Pk·K².

## 5. A full day: naive vs smart charging

*Code:* `scripts/grid_study.py` · *Results:* `results/grid_study/README.md` (all tables),
`summary.json`, minute-by-minute CSVs per scenario and policy.

Real inputs: hourly Chandigarh temperature for 12 Jun 2024 (26.7–43.3 °C) and
11 Dec 2024 (9.0–20.0 °C) from Open-Meteo; the Grid-India demand shape and its heat
sensitivity; Indian EV battery sizes, DC limits and sales mix; IS 1180 data. Assumed: 110
cars/day, arrival pattern, transformers' peak loading, an illustrative ToD tariff
structured per the 2023 Consumer Rights Amendment Rules.

**Summer day, 110 cars** (`results/grid_study/README.md`):

| | no EVs | naive | smart |
|---|---:|---:|---:|
| TX-A peak loading | 0.90 pu | **1.51 pu** (604 kVA on 400) | **0.997 pu** |
| TX-A minutes over nameplate | 0 | **648** | **0** |
| TX-A hottest hot spot | 87 °C | **120 °C** | **92 °C** |
| TX-A insulation ageing vs normal | 0.13× | **1.72×** | **0.21×** |
| TX-B minutes over nameplate | 0 | 496 | 0 |
| Lowest house voltage (TX-A) | 0.960 pu | 0.949 pu | 0.958 pu |
| TX-A transformer losses | 65.8 kWh | 93.5 kWh | 73.0 kWh |
| Mean driver wait | – | **4 min** | **95 min** |

**Winter day:** naive spends 387 min over nameplate on TX-A (peak 1.32 pu), smart 0
(peak 0.99 pu); mean wait 4 min vs 59 min.

**Sensitivity (summer):** at 70 / 110 / 150 cars a day, naive is over the thermal limit
for 557 / 648 / 771 min and reaches 114 / 120 / 123 °C hot spot; smart stays at 0 min and
≈ 92 °C in all three.

### Honest reading of the results

- Smart charging **never exceeds any transformer's kVA or thermal limit**, and cuts the
  day's insulation ageing on the busiest transformer about 8× in summer.
- It does this by **moving cars** (to the dedicated hub, TX-C) and **making them wait**.
  The longer wait is the price of not overloading the grid; it also includes the 20 min
  the plan looks ahead. More chargers on the hub, or a longer planning horizon, would
  reduce it.
- In winter the transformers are cool anyway, so ageing is negligible under both policies.
  Smart charging runs them closer to (but never above) their rating for longer, so its
  ageing on TX-B is slightly higher (0.008× vs 0.007× normal), still far below normal.
- Voltages stay inside ±6 % in every case on this network. The binding limit here is the
  **transformer**, not voltage.

## 6. Data sources

| What | Source |
|---|---|
| Transformer thermal model, ageing, loading limits | IEC 60076-7:2005 = IS 2026 (Part 7):2009 |
| Ratings, impedance, losses, temperature rises | IS 1180 (Part 1), via BIS overview (`data/grid/is1180_distribution_transformers.json`) |
| ToD tariff structure | Electricity (Rights of Consumers) Amendment Rules, 2023 |
| LV voltage band (±6 %), declared 400 V | IE Rules 1956 rule 54; state supply codes |
| Conductor resistances | IS 8130 (95 mm² and 240 mm² Al) |
| Hourly temperature, design days | Open-Meteo archive (`data/weather/chandigarh_design_days.json`) |
| Demand shape and heat sensitivity | Grid-India via Mendeley Data |

## 7. Limitations (for the report)

- Transformer ratings, peak loading, the LV layout, the EV arrival pattern and the tariff
  level are assumptions; no utility transformer data is public.
- The baseline uses the all-India demand shape; a single residential transformer has a
  sharper evening peak. The study assumes the baseline per slot is known (no forecast
  error); an ML load forecaster is future work.
- Balanced three-phase load flow: phase imbalance from single-phase chargers and harmonics
  from DC chargers are discussed, not modelled.
- Not yet done: MATLAB cross-validation, and running the full Docker demo plus CI on the
  last three commits (see "Status" below).

## Status

- Commits `b344730` and `6bde936` passed the full test suite and the Docker demo check
  before they were pushed.
- Commits `3786a7f` (charging), `894240c` (load flow) and the study commit were pushed
  under time pressure. Their unit tests ran in a CI-equivalent container; the full Docker
  demo boot was **not yet re-run** for them. Run `docker compose up --build` and
  `python scripts/smoke_test.py` before the next demo.
