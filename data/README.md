# data/ — the real-world data the simulation is anchored to

The project simulates a city of EV drivers, but it anchors that simulation to **real data
wherever real data exists**. This folder holds those datasets, where each one came from,
and what is still simulated.

The app reads these files through `api/app/realdata.py` (mounted at `/data` in Docker).
They are committed, so the app works offline; the `scripts/fetch_*.py` scripts rebuild them.

## What's real and what's simulated

| Dataset | File | Real | Simulated | Source & licence |
|---|---|---|---|---|
| Electricity demand shape | `grid/demand_profile_india.json` | Hourly demand curve for each month, weekday vs weekend (Jan 2024 – Jun 2025, 12,984 hours) | Each transformer's capacity and how loaded it is at peak | Grid-India via [Mendeley Data](https://data.mendeley.com/datasets/y58jknpgs8/2), CC BY 4.0. All-India demand used as the shape for Chandigarh |
| Heat effect on demand | same file, `temperature_sensitivity` | +1.23% demand per °C above 22.5 °C daily mean (R² 0.57, 541 days) | — | Demand above + [Open-Meteo](https://open-meteo.com/) historical temperatures for Chandigarh, CC BY 4.0 |
| Weather | live API; `weather/chandigarh_snapshot.json` is the offline fallback | Live Chandigarh temperature | — | [Open-Meteo](https://open-meteo.com/), CC BY 4.0 |
| Substations | `grid/substations_osm.json` | 50 substation locations in the tricity (66 kV / 220 kV where tagged) | Capacities and loads | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0 |
| EV models | `vehicles/ev_models_india.json` | Battery sizes and max DC charging power of 7 popular Indian EVs; 2025 brand sales shares | Each car's position, battery level and trips | Manufacturer and motoring-press specs (links per model in the file) |
| Transformer standards | `grid/is1180_distribution_transformers.json` | IS 1180 (Part 1) standard ratings, impedance, maximum losses by efficiency level, temperature-rise limits | Which rating each transformer has | [BIS overview of IS 1180](https://www.bis.gov.in/wp-content/uploads/2022/04/Transformers-_compressed.pdf) (facts from a published standard) |
| LV network | `grid/lv_network.json` | Conductor resistances (IS 8130), declared 400 V and the +/-6 % band | The layout behind each transformer (4 house feeders of 8 x 40 m, a 120 m cable per station) | Standard conductor and supply-code values; layout is a typical urban arrangement |
| Road routing | live API (`api/app/travel.py`) | Road distance and drive time on the real street network | Traffic (free-flow speeds, no live congestion) | [OSRM](https://project-osrm.org/) on OpenStreetMap data, ODbL 1.0 |

**Still fully simulated:** individual cars and their trips, transformer capacities and loads,
station occupancy, and electricity prices. No public source exists for live EV positions or
a utility's transformer data. Real prices (IEX exchange data) and real station locations
(Open Charge Map, which needs a free API key) are the next candidates.

## Rebuilding the data

```bash
pip install -r scripts/requirements-data.txt   # only openpyxl, for the demand file
python scripts/fetch_demand_profile.py         # ~0.7 MB download from Mendeley + Open-Meteo archive
python scripts/fetch_substations.py            # OpenStreetMap Overpass API
python scripts/fetch_weather.py                # Open-Meteo snapshot (offline fallback)
```

`vehicles/ev_models_india.json` is curated by hand; every model lists its sources.

## Using the data in the API

- `GET /context/now`: live weather, the real demand-curve value for this hour and the next
  24 hours, the heat multiplier, and a provenance entry for every dataset.
- `POST /requests`: routes the car over real roads; the `X-Route-Source` response header
  says `osrm` or `haversine` (the offline fallback).
- Settings: `ROUTING_MODE=osrm|haversine`, `OSRM_URL`, `WEATHER_MODE=live|snapshot`,
  `DATA_DIR`.

## Attribution

When showing these data in the UI, credit: "© OpenStreetMap contributors (ODbL)",
"Weather data by Open-Meteo.com (CC BY 4.0)", "Demand data: Grid-India via Mendeley Data
(CC BY 4.0)".
