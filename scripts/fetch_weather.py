"""Save a snapshot of REAL Chandigarh weather from Open-Meteo (free, no API key).

The API reads live weather itself at runtime (api/app/realdata.py). This snapshot is
only the offline fallback, so a demo without internet still shows real (if dated)
temperatures instead of nothing.

Source: Open-Meteo forecast API — https://open-meteo.com/ (CC BY 4.0, attribution required).
Run:    python scripts/fetch_weather.py
Writes: data/weather/chandigarh_snapshot.json. Stdlib only.
"""
from __future__ import annotations

import json
import pathlib
import urllib.request
from datetime import datetime, timezone

LAT, LON = 30.7333, 76.7794          # Chandigarh (Sector 17)
URL = ("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
       "&current=temperature_2m,relative_humidity_2m,weather_code"
       "&hourly=temperature_2m&past_days=1&forecast_days=2&timezone=Asia%2FKolkata")
OUT = pathlib.Path(__file__).resolve().parents[1] / "data" / "weather" / "chandigarh_snapshot.json"


def main() -> int:
    req = urllib.request.Request(URL.format(lat=LAT, lon=LON),
                                 headers={"User-Agent": "ev-charging-optimizer-data-fetch"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = json.loads(r.read())
    doc = {
        "description": "Snapshot of Chandigarh weather, used only when the live "
                       "Open-Meteo call fails.",
        "source": {"name": "Open-Meteo forecast API", "url": "https://open-meteo.com/",
                   "license": "CC BY 4.0"},
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "latitude": LAT, "longitude": LON, "timezone": "Asia/Kolkata",
        "current": raw["current"],
        "hourly": {"time": raw["hourly"]["time"],
                   "temperature_2m": raw["hourly"]["temperature_2m"]},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT}: now {doc['current']['temperature_2m']} °C, "
          f"{len(doc['hourly']['time'])} hourly points")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
