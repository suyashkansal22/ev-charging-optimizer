# How It All Works: the whole project in plain words

This guide explains the project from the beginning, without jargon. It covers what we
built, how it lines up with the report we submitted, where every number comes from,
which data is real and which is made up, how the power-system simulation works minute
by minute, and what you are looking at in the demo.

Everything here was checked against the code on `main` (6 December 2026). Where the
report and the code disagree, it says so.

How to use this guide:

- Read Parts 1–3 first. They give you the basic ideas and the city we built.
- Part 4 is about data: what is real, what we chose, what the computer made up.
- Parts 5–7 are the simulation itself, step by step.
- Part 8 maps every number and figure in the report to where it comes from.
- Part 9 is the honest checklist: report vs what is actually built.
- Part 10 walks you through the demo, screen by screen.
- Part 11 is the list of things to fix.

---

## Part 1. The story in one page

**The problem.** In a city, electricity reaches homes through a chain:

1. The state grid brings power at very high voltage.
2. A **substation** lowers it to **11,000 volts (11 kV)** and sends it down underground
   cables called **feeders**.
3. In each neighbourhood, a **distribution transformer** (we call it a **DT**) lowers it
   again to **415 volts** (230 volts between one wire and the neutral, which is what a
   house plug gets). One DT feeds a few hundred homes and shops.

A public fast charger for cars takes **60 kW**, roughly what **150–200 homes** use at
night in summer. So when a charging station is connected to the same DT as the homes,
and everyone comes home in the evening, switches on the AC and plugs in their car at the
same time, the DT is asked to give more than it was built for. It gets **overloaded**.

An overloaded DT does not usually explode or switch off. The damage is silent:

- it gets **hot inside**, and heat slowly destroys the paper insulation in its windings,
  so it wears out years early;
- the **voltage drops** at the far end of the street;
- if the overload is big and long enough, its **fuse blows** and the area goes dark.

**Our idea.** Charging a car is flexible. A car parked for an hour does not need full
power for the whole hour, and many drivers don't need the car until morning. So instead
of buying bigger transformers, we build a **coordinator**: software that decides

- **which station** each car should go to,
- **when** it should charge, and
- **how fast** each charger should run, minute by minute,

so that no transformer goes above **90 % of its rating**.

**How we tested it.** We don't have a real city's data, so we built a **simulation**: a
model of a Chandigarh-like city with 2 substations, 4 feeders, 8 transformers, 8
charging stations and about 1,300 homes, shops and factories. We ran **30 days** (1–30
June 2024), minute by minute, **twice**, with exactly the same cars:

- **"Before"** (also called "without our system"): every driver goes to the nearest
  station and charges at full power. This is how it works today.
- **"After"** (also called "with our system"): our coordinator is in charge.

Then we compared the two. That comparison is Chapter 6 of the report and the demo's
results page.

**The main results** (all from the simulation):

| What | Before | After |
|---|---|---|
| Worst transformer load (single worst minute in 30 days) | 140.5 % | 106.1 % |
| Hours per day transformers spend overloaded (all 8 added together) | 17.9 h | almost 0 |
| Hottest point inside a transformer | 144.9 °C | 100.0 °C |
| How fast the worst transformer's insulation wears out | 4.95× normal | 0.38× normal |
| Drivers who could not charge | 3.3 % | 0 % |
| Evening waiting time | 14.3 min | 5.9 min |

---

## Part 2. The electrical ideas you need (no jargon)

Read this once and everything later will make sense.

**Voltage (V)** is the "pressure" pushing electricity. Indian houses get 230 V. The
rules (CEA) say it must stay between **216.2 V and 243.8 V** (230 V ± 6 %). Our
coordinator aims to keep it above **218.5 V** (−5 %), to leave a safety margin.

**Current (A)** is how much electricity flows. Wires and transformers heat up because
of current. Twice the current gives **four times** the heat.

**Power (kW)** is what does useful work: voltage × current, roughly.

**kVA ("apparent power")** is what the transformer actually has to carry. Some devices
(motors, ACs) draw extra current that does no useful work but still heats the wires.
That extra part is called **reactive power (kvar)**. The ratio of useful power to total
is the **power factor**. A power factor of 0.92 means that to deliver 92 kW, the
transformer carries 100 kVA. **Transformers are rated in kVA**, so that's what we use
to judge overload.

**Loading %** = what the transformer is carrying (kVA) ÷ its rating (kVA). 100 % is
full; above 100 % is overload.

**Three phases.** A DT has three live wires (phases R, Y, B) and one neutral. Houses are
single-phase, so each house hangs on one of the three. If more houses happen to be on R
than on B, the phases are **unbalanced**. Then:

- the heaviest phase overloads first, even if the total looks fine;
- current flows back in the **neutral** wire, which heats it;
- the three voltages become unequal. We measure that with the **voltage unbalance
  factor (VUF)**. The limit is **2 %**.

**Harmonics.** Electronics (LED bulbs, TVs, inverter ACs, phone chargers, cheap scooter
chargers) don't draw a smooth wave of current; they draw it in spiky pulses. A spiky
wave can be described as the normal 50 Hz wave plus extra waves at 150 Hz, 250 Hz,
350 Hz and so on (the 3rd, 5th, 7th… "harmonics"). They matter because:

- they add extra heating inside the transformer (more than plain current does);
- the 3rd harmonics from all three phases **add up** in the neutral instead of
  cancelling;
- they distort the voltage too.

We measure them with:

- **THDi**: how big the harmonics are compared with the normal current right now;
- **TDD**: how big they are compared with the transformer's **rated** current (the
  standard IEEE 519 uses this; limit 8 % for our case);
- **THDv**: how distorted the voltage is (limit 8 %).

**Heat and ageing.** Inside a transformer there is oil around the windings. As load
rises, the oil warms up slowly (over hours) and the winding warms up quickly (in
minutes). The hottest spot in the winding is the **hot-spot temperature**. The standard
**IEC 60076-7** says:

- at **98 °C** the insulation ages at the normal rate (1×);
- every **+6 °C doubles** the ageing rate. At 104 °C it's 2×, at 110 °C 4×, at 140 °C
  about 128×;
- **140 °C** is the most you should ever allow, even in an emergency.

We express ageing as **"hours of life used per day"**: 24 h/day is normal. If a
transformer uses 119 h/day, it is losing about five days of life every day.

**Fuse.** On the 415 V side, each DT has fuses. A fuse is a wire that melts when too
much current flows for too long. The type we model (gG) **never** melts at 1.25× its
rating and **does** melt within about an hour at 1.6×. In between, it depends on how
long the overload lasts.

**Losses.** Every wire and transformer wastes some energy as heat. A transformer wastes
a fixed amount just by being switched on (**no-load loss**) plus an amount that grows
with the square of the load (**load loss**).

**Per unit (pu).** Just a fraction of rated: 1.0 pu = 100 % of rating, 0.983 pu =
98.3 %.

---

## Part 3. The city we built

All of this is in `demo/src/sim/city.ts`. It is **modelled on Chandigarh**, but it is
not the real Chandigarh grid. The DT ratings, cables and station sizes are typical
values we chose. Sector names are real sector numbers, to make it feel familiar.

### The map

- 27 sectors in a 7 × 4 grid. Each block is 1.0 km east–west and 0.9 km north–south, so
  the city is 7 km × 3.6 km. The Industrial Area spans two blocks.
