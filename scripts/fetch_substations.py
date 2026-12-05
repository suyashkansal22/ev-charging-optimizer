"""Fetch REAL power-substation locations for the Chandigarh tricity from OpenStreetMap.

Source: OpenStreetMap contributors via the Overpass API (data under ODbL 1.0 —
        attribution "© OpenStreetMap contributors" is required wherever it is shown).

Why substations: the utility's distribution-transformer data is not public, so the
grid model keeps SIMULATED capacities and loads, but anchors them at REAL substation
locations so the map's grid layer sits where the grid actually is.

Run:  python scripts/fetch_substations.py
Writes data/grid/substations_osm.json (committed, so the app needs no network for it).
Stdlib only.
"""
from __future__ import annotations

import json
import pathlib
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

# Chandigarh + Mohali + Panchkula ("tricity"): south, west, north, east
BBOX = (30.62, 76.65, 30.80, 76.92)
ENDPOINTS = ("https://overpass-api.de/api/interpreter",
             "https://overpass.kumi.systems/api/interpreter")
QUERY = ('[out:json][timeout:60];'
         'nwr["power"="substation"]({s},{w},{n},{e});'
         'out center tags;').format(s=BBOX[0], w=BBOX[1], n=BBOX[2], e=BBOX[3])
OUT = pathlib.Path(__file__).resolve().parents[1] / "data" / "grid" / "substations_osm.json"
UA = {"User-Agent": "ev-charging-optimizer-data-fetch"}


def _parse_voltage_kv(raw: str | None) -> list[float]:
    """OSM voltage is in volts, ';'-separated for multi-level stations: '66000;11000'."""
    if not raw:
        return []
    out = []
    for part in raw.split(";"):
        try:
            out.append(round(float(part.strip()) / 1000.0, 1))
        except ValueError:
            pass
    return sorted(set(out), reverse=True)


def fetch() -> list[dict]:
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    last_err: Exception | None = None
    for attempt in range(4):
        for url in ENDPOINTS:
            try:
                req = urllib.request.Request(url, data=body, headers=UA)
                with urllib.request.urlopen(req, timeout=90) as r:
                    raw = r.read()
                if raw[:1] == b"{":                 # Overpass returns HTML when busy
                    return json.loads(raw)["elements"]
                last_err = RuntimeError(f"{url} returned a non-JSON (busy) page")
            except Exception as exc:                # network error / timeout
                last_err = exc
        time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"Overpass unavailable: {last_err}")


def to_row(el: dict) -> dict:
    tags = el.get("tags", {})
    centre = el.get("center", el)
    return {
        "osm_id": f"{el['type']}/{el['id']}",
        "name": tags.get("name"),
        "operator": tags.get("operator"),
        "substation_type": tags.get("substation"),      # e.g. distribution, transmission
        "voltage_kv": _parse_voltage_kv(tags.get("voltage")),
        "latitude": round(centre["lat"], 6),
        "longitude": round(centre["lon"], 6),
    }


def main() -> int:
    rows = sorted((to_row(e) for e in fetch()), key=lambda r: r["osm_id"])
    doc = {
        "description": "Power substations mapped in OpenStreetMap for the Chandigarh "
                       "tricity. Locations are real; capacities and loads used by the "
                       "simulator are NOT from this file (they are simulated).",
        "source": {"name": "OpenStreetMap via Overpass API",
                   "url": "https://www.openstreetmap.org/copyright",
                   "license": "ODbL 1.0 — © OpenStreetMap contributors",
                   "query": QUERY},
        "bbox": {"south": BBOX[0], "west": BBOX[1], "north": BBOX[2], "east": BBOX[3]},
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "count": len(rows),
        "substations": rows,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(rows)} substations -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
