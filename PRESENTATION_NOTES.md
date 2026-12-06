# Presentation Notes: Smart EV Charging Coordinator

These notes are for you, the presenter. They explain what the demo shows, where every number comes from, what to click, and what to say.

---

## 0. The whole project in 30 seconds

> In the evening, the same neighbourhood transformer that powers 200–260 homes also powers the EV charging station. At 7–10 PM everyone cooks, runs ACs **and** plugs in their car at the same time. The transformer gets overloaded, voltage drops, it overheats, and sometimes the fuse blows and the whole area goes dark. Drivers wait in long lines at the same few stations while other stations sit empty.
>
> Our **Smart EV Charging Coordinator** watches every transformer's load and every station's queue. It tells each driver **where** and **when** to charge, and controls **how fast** each charger runs, so no transformer ever goes above 90%.
>
> We simulated a Chandigarh-like city for 30 days (18,705 charge requests), once without and once with our system. Result: transformer overloads drop from **18.6 hours a day to zero**, power cuts drop from **19 to zero**, evening waiting time drops from **18 min to 1 min**, and **no driver is turned away**. No new transformers or cables are needed.

---

## 1. Opening the demo

- **File:** `ev-charging-optimizer/demo/EV-Demo.html`. Double-click it. It opens in Chrome or Edge and needs **no internet and no installation**.
- Press **F11** for full screen. It starts automatically at **5:00 PM** in "Without our system" mode and begins playing.
- **Keys:** `Space` play/pause · `B` without our system · `A` with our system · `S` side by side.
- **Time jumps:** buttons under the map (Morning, 6 PM, 7:30 PM, 9 PM, Night). You can also click or drag anywhere on the time bar.
- **Speed:** Slow / Normal / Fast. At Normal, 1 second = 5 minutes of city time.
- **Backup:** copy `EV-Demo.html` to a pen drive and email it to yourself. If the laptop fails, any computer with a browser can run it.

**Before you present:** laptop on charger, browser zoom at 100%, close other tabs, open the file once to check.

---

## 2. Be honest about what this is

- This is a **simulation-based prototype**. The city, cars and grid are modelled, not measured. Say **"in our simulation"** or **"our simulated city"**. This is normal practice: most papers on EV charging (the IEEE papers in our synopsis) also test on simulated feeders.
- The numbers are **really computed**, not typed in. The demo runs a minute-by-minute simulation of 30 days, twice, every time it opens (it takes under a second). The **"Run the 30-day simulation again"** button actually re-runs it. A fixed random seed means it gives the same numbers every time, so results are repeatable.
- The repo also contains a C++ optimizer engine, a FastAPI backend and a Python grid simulator. **This visual demo does not call them.** It runs the same decision rules (transformer limit, most-urgent-first, cheapest time slot) inside the browser so it works offline. If asked, say exactly that.
- Driver names (Aman, Priya, Rohit) are names we gave to simulated cars. Number plates are random.

---

## 3. The problem (BEFORE) in plain words

1. **One transformer, two jobs.** A neighbourhood (distribution) transformer, e.g. 630 kVA, steps 11 kV down to 415 V. It feeds the homes **and** the charging station in that sector.
2. **Peaks collide.** Homes peak at 8–10 PM (cooking, ACs, TV). EV charging also peaks at 6–10 PM (people coming home). Together they exceed the transformer's rating.
3. **Overload has three effects:**
   - **Heat:** copper losses grow with the square of current, the winding heats up, and the insulation ages much faster.
   - **Low voltage:** more current means more voltage drop, so houses at the end of the line get 210–215 V instead of 230 V.
   - **Power cuts:** if the overload lasts long enough, the LT fuse/breaker operates and the whole sector goes dark.
4. **Drivers are blind.** Everyone drives to the nearest or most popular station, so a few stations have long lines and others sit empty. Some drivers give up and go home with a low battery.

## 4. The solution (AFTER) in plain words

Our coordinator does three things, every minute:

1. **Never load a transformer above 90%.** It reads each transformer's load from its meter and gives every charger a speed limit so the total stays under 90%. The 10% margin keeps voltage healthy and the transformer cool.
2. **The driver in a hurry goes first.** When power is tight, cars that have more time charge a bit slower, and urgent cars get full speed.
3. **Not in a hurry? Charge at night.** Drivers who don't need the car until later or next morning are offered a slot between 10 PM and 2 AM at the night price (₹14 instead of ₹22 per unit). Slots are spread out so we don't create a new peak at 10 PM.