- Roads run along the block edges (like Chandigarh's sector roads). Two are named
  Madhya Marg and Dakshin Marg. Cars drive along roads, so driving distance is the "grid"
  distance, not a straight line.
- Each sector has a "demand" weight: how many charging requests start there. Sectors 17,
  22 and 35 have the most (2.2–2.6); outer sectors have 0.4–0.6.

### The power network (top to bottom)

```
State grid 66 kV
   ├── Substation North (66/11 kV, 20 MVA)
   │     ├── Feeder N-1 (11 kV) ── T3 Sector 17, T5 Sector 8   (+ other load on the feeder)
   │     └── Feeder N-2 (11 kV) ── T6 Sector 26, T7 Industrial (+ other load)
   └── Substation South (66/11 kV, 20 MVA)
         ├── Feeder S-1 (11 kV) ── T1 Sector 22, T2 Sector 35  (+ other load)
         └── Feeder S-2 (11 kV) ── T4 Sector 34, T8 Sector 37  (+ other load)
```

Each feeder also feeds other transformers we don't model one by one. We represent them
as one lump of **"background" load**, sized so that the feeder, without any EVs, peaks
at about 78 % of the cable's capacity. Each substation also has two more feeders we
don't model, assumed at 65 % of a feeder's capacity.

### The 8 transformers and their stations

| DT | Area | Rating | Load type | Homes/shops | Station | 2W/3W points | LT feeders × length | Phase split (R/Y/B) |
|---|---|---|---|---|---|---|---|---|
| T1 | Sector 22 | 630 kVA | Residential | 260 | 8 × 60 kW | 40 | 4 × 0.40 km | 37 / 33 / 30 % |
| T2 | Sector 35 | 500 kVA | Residential | 210 | 6 × 60 kW | 34 | 4 × 0.40 km | 35 / 31 / 34 % |
| T3 | Sector 17 | 630 kVA | Commercial | 180 | 6 × 60 kW | 12 | 4 × 0.30 km | 34 / 35 / 31 % |
| T4 | Sector 34 | 400 kVA | Residential | 170 | 4 × 60 kW | 30 | 3 × 0.45 km | 38 / 31 / 31 % |
| T5 | Sector 8 | 400 kVA | Residential | 160 | 4 × 60 kW | 26 | 3 × 0.42 km | 32 / 36 / 32 % |
| T6 | Sector 26 | 1000 kVA | Institutional | 120 | 6 × 60 kW | 10 | 5 × 0.30 km | 34 / 33 / 33 % |
| T7 | Industrial | 1000 kVA | Industrial | 40 | 8 × 60 kW | 6 | 5 × 0.35 km | 33 / 34 / 33 % |
| T8 | Sector 37 | 400 kVA | Residential | 150 | 4 × 60 kW | 26 | 3 × 0.45 km | 31 / 32 / 37 % |

Totals: **46 fast chargers**, **1,290 homes/shops/factories**, **184** two- and
three-wheeler charging points.

What the columns mean:

- **LT feeders × length:** a DT sends power out on several 415 V cables (LT feeders),
  each running down a street. T4 has 3 cables of 0.45 km, the longest, which is why T4
  has the worst voltage.
- **Phase split:** how the homes happen to be spread across the three phases. T4 has
  38 % on one phase, the most unequal, which is why T4 has the worst neutral current
  relative to its size.
- **Peak fraction:** each DT's normal (non-EV) load at its daily peak is set to 65–76 %
  of its rating (T1 76 %, T6 65 %). That's how busy the DT is before any car plugs in.

Each charging station also has:

- a **power cabinet** (the box that feeds all the chargers) that can give at most **75 %
  of the sum of its chargers** (for example 8 × 60 = 480 kW, so 360 kW). This is a real
  hardware limit, in both "before" and "after";
- a **contract demand** with the electricity company of **60 %** of the charger sum
  (288 kVA for 8 chargers). If the station's highest 30-minute average goes above that,
  it's "exceeding contract demand".

---

## Part 4. The data: real, chosen and made up

The report sorts every input into four types. Here's each one.

### 4.1 REAL data (downloaded from public sources)

Both datasets are pasted into `demo/src/sim/realdata.ts` as lists of numbers. The script
that downloaded and processed them is **not in the repo** (it's probably on Suyash's
machine). This is one of the gaps in Part 9.

**1) Outdoor temperature in Chandigarh, every hour.**

- **Source:** Open-Meteo Historical Weather API, which serves ERA5 reanalysis data from
  the European weather centre (ECMWF). ERA5 is a reconstruction of past weather from
  satellites and weather stations, very widely used. Licence CC BY 4.0.
- **Where:** 30.7333° N, 76.7794° E (Chandigarh). **When:** 31 May – 2 July 2024, hourly,
  792 values.
- **What the numbers look like (checked):** lowest 23.8 °C, highest 43.6 °C, average
  33.5 °C. On the replayed day, 11 June, it ran from 25.3 °C to 41.9 °C.
- **Where it's used:**
  1. **Transformer temperature.** The hot-spot is outdoor temperature plus the
     temperature rise from load, so a hotter day means a hotter transformer.
  2. **Charger derating.** Above 40 °C, chargers cut their own power by 2.5 % per °C (to
     protect themselves), down to 75 %.
  3. **Battery temperature and the battery's cooling chiller.**
  4. **Driving energy.** A car uses 1.2 % more energy per km for every °C above 25 °C
     (AC running).
  5. **Daily household load.** On hotter days homes use more (Part 4.2).
- **Also downloaded, not used yet:** sunlight (solar irradiance), kept for future solar
  work.

**2) How much electricity Indian homes use, through the day.**

- **Source:** Prayas (Energy Group), "eMARC" dataset (Electricity Monitoring and Analysis
  of Residential Consumption), published on Harvard Dataverse,
  doi:10.7910/DVN/YJ5SP1.
- **What we took:** the main meters of **36 households in Uttar Pradesh** (Kanpur rural,
  Gonda), **May–June weekdays of 2019 and 2020**, about 235,000 readings over 86 days. We
  averaged them into **96 numbers**: average power per house in each 15-minute block of
  the day.
- **What the numbers look like (checked):** average 0.247 kW per house; peak 0.322 kW at
  **23:00**; lowest 0.154 kW at 10:45.
- **Why the 23:00 peak matters:** in summer, homes peak late at night because of
  coolers and ACs. A simple "charge everyone at night" rule would therefore pile EV load
  right on top of the household peak. Our night slots start at 22:00, which is why the
  report says LT losses barely improved.
- **Where it's used:** the **shape** of every residential DT's load through the day. The
  96 numbers are divided by their peak, so the curve runs from 0 to 1, and multiplied
  by the DT's peak load. Five DTs (T1, T2, T4, T5, T8) are residential.

That's all the real data the simulation uses.

**Real data in the repo that the demo does NOT use.** The `data/` folder also has an
all-India demand curve (Grid-India), 50 substation locations (OpenStreetMap), Indian EV
models, IS 1180 transformer data, a time-of-day tariff and Chandigarh design days. These
belong to the older backend (`api/`, `scripts/grid_study.py`), not to the demo or the
report's numbers. Don't quote them as inputs to the report's results.

### 4.2 STANDARD values (taken from a standard)

| What | Value | From |
|---|---|---|
| Transformer temperature constants | top-oil rise 55 K, hot-spot gradient 25.3 K, loss ratio R = 5, oil exponent x = 0.8, winding exponent y = 1.6, oil time constant 180 min | IEC 60076-7 (distribution transformer, ONAN) |
| Ageing rate | 2^((hot-spot − 98)/6) | IEC 60076-7 |
| Voltage limits | 216.2–243.8 V (±6 %) | CEA supply regulations |
| Planning margin | 218.5 V (−5 %) | ANSI C84.1 (used as our controller target) |
| Unbalance limit | VUF ≤ 2 % | IEC 61000-2-2 / EN 50160 |
| Harmonic limits | TDD 8 %, THDv 8 % | IEEE 519-2022 |
| Harmonic derating formula | F_HL and the derating formula | IEEE C57.110 |
| Fuse behaviour | never melts at 1.25×, melts within 60 min at 1.6× | IEC 60269 (gG fuses) |

The winding time constant of 7 minutes is a modelling choice; IEC gives about 4 minutes
for distribution transformers. Be ready for this question.

### 4.3 ASSUMED values (typical values we chose)

Listed in the report's Table 5.1 and in the code, marked "ASSUMED":

- **Transformer impedance and losses:**
  - ≤ 630 kVA: impedance 4.5 %;
  - 1000 kVA: impedance 5.0 %;
  - no-load / full-load losses: 400 kVA 0.8 / 4.6 kW, 500 kVA 0.95 / 5.5 kW,
    630 kVA 1.1 / 6.5 kW, 1000 kVA 1.6 / 10 kW (in line with IS 1180 levels).
- **415 V street cable:** 150 mm² aluminium, 0.25 Ω/km resistance, 0.072 Ω/km
  reactance; neutral 70 mm², 0.52 Ω/km.
