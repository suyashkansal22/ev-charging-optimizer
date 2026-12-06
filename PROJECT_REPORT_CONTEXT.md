# Project Report Context: EV Smart Charging & Grid Optimisation Coordinator

> Source of truth for writing the project report. All before/after numbers come from one 30-day
> simulation run (1–30 June 2024, Chandigarh), stored in `demo/results/results.json`.
> Reproduce with `cd demo && npm run results`.
> **These are simulation results, not field measurements.** The model is driven by real weather and
> real Indian household-load data (see §5). Everything else is simulated or assumed, and labelled as such in §4.

---

## 1. What the project is and what problem it solves

**Project.** A grid-aware coordinator for public EV charging on a low-voltage (LV) distribution network.
It decides which station each car goes to, when it charges, and at what power. It keeps every
distribution transformer (DT), LT feeder and 11 kV feeder inside its electrical limits.

**Problem (electrical).** In a planned Indian city (Chandigarh model: 2 × 33/11 kV substations,
4 × 11 kV feeders, 8 DTs of 400–1000 kVA, 8 public DC stations with 46 × 60 kW chargers, plus
home 2W/3W charging), uncoordinated evening charging coincides with the summer household peak:

- DTs run at **up to 140.5 % of kVA rating** (worst phase **149 %** of rated current).
- Winding hot-spot reaches **144.9 °C**, beyond the IEC 60076-7 long-time emergency limit of 140 °C.
- The worst DT's insulation ages **4.95× faster than normal** (119 h of life used per day).
- The end-of-line LT voltage falls to **216.4 V**, at the edge of the CEA −6 % limit (216.2 V).
- Single-phase 2W/3W chargers and unequal wiring unbalance the phases. Neutral current reaches **45 % of the phase rating**.
- Non-linear loads push current distortion (TDD) to **15 %**, above IEEE 519's 8 %.
- Stations exceed their contract demand on 213 of 240 station-days, and **3.3 % of drivers can't charge**.

EV charging is flexible in time and power, so shifting and throttling it fixes most of this without
new copper.

---

## 2. Methodology

Time step is 1 minute over 30 days. The same charge requests are played through two policies:
**Before** (nearest station, full power) and **After** (our coordinator).

