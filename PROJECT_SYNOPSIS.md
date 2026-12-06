# PROJECT SYNOPSIS
## EV Smart Charging & Grid Optimization System
*A Grid-Aware Charging Coordinator for Low-Voltage Power Networks*

---

### 1. PROBLEM STATEMENT
Rapid electric vehicle (EV) adoption is introducing high-power demands onto local distribution networks that were not originally designed for simultaneous heavy charging. When multiple EVs plug in at the same time—typically during evening peak hours—their combined power draw creates critical electrical challenges for power utilities:

* **Transformer Overloading:** High combined charging demand exceeds local distribution transformer capacities (kVA ratings), accelerating thermal wear and risking equipment failure.
* **Voltage Drops:** Heavy power draw causes voltage levels along local distribution lines to sag below acceptable grid quality standards.
* **Peak Demand Spikes:** Uncoordinated charging creates sharp peak demand surges, forcing utilities to activate expensive peaking power plants and upgrade infrastructure prematurely.
* **Unbalanced Grid Loading:** Single-phase charging stations can cause uneven loading across the three power phases, increasing energy losses.

Existing charging systems usually operate in isolation, treating every vehicle as an urgent priority without checking real-time grid conditions. However, EV charging is inherently flexible; charging schedules can be shifted by a few hours or throttled slightly without impacting the driver's travel plans.

---

### 2. STAKEHOLDERS & THEIR NEEDS
* **EV Owner / Driver:** Wants a sufficiently charged battery by departure time at the lowest possible cost, with an option to earn credits through Vehicle-to-Grid (V2G) power sharing.
* **Charge Point Operator (CPO):** Wants to serve more vehicles efficiently, maximize charger utilization, and avoid expensive utility peak-demand penalties.
* **Grid Operator / Utility:** Wants to prevent transformer overloads, flatten peak load curves, maintain stable grid voltage, and smoothly integrate local solar generation.

---

### 3. OBJECTIVE
The main objective of this project is to develop an intelligent, real-time **Smart Charging & Grid Optimization Coordinator** that automatically schedules and controls EV charging rates across local distribution networks. 

#### Key Project Objectives:
1. **Prevent Grid Overloads:** Automatically keep the total power demand on every distribution transformer within safe operating limits.
2. **Flatten Peak Grid Demand (Peak Shaving):** Shift high-power charging away from peak evening hours ($6:00\text{ PM} - 10:00\text{ PM}$) into off-peak overnight hours or periods of high local solar generation.
3. **Minimize Charging Costs:** Automatically schedule charging during cheap electricity tariff periods (Time-of-Use dynamic pricing) to save money for drivers.
4. **Maintain Voltage Quality:** Ensure grid voltage across neighborhood lines stays within safe operating ranges ($\pm 5\%$) using smart power allocation and V2G support.
5. **Fast & Scalable Control Engine:** Build a high-performance optimization software engine capable of calculating optimal charging schedules for hundreds of vehicles in under 1 second.

---

### 4. PROPOSED SOLUTION
The proposed solution is a grid-aware software coordinator that connects charging stations directly with local power grid capacity monitoring. Every charging station is mapped to the specific distribution transformer and grid phase feeding it.

The system continuously monitors transformer loading, local solar power generation, electricity prices, and driver charge requests. When a vehicle plugs in, the coordinator calculates a custom charging schedule (when to charge, at what speed, and for how long). 

If a transformer approaches its capacity limit, the system automatically slows down or pauses charging for non-urgent vehicles, resuming at full speed when grid load drops. During critical peak demand hours, vehicles with V2G capability can briefly send excess power back to the grid to assist local transformers, earning rewards for the driver.

---

### 5. METHODOLOGY
The project follows a structured electrical and software engineering workflow:

```
  [1. Grid Telemetry & Capacity Limits] + [2. EV Battery Needs & Prices]
                                  │
                                  ▼
                [3. Smart Optimization Engine (C++)]
             (Calculates Safe & Cheap Charging Speeds)
                                  │
                                  ▼
                [4. Real-Time Charging Dispatch]
           (Sends Control Commands to Station Chargers)
                                  │
                                  ▼
              [5. OpenDSS & SimPy Grid Co-Simulation]
          (Verifies Transformer Load & Voltage Stability)
```

#### Step 1: Electrical Network & Load Modeling
* Map the local neighborhood distribution grid topology (lines, transformers, and phases) using standard IEEE benchmark network models.
* Track background household electricity demand and local solar generation profiles across 24-hour periods.

#### Step 2: Smart Optimization Algorithm Formulation
Develop a mathematical optimization model that balances driver needs with grid safety constraints:
* **Primary Goal:** Minimize overall charging cost + minimize peak transformer load.
* **Safety Constraints:**
  1. *Transformer Capacity:* Total household load + EV charging must never exceed transformer rated limit.
  2. *Voltage Limits:* Line voltage must stay within safe limits ($0.95 - 1.05\text{ p.u.}$).
  3. *Battery Target:* Every vehicle must reach the driver's requested State of Charge ($\text{SoC}$) before their planned departure time.