- **Station supply cable:** 2 runs of 300 mm² aluminium, 60 m long.
- **11 kV cable:** 300 mm² aluminium, 0.13 Ω/km, 0.095 Ω/km, 300 A capacity, 4 km long;
  the modelled DTs sit 2.5 km from the substation.
- **Substations:** 2 × 20 MVA.
- **Power factor of normal load:** homes 0.92, shops 0.90, institutions 0.92,
  industry 0.85.
- **Load shapes for shops, offices and factories:** typical curves we wrote (24 hourly
  values each in `city.ts`). Only the residential curve is real.
- **Day-to-day cooling sensitivity:** +1.2 % load per °C that the day's average
  temperature is above the June average (33.5 °C). Industry is not affected.
- **Weekend factors:** homes +4 %, shops −15 %, offices and industry −40 %.
- **Harmonic content of each type of load** (as a fraction of its normal current; see
  Part 6.4).
- **60 kW charger:** 150 A output limit; minimum stable power 5 kW; 0.15 kW standby per
  charger; efficiency curve; derating above 40 °C.
- **Four battery types:**

  | Pack | Chemistry | Max current | Resistance | Chiller | Use |
  |---|---|---|---|---|---|
  | 30 kWh | LFP | 100 A | 0.12 Ω | 2.5 kW | 0.11 kWh/km |
  | 40 kWh | LFP | 140 A | 0.11 Ω | 2.5 kW | 0.13 kWh/km |
  | 50 kWh | NMC | 160 A | 0.09 Ω | 4 kW | 0.15 kWh/km |
  | 60 kWh | NMC | 200 A | 0.08 Ω | 4 kW | 0.17 kWh/km |

- **Battery wear:** LFP lasts 3,500 full cycles, NMC 2,000; a new pack costs
  ₹9,000/kWh.
- **Tariff:** night (10 PM–6 AM) ₹14, day ₹18, evening peak (6–10 PM) ₹22 per kWh.
- **Imperfections:** 2-minute telemetry delay; 2 % of station-minutes lose the command.
- **Driver behaviour:** 85 % use the app; 80 % accept a night slot.

### 4.4 SIMULATED data (made up by the computer, the same every run)

The computer generates the cars and the 2W/3W chargers with a **seeded random number
generator** (seed 2026). Seeded means the "random" numbers come out identical every time,
so every run gives exactly the same results. I re-ran it and got the same numbers to the
last digit.

**Public car charging requests** (`generateRequests` in `simulate.ts`):

- **How many per day:** 640 on weekdays, 580 on weekends, each varied by about ±4 %.
  Over 30 days that's **18,571 requests** (619 per day on average). The calendar is real:
  sim day 0 is Friday 31 May 2024, so days 1–30 are 1–30 June, and weekends fall on the
  right dates.
- **What time:** picked from 24 hourly weights with a big evening peak; the busiest
  hours are 6–9 PM (weights 9.6, 11.2, 10.4).
- **Where from:** a sector picked by its demand weight, then a random spot on one of the
  four roads around it.
- **Which car:**

  | Battery | Share | Average power it accepts (planning estimate) |
  |---|---|---|
  | 30 kWh | 35 % | 25 kW |
  | 40 kWh | 35 % | 33 kW |
  | 50 kWh | 18 % | 42 kW |
  | 60 kWh | 12 % | 50 kW |

- **Battery health:** around 93 %, spread ±3.5 %, kept between 82 % and 100 %.
- **Arrival charge:** anywhere between 10 % and 42 %.
- **Target charge:** 80 % for 85 % of drivers, otherwise 90 % or 100 %.
- **Energy needed:** battery size × health × (target − arrival charge).
- **Driver type:**
  - **urgent** (45 %): needs the car back in 100–130 minutes;
  - **flexible** (25 %): needs it in 4–6 hours;
  - **overnight** (30 %): needs it the next morning, 7–9 AM. Someone who asks before
    3 PM can't be "overnight", so they become flexible.
- **Patience** (how long they'll wait in a line before giving up): 30–60 min if urgent,
  40–80 min otherwise.
- **Accepts a night slot if offered:** 80 %. **Uses our app:** 85 %.
- A made-up number plate (like CH01-BV-2669), used in the event messages.

**Two- and three-wheeler home chargers** (`generateLevs`):

- Each DT has a number of points (the "2W/3W" column above). Each day, 85–100 % of them
  are used.
- **65 % are scooters (2W):** 0.75 kW, need 1.5–2.5 kWh, plug in around 8:30 PM (give or
  take an hour).
- **35 % are e-rickshaws (3W):** 1.8 kW, need 4–6 kWh, plug in around 10 PM (give or
  take 40 min).
- They're single-phase, connected to a phase picked using that DT's phase split.
- **60 % are "smart"** (controllable, per IEC 61851 / IS 17017). Only in "after" can
  these be delayed.

**Small wiggles in household load:** each day each DT gets a ±1.5 % random factor, and
each minute a tiny wave of about ±2 %, so curves don't look perfectly smooth. These are
cosmetic and don't change the results.

---

## Part 5. The simulation, minute by minute

The whole thing is one big loop in `runSim()` (`demo/src/sim/simulate.ts`). It runs from
minute 0 (midnight, 31 May) to the end of day 31, about 45,400 minutes, once for
"before" and once for "after". Day 0 is a warm-up, so the transformers start at a
realistic temperature; only days 1–30 are counted. Every minute it does these steps.

**Step 0: restore power and read household load.**

- If any DT's fuse blew, power comes back 45 minutes later (a lineman replaces the
  fuse). This never actually happens in our results.
- Each DT's household load for this minute is computed:

  > load (kVA) = rating × peak fraction × shape at this time of day × weekend factor ×
  > hot-day factor × small wiggle

  For T1 at 23:00 on a normal weekday that's about 630 × 0.76 × 1.0 = 479 kVA.

**Step 0b: two- and three-wheelers.**

- Any 2W/3W plugging in this minute is started.
- In "after", a smart one is instead given a later start time (Part 7.5).
- Each running one adds its power (0.75 or 1.8 kW) to its phase, until its energy is
  delivered.

**Step 1: new charging requests.** For each request arriving this minute:

- In **before**, and for the 15 % who don't use the app even in "after", the car drives
  to the **nearest** station.
- In **after**, for app users:
  - if the driver isn't urgent, accepts night slots, and asks between 4:30 PM and 10 PM,
    they're offered a **night slot** (Part 7.4). If one is found, the car waits at home
    until then;
  - otherwise the coordinator **picks the best station** (Part 7.3);
  - if the car is urgent and even the best wait is longer than their patience plus 10
    minutes, they're told "no" (declined). In practice this never happens: 0 drivers
    couldn't charge.

**Step 2: night-slot cars leave home** when their booked slot arrives, and the
coordinator picks their station at that moment.

**Step 3: cars arrive at their station.**

- Travel takes distance ÷ 25 km/h + 1 minute, at least 2 minutes.
- **Driving uses battery:** distance × the car's kWh/km, adjusted for the real
  temperature. The car's charge drops a little, so it needs slightly more energy.
- If the station has no power (fuse blown), the driver leaves ("no power"). This never
  happens in our results.
- In "before" (and for non-app drivers), the driver estimates the wait as
  (people in line + 1) × 32 minutes ÷ number of chargers. If that's more than their
  patience, they **give up** and leave. That's where the 3.3 % "could not charge" comes
  from.
- Otherwise they join the line.

**Step 4: free chargers take the next car in line** (first come, first served).

**Step 4b: telemetry.** Each DT's meter reading (household load and 2W/3W load per
phase) is stored in a short history. In "after", the coordinator only sees the reading
from **2 minutes ago**: 1 minute for the meter to report, 1 minute for the charger to
obey. That's the "telemetry delay".

**Step 5: decide each charger's power, and charge the batteries.**

- For each car plugged in, work out the **most it could take right now**:
  - the battery's limit at its current charge and temperature (Part 6.10);
  - the charger's 60 kW, reduced on very hot afternoons above 40 °C.
- **Before:** every car gets that maximum. If the total would exceed the cabinet limit,
  everyone is scaled down equally.