| Model | What it does | Standard / basis |
|---|---|---|
| **LV phasor load flow** | Per-phase complex currents from each load group's P and Q. DT series impedance comes from Z% (X) and copper loss (R). LT feeders use distributed load lumped at L/2. V_end = V_bus − I_ph·Z_ph − I_N·Z_N. 11 kV voltage at the DT is fed back each minute. | Distribution feeder practice |
| **Voltage limits** | Statutory band 216.2–243.8 V (±6 %). Controller planning margin 218.5 V (−5 %). | CEA supply regulations; ANSI C84.1 Range A |
| **Voltage unbalance (VUF)** | Symmetrical components at feeder end: VUF = \|V₂\|/\|V₁\|. Limit 2 %. | IEC 61000-2-2 / EN 50160 |
| **Neutral current** | Phasor sum of phase currents, plus triplen (3rd) harmonics added arithmetically. | — |
| **Harmonics** | Spectra (3, 5, 7, 11, 13) per load group: homes, 2W/3W chargers, DC chargers. Groups combine root-sum-square; DC charger harmonics scale with part load. Outputs THDi, TDD against rated current, and THDv = Σ(I_h·h·X_t)/V. | IEEE 519-2022 (screening at DT LV bus) |
| **Harmonic derating** | Harmonic loss factor F_HL = Σ(I_h²h²)/ΣI_h², with P_EC-R = 0.1. Max current I_max = √((1+P_EC)/(1+F_HL·P_EC)). The harmonic heating feeds the thermal model. | IEEE C57.110 |
| **Transformer thermal** | ONAN top-oil rise (Δθ_or 55 K, R 5, x 0.8, τ_o 180 min) and hot-spot gradient (H·g_r 25.3 K, y 1.6), driven by **real hourly ambient temperature**. Ageing V = 2^((θ_h − 98)/6). | IEC 60076-7 |
| **Protection** | gG HRC fuse per phase, In = DT rated current, inverse-time I²t model. Never blows at 1.25 In; blows within 60 min at 1.6 In. | IEC 60269 |
| **Losses** | DT: P₀ + P_k·K_eff², including harmonics. LT feeders: I²R/3 for phases and neutral. Station cable, 11 kV feeder, charger conversion and standby, battery I²R. | — |
| **Charger η(P)** | Loss = 0.4 + 0.025P + 0.00025P² kW, so η is 95.5 % at 30–60 kW, 93.7 % at 10 kW and 90 % at 5 kW. Min stable output 5 kW. Leading filter kvar at light load. Ambient derating above 40 °C. | Typical 60 kW CCS2 datasheets |
| **Battery** | OCV(SoC) curves for LFP and NMC; R(T, SoH) with Arrhenius temperature dependence; BMS current taper above 55 % SoC (CC-CV) plus a CV voltage limit; charger 150 A cap. Lumped pack thermal model with chiller (COP falls with ambient); BMS heat derate above 45 °C. Degradation cost from equivalent cycles × C-rate factor × 2^((T−25)/10). | Equivalent-circuit model |
| **Driving energy** | kWh/km rises 1.2 %/°C above 25 °C (AC load). Drive to station reduces arrival SoC. | — |
| **11 kV feeder / substation** | Feeder current vs 300 A ampacity; ΔV = (PR + QX)·L/V²; background load of the other DTs on each feeder; substation loading against 20 MVA. | — |
| **Coordinator constraints (After)** | Per DT: kVA ≤ 90 % × thermal guard (cap cut when hot-spot > 95 °C) × harmonic derating. **Phase-aware**: balanced station load must fit under the worst phase. Voltage loop cuts EV power when V_end < 218.5 V. 11 kV feeder ≤ 95 % ampacity, shared pro-rata. Cabinet limit. Urgency-ordered allocation in 1 kW steps; < 5 kW means pause. Flexible cars shifted to 22:00–02:00 slots. Smart 2W/3W scheduled to the least-loaded phase and hour. | — |
| **Realism: telemetry delay** | Controller sees DT load **2 minutes late** (meter 1 min + OCPP SetChargingProfile 1 min). | OCPP 2.0.1 |
| **Realism: OCPP command failures** | **2 % of station-minutes** lose the command. Chargers hold their last setpoint, and a newly plugged car starts at full power. | — |

---

## 3. System design (brief)

- **C++17 optimisation engine** (`engine/`, pybind11): urgency-ordered greedy assignment of (station, time slot) under reachability, charger, transformer-headroom and time constraints. Deterministic, O(N·M·S).
- **FastAPI service** (`api/`) with PostgreSQL and Redis. It is the single switchboard: charge requests in, engine call, assignments and live state out. Charger control is via OCPP 2.0.1.
- **Simulator** (`simulator/` SimPy + scikit-learn price forecaster; `demo/src/sim/` minute-level electrical city model used for all results here).
- **Dashboards** (`dashboard/`, `user-dashboard-app/`, `demo/`): operator grid map (DT loading, voltage, hot-spot) and driver app.
- All components share one data contract (`contracts/schemas.md`).

---

## 4. Parameters

**REAL** = fetched from a public dataset. **SIMULATED** = generated by the model. **ASSUMED** = engineering value chosen by us (typical or catalogue). **STANDARD** = taken from a standard.

