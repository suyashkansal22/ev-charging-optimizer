"""Fetch REAL hourly air temperature for the study's two design days in Chandigarh.

Source: Open-Meteo historical weather archive (ERA5-based), CC BY 4.0.
Days: a summer weekday in the June 2024 North-India heatwave and a winter weekday.
Writes data/weather/chandigarh_design_days.json (committed; the study never needs the
network). Run:  python scripts/fetch_design_days.py
"""
from __future__ import annotations

import json
import pathlib
import urllib.request
from datetime import datetime, timezone

LAT, LON = 30.7333, 76.7794
DAYS = {"summer": "2024-06-12", "winter": "2024-12-11"}
URL = ("https://archive-api.open-meteo.com/v1/archive?latitude={lat}&longitude={lon}"
       "&start_date={d}&end_date={d}&hourly=temperature_2m&timezone=Asia%2FKolkata")
OUT = pathlib.Path(__file__).resolve().parents[1] / "data" / "weather" / \
    "chandigarh_design_days.json"


def main() -> None:
    days = {}
    for name, day in DAYS.items():
        req = urllib.request.Request(URL.format(lat=LAT, lon=LON, d=day),
                                     headers={"User-Agent": "ev-charging-optimizer-data-fetch"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            hourly = json.loads(resp.read())["hourly"]
        temps = hourly["temperature_2m"]
        assert len(temps) == 24, f"expected 24 hourly values for {day}"
        days[name] = {"date": day, "weekday": datetime.fromisoformat(day).strftime("%A"),
                      "hourly_temperature_c": temps,
                      "min_c": min(temps), "max_c": max(temps),
                      "mean_c": round(sum(temps) / 24, 2)}
    OUT.write_text(json.dumps({
        "description": "Hourly air temperature (2 m) in Chandigarh on the grid study's "
                       "design days, IST hours 00..23.",
        "source": {"publisher": "Open-Meteo historical weather API",
                   "url": "https://open-meteo.com/", "license": "CC BY 4.0"},
        "location": {"lat": LAT, "lon": LON},
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "days": days}, indent=1) + "\n", encoding="utf-8")
    for name, d in days.items():
        print(f"{name}: {d['date']} ({d['weekday']}) {d['min_c']}..{d['max_c']} C")


if __name__ == "__main__":
    main()