- **After:** the coordinator computes how much power this station is allowed (Part 7.1)
  and shares it out (Part 7.2). In 2 % of station-minutes the command is lost (Part 7.6).
- Then each car charges for one minute (Part 6.10): energy goes in, the battery warms
  up, the chiller may run, wear cost is added, and the bill grows by kWh × this
  minute's tariff. When the car reaches its energy target, it unplugs.
- The station's total draw from the grid (charger outputs + charger losses + standby)
  and its reactive power are added up and passed to that station's DT. The station's
  30-minute average kVA is tracked for contract demand.

**Step 6: the electrical network.** For each of the 8 DTs:

- Build three groups of load:
  1. homes/shops, split across phases by the phase split;
  2. 2W/3W chargers, on their own phases;
  3. the charging station, balanced across all three phases.
- Run the **LV network calculation** (Part 6.1) to get phase currents, voltages,
  unbalance, neutral current, harmonics, losses.
- **Loading** = total kVA ÷ rating.
- In "after", the **voltage loop**: if the end-of-street voltage fell below 218.5 V, cut
  this DT's EV allowance by 5 % for next minute (never below 40 %); otherwise let it
  recover by 1 % a minute.
- **Fuse check** (Part 6.7).
- **Temperature update** (Part 6.5): top-oil, then hot-spot, using the real outdoor
  temperature.
- **Ageing:** add this minute's ageing rate.
- Record the day's worst values (max loading, max temperature, min voltage…).
- Generate event messages for the demo ("T3 is OVERLOADED…").

**Step 7: the 11 kV feeders and substations.**

- For each feeder, add up the two DTs' power (including transformer losses) plus the
  background load.
- Compute the feeder current, its **voltage drop**, and its losses.
- The feeder's voltage at the DTs (for example 0.983 = 98.3 %) is used **next minute** as
  the starting voltage for those DTs' 415 V side. So a heavily loaded feeder pulls every
  DT's voltage down.
- Substation load = its two modelled feeders + two other feeders (assumed).

**After the loop:** each car is counted on the day it asked for a charge: charged / gave
up / no power / declined, its wait, cost, energy, battery stats. Then `summarize()` turns
30 days of daily records into the final numbers (Part 8).

The demo additionally keeps a **minute-by-minute recording of day 11** (Tuesday 11 June),
the "playback day" you see on the map.

---

## Part 6. The electrical models one by one

All in `demo/src/sim/electrical.ts` unless noted.

### 6.1 The 415 V network: currents and voltages (`lvSnapshot`)

Imagine one DT at the top of a street with 3–5 cables going out.

1. **Starting voltage.** With no load, the DT gives 243.8 V per phase (its tap is set
   2.5 % below the standard 250 V). This is multiplied by the 11 kV feeder's voltage
   (for example 0.983), so a sagging feeder lowers everything.
2. **Current of each load.** For each group and each phase, current = power ÷ voltage,
   done with "phasors" (numbers that carry both size and timing, so the three phases
   120° apart are handled properly).
3. **Voltage at the DT's 415 V terminals** = starting voltage − current × the
   transformer's internal impedance. The impedance comes from its 4.5–5 % rating (the
   reactance part) and its copper loss (the resistance part).
4. **Voltage at the end of the street.** The homes are spread along the cable, not all
   at the end. A standard shortcut is to pretend all the load sits **halfway along**
   (L/2). So:

   > end voltage = DT voltage − (phase current ÷ number of cables) × cable impedance for
   > L/2 − neutral current × neutral impedance for L/2

   That's the report's equation (3.1). The neutral term matters because unbalance makes
   current flow in the neutral, which lifts the neutral point and pushes some phase
   voltages down.
5. The **charging station** has its own short cable (60 m), so its voltage is computed
   separately.

**Honest simplification (be ready for it):** currents are computed once from the
no-load voltage; the calculation is not repeated until it settles (not iterated). For
voltages that stay within a few percent of nominal, the error is small. The report's
limitations section says the load flow "lumps load at L/2 and is not a full unbalanced
multi-node solution". Running the same network in OpenDSS is listed as future work.

### 6.2 Voltage unbalance (VUF)

Using the three end-of-street voltages, we use **Fortescue's method**. Any unbalanced set
of three voltages can be split into a perfectly balanced "positive" set (V₁) and a
"negative" set (V₂) that measures the lopsidedness:

- V₁ = (Va + a·Vb + a²·Vc) ÷ 3
- V₂ = (Va + a²·Vb + a·Vc) ÷ 3, where "a" means "rotate by 120°"
- **VUF = |V₂| ÷ |V₁| × 100 %**. Limit 2 %.

Our worst was 0.70 % before and 0.57 % after, so unbalance is fine either way.

### 6.3 Neutral current

The neutral carries:

- the leftover of the three phase currents added as phasors (zero if perfectly
  balanced); plus
- the 3rd-harmonic currents of all three phases, which **add up** in the neutral instead
  of cancelling.

The code combines the two as the square root of the sum of their squares. We report the
DT neutral, and each street cable's neutral.

### 6.4 Harmonics

Each load group has an assumed "fingerprint": how big its 3rd, 5th, 7th, 11th and 13th
harmonics are, as a fraction of its normal current. This is the report's Figure 3.2.

| Load | 3rd | 5th | 7th | 11th | 13th |
|---|---|---|---|---|---|
| Homes (LEDs, TVs, inverter ACs) | 12 % | 8 % | 5 % | 2 % | 1.5 % |
| Shops / offices | 10 % | 9 % | 5 % | 3 % | 2 % |
| Industry (motor drives) | 2 % | 12 % | 7 % | 4 % | 3 % |
| 60 kW DC charger (at full power) | 0 | 3 % | 2 % | 1.2 % | 1 % |
| Cheap scooter/e-rickshaw chargers | 45 % | 25 % | 12 % | 5 % | 4 % |

How they're used:

- **Groups add up as square-root-of-sum-of-squares.** Their harmonics don't line up in
  time, so they partly cancel.
- **DC chargers are cleaner than homes, but worse at low power.** The code sizes a
  charger's harmonics from a current that never falls below 40 % of full-power current
  while charging. So when our coordinator slows a charger down, its harmonics don't
  shrink as fast as its power. That's why THDi goes slightly *up* in "after".
- **THDi** = harmonics ÷ normal current; **TDD** = harmonics ÷ rated current (worst
  phase).
- **THDv ≈** sum of (harmonic current × harmonic number × transformer reactance) ÷ 230 V,
  only counting the transformer's reactance. This is an estimate, a "screening check".
- **Harmonic loss factor F_HL** = Σ(I_h² × h²) ÷ Σ(I_h²), counting the normal current
  too. It says how much extra heating the harmonics cause in the windings. Our worst was
  1.91.
- **Derating (IEEE C57.110):** max allowed current = √[(1 + 0.10) ÷ (1 + F_HL × 0.10)],
  where 0.10 is the assumed share of winding loss that is "eddy loss". With F_HL = 1.91
  that's √(1.1 ÷ 1.191) = **0.961**, so the transformer should be treated as 96.1 % of its
  nameplate.

**Result:** TDD is about 15 % before and 14 % after, above the 8 % limit. The coordinator
**cannot** fix this, because it comes mostly from homes, which we don't control. The
report states this honestly.

### 6.5 Transformer temperature (IEC 60076-7)

Two temperatures sit on top of the outdoor air:

- **Top-oil rise.** If the load stayed at K (fraction of rating) forever, the oil would
  end up at:

  > Δθ_oil,final = 55 × [(1 + 5K²) ÷ 6]^0.8 °C above outdoor air

  At K = 1 that's 55 °C; at K = 1.3 about 81 °C.
- **Hot-spot rise above the oil** (winding gradient):

  > Δθ_hs,final = 25.3 × K^1.6

  At K = 1 that's 25.3 °C.
- **They don't jump instantly.** Each minute the oil moves 1/180 of the way toward its
  final value (a 3-hour lag, like a big pot of water); the winding moves 1/7 of the way
  (a 7-minute lag). This is the simple step-by-step form of the IEC difference
  equations. It leaves out IEC's small extra correction factors (k21/k22) that cause a
  brief overshoot.
- **Hot-spot = outdoor air + oil rise + winding rise.**

Two details:

- K here is a "heating" K that includes the extra heating from harmonics, so harmonics
  make the transformer hotter.
- At full load on a 43 °C afternoon: 43 + 55 + 25.3 ≈ 123 °C. That's why hot June
  evenings matter so much.

### 6.6 Ageing

- Each minute: **ageing rate = 2^((hot-spot − 98) ÷ 6)**. At 98 °C it's 1; at 104 °C
  it's 2.
- Averaging over a day and multiplying by 24 gives **hours of life used per day**. T1
  before: 118.8 h/day; after: 8.9 h/day.
- The "worst relative ageing rate 4.95" in the report = 118.8 ÷ 24.
- **For your viva:** this 98 °C, doubling-every-6 °C formula is the IEC formula for
  **ordinary (non-thermally-upgraded) kraft paper**. The report text calls it "thermally
  upgraded paper", which is a wording mistake; the code says "non-thermally-upgraded",
  correctly. If asked, the formula is right and the label in the report is wrong.
  (Thermally upgraded paper uses 110 °C and a different curve, from IEEE C57.91.)

### 6.7 Fuse

- Each minute the worst phase current (as a fraction of rated) is checked.
- If it's above 1.25, a "heat counter" grows by (current² − 1.25²).
- If it's below 1.25, the counter cools by about 3 % a minute (a 30-minute decay).
- The fuse melts when the counter reaches (1.6² − 1.25²) × 60 = **59.85**. That's
  exactly what one hour at 1.6× would produce, matching the gG fuse rule.
- If it melts, the DT and its station go dark for 45 minutes.
- **Result:** 0 fuse operations in both runs, even though before peaks at 149 % phase
  current. Overloads of 130–140 % for an evening don't add up fast enough. That's the
  report's point: the damage is **silent** (heat and ageing), not visible blackouts.

### 6.8 Losses

- **Transformer:** no-load loss (always on) + full-load copper loss × (heating K)².
  8 DTs × 24 h of no-load loss = 210 kWh/day.
- **Street cables:** current² × resistance for each phase and the neutral, harmonics
  included.
- **Station cable:** current² × resistance.
- **11 kV cable:** 3 × current² × resistance × half the cable length (because load is
  spread along it).
- **Charger:** loss = 0.4 + 0.025·P + 0.00025·P² kW (P in kW); plus standby 0.15 kW per
  charger, all the time.
- **Battery:** current² × internal resistance.

### 6.9 The 11 kV feeders and substations

- **Feeder current** = total kVA ÷ (√3 × 11 kV). Compared with 300 A gives "% of
  ampacity".
- **Voltage drop** ≈ (P × R + Q × X) × 2.5 km ÷ 11², the standard short-line
  approximation (report equation 3.8). The result, for example 0.983 pu, feeds the DTs'
  voltage next minute.
- **Substation load** = its two modelled feeders + two others (assumed), compared with
  20 MVA.

### 6.10 The 60 kW charger (`CHARGER`)

- **Efficiency:** η = P ÷ (P + loss), with the loss formula above. About 95.5 % at
  30–60 kW, 93.7 % at 10 kW, 90 % at 5 kW. This is the report's Figure 3.4. So charging
  slowly wastes a bit more, which is why charger losses rise in "after".
- **Can't regulate below 5 kW.** If the coordinator's share would be under 5 kW, the car
  is **paused** instead (10.3 paused minutes per session in after).
- **Reactive power:** the charger draws a little (10 % of its input), but its input
  filter supplies 0.8 kvar back. Idle chargers' filters are 25 % energised.
- **Heat derating:** above 40 °C outdoor, 2.5 % less power per °C, floor 75 %.

### 6.11 The battery (`maxAcceptKW`, `currentForPower`)

- **Pack voltage** = number of cells × the cell voltage at this charge (a lookup table
  for LFP and NMC).
- **Internal resistance** rises when the battery is cold (Arrhenius formula) and when it
  is worn: R = R₂₅ × e^(1500·(1/T − 1/298)) × [1 + 2.5 × (1 − health)]. This is equation
  (3.10) in the report.
- **The battery management system (BMS) limits current:**
  - full current up to **55 % charge**;
  - then it tapers to 45 % of full by 80 % charge and 12 % by 95 %;
  - it also cuts current if the pack is above 45 °C.
- **Voltage ceiling:** the current is also limited so the pack never exceeds its maximum
  cell voltage. This is the "constant voltage" (CV) part of CC-CV.
- **Max power it accepts** = (open-circuit voltage + current × resistance) × current.
  This is the report's Figure 3.5. Because of the taper above 55 %, slowing a car down
  late in its charge often costs little time: it couldn't take full power anyway.
- **Each minute:**
  - if the pack is above 33 °C, the chiller runs, taking some of the charger's power;
    the chiller is less efficient when it's hotter outside;
  - heat = current² × resistance;
  - pack temperature changes by heat in − cooling − heat lost to air;
  - stored energy = power − chiller − heat.
- **Wear cost** = (energy ÷ 2 × capacity) equivalent full cycles × a C-rate factor ×
  2^((temperature − 25) ÷ 10) × pack cost ÷ cycle life. The ₹107.8 → ₹102.9 per session
  in the report comes from this.

---

## Part 7. The two policies, and the coordinator in detail

### 7.1 How much power a station may draw (after mode, every minute)

This is the report's equation (4.1), implemented at `simulate.ts` lines ~971–987.

1. **Start from a cap of 90 %** of the DT's rating.
2. **Thermal guard:** if the hot-spot is above 95 °C, lower the cap by 2.5 % per °C (to
   at most 30 % lower).
3. **Harmonic derating:** multiply by (the C57.110 derating ÷ 0.97), capped at 1.
4. **Phase limit.** Using the 2-minute-old meter reading, find the most loaded phase
   (homes' share + 2W/3W on that phase). The station is balanced, so it adds equally to
   all three phases. The allowance is therefore 3 × (cap per phase − worst phase's
   load). This makes sure the **heaviest phase** stays under the cap, not just the total.
5. **Voltage loop:** multiply by the voltage factor (Step 6 in Part 5).
6. **Feeder limit:** each 11 kV feeder may run at 95 % of its 300 A. The spare is split
   between its two stations in proportion to what they want.
7. Convert to kW, subtract the chargers' standby power, and never exceed the cabinet
   limit.

### 7.2 Sharing that power between the cars (urgent first)

- Sort the plugged-in cars by **slack**: the time they're needed by, minus the time
  their remaining charge would take. The least slack goes first.
- Give each car the biggest power (stepping down 1 kW at a time) whose input
  (power + charger loss) fits in what's left.
- If that would be under 5 kW, **pause** it instead.
- Result: urgent cars get full speed; relaxed cars slow down. In "after", 31 % of
  charging minutes were limited by the coordinator.

### 7.3 Choosing a station (`smartChoose`)

For each station that has power and isn't more than 4.5 km further than the nearest:

- predict the **wait on arrival**. It simulates the line ahead, using each car's likely
  charging speed given that station's spare transformer capacity (shared among the cars
  there or coming);
- **score = driving time + predicted wait + ¼ × predicted charging time**;
- pick the lowest score.

This is why cars get sent from a crowded Sector 35 to Sector 37 (the demo's "Aman"
story), and why the quiet stations (Sector 26, Industrial) get many more customers. Extra
driving: 0.61 km per car on average.

**Note:** this station choice runs in TypeScript inside the demo. The report says
"station assignment uses the C++17 engine". The engine exists (`engine/`) and uses a
similar urgency-ordered rule, but the demo doesn't call it. See Part 9.

### 7.4 Night slots (`chooseNightSlot`)

- **Who is offered one:** app users who aren't urgent, accept shifting, and ask between
  4:30 PM and 10 PM.
- **Which slot:** every 15-minute slot from 10 PM to 2 AM (and early enough to finish by
  the time they need the car) gets a score:

  > 20 × (forecast city load) + 12 × (cars already booked there) + 2 × (tariff)

  The lowest score wins. The "already booked" part spreads cars out, so 10:00 PM doesn't
  become a new rush.
- **Result:** 18.7 % of requests moved to night slots. Drivers who took one saved about
  ₹147 each.