| Parameter | Value | Type |
|---|---|---|
| Ambient temperature, hourly, 31 May – 2 Jul 2024, Chandigarh | 23.8–43.6 °C, mean 33.5 °C | **REAL** (Open-Meteo ERA5) |
| Global horizontal irradiance, hourly | fetched, not yet used (solar = future scope) | **REAL** (Open-Meteo) |
| Residential load shape, 96 × 15-min blocks | 36 UP homes, May–June weekdays 2019–2020; mean 0.247 kW, peak 0.322 kW at ~23:00 | **REAL** (Prayas eMARC) |
| Day-to-day cooling-load swing | driven by real daily mean temperature, sensitivity +1.2 %/°C | REAL input, ASSUMED sensitivity |
| Commercial / institutional / industrial load shapes | typical Indian profiles | ASSUMED |
| Load power factor by area | res 0.92, com 0.90, inst 0.92, ind 0.85 | ASSUMED |
| DT ratings and peak base load | 400/500/630/1000 kVA; 65–76 % of rating | ASSUMED |
| DT impedance | 4.5 % (≤ 630 kVA), 5.0 % (1000 kVA) | ASSUMED |
| DT losses P₀ / P_k (kW) | 400: 0.8/4.6 · 500: 0.95/5.5 · 630: 1.1/6.5 · 1000: 1.6/10 | ASSUMED (in line with IS 1180 levels) |
| DT tap / no-load voltage | −2.5 % → 243.8 V L-N | ASSUMED |
| IEC thermal constants | Δθ_or 55 K, H·g_r 25.3 K, R 5, x 0.8, y 1.6, τ_o 180 min | STANDARD (IEC 60076-7 ONAN) |
| LT cable | 3.5c 150 mm² Al XLPE: R 0.25, X 0.072 Ω/km; neutral 70 mm² R 0.52 Ω/km; 3–5 feeders of 0.30–0.45 km | ASSUMED |
| Phase share of household load | e.g. 0.37/0.33/0.30 (per DT) | ASSUMED |
| Station supply cable | 2 × 3.5c 300 mm² Al, 60 m | ASSUMED |
| 11 kV feeder | 3c 300 mm² Al XLPE, R 0.13, X 0.095 Ω/km, ampacity 300 A, 4 km; DTs at 2.5 km; background load sized to 78 % of ampacity | ASSUMED |
| Substations | 2 × 20 MVA, plus two other feeders each at 65 % | ASSUMED |
| Harmonic spectra (% of fundamental, h = 3/5/7/11/13) | homes 12/8/5/2/1.5; industry 2/12/7/4/3; DC charger 0/3/2/1.2/1; 2W/3W charger 45/25/12/5/4 | ASSUMED (literature-typical) |
| Eddy-loss factor P_EC-R | 0.10 | ASSUMED |
| Fuse | gG, In = DT rated current; 1.25 In non-fusing; 1.6 In blows in 60 min | STANDARD-based (IEC 60269) |
| DC charger | 60 kW, 150 A, 150–1000 V; min 5 kW; standby 0.15 kW; filter 0.8 kvar; full power to 40 °C, then −2.5 %/°C (floor 75 %) | ASSUMED |
| Cabinet limit / contract demand | 75 % / 60 % of connector sum | ASSUMED |
| Car packs | 30 kWh LFP 100s, 40 kWh LFP 110s, 50 kWh NMC 96s, 60 kWh NMC 108s; R₂₅ 0.08–0.12 Ω; I_max 100–200 A | ASSUMED |
| OCV curves, cell V_max | LFP 3.0–3.45 V (max 3.65); NMC 3.3–4.18 V (max 4.2) | ASSUMED |
| Cycle life to 80 % SoH; pack cost | LFP 3500, NMC 2000; ₹9,000/kWh | ASSUMED |
| Urban consumption | 0.11–0.17 kWh/km, +8 % stop-go, +1.2 %/°C above 25 °C | ASSUMED |
| Fleet SoH | N(0.93, 0.035), clipped 0.82–1.0 | SIMULATED |
| 4W charge requests | 640 weekday / 580 weekend (avg 619/day); class mix 35/35/18/12 % | SIMULATED |
| Arrival SoC, target SoC, deadlines, patience | 10–42 %; 80 % (85 % of cars) / 90 / 100 %; urgent/flexible/overnight | SIMULATED |
| 2W/3W chargers | 6–40 per DT; 2W 0.75 kW, 3W 1.8 kW, single-phase; plug-in ~20:30 / 22:00; 60 % smart | SIMULATED / ASSUMED |
| Drivers following the app | 85 % | ASSUMED |
| Public charging tariff (₹/kWh) | night 14 / day 18 / peak 22 | ASSUMED (to be replaced by JERC/CPO data) |
| Controller limits | DT ≤ 90 % kVA; feeder ≤ 95 %; voltage loop at 218.5 V | Design choice |
| Telemetry delay; OCPP failure rate | 2 min; 2 % of station-minutes | ASSUMED |

---

## 5. Data sources

**Used in the model**
- Open-Meteo Historical Weather API (ERA5), Chandigarh 30.73 N 76.78 E, CC BY 4.0: https://open-meteo.com/en/docs/historical-weather-api
- Prayas (Energy Group) eMARC, "eMARC load blocks.csv", Harvard Dataverse, doi:10.7910/DVN/YJ5SP1: https://doi.org/10.7910/DVN/YJ5SP1
- Standards: IEC 60076-7, IEEE C57.110, IEEE 519-2022, IEC 61000-2-2, IEC 60269, CEA supply regulations (±6 % LV), IEC 61851 / IS 17017, OCPP 2.0.1.

