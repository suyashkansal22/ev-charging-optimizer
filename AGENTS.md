# AGENTS.md — Project Context for AI Agents

> Read this fully before writing any code. `CLAUDE.md` simply imports this file.
> This file is the source of truth for *how* to work in this repo. The data shapes
> are in `contracts/schemas.md` — that is the source of truth for *what* the data is.

---

## 1. What we are building

An **EV Smart Charging Router & Grid Optimizer**. When many electric vehicles want to
charge at once, plugging them all in together would overload the local power transformer.
This system takes each "I need a charge" request, checks how stressed the grid is, predicts
electricity prices, and tells each vehicle **which station to go to** and **which time slot
to plug in** — minimizing cost without exceeding any transformer's capacity.

**End goal:** a *working* product with a **live grid view that impresses a non-technical
viewer** — a city map where cars drive, charge and load up transformers in real time, with a
clear "smart routing vs. everyone charges at the nearest station" comparison.

The project started as a 5-person team split by folder. **It is now built by two people**
with no folder ownership: change whatever a task needs, across components — but follow the
sync workflow in §10 so the two of you never overwrite each other.

---

## 2. Architecture — one loop

```
REQUEST  ->  CHECK GRID + PRICES  ->  DECIDE (optimize)  ->  STORE  ->  SHOW
(vehicle)    (sim + ML)              (C++ engine)           (DB/Redis)  (map)
```

**Golden rule:** vehicles and the dashboard never call the optimization engine directly.
Everything flows through the **FastAPI service** (`api/`). The dashboard is a read-only
consumer of the API (REST + WebSocket) and never runs optimization client-side.

---

## 3. Repo layout

| Folder        | Stack                    | What it does                                                   |
|---------------|--------------------------|----------------------------------------------------------------|
| `api/`        | FastAPI, PostgreSQL, Redis | Central server: endpoints, persistence, live state, WebSocket |
| `engine/`     | C++17 + pybind11 + CMake | The optimizer, compiled into the `ev_engine` Python module     |
| `simulator/`  | SimPy + scikit-learn     | Grid model, price forecaster, vehicle/demand generator         |
| `routing/`    | Python (stdlib)          | `RouteInfo` generator (haversine stand-in for a maps API)      |
| `dashboard/`  | React + Vite + Leaflet/MapLibre | Landing page, ops dashboard, driver pages                |
| `contracts/`  | markdown                 | Data contract (`schemas.md`) and Redis live-state contract     |
| `scripts/`    | Python / bash            | End-to-end smoke test                                          |
| `.github/`    | GitHub Actions           | CI: engine, Python tests, dashboard build                      |

---

## 4. The data contract (critical)

Full field tables are in `contracts/schemas.md`: `Vehicle`, `Station`, `Transformer`,
`RouteInfo`, `Forecast`, `Assignment`. The Redis snapshot shape is in
`contracts/livestate.md`.

The contract is **mirrored in five places**. A change to a field must update all of them in
the same commit:

1. `contracts/schemas.md`
2. `api/app/models.py` (Pydantic)
3. `engine/include/optimizer.hpp` (C++ structs)
4. `engine/bindings/bindings.cpp` (pybind11 marshalling)
5. `api/app/engine_stub.py` (Python fallback engine)

Rules: use the exact field names; never rename silently; prefer adding **optional** fields
so older callers keep working. `transformer_id` on both `Station` and `Transformer` is
intentional (foreign key).

---

## 5. The engine contract

```
solve(vehicles, stations, transformers, routes, forecasts) -> list[Assignment]
```

- The API imports the compiled C++ module and falls back to the Python stub if it is not
  built (see `api/app/main.py`). Both must keep the same signature and return shape.
- Hard constraints the engine must never violate: reachability (range vs distance), charge
  power `min(charger_power_kw, vehicle_max_charge_power_kw)`, per-station charger count and
  per-transformer capacity **in every time slot a charging session spans**.