- **Side effect:** they all arrive after 10–11 PM, which is why the "longest wait" got
  worse (67 → 100 min) and waits rise after 23:00 (report Figure 6.14).

### 7.5 Smart scooter/e-rickshaw chargers (`scheduleLev`)

For each smart one (60 %), in "after": try every 15-minute start time from when it
plugged in until it must be done (7 AM next day). Score each by the forecast load on its
phase plus what's already booked there, with a tiny preference for earlier. Pick the
lowest. This spreads them to quiet times and lighter phases. It's why the neutral current
fell by about 12 % and the 2W/3W peak fell 181 → 133 kW. (The report says "least-loaded
phase"; strictly, the phase is fixed by the wiring and only the start time moves, so the
time is chosen by looking at that phase's load.)

### 7.6 Imperfections (so the result isn't too perfect)

- **2-minute delay:** the coordinator always acts on readings from 2 minutes ago.
- **Lost commands:** in 2 % of station-minutes (chosen by a fixed hash, so it's
  repeatable) the command doesn't arrive. Chargers keep last minute's power, and a car
  that just plugged in starts at **full power** (what a real OCPP charger does by
  default).
- **This is what causes the 106.1 % peak on T2 in "after":** a few minutes when commands
  were lost while load was high. It's too short to heat the transformer (hot-spot stayed
  ≤ 100 °C).

### 7.7 Before mode, for contrast

Nearest station, join the line, full power (only the cabinet limit applies), no night
slots, all 2W/3W charge when plugged in. Drivers who see a long line give up.

---

## Part 8. Every number in the report, and where it comes from

The numbers in Chapter 6 are printed by `npm run results` (in `demo/`) and saved to
`demo/results/results.json`. I re-ran it: **identical to the last digit**.

Two kinds of "worst", which the report uses on purpose:

- **"Avg of daily max":** find the worst value each day, then average those 30 values.
  That's a typical bad day.
- **"30-day max":** the single worst minute in all 30 days.

### Table 6.1 (transformers)

| Report row | How it's calculated |
|---|---|
| Worst DT peak loading, avg of daily max: 133.5 % → 93.3 % | each day, the highest loading of any DT; averaged over 30 days |
| Worst DT peak loading, 30-day max: 140.5 % → 106.1 % | highest loading of any DT in any minute |
| Worst phase current: 149.2 % → 108.9 % | highest single-phase current ÷ rated current, any DT, any minute |
| Overload > 100 %: 17.9 h/day → < 0.01 | minutes each DT spent above 100 %, **added over all 8 DTs**, ÷ 60, averaged per day |
| Above 90 %: 29.5 → 0.03 h/day | same, above 90 % |
| Hot-spot 30-day max: 144.9 → 100.0 °C | highest hot-spot of any DT, any minute |
| Hot-spot avg of daily max: 133.7 → 97.4 °C | each day's hottest DT, averaged |
| Top-oil 30-day max: 101.9 → 82.7 °C | outdoor air + oil rise, highest |
| Worst ageing rate: 4.95 → 0.38 | each DT's average daily ageing rate; the worst DT's |
| Life used, worst DT (T1): 118.8 → 8.9 h/day | the ageing rate × 24, for T1 (in "after" T2 is actually slightly worse, at 9.1) |
| Fuse operations: 0 → 0 | count of fuse melts |

### Table 6.2 (per DT)

Each DT's 30-day max loading, max hot-spot, life used per day, and lowest end-of-street
voltage. I checked every value against the results file, and all match. For example T1
before is 140.5 % / 144.9 °C / 118.8 / 217.5 V.

### Table 6.3 (power quality)

| Row | Meaning |
|---|---|
| Lowest end-of-line voltage | avg of daily min 219.5 → 221.6 V; 30-day min 216.4 → 219.8 V |
| Hours/day below 218.5 V | 0.12 → 0 |
| DT bus voltages | 232.0 → 233.6 V lowest; 242.1 V highest |
| Max VUF | 0.70 → 0.57 % |
| Max DT neutral | 367 A on T1 before → 321 A on T1 after (the highest in amps) |
| Neutral as % of phase rating | 44.5 % on T4 → 37.9 % (the highest relative to size; T4 is small and the most unequal) |

The terminal print shows "248 A (45 %) T4". That's T4's own amps next to T4's percentage,
not a contradiction with the 367 A on T1.

Also in this table: THDi, TDD and THDv (the worst minute at any DT), and F_HL 1.91 with
derating 0.961.

### Table 6.4 (network)

- **City peak (3.91 → 3.48 MW):** each day's highest total of the 8 DTs' power,
  averaged. In MVA: 4.07 → 3.69.
- **Load factor (0.704 → 0.799):** a day's average power ÷ its peak, averaged over days.
  Closer to 1 is flatter. Peak-to-average is roughly its inverse.
- **Feeder peak:** highest feeder current ÷ 300 A.
- **Substation peak:** ÷ 20 MVA.
- **Losses per day:** the sums of Part 6.8.
- **Network loss %:** (DT + LT + station cable losses) ÷ energy through the DTs, so
  (766 + 977 + 55) ÷ 66,100 = 2.72 %.

### Table 6.5 (stations and drivers)

- **Cars charged / requests:** 598.7 / 619 → 619 / 619.
- **Could not charge** = gave up + no power + declined: 20.3/day (3.3 %) → 0.
- **DC energy delivered:** 13.57 → 14.12 MWh/day (more cars charged).
- **Charger efficiency** = DC energy ÷ (DC energy + charger losses).
- **Station-days above contract:** 8 stations × 30 days = 240; count days where the
  highest 30-minute average kVA > contract. 213 → 146.
- **Cabinet-limited hours:** minutes where the cabinet (not the coordinator) was the
  limit.
- **Lost commands:** 1.98 % of station-minutes.
- **Wait** = plug-in time − arrival time, for charged cars:
  - average 8.0 → 4.3 min;
  - evening (requests 5–10 PM) 14.3 → 5.9 min;
  - longest: each day's longest, averaged, 67 → 100 min.
- **Ready by the time needed:** charged and finished by the "need by" time, ÷ all
  requests. 96.5 → 98.9 %.
- **Bill:** sum over each minute of kWh × that minute's tariff. Average ₹431 → ₹405;
  ₹/kWh 19.02 → 17.83.

### Table 6.6 (vehicle)

Per charged session:

- session length 36.4 → 48.9 min;
- average DC power = energy ÷ session time;
- share of minutes above 55 % charge;
- share of minutes slowed by the coordinator;
- paused minutes;
- battery efficiency = stored ÷ (stored + battery loss + chiller);
- pack temperatures, chiller energy, wear cost;
- extra km = distance to chosen station − distance to nearest.

### Headline claims in the abstract and introduction (checked)

- **"One 60 kW charger ≈ 150–200 homes"**: 60 ÷ 0.322 kW per home ≈ 186.
- **"Ages 230× faster at 144.9 °C"**: 2^((144.9 − 98)/6) ≈ 225, so "about 230" is
  slightly rounded up.
- **"−6 % limit is 216.2 V; we hit 216.4 V"**: yes.
- **"City peak 4.06 MW at about 21:15" (Figure 6.1)**: that is the replayed day 11 only,
  not the 30-day average of 3.91 MW. Both are right; they're different things.
- **"80 % of problems solved"**: this is the team's judgement, not a computed number.
  Say so if asked.

### The figures

| Figure | What it shows | Where the data comes from |
|---|---|---|
| 3.1 | Single-line diagram | drawn from the network in `city.ts` |
| 3.2 | Harmonic fingerprints | the table in 6.4 (assumed) |
| 3.3 | Ageing rate vs temperature | the formula in 6.6 |
| 3.4 | Charger efficiency curve | the formula in 6.10 |
| 3.5 | Max power each battery accepts vs charge | `maxAcceptKW` for the 4 packs |
| 4.1, 4.2 | Architecture and control loop | drawn diagrams |
| 4.3–4.8 | Demo screenshots | the demo (Part 10) |
| 5.1 | Real hourly temperature | ERA5 data |
| 5.2 | Real household curve | Prayas data |
| 6.1, 6.2 | Total load and DC charging on day 11 | the playback recording |
| 6.3–6.5 | T1 loading, T1 hot-spot, T4 voltage on day 11 | playback recording |
| 6.6–6.8 | Per-DT 30-day max loading, max hot-spot, life used | results |
| 6.9 | Worst hot-spot each day | per-day results |
| 6.10–6.12 | Daily city peak, feeder/substation peaks, losses by component | results |
| 6.13, 6.14 | Driver outcomes; wait by the hour the charge was asked | results |
| 6.15 | Screenshot of the demo's results page | the demo |