**Planned / not yet fetched** (marked as gaps, not used)
- **IEX** Day-Ahead / Real-Time market clearing prices, 15-min, from Apr 2022. The site blocks scripted access, so use its Excel export: https://www.iexindia.com/market-data/day-ahead-market/market-snapshot
- **Vahan** Chandigarh EV registrations by class (2W/3W/4W mix): https://dataful.in/datasets/18354
- **INL EV Profile Capture** / KIT charging curves, to calibrate the CC-CV taper: https://www.osti.gov/dataexplorer/biblio/dataset/2574505
- **MIT–Toyota (Severson), NASA PCoE, CALCE** battery cycling data, to fit the degradation model: https://calce.umd.edu/data
- JERC tariff order for CPDL 2025-26 (real EV and time-of-day tariff); Open Charge Map (real station locations); CPDL DT nameplate and metering data.

---

## 6. Before / after results (30 days, 1–30 June 2024)

### 6.1 Grid: transformers

| Metric | Before | After | Change |
|---|---|---|---|
| Worst DT peak loading, kVA (avg of daily max) | 133.5 % | 93.3 % | −40 pts |
| Worst DT peak loading, 30-day max | 140.5 % | 106.1 % (brief, lost OCPP command) | −34 pts |
| Worst phase current, % rated | 149.2 % | 108.9 % | −40 pts |
| Overload (> 100 % kVA), hours/day, all DTs | 17.9 | < 0.01 | ≈ −100 % |
| Above 90 % kVA, hours/day, all DTs | 29.5 | 0.03 | −99.9 % |
| Hot-spot, 30-day max | 144.9 °C | 100.0 °C | −44.9 °C |
| Hot-spot, avg of daily max | 133.7 °C | 97.4 °C | −36.3 °C |
| Top-oil, 30-day max | 101.9 °C | 82.7 °C | −19.2 °C |
| Worst relative ageing rate (1.0 = normal) | 4.95 | 0.38 | −92 % |
| Insulation life used, worst DT (T1) | 118.8 h/day | 8.9 h/day | −92.5 % |
| Fuse operations (30 days) | 0 | 0 | — (overload is slow-thermal, below fusing current) |
| Displacement / true PF at peak, worst DT (T7, industrial) | 0.905 / 0.899 | 0.903 / 0.896 | unchanged |

**Per DT: 30-day max loading / max hot-spot / life used (h per day) / min end-of-line voltage**

| DT | Before | After |
|---|---|---|
| T1 Sec 22 (630 kVA) | 140.5 % / 144.9 °C / 118.8 / 217.5 V | 94.3 % / 98.4 °C / 8.9 / 220.6 V |
| T2 Sec 35 (500) | 134.9 % / 137.2 / 70.0 / 223.0 | 106.1 % / 99.2 / 9.1 / 224.7 |
| T3 Sec 17 (630) | 116.5 % / 124.3 / 24.3 / 225.5 | 94.2 % / 99.6 / 8.3 / 226.6 |
| T4 Sec 34 (400) | 128.6 % / 135.3 / 30.6 / 216.4 | 97.4 % / 97.6 / 6.8 / 219.8 |
| T5 Sec 8 (400) | 124.0 % / 122.8 / 14.8 / 223.5 | 96.4 % / 97.7 / 7.2 / 225.6 |
| T6 Sec 26 (1000) | 91.4 % / 102.2 / 1.9 / 226.7 | 87.7 % / 99.0 / 2.1 / 226.7 |
| T7 Industrial (1000) | 94.0 % / 103.6 / 3.0 / 224.2 | 89.8 % / 100.0 / 3.2 / 224.3 |
| T8 Sec 37 (400) | 119.1 % / 122.2 / 12.8 / 219.7 | 98.2 % / 97.2 / 5.5 / 221.6 |

### 6.2 Grid: voltage, unbalance, harmonics