Plus **smart routing**: the app sends each driver to the station that has a free charger **and** spare transformer capacity, even if it's a little farther (0.4 km extra on average).

It needs no new transformers or cables. It only needs: a smart meter on each transformer (already being installed under the government's RDSS scheme), chargers that accept a remote speed limit (the open OCPP standard), and a server plus phone app.

---

## 5. BEFORE vs AFTER: condition of the grid, the stations and the drivers

All numbers are **30-day averages** from the simulation (18,705 charge requests, 624 a day), unless marked otherwise. They match what the **30-Day Results** screen shows.

### 5.1 Power grid (for the electricity department)

| | Without our system | With our system |
|---|---|---|
| Highest transformer load (worst one, average day) | **128%** (up to 135%) | **90%** |
| Hours of overload per day (all 8 transformers added) | **18.6 h** | **0 h** |
| Power cuts caused by overload (30 days) | **19** (on 15 of 30 days, 45 min each) | **0** |
| Homes left without power | ~121 home-hours a day | 0 |
| Lowest voltage at a station (safe minimum 219 V) | **212 V** | **221 V** |
| Hottest transformer winding (design limit 110 °C) | **125 °C** | **98 °C** |
| Total city demand, evening peak (average day) | **3.8 MW** | **3.5 MW** |
| Load factor (average ÷ peak; higher is better) | 0.70 | 0.76 |

**Before:** on an average day, 6 of the 8 transformers go above 100% in the evening. The worst is **T1 Sector 22** (630 kVA): it is overloaded about 5 hours a day and caused 17 of the 19 power cuts. Voltage sags to around 212 V and windings run at about 125 °C, which wears out the insulation much faster.

**After:** every transformer stays at or below 90%, all day, every day. There were no overloads and no power cuts. Voltage never goes below 221 V, and the winding temperature stays under 100 °C. In our simulation, T1's insulation wears out about **5× slower** (IEEE C57.91 ageing formula: 0.47 → 0.09 "days of life used per day"). Use this only if asked, because it isn't shown on screen.

### 5.2 Charging stations (for station owners)

| | Without our system | With our system |
|---|---|---|
| Customers served per day (all 8 stations) | **593** | **624** (+5%) |
| Customers lost (gave up, or no power) | **30 per day** | **0** |
| Customers at the 2 quietest stations (Sector 26 + Industrial Area) | **110/day** | **156/day** (+42%) |
| Evening use (5–11 PM), busiest vs quietest station | **92% vs 39%** | **85% vs 57%** |
| Energy sold per day | **13.0 MWh** | **13.7 MWh** (+5%) |

**Before:** Sector 17, 22, 34 and 35 are jammed (85–92% of chargers busy between 5 and 11 PM, lines of 6–10 cars), while Industrial Area sits mostly idle (39%). Every power cut shuts a station down completely.

**After:** load is spread across the city. Quiet stations get regular customers, because their transformers have spare capacity in the evening once offices and factories close. No customers are lost, so the same chargers sell 5% more electricity.

### 5.3 Drivers

| | Without our system | With our system |
|---|---|---|
| Average wait in line, 5–10 PM | **18 min** | **1 min** |
| Longest single wait in a day | **79 min** | **30 min** |
| Drivers who could not charge | **30/day (4.8%)** | **0** |
| Car ready by the time the driver needed it | **94.8%** (966 late in 30 days) | **100%** (0 late) |
| Average bill per charge | **₹415** | **₹393** |
| Drivers who chose a night slot | – | 18.7% of drivers, each saved **₹139 (31%)** |
| Extra distance driven | – | **0.4 km** on average |

**Before:** drivers drive to the nearest station without knowing the line. In the evening they wait 18 minutes on average and up to 79. 1 in 20 gives up or finds the station dark.

**After:** the app tells them where a charger will be free, so nobody is turned away. Drivers who aren't in a hurry save about a third of their bill by charging at night. To be honest about the trade-off: 14% of cars were charged a little slower at some point, but every one was still ready on time.

### 5.4 The live demo day: Tuesday, Day 8 (the day shown on the map)

Day 8 is the day closest to the 30-day average, and it has a power cut, so it's a good example.

| Time | Without our system | With our system |
|---|---|---|
| **6:00 PM** | 8 cars waiting · T1 at 112% · lowest 216 V | 0 waiting · all transformers ≤ 90% · 221 V |
| **7:30 PM** | 22 cars waiting · 3 transformers overloaded (T1 118%, T2 118%, T4 106%) · 214 V | 0 waiting · 0 overloaded · 221 V · 20 cars booked for night |
| **9:00 PM** | 23 waiting (longest 37 min) · **5 of 8 overloaded** (T1 125%, T2 124%) · 213 V · 16 drivers already failed to charge | 0 waiting · 0 overloaded · 221 V · 35 booked for night · 0 failed |
| **9:18 PM** | **POWER CUT in Sector 22**: T1 stayed above 125% for 20 min, the fuse blew, 260 homes & shops plus the station go dark until **10:03 PM** | No cut. T1 held at 90% |
| **Whole day** | 31 drivers could not charge · 1 power cut | 0 could not charge · 0 power cuts |

---

## 6. Demo script: what to click and what to say (about 8 minutes)

### Step 1: Live City, "Without our system" (2 min)

The demo opens here and starts at 5 PM.

*Say:* "This is our simulated city, laid out like Chandigarh's sectors. The two fenced boxes with two linked circles are the **66/11 kV substations** (two linked circles is the electrical symbol for a transformer). The thin grey lines are the **11 kV feeders**. The small labels, T1 to T8, are the **neighbourhood transformers**, showing how loaded they are. The dot next to each one is green when safe, amber near the limit, red when overloaded. Colour on this map only ever means something needs attention. The small boxes are **charging stations**: each white bar is a charger in use, amber dots are cars **waiting in line**, and white dots on the roads are cars driving to charge."

Click **7:30 PM**.
*Say:* "Evening peak. People come home, switch on ACs, start cooking, and plug in their cars, all at the same time. Look at Sector 22, 35 and 34: their transformers are red, at 118%. On the right: 22 cars waiting in line, and voltage has dropped to 214 V."

Click **9 PM** and let it play. Point at the **event feed** on the right ("gave up", "OVERLOADED").
At **9:18 PM** Sector 22 goes dark, with a red "Power cut · 260 homes dark" label on the road below it.
*Say:* "The Sector 22 transformer stayed above 125% for 20 minutes and its fuse blew. 260 homes, shops and the charging station are now in the dark for 45 minutes. This is not because of a fault. It's simply too many people charging at the same time."

### Step 2: Switch to "With our system" (press **A**) (1 min)

*Say:* "Same city, same cars, same minute. The only difference is our system. The red is gone: every transformer has a green dot, held at 90% or below. Nobody is waiting in line. Voltage is a healthy 221 V. The feed shows what the system is doing: sending cars to stations with free chargers, and booking drivers who are not in a hurry into a cheaper night slot."

### Step 3: Side by side (press **S**) (1 min)

Let it play from about 9 PM.
*Say:* "Left is how charging works today, right is with our system, running at the same moment. Left: overloads, a power cut, people giving up. Right: calm."

### Step 4: Power Grid tab (1.5 min)

*Say:* "This is the electrical single-line diagram: 66 kV grid supply, two 66/11 kV substations, eight 11 kV/415 V distribution transformers, each feeding homes and a charging station. Each card shows live load, voltage and winding temperature."

Make sure **T1 · Sector 22** is selected (it is by default) and scroll down to the two charts.
*Say:* "The dark grey area is what homes and shops use. Normal life, we can't change it. The lighter area on top is EV charging. Whenever the total crosses the red dashed line, the transformer is overloaded. The gap at 9:18 PM is the power cut. With our system, the charging (now green) fills the space up to 90% and the rest moves to the night. It never crosses the line."

### Step 5: Driver's Experience tab (1.5 min)

Three real cars from the simulated Tuesday:
- **Aman** (7:04 PM, battery 27%, needs his car soon). **Before:** drives to the nearest station, Sector 34, finds all 4 chargers busy, **waits 38 min**, total 1 h 21 min. **After:** the app sends him to Industrial Area (1.7 km), **no wait**, done in 44 min.
- **Priya** (6:38 PM, battery 15%, doesn't need her car till morning). **Before:** waits 25 min, pays **₹571** at peak price. **After:** books an 11 PM slot at ₹14/unit, pays **₹363**, **saves ₹207**.
- **Rohit** (9:18 PM, battery 28%). **Before:** reaches Sector 22 during the **power cut** and goes home with no charge. **After:** books a midnight slot and is fully charged by 12:46 AM.

*Point at the phone:* "This is what the driver sees: the best station right now, the wait, the ready-by time and the cost, and a warning to avoid the crowded nearest station."

### Step 6: 30-Day Results tab (1.5 min)

Click **"Run the 30-day simulation again"**. It really re-runs 30 days for both systems (identical results, fixed seed).
*Say:* "We didn't test one evening. We ran 30 days, with 18,705 charge requests, twice." Then read **one or two numbers from each column** (see section 5). Point at the "Total power" chart: "The evening peak comes down and charging fills the quiet night. Engineers call this **peak shaving and valley filling**."

### Step 7: How It Works tab (30 s) and close

*Say:* "Four steps: the driver asks, the system checks transformer load, queues and price, it decides where, when and how fast, and the chargers follow. It needs a meter on each transformer, chargers that accept a speed limit, and software. **No new transformers, no new cables.**"

**Closing line:** "As EVs grow, cities will either spend crores upgrading transformers, or use the grid they already have more intelligently. Our system is the second option: safer grid, happier drivers, busier stations."

---

## 7. Electrical ideas you should be able to explain

- **kVA vs kW:** transformers are rated in kVA (apparent power). kW = kVA × power factor. We used a power factor of 0.95, so a 630 kVA transformer can supply about 600 kW.
- **Loading %:** the load drawn (kVA) divided by the rating (kVA). 100% is the full rated load. The demo shows this % on every transformer.
- **Why overload is bad:** copper loss = I²R, so 120% load gives about 1.44× the heat. Winding temperature rises. Insulation life halves for roughly every 6–7 °C above 110 °C (IEEE C57.91). That's why we show winding temperature.
- **Voltage drop:** ΔV ≈ I(R cos φ + X sin φ). More current means more drop. We used 230 V nominal with a ±5% band (219–241 V), as in our synopsis. Indian supply rules allow about ±6% at low voltage, so ±5% is the stricter target. Low voltage makes motors (AC compressors, pumps) draw more current and overheat, and lights dim.
- **Protection:** distribution transformers have LT fuses or breakers. A long overload blows them and everyone on that transformer loses supply. Our model: above 125% for 20 minutes, the fuse blows and it takes 45 minutes to restore.
- **Peak shaving / valley filling:** reducing the highest demand and moving it into low-demand hours. This flattens the load curve.
- **Load factor** = average load ÷ peak load. A higher value means the grid is used more evenly: 0.70 → 0.76 in our results.
- **Time-of-day (ToD) tariff:** electricity costs more at peak hours and less at night. India is introducing ToD tariffs. We used ₹14 at night (10 PM–6 AM), ₹18 by day, ₹22 in the evening peak (6–10 PM).
- **Voltage levels:** 66 kV (sub-transmission) → 11 kV (distribution feeders) → 415 V three-phase / 230 V single-phase (to consumers).

---

## 8. How the simulation works (so you can defend the numbers)

**The city:** 27 sectors in a grid like Chandigarh's (7 km × 3.6 km). Cars drive along the road grid at about 25 km/h.

**The grid:** 2 substations (66/11 kV, 20 MVA) feeding 8 distribution transformers (400–1000 kVA). Each transformer powers one charging station plus homes, shops or factories (1,290 connections in total).

**Normal load:** each transformer follows a typical summer-day curve for its area: residential (peaks 9 PM), market/commercial (peaks midday), offices (daytime), industry (daytime). Each day varies slightly.

**Stations:** 8 stations, 46 fast chargers of 60 kW. Cars actually charge at 25–50 kW depending on the model.

**Cars:** 640 charge requests on weekdays, 580 on weekends, mostly between 6 and 10 PM. Batteries are 30–60 kWh, arriving at 10–42% and charging to 80%. 45% need the car soon, 25% within 4–6 hours, 30% not until the next morning.

**"Without" rules (today):** each driver goes to the nearest station. If the line looks longer than they're willing to wait (30–80 min), they leave. Chargers always run at full speed.

**"With" rules (our system):**
- 85% of drivers use the app; 15% ignore it and behave as today.
- For each request, the system estimates for every station: drive time + predicted wait + charging time (given the transformer's spare capacity), and picks the best.
- Flexible drivers are offered a night slot (80% accept), spread out between 10 PM and 2 AM.
- Every minute, at every transformer, power is given to the most urgent car first, up to the 90% limit.

**Both systems see exactly the same 18,705 cars** (same times, same batteries, same locations). That makes it a fair comparison.

---

## 9. Questions the professor may ask, with answers

**"Is this real data?"**
No, it's a simulation of a model city based on Chandigarh's layout, using typical Indian values. The important part is that both systems face exactly the same cars and the same grid, so the difference comes only from our system. We can re-run it live, and it gives the same result.

**"Why not just install bigger transformers?"**
That costs several lakh rupees per location plus cabling and months of work, and as EVs keep growing you'd have to do it again. Our system uses the capacity that already exists. Notice that the industrial and office-area transformers sit half-empty in the evening; we simply use that spare capacity.

**"What if drivers don't follow the app?"**
We modelled that: 15% of drivers ignore it. The grid is still protected, because the system controls charger speed at the station. It doesn't depend on the driver obeying.

**"Won't moving everyone to the night create a new peak at 10 PM?"**
We spread the night bookings across 15-minute slots from 10 PM to 2 AM, choosing the emptiest ones. Homes use much less power at night, so the total city peak still goes down (3.8 → 3.5 MW) and every transformer stays ≤ 90%.

**"Why 90%, not 100%?"**
It's a safety margin for forecast errors and voltage. At 90% load our voltage stays at about 221 V, inside the ±5% band.

**"How does the system know the transformer load?"**
From a meter on each distribution transformer. India is installing these under the RDSS smart-metering scheme. The system also uses a forecast of typical household load for planning.

**"How does it control the chargers?"**
Fast chargers support the open **OCPP** protocol, which lets a central system set a power limit per charger.

**"What is the algorithm?"**
A fast priority-based scheduler, which takes milliseconds:
1. Route each request to the station with the lowest drive + wait + charge time, given the transformer's spare capacity.
2. Offer flexible drivers the cheapest, least-loaded night slot.
3. Every minute, share each transformer's spare power: the most urgent car first, up to 90%.

**"Why is the bill only 5% lower on average?"**
Only drivers who choose a night slot pay less (₹139 less, 31%). Urgent drivers still charge during the expensive peak hours. We don't force anyone to wait. The main benefit is the grid and the waiting time, and the saving is a bonus.

**"Drivers drive extra distance?"**
0.4 km on average, which saves around 17 minutes of waiting.

**"Where is the C++ engine / backend?"**
The repository has the C++ optimizer, FastAPI backend and Python grid simulator. For this presentation demo we implemented the same rules inside the web page, so it runs offline on any laptop.

**"How accurate is your voltage model?"**
It's simplified: voltage falls in a straight line as load rises (230 V × (1.05 − 0.10 × loading)). A full load-flow study (for example in OpenDSS) is our next step.

---

## 10. Limitations and future work

**Be upfront if asked:**
- Simulated city and simplified grid models: linear voltage drop, a single power factor, three-phase balance not modelled.
- Charging speed is modelled as a constant average (real chargers slow down near full).
- Driver behaviour (patience, flexibility, app use) is assumed, not surveyed.
- One summer month only, and no field data yet.

**Future work:**
- Full load-flow on an IEEE test feeder using OpenDSS.
- Vehicle-to-Grid (V2G): cars giving power back at peak.
- Rooftop solar: charge in the afternoon when the sun is strongest.
- Pilot with one real station and its transformer meter.

---

## 11. Where everything is

| What | Where |
|---|---|
| The demo (double-click) | `ev-charging-optimizer/demo/EV-Demo.html` |
| Demo source code | `ev-charging-optimizer/demo/src/` |
| The simulation (all numbers come from here) | `demo/src/sim/simulate.ts` and `demo/src/sim/city.ts` |
| Print all numbers in the terminal | in `demo/`: `npm run results` |
| Rebuild the demo after changes | in `demo/`: `npm run build` |
| Original project (engine, API, simulator) | `engine/`, `api/`, `simulator/`, `dashboard/` (unchanged) |
