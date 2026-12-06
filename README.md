# EV Smart Charging Router & Grid Optimizer

When many electric vehicles want to charge at once, plugging them all in together would
overload the local power transformer. This system takes each "I need a charge" request,
checks how stressed the grid is, predicts electricity prices, and tells each vehicle
**which station to go to** and **when to plug in** — without exceeding any transformer's
capacity.

![CI](https://github.com/suyashkansal22/ev-charging-optimizer/actions/workflows/ci.yml/badge.svg)

## Run it

```bash
docker compose up --build
```

Then open:
- Dashboard ........ http://localhost:3000   (landing page → "Dashboard" for the ops map)
- API docs ......... http://localhost:8000/docs
- Health check ..... http://localhost:8000/health

Check the whole loop end-to-end:

```bash
python scripts/smoke_test.py
```

## What's running

| Service     | Tech                     | State |
|-------------|--------------------------|-------|
| api         | FastAPI                  | Live. Uses the **real C++ engine**, falls back to a Python mock |
| engine      | C++17 + pybind11         | Greedy, urgency-ordered, grid-constrained optimizer, compiled into the api image |
| db          | PostgreSQL 16            | Stores charge requests, assignments, billing |
| redis       | Redis 7                  | Caches the live state; pub/sub feeds the `/ws/live` WebSocket |
| simulator   | SimPy + scikit-learn     | Grid model, price forecaster, vehicle generator (run from the CLI; not yet wired into the API) |
| dashboard   | React + Vite             | Landing page, ops map and driver pages (currently on mock data) |

The roadmap — turning this into a live, simulated city with a smart-vs-naive grid view —
is in [`AGENTS.md` §7](AGENTS.md).

## The one rule

Everything talks through the **data contract** in `contracts/schemas.md`.
Nobody invents their own field names. See `AGENTS.md` for the full working rules.

## The C++ engine — build & run

The optimizer lives in `engine/` and is **already wired into the stack**.
`docker compose up --build` compiles it into a Python module (`ev_engine`) inside the
api image; the API picks it up automatically:

```python
# api/app/main.py
try:
    import ev_engine as engine          # compiled C++ engine (built into the image)
except ImportError:                     # local dev without the build → naive Python mock
    from . import engine_stub as engine
```

Same `solve(vehicles, stations, transformers, routes, forecasts)` signature and return
shape as the mock, so nothing else changes. For engine internals and local builds (incl. a
standalone test that needs no Python), see [`engine/README.md`](engine/README.md).

## Folder map

```
contracts/   the data contract (schemas.md + livestate.md)
api/         FastAPI server, seed data, Postgres models, Redis live state, tests
engine/      C++ optimizer + pybind11 binding + standalone test
routing/     RouteInfo generator (haversine stand-in for a maps API)
simulator/   SimPy grid model, price forecaster, vehicle generator + tests
dashboard/   React app (landing page, ops map, driver pages)
scripts/     end-to-end smoke test
.github/     CI workflow
```

`INTEGRATION.md` describes how the original five-person split connected; it is kept for
history.