| Metric | Before | After |
|---|---|---|
| Lowest end-of-line voltage, avg of daily min / 30-day min | 219.5 / 216.4 V | 221.6 / 219.8 V |
| Hours/day below 218.5 V (−5 %), all DTs | 0.12 | 0.00 |
| Hours/day below 216.2 V (CEA −6 %) | 0.00 | 0.00 |
| Lowest DT LV bus voltage | 232.0 V | 233.6 V |
| Highest DT bus voltage (limit 243.8 V) | 242.1 V | 242.1 V |
| Max VUF (limit 2 %) | 0.70 % | 0.57 % |
| Max DT neutral current | 367 A (T1); 44.5 % of phase rating (T4) | 321 A (T1); 37.9 % (T4) |
| Max LT-feeder neutral current | 91.7 A | 80.4 A |
| Lowest charging-station bus voltage | 230.2 V | 232.5 V |
| Max THDi at DT | 15.5 % | 16.4 % |
| Max TDD at DT (IEEE 519 limit 8 %) | 15.1 % | 14.3 % |
| Max THDv at DT bus (limit 8 %) | 3.65 % | 3.65 % |
| Harmonic loss factor F_HL (max) / derating | 1.91 / 0.961 pu | 1.91 / 0.961 pu |

### 6.3 Grid: network, load shape, losses (per day)

| Metric | Before | After |
|---|---|---|
| City peak (8 DTs) | 3.91 MW / 4.07 MVA | 3.48 MW / 3.69 MVA (−11 % / −9 %) |
| EV station peak | 1.75 MW | 1.26 MW (−28 %) |
| 2W/3W charging peak | 181 kW | 133 kW (−26 %) |
| Load factor / peak-to-average ratio | 0.704 / 1.423 | 0.799 / 1.253 |
| Worst 11 kV feeder peak (% ampacity) | 92.7 % (S-1) | 85.6 % |
| Feeders S-1 / N-1 / S-2 / N-2 | 92.7 / 86.5 / 88.4 / 85.5 % | 85.2 / 83.3 / 85.2 / 85.6 % |
| Lowest 11 kV voltage at DTs | 0.983 pu | 0.984 pu |
| Substation peak N / S (of 20 MVA) | 85.3 / 88.2 % | 84.9 / 85.8 % |
| Transformer losses (no-load 210 kWh) | 766 kWh | 733 kWh (−4.2 %) |
| LT feeder losses | 977 kWh | 973 kWh (−0.4 %) |
| Station cable losses | 55.2 kWh | 51.8 kWh |
| 11 kV feeder losses (whole feeders) | 2357 kWh | 2334 kWh |
| Network loss (DT + LT + cable) / energy at DTs | 2.72 % | 2.64 % |
| Energy through the 8 DTs | 66.1 MWh | 66.7 MWh |

### 6.4 Charging stations

| Metric | Before | After |
|---|---|---|
| Cars charged / requests per day | 598.7 / 619 | 619 / 619 |
| Could not charge | 20.3/day (3.3 %) | 0 |
| DC energy delivered | 13.57 MWh/day | 14.12 MWh/day (+4.1 %) |
| Charger efficiency (energy-weighted) | 95.55 % | 95.52 % |
| Charger conversion losses / standby | 632 / 166 kWh/day | 662 / 166 kWh/day |
| Station-days above contract demand (of 240) | 213 | 146 (−31 %) |
| Worst 30-min max demand | 362 kVA (Sec 22, contract 288) | 362 kVA (Industrial, contract 288) |
| Cabinet-limited hours/day (all) | 6.9 | 4.6 |
| Charger heat-derating hours/day (all) | 6.5 | 7.5 |
| Station-minutes with lost OCPP command | 0 | 1.98 % |
| Avg wait / evening wait (5–10 PM) | 8.0 / 14.3 min | 4.3 / 5.9 min |
| Longest wait per day (avg) | 67 min | 100 min |
| Ready on time | 96.5 % | 98.9 % |
| Charging moved to night slots | 0 % | 18.7 % |
| Avg bill per charge / ₹ per kWh | ₹431 / 19.02 | ₹405 / 17.83 (−6 %) |

### 6.5 Vehicles (per charged session)