- Keep it deterministic: identical input → identical output.

---

## 6. How to run & verify

```bash
docker compose up --build      # api(8000) + postgres(5432) + redis(6379) + dashboard(3000)
python scripts/smoke_test.py   # end-to-end check against the running stack
```

- Dashboard: http://localhost:3000 (landing page; ops view at `/dashboard`)
- API docs: http://localhost:8000/docs

Component checks (no stack needed):

```bash
# engine (needs g++):
g++ -std=c++17 -Iengine/include engine/src/optimizer.cpp engine/tests/smoke.cpp -o smoke && ./smoke
# Python tests:
pip install -r api/requirements.txt -r simulator/requirements.txt pytest httpx
python -m pytest api/tests simulator/tests
# dashboard:
cd dashboard && npm ci && npm run build
```

CI (`.github/workflows/ci.yml`) runs all of the above on every push and pull request.

**Definition of done for any change:** the stack still boots, `POST /optimize` still returns
assignments matching the `Assignment` shape, CI passes, and you added or updated a test (or
wrote down the manual check you did).

---

## 7. Roadmap (where the project is heading)

0. **Housekeeping** — one frontend, working basemap, CI. *(done)*
1. **Engine correctness** — reserve every slot a session spans; per-slot baseline load and
   charger availability; an `assigned`/`queued` status; real deadline urgency.
2. **World loop** — a simulated clock inside the API that spawns cars, moves them along
   routes, charges them, tracks committed grid load, and re-plans with the engine; a
   "naive" shadow world for comparison; scenario controls.
3. **Live grid view** — MapLibre 3D map fed by `/ws/live`: transformer load columns, feeder
   lines, moving cars, KPI header, smart-vs-naive toggle, load timeline.
4. **Demo hardening** — one-command demo, deterministic seed, README with GIF.

---

## 8. Conventions

- **Languages/versions:** Python 3.11, C++17, Node 20 for the dashboard.
- **Dependencies:** pin exact versions (`requirements.txt`, `package.json` without `^`,
  `package-lock.json` committed; Docker uses `npm ci`).
- **Don't commit:** secrets, `.env`, build artifacts (`*.so`, `build/`, `node_modules`,
  `dist/`, `__pycache__`, `simulator/output/`).
- **Commits:** small and scoped to one task, present-tense messages prefixed with the area
  (e.g. `engine: reserve every slot a session spans`).
- **Resilience:** Redis and Postgres writes are best-effort — an outage must never turn a
  successful request into a 500.

---

## 9. Quick do / don't

DO: follow `contracts/schemas.md` exactly · update all five contract mirrors together ·
keep the stack runnable · keep `solve()` stable · add a test for every fix.

DON'T: rename contract fields · run optimization in the browser · commit secrets or build
output · swap the engine import for the stub when the C++ module builds.

---

## 10. Working together (two builders)

`main` on GitHub is the single source of truth. Keep it green and keep your copy close to it.

1. **Start every session with a pull:** `git switch main && git pull` (the repo is set to
   rebase on pull and auto-stash local edits, so this is safe with uncommitted work).
2. **Small commits, pushed often** — at least every hour or two of work. Before pushing:
   `git pull` again, run the tests for what you touched, then `git push`.
3. **Bigger or risky changes** (contract fields, the engine, the world loop) go on a short
   branch and a pull request so the other person sees them and CI runs first.
4. **Say what you're working on** before starting (chat/issue) so you don't both edit the same
   file at once. If you do, `git pull` shows the conflict; fix it, `git add`, `git rebase --continue`.
5. **Never force-push `main`.**
6. **Keep the repo out of OneDrive/Dropbox/Google Drive folders.** Sync tools turn files into
   placeholders that break `docker compose up --build`, and they fight with git.
7. For live pair programming on the same code, use VS Code **Live Share**.

Agents: always `git pull` before starting work and never push to `main` unless asked.