#### Step 3: High-Performance Software Development
* **Fast C++ Engine:** Write the core mathematical solver in C++ for maximum computational speed, integrated with Python using `pybind11`.
* **Backend API & Cache:** Build a FastAPI web server backed by Redis in-memory storage to handle live telemetry data and driver plug-in events.
* **Standard Control Protocol:** Communicate with physical chargers using standard charging protocols (OCPP 2.0.1).

#### Step 4: Grid Simulation & Testing
* Run co-simulations combining **OpenDSS** (electrical power flow simulator) and **SimPy** (event simulator) to test performance under realistic driver arrival and departure scenarios.

---

### 6. WHAT THE FINISHED SYSTEM LOOKS LIKE — USER'S PERSPECTIVE
* **EV Driver Perspective:** Opens an easy-to-use mobile or web app, inputs departure time and target battery level (e.g. 80%), and taps "Find Charge". The app displays upfront pricing, guarantees the vehicle will be ready on time, and highlights savings achieved through off-peak charging.
* **Grid Operator Perspective:** Views a live interactive map dashboard showing neighborhood grid health, real-time transformer load levels (% capacity), line voltage heatmaps, and load-shifting graphs comparing uncoordinated vs. smart charging.
* **System Autonomous Action:** The coordinator continuously makes subtle background adjustments—lowering charge speeds during demand surges and boosting them overnight—keeping the grid safe without requiring manual intervention.

---

### 7. EXPECTED OUTCOME
1. **$> 30\%$ Peak Load Reduction:** Significantly reduces peak transformer loading during high evening demand hours.
2. **Zero Voltage Violations:** Prevents line voltage drops, keeping power quality stable across all connected homes.
3. **$20\% - 35\%$ Cost Savings:** Cuts charging costs for drivers by maximizing off-peak electricity use.
4. **Working Software Prototype:** Delivers a complete, testable software package including the C++ optimization engine, grid simulator, API server, and live operator dashboard.

---

### 8. TIMELINE
The project is organized into 6 manageable phases over a 24-week period:

| Phase | Duration | Focus Area | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **Phase 1: Research & Requirements** | Weeks 1 – 3 | Study grid standards (IEEE 1547, IEC 61851), electricity tariffs, and system requirements. | Requirements specification & system architecture layout. |
| **Phase 2: Grid & Battery Modeling** | Weeks 4 – 7 | Build distribution feeder models in OpenDSS and model battery charging kinetics. | Simulated OpenDSS grid model & Python load flow tool. |
| **Phase 3: Optimization Engine** | Weeks 8 – 12 | Write the core optimization math in C++ with Python bindings. | C++ `ev_engine` module with $<1\text{s}$ solve time. |
| **Phase 4: API & Operator Dashboard**| Weeks 13 – 16 | Develop FastAPI web backend, live state cache, and Leaflet/React map dashboard. | Integrated REST API & live operator map dashboard. |
| **Phase 5: Grid Simulation & Testing**| Weeks 17 – 20 | Test system under realistic vehicle arrival scenarios; compare smart vs. uncoordinated charging. | Performance evaluation report & peak shaving results. |
| **Phase 6: Final Refinement & Report**| Weeks 21 – 24 | Perform final system testing, code cleanup, and complete the project documentation. | Production code repository & final project report. |

---

### 9. REFERENCES
1. **IEEE Standard 1547-2018:** *IEEE Standard for Interconnection and Interoperability of Distributed Energy Resources with Associated Electric Power Systems Interfaces*, 2018.
2. **IEC 61851-1 / ISO 15118:** *Electric Vehicle Conductive Charging System & Vehicle-to-Grid Communication Interface Standards*, 2020.
3. **Open Charge Alliance:** *Open Charge Point Protocol (OCPP) Version 2.0.1 Specification*, 2020.
4. **M. S. Turker et al.:** *"Optimal Power Flow Management and Smart Charging of Electric Vehicles in Low-Voltage Distribution Networks,"* IEEE Transactions on Power Systems, 2020.
5. **K. Clement-Nyns et al.:** *"The Impact of Charging Plug-in Hybrid Electric Vehicles on a Low-Voltage Distribution Grid,"* IEEE Transactions on Power Systems, 2010.
6. **Z. Darabi and M. Ferdowsi:** *"An Aggregated EV Charging Scenario to Minimize Grid Demand Variance,"* IEEE Transactions on Smart Grid, 2014.
7. **S. Deilami et al.:** *"Real-Time Coordination of Plug-in Electric Vehicle Charging in Smart Grids to Minimize Losses and Improve Voltage,"* IEEE Transactions on Smart Grid, 2011.