The scripts that drew these charts (`scripts/export_report.mjs`, `report/source_v3/`)
are **not in the repo** (Part 9).

---

## Part 9. Report vs what is actually built: the honest checklist

### Built and matching the report

- **The network:** 2 substations, 4 feeders, 8 DTs, 8 stations, 46 chargers, homes and
  2W/3W chargers, with the ratings in Table 3.1.
- **All the electrical models** of Chapter 3: LV load flow with the L/2 shortcut,
  unbalance, neutral, harmonics and C57.110 derating, IEC thermal model and ageing, fuse,
  losses, 11 kV feeder and substations, charger, battery.
- **The real data** of Chapter 5: ERA5 temperature and Prayas households.
- **The coordinator** of Chapter 4: 90 % cap, thermal guard, harmonic derating, phase
  limit, feeder share, cabinet, voltage loop, urgency order, 1 kW steps, 5 kW pause,
  night slots, 85 % follow rate, 60 % smart 2W/3W, 2-minute delay, 2 % lost commands.
- **Every number in Chapter 6:** reproduced exactly from the code.
- **The demo app** with the five screens in Figures 4.3–4.8 and 6.15. At 9:28 PM on day
  11, "without" shows 4 of 8 DTs overloaded and 25 cars waiting (the report says 26 at
  9:29; it's the next minute).
- **Bonus:** the **hosting-capacity study** listed as future work is already built
  (`npm run hosting`).

### In the report, but not built (or built differently)

1. **FIXED (7 Dec): the offline demo file `demo/EV-Demo.html` was OLD.** It has been rebuilt from the current code with `npm run build:single`. The old version It was built from an earlier,
   simpler model and showed 18,705 requests, 19 power cuts, 125 °C, IEEE C57.91 and
   212 V. The rebuilt file shows the report's numbers.
2. **FIXED (7 Dec): the stale wording in the demo** (listed here for the record):
   - The "How the simulation was set up" box on the Results page still describes the old
     model ("fuse blows above 125 % for 20 minutes", "IEEE C57.91", "air at 24–36 °C",
     "charging to 80 %").
   - The "Hottest transformer winding" card says "design limit 110 °C". That's the IEEE
     upgraded-paper number; under IEC the reference is 98 °C and the emergency limit
     140 °C.
   - "Lowest voltage at a station" actually shows the end-of-street voltage (average of
     daily minimum), not a station's voltage.
   - The How It Works page says at night "the transformers are almost idle". Our own real
     data says homes peak at 23:00.
   - The loading screen says "about 18,700 requests" (it's 18,571).
   - The date label says "Day 8 of 30" (the replayed day is day 11, 11 June).
3. **Chapter 4's software claims:**
   - The report says a FastAPI server reads transformer meters, calls the C++ engine for
     station assignment, and sends OCPP 2.0.1 commands to chargers.
   - In reality, the demo is a stand-alone web page that runs the whole simulation inside
     the browser. Its station choice is TypeScript code (Part 7.3), not the C++ engine.
     OCPP is **modelled** (the 2-minute delay and 2 % lost commands), not real messages.
   - The FastAPI server and C++ engine do exist in the repo, but separately, with their
     own older grid model.
   - **For the viva, the honest line:** "the coordinator logic is implemented and tested
     in simulation; the server, engine and OCPP layer exist as a prototype and are being
     connected."
4. **Two electrical models in one repo.** The older Python one (`api/app/grid/`,
   `docs/ELECTRICAL_MODEL.md`, `results/grid_study/`) uses different constants. The
   report's numbers come **only** from the TypeScript one in `demo/`.
5. **Appendix A's files** (`scripts/export_report.mjs`, `demo/results/report_series.json`,
   `report/source_v3/charts.py` and `diagrams.py`) aren't in the repo. Neither is the
   script that downloaded the ERA5 and Prayas data. Ask Suyash to push them.
6. **Report wording to be ready for:**
   - the ageing formula is labelled "thermally upgraded paper" (it's the
     ordinary-paper formula);
   - "least-loaded phase" for smart 2W/3W (really, the least-loaded *time* on their fixed
     phase);
   - the winding time constant is 7 min (IEC suggests about 4 min for distribution
     transformers).
7. **The demo won't start in dev mode on this laptop.** Windows blocks one of the build
   tool's files. I worked around it by bundling with esbuild instead, which this laptop
   allows. Moving the repo out of OneDrive is the clean fix.

---

## Part 10. Walking through the demo

**How to open it:** double-click `demo/EV-Demo.html` (rebuilt on 7 Dec from the current
code). It works offline in Chrome or Edge. It runs the full 30-day simulation when it
opens, which takes 20–40 seconds on this laptop, so open it a minute before you present.

When it opens, it says "Simulating 30 days…". It is really running the whole 30-day
simulation twice, inside your browser, which takes 5–20 seconds. Then the map starts
playing at 5:00 PM on Tuesday 11 June.

**Controls (bottom bar and keyboard):**

| Control | What it does |
|---|---|
| ▶ / ❚❚ or **Space** | play / pause |
| Slow / Normal / Fast | 2, 5 or 12 simulated minutes per real second |
| The timeline | click anywhere to jump to that time. The amber band is the evening peak price (6–10 PM). |
| **B** / "Without our system" | today's way |
| **A** / "With our system" | our coordinator |
| **S** / "Side by side" | both at once (Live City page only) |

### Screen 1: Live City

**The big map:**

- **Grey blocks** are sectors (names like "Sector 22"). The two wide roads are Madhya
  Marg and Dakshin Marg. Green patches are parks (decoration).
- **Two circle symbols** (two overlapping rings, the electrical symbol for a
  transformer) are Substation North and Substation South. Thin lines from them to the
  stations are the 11 kV feeders.
- **Each station** is drawn as a row of small squares (one per charger: filled = in use)
  with a tag like **"T1 65%"**: that station's transformer and its loading right now.
- **Tag colour:** green = safe (up to about 90 %), amber = near the limit (90–100 %),
  red = overloaded (above 100 %).
- **Dots are cars:**
  - moving dots are driving to a station;
  - dots clustered by a station with "N waiting" are in line;
  - dots on chargers are charging;
  - a different marker shows a driver who left without charging.
- **A box at the top left** says which system you're watching.

**The right panel:**

- The **clock**, the day, and the **current price** (₹14 night / ₹18 day / ₹22 evening).
- **"Right now":**
  - cars waiting in line (all 8 stations);
  - the longest wait right now;
  - transformers overloaded (out of 8);
  - **lowest voltage**: the lowest end-of-street voltage of any DT this minute. Red if
    below 216.2 V.
- **"So far today":** cars fully charged, drivers who couldn't charge, power cuts, and
  the city's total demand (MW).
- **"What's happening":** a live feed of events from the simulation, for example:
  - "T3 (Sector 17) is OVERLOADED: 106 % of rated current on the worst phase…";
  - "CH01-… sent to Sector 37 instead of Sector 35. Free charger there, saves ~25 min";
  - "… does not need the car till morning. Booked a 10:45 PM slot at night price and
    saves ₹…";
  - "T2 is near its safe limit. Charging slowed a little for 3 cars that are not in a
    hurry."

**What to show (best moment: 9:00–9:30 PM, side by side):**

- At 9:28 PM, **without**: 4 of 8 transformers red, 25 cars waiting, 11 drivers already
  gave up today. **With**: 0 overloaded, 8 waiting, 0 gave up.
- Same cars, same minute; only the charging decisions differ.

### Screen 2: Power Grid

This is the electrical engineer's view, a **single-line diagram**:

- At the top, **66 kV grid supply** feeds two substations (66 → 11 kV, 20 MVA each),
  with how many MW each supplies right now.
- From each substation's 11 kV bus hang four transformers (11 kV → 415 V), each feeding
  "Homes" and "Chargers".

**Each transformer card shows:**

- big **loading %** and a bar;
- **Homes** kW (the household load right now);
- **EV charging** kW (the station's draw right now);
- **Voltage**: the lowest end-of-street voltage on that DT;
- **Winding temp**: the hot-spot temperature right now;
- a status word: Safe / Near limit (above 90.5 %) / Overloaded (above 100 %) / Danger
  (above 115 %).

**Click a card** to see that transformer's **whole day, both ways**: a stacked chart
(dark = homes, lighter = EV charging), a red 100 % line, and in "with" mode the 90 %
ceiling. Underneath: highest load, hours overloaded, lowest voltage, power cuts. For T1:
136 % and 4.4 h overloaded without; 86 % and 0 h with.

Notice that the **winding temperature lags the load**. Load peaks around 9 PM, but the
oil keeps heating for a while after. That's the 3-hour oil lag from Part 6.5.

### Screen 3: Driver's Experience

**Three real cars** from the simulated Tuesday. The names Aman, Priya and Rohit are made
up; the cars, times, waits and bills are straight from the simulation. They're picked
automatically by rules:

- **Aman:** an urgent app user who waited 25+ minutes before and about 0 after, at a
  different station, asking 6:30–8 PM.
- **Priya:** an overnight driver who waited 15+ minutes before, and with our system took
  a night slot starting between 10 PM and 12:30 AM.
- **Rohit:** someone who gave up (or had no power) before, and charged fine after.

**Left column:** their evening without our system, step by step (drive to nearest, line,
wait, transformer overloaded, price paid). **Right column:** with our system. **Middle:**
a mock phone app showing what the driver would see: the recommended station, distance,
wait, ready-by time and cost, and the "nearest, but avoid right now" station.

For example, Aman waits 30 min at Sector 35 and pays ₹535 without; with our system he's
sent 3 km to Sector 37, waits 0 min and pays ₹542. Slightly more, because he charges in
the evening peak either way, but 15 minutes sooner.

### Screen 4: 30-Day Results

This is the **whole 30 days, both ways**. It's the same simulation as the report, and
the numbers match the report (with the stale wording noted in Part 9).

- **Top:** 18,571 requests, 43,200 minutes per system, 8 stations, 46 chargers,
  8 transformers, 1,290 premises. There's a "Run the 30-day simulation again" button:
  same seed, same answer.
- **For the power grid:**
  - highest load 133 → 93 % (worst DT, average day);
  - overload hours 17.9 → 0.0;
  - power cuts 0 → 0;
  - lowest voltage 220 → 222 V;
  - hottest winding 134 → 97 °C (average of daily max).
- **For drivers:**
  - evening wait 14 → 6 min;
  - couldn't charge 20/day → 0;
  - on time 96.5 → 98.9 %;
  - bill ₹431 → ₹405;
  - extra distance 0 → 0.6 km.
- **For station owners:**
  - customers 599 → 619/day;
  - the two quietest stations 109 → 189/day;
  - evening use, busiest vs quietest 91/34 % → 88/52 %;
  - energy sold 13.6 → 14.1 MWh;
  - no new transformers or cables needed.
- **Charts:**
  - total power of the 8 DTs on an **average day** (3.7 → 3.2 MW peak. This is the
    average-day curve, so it's lower than 3.91/3.48, which average each day's own peak);
  - wait by the hour;
  - highest load on each DT;
  - customers per station.

### Screen 5: How It Works

The idea for a non-engineer:

- **The four steps:** driver asks → system checks → system decides → chargers follow.
- **A power-and-information diagram:**
  - grid → substation → area transformer (with a smart meter) → homes and the charging
    station → car;
  - the coordinator receives the meter reading, the app requests and the price;
  - it sends a speed limit to each charger.
- **Three rules:** never above 90 %; urgent first; not in a hurry → charge at night.
- **What's needed to build it for real:** transformer smart meters (being installed
  under the government's RDSS scheme), OCPP chargers, one server and an app.

### A two-minute demo script

1. **Live City, 5 PM, Without.** "This is a Chandigarh-like city: 8 transformers, 8
   fast-charging stations, about 1,300 homes, real June 2024 weather." Press play on
   Fast.
2. **About 8:30–9:30 PM.** Transformers turn red, lines grow, the event feed fills with
   overloads and drivers giving up. Pause at 9:28.
3. **Press S** (side by side): "Same cars, same minute. Ours: nothing red, short lines."
4. **Power Grid, click T1:** "Without: 136 %, 4.4 hours overloaded, winding hot. With:
   held under 90 %. The extra charging moved to after 10 PM."
5. **Driver's Experience, Aman:** "From the driver's side: no line, sent to a free
   station."
6. **30-Day Results:** "Over 30 days and 18,571 charges: overload hours 17.9 → 0,
   hottest winding 145 → 100 °C, ageing −92 %, everyone charged. No new copper."
7. **Be honest about what's left:** harmonics (from homes), longer sessions, some
   stations above contract demand.

---

## Part 11. What to fix (the hackathon list)

In order of importance for the presentation.

1. ~~Rebuild the offline demo~~ **done** (`npm run build:single`).
2. ~~Fix the stale wording in the demo~~ **done**.
3. **Get the missing scripts into the repo:** the chart export, the report figure
   scripts and the data-download script.
4. **Prepare viva answers** for: the paper-type label, the one-pass load flow, the 7-min
   winding constant, the "80 %" estimate, and the Chapter 4 architecture.
5. **Strengthen the electrical side:** check our models against hand calculations and
   standard examples (the IEC thermal worked example, one DT's voltage drop by hand,
   Fortescue on a known case, the fuse at 1.25× and 1.6×, a C57.110 example), and keep
   one calculation sheet per DT.
6. **Optional:** show a live log of simulated OCPP "set charging limit" messages in the
   demo, and/or connect station choice to the C++ engine.

---

## Glossary

| Word | Meaning |
|---|---|
| 11 kV / 415 V / 230 V | the feeder voltage / the street voltage between phases / the voltage at a house plug |
| 2W / 3W / 4W | scooter / e-rickshaw / car |
| Ageing rate | how fast the transformer's paper insulation wears out; 1 = normal |
| Ampacity | the maximum current a cable can carry continuously |
| BMS | the battery's own control box; it decides how much current the battery accepts |
| C-rate | charging power ÷ battery size (1C = full in an hour) |
| CC-CV | charge at constant current, then constant voltage near full (the taper) |
| CEA | Central Electricity Authority (India), sets the ±6 % voltage rule |
| Contract demand | the load a station has agreed with the electricity company |
| DT | distribution transformer (11 kV → 415 V) |
| ERA5 | European reconstruction of past weather; our temperature source |
| F_HL | harmonic loss factor: extra winding heating caused by harmonics |
| Feeder | an 11 kV cable from a substation feeding several DTs (or a 415 V street cable from a DT, an "LT feeder") |
| Fortescue | the method that splits unbalanced three-phase voltages into balanced parts |
| Hot-spot | the hottest point in the transformer winding |
| kVA / kW / kvar | total "carried" power / useful power / the non-useful part |
| L/2 | the shortcut of placing a street's spread-out load at the cable's midpoint |
| LFP / NMC | two battery chemistries (LFP: safer, longer life; NMC: more energy) |
| Loading % | kVA carried ÷ kVA rating |
| OCPP | the open standard language chargers and servers use; "SetChargingProfile" = set a power limit |
| ONAN | oil natural, air natural: cooled by oil and air with no fans or pumps |
| Phasor | a number that carries both the size and the timing of an AC quantity |
| pu | per unit: a fraction of rated value |
| Prayas eMARC | Indian household electricity dataset; our home-load source |
| Seed | the starting number of the random generator; same seed gives the same results |
| SoC / SoH | state of charge (% full) / state of health (% of original capacity left) |
| Tap | a setting on the transformer that nudges its output voltage up or down |
| TDD / THDi / THDv | harmonic current vs rated current / harmonic current vs actual current / voltage distortion |
| Telemetry | readings sent from the meter to the coordinator |
| Top-oil | the temperature of the oil at the top of the transformer tank |
| VUF | voltage unbalance factor (limit 2 %) |