| Metric | Before | After |
|---|---|---|
| Session length | 36.4 min | 48.9 min |
| Average DC power | 37.4 kW | 27.9 kW |
| Share of time in taper (> 55 % SoC) | 57 % | 50 % |
| Share of time power-limited by coordinator | 0 % | 31 % |
| Paused minutes (setpoint < 5 kW) | 0 | 10.3 min |
| Battery charging efficiency | 95.2 % | 95.3 % |
| Max pack temperature, avg / max | 40.1 / 48.3 °C | 39.3 / 48.6 °C |
| Time BMS-derated for heat | 1.6 % | 1.6 % |
| Chiller energy | 0.43 kWh | 0.40 kWh |
| Battery degradation cost | ₹107.8 | ₹102.9 (−4.5 %) |
| Battery I²R losses (fleet, per day) | 392 kWh | 402 kWh |
| Driving consumption | 0.160 kWh/km | 0.159 kWh/km |
| Extra distance / energy to reach station | 0 km / 0.16 kWh | 0.61 km / 0.26 kWh |

---

## 7. What is not fully fixed

- **Harmonics.** TDD stays at 14.3 %, above IEEE 519's 8 %. It is dominated by household non-linear loads, not chargers. THDi even rises slightly (15.5 → 16.4 %) because EV fundamental current falls. F_HL and derating are unchanged. Comparing IEEE 519 at the DT LV bus is a screening check.
- **Contract demand.** 146 station-days still exceed contract demand (from 213). Sector 17, Sector 26 and Industrial exceed it every day.
- **Longer sessions.** Sessions run 36 → 49 min. Cars are power-limited 31 % of the time and paused 10.3 min per session, because the 5 kW minimum makes throttling discrete. The longest daily wait rises (67 → 100 min).
- **LT losses barely change** (−0.4 %), because night shifting lands in the real ~23:00 summer household peak. Battery and charger losses rise slightly because more energy is delivered at lower power.
- **Rare transformer overshoots.** Lost OCPP commands (2 % of station-minutes) briefly push T2 to 106 % kVA and one phase to 109 %. These are short and thermally harmless (hot-spot ≤ 100 °C), but they are not zero.
- **Unchanged by design.** Power factor at peak (~0.90 industrial DT) and the 11 kV feeder N-2 (85.6 %) stay the same. Hot-spot still slightly exceeds the 98 °C reference (max 100 °C).
- Roughly 80 % of the electrical problems are removed (thermal, overload, voltage, peak, feeder headroom); the rest need the future work in §9.

---

## 8. Benefits for each stakeholder

- **Utility / DISCOM.** DT overload falls from 17.9 h/day to ~0; hot-spot from 145 to 100 °C; insulation ageing −92 %, which defers DT replacement. City peak −11 % (−0.43 MW), EV peak −28 %. Load factor 0.70 → 0.80. Feeder headroom +7 pts. End-of-line voltage +3.4 V. Neutral current −12 %. DT losses −4 %.
- **Charge point operator (CPO).** Serves +20 cars/day (+3.4 %) and +0.55 MWh/day. Contract-demand exceedance −31 %. Higher utilisation at under-used sites (Industrial 15 → 30 %). Fewer cabinet-limit events.
- **EV driver.** Nobody turned away (3.3 % → 0). Average wait 8.0 → 4.3 min, evening wait 14.3 → 5.9 min. On time 96.5 → 98.9 %. ₹26 cheaper per charge. Battery degradation −4.5 %. The cost is about 12 min longer sessions and 0.6 km extra driving.

---

## 9. Future scope

- **OpenDSS** three-phase unbalanced load flow on a real CPDL feeder (or the IEEE European LV test feeder) to validate the phasor model, including harmonic power flow.
- **V2G**: bidirectional ISO 15118-20 chargers, discharge limits and round-trip efficiency. V2G pays only when p_sell > (p_buy + degradation)/η_rt.
- **Rooftop solar**: irradiance is already fetched (Open-Meteo GHI). Model midday reverse flow and overvoltage, and soak up solar with daytime charging.
- **Hosting capacity**: maximum EVs per DT and feeder before the first limit violation, before vs after (Monte Carlo).
- **IEX price integration**: train the price forecaster on real DAM/RTM 15-min prices, and use the JERC CPDL time-of-day tariff.
- **Reactive support** from chargers (Volt-VAR, IEEE 1547) and active harmonic filtering, to address the residual PF and TDD.
- Calibrate taper curves (INL/KIT) and degradation (MIT/NASA/CALCE); use the real Vahan fleet mix.
