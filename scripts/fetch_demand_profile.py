"""Build a REAL electricity-demand profile for the grid model.

Source: "Electricity Demand, Solar and Wind Generation Data of India at 1-hour interval"
        (Mendeley Data, doi:10.17632/y58jknpgs8.2, CC BY 4.0), provided by Grid-India
        (North-Eastern Regional Load Despatch Centre, Ministry of Power).
File:   "January 2024- June 2025.xlsx" — hourly all-India demand in MW (~0.7 MB).

What we keep: the SHAPE of a day. For every month we average each hour of the day,
separately for weekdays and weekends, then divide by that curve's peak so values are
0..1 ("fraction of the daily peak"). The grid model scales this shape onto each
transformer. All-India demand is used as the shape proxy for Chandigarh; the absolute
MW figures are kept only for reference.

Run (needs: pip install -r scripts/requirements-data.txt):
    python scripts/fetch_demand_profile.py
Writes data/grid/demand_profile_india.json. The JSON is committed, so the app never
needs this script or openpyxl at runtime.
"""
from __future__ import annotations

import io
import json
import pathlib
import statistics
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone

import openpyxl

DATASET_API = "https://data.mendeley.com/public-api/datasets/y58jknpgs8/files?folder_id=root&version=2"
FILENAME = "January 2024- June 2025.xlsx"
OUT = pathlib.Path(__file__).resolve().parents[1] / "data" / "grid" / "demand_profile_india.json"
UA = {"User-Agent": "ev-charging-optimizer-data-fetch"}


def _get(url: str, timeout: float = 120) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def download() -> bytes:
    files = json.loads(_get(DATASET_API))
    match = next(f for f in files if f["filename"] == FILENAME)
    return _get(match["content_details"]["download_url"])


def parse(xlsx: bytes) -> list[tuple[datetime, float]]:
    ws = openpyxl.load_workbook(io.BytesIO(xlsx), read_only=True, data_only=True)["Report"]
    rows = ws.iter_rows(values_only=True)
    header = next(rows)
    assert header[0] == "Timestamp" and header[1] == "Demand (MW)", header
    out = []
    for ts, demand, *_ in rows:
        if ts is None or demand is None:
            continue
        try:
            t = ts if isinstance(ts, datetime) else datetime.strptime(ts, "%d-%m-%Y %H:%M:%S")
        except ValueError:
            continue          # footer rows such as "Minimum" / "Maximum" / "Average"
        out.append((t, float(demand)))
    return out


def build_profile(samples: list[tuple[datetime, float]]) -> dict:
    # buckets[month][daytype][hour] -> list of MW readings
    buckets: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    daily: dict = defaultdict(list)
    for t, mw in samples:
        daytype = "weekend" if t.weekday() >= 5 else "weekday"
        buckets[t.month][daytype][t.hour].append(mw)
        daily[t.date()].append(mw)

    months = {}
    for m in range(1, 13):
        months[str(m)] = {}
        for daytype in ("weekday", "weekend"):
            hours = buckets[m][daytype]
            mean_mw = [round(statistics.fmean(hours[h]), 1) for h in range(24)]
            peak = max(mean_mw)
            months[str(m)][daytype] = {
                "shape": [round(x / peak, 4) for x in mean_mw],   # 0..1, peak hour = 1.0
                "mean_mw": mean_mw,
                "samples": sum(len(hours[h]) for h in range(24)),
            }

    all_mw = [mw for _, mw in samples]
    return {
        "description": "Average hourly electricity demand shape for India, by month and "
                       "weekday/weekend. 'shape' is a fraction of that day's peak hour.",
        "source": {
            "name": "Electricity Demand, Solar and Wind Generation Data of India at 1-hour interval",
            "publisher": "Grid-India (NERLDC, Ministry of Power) via Mendeley Data",
            "doi": "10.17632/y58jknpgs8.2",
            "url": "https://data.mendeley.com/datasets/y58jknpgs8/2",
            "file": FILENAME,
            "license": "CC BY 4.0",
        },
        "coverage": {
            "from": min(t for t, _ in samples).isoformat(),
            "to": max(t for t, _ in samples).isoformat(),
            "hourly_samples": len(samples),
            "region": "All-India (used as the shape proxy for Chandigarh)",
            "timezone": "IST (Asia/Kolkata), as published",
        },
        "stats_mw": {"min": round(min(all_mw), 1), "max": round(max(all_mw), 1),
                     "mean": round(statistics.fmean(all_mw), 1)},
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "months": months,
    }


ARCHIVE = ("https://archive-api.open-meteo.com/v1/archive?latitude=30.73&longitude=76.78"
           "&start_date={start}&end_date={end}&daily=temperature_2m_mean&timezone=Asia%2FKolkata")


def temperature_sensitivity(samples: list[tuple[datetime, float]]) -> dict:
    """How much does daily demand rise per degree of heat? Fit on REAL data:

        daily_mean_demand = a + b * max(0, chandigarh_daily_mean_temp - base)

    `base` (the comfort temperature above which cooling load kicks in) is chosen by grid
    search; `b` is reported as a fraction of the mean demand per degree C so the grid model
    can apply it to any transformer. Temperatures: Open-Meteo historical archive
    (ERA5-based), Chandigarh. Demand is all-India, so this is a proxy, not a local fit.
    """
    by_day: dict = defaultdict(list)
    for t, mw in samples:
        by_day[t.date()].append(mw)
    days = sorted(d for d, v in by_day.items() if len(v) == 24)
    url = ARCHIVE.format(start=days[0].isoformat(), end=days[-1].isoformat())
    daily = json.loads(_get(url))["daily"]
    temp = dict(zip(daily["time"], daily["temperature_2m_mean"]))
    pairs = [(temp[d.isoformat()], statistics.fmean(by_day[d]))
             for d in days if temp.get(d.isoformat()) is not None]

    best = None
    for base10 in range(140, 301, 5):                     # 14.0 .. 30.0 °C
        base = base10 / 10
        xs = [max(0.0, t - base) for t, _ in pairs]
        ys = [y for _, y in pairs]
        mx, my = statistics.fmean(xs), statistics.fmean(ys)
        sxx = sum((x - mx) ** 2 for x in xs)
        if sxx == 0:
            continue
        b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
        a = my - b * mx
        sse = sum((y - (a + b * x)) ** 2 for x, y in zip(xs, ys))
        sst = sum((y - my) ** 2 for y in ys)
        if best is None or sse < best["sse"]:
            best = {"base": base, "a": a, "b": b, "sse": sse, "r2": 1 - sse / sst}
    mean_demand = statistics.fmean(y for _, y in pairs)
    return {
        "model": "daily_demand = a + b * max(0, T_mean - base_c)",
        "base_c": best["base"],
        "pct_of_mean_demand_per_c": round(100 * best["b"] / mean_demand, 3),
        "r_squared": round(best["r2"], 3),
        "days_used": len(pairs),
        "temperature_source": "Open-Meteo historical archive (Chandigarh 30.73N 76.78E), "
                              "CC BY 4.0 — https://open-meteo.com/",
        "note": "All-India demand against Chandigarh temperature: a proxy for how "
                "strongly heat drives electricity demand, not a local measurement.",
    }


def main() -> int:
    samples = parse(download())
    profile = build_profile(samples)
    profile["temperature_sensitivity"] = temperature_sensitivity(samples)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(profile, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT} from {len(samples)} hourly samples "
          f"({profile['coverage']['from']} .. {profile['coverage']['to']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
