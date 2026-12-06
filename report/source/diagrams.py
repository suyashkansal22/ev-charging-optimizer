"""Block diagrams for the report (plain, monochrome with one accent)."""
import json, os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle

HERE = os.path.dirname(os.path.abspath(__file__))
FIG = os.path.join(HERE, "fig")
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9})
INK, ACC, LIGHT, GREY = "#222222", "#1f4e79", "#e8eef5", "#777777"


def canvas(w, h):
    fig = plt.figure(figsize=(w, h))
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, w * 10); ax.set_ylim(0, h * 10); ax.axis("off")
    return fig, ax


def box(ax, x, y, w, h, title, sub=None, fill="white", edge=INK, bold=True, fs=9, subfs=7.5, round_=True):
    style = "round,pad=0,rounding_size=1.2" if round_ else "square,pad=0"
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle=style, fc=fill, ec=edge, lw=1.1))
    if sub:
        ax.text(x + w / 2, y + h * 0.64, title, ha="center", va="center", fontsize=fs, weight="bold" if bold else "normal", color=INK)
        ax.text(x + w / 2, y + h * 0.30, sub, ha="center", va="center", fontsize=subfs, color="#444", linespacing=1.25)
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontsize=fs, weight="bold" if bold else "normal", color=INK, linespacing=1.25)
    return (x, y, w, h)


def arrow(ax, p, q, text=None, color=INK, style="-|>", ls="-", off=(0, 1.2), fs=7.2, rad=0.0):
    ax.add_patch(FancyArrowPatch(p, q, arrowstyle=style, mutation_scale=10, color=color, lw=1.0, ls=ls,
                                 connectionstyle=f"arc3,rad={rad}", shrinkA=1, shrinkB=1))
    if text:
        ax.text((p[0] + q[0]) / 2 + off[0], (p[1] + q[1]) / 2 + off[1], text, ha="center", va="center", fontsize=fs, color="#333",
                bbox=dict(fc="white", ec="none", pad=0.6))


def save(fig, name):
    fig.savefig(os.path.join(FIG, name + ".png"), dpi=220); plt.close(fig)


# ------------------------------------------------------------------ 1. the loop
fig, ax = canvas(6.6, 1.5)
steps = [("REQUEST", "vehicle asks\nto charge"), ("CHECK", "grid load +\nprice forecast"), ("DECIDE", "C++ optimiser\nsolve()"),
         ("STORE", "PostgreSQL +\nRedis"), ("SHOW", "dashboard\nmap / KPIs")]
w, gap = 10.2, 3.0
for i, (t, s) in enumerate(steps):
    x = 2 + i * (w + gap)
    box(ax, x, 2.5, w, 10, t, s, fill=LIGHT if t == "DECIDE" else "white")
    if i: arrow(ax, (x - gap + 0.2, 7.5), (x - 0.2, 7.5))
save(fig, "loop")

# ------------------------------------------------------------------ 2. architecture
fig, ax = canvas(6.6, 5.6)
# clients
box(ax, 3, 45, 18, 8, "Driver app / vehicle", "POST /requests")
box(ax, 24, 45, 18, 8, "Ops dashboard", "React + Leaflet")
box(ax, 45, 45, 18, 8, "Simulator CLI", "SimPy, scikit-learn")
# api
box(ax, 3, 27, 60, 12, "", None, fill="white")
ax.text(33, 36.6, "FastAPI service  (api/)", ha="center", fontsize=9.5, weight="bold")
for i, (t, s) in enumerate([("Endpoints", "REST + /ws/live"), ("travel.py", "OSRM routing"), ("realdata.py", "weather, demand"), ("livestate.py", "snapshot builder")]):
    box(ax, 5 + i * 14.5, 28.3, 13, 6.3, t, s, fs=8, subfs=6.8)
# engine & stores
box(ax, 3, 9, 18, 10, "ev_engine", "C++17 optimiser\n(pybind11 module)", fill=LIGHT, edge=ACC)
box(ax, 24, 9, 18, 10, "PostgreSQL 16", "requests, assignments,\nbilling history")
box(ax, 45, 9, 18, 10, "Redis 7", "live_state key +\nlive_updates channel")
# external
box(ax, 3, 0.8, 60, 5, "External real-world data: OSRM road network  ·  Open-Meteo weather  ·  Grid-India demand  ·  OpenStreetMap substations",
    fs=6.6, bold=False, fill="#f6f6f6", edge=GREY)
arrow(ax, (12, 45), (12, 39.2), "charge request")
arrow(ax, (33, 39.2), (33, 45), "JSON / WebSocket", off=(0, 1.2))
arrow(ax, (54, 45), (54, 39.2), "vehicles (--publish)")
arrow(ax, (12, 27), (12, 19.2), "solve()")
arrow(ax, (33, 27), (33, 19.2), "SQLAlchemy")
arrow(ax, (54, 27), (54, 19.2), "SET / PUBLISH")
arrow(ax, (33, 6), (33, 8.6), style="-", ls=":")
save(fig, "architecture")

# ------------------------------------------------------------------ 3. deployment (docker compose)
fig, ax = canvas(6.6, 2.8)
ax.add_patch(Rectangle((1.5, 1.5), 63, 25, fc="none", ec=GREY, ls="--", lw=1))
ax.text(3, 24.3, "docker compose  (one command: docker compose up --build)", fontsize=7.8, color="#444")
items = [("dashboard", "nginx serving the\nVite build  :3000"), ("api", "uvicorn + FastAPI\n+ ev_engine  :8000"),
         ("db", "postgres:16-alpine\n:5432  (volume db_data)"), ("redis", "redis:7-alpine\n:6379")]
for i, (t, s) in enumerate(items):
    box(ax, 3 + i * 15.6, 6, 13.6, 13, t, s, fill=LIGHT if t == "api" else "white", subfs=7)
arrow(ax, (16.6, 12.5), (18.6, 12.5))
arrow(ax, (32.2, 12.5), (34.2, 12.5))
ax.plot([25, 25, 59.4], [6, 3.6, 3.6], color=INK, lw=1.0)
arrow(ax, (59.4, 3.6), (59.4, 5.8))
save(fig, "deployment")

# ------------------------------------------------------------------ 4. sequence: POST /requests
fig, ax = canvas(6.6, 4.2)
lanes = [("Driver", 6), ("FastAPI", 20), ("OSRM", 33), ("ev_engine", 46), ("PostgreSQL", 59)]
for name, x in lanes:
    box(ax, x - 5.5, 36, 11, 4.5, name, fs=8)
    ax.plot([x, x], [2, 36], color=GREY, lw=0.8, ls="--")
msgs = [(6, 20, 32, "POST /requests  (Vehicle JSON)"), (20, 33, 27.5, "table: car → every station"),
        (33, 20, 23, "distances + drive times"), (20, 46, 18.5, "solve([vehicle], stations, ...)"),
        (46, 20, 14, "Assignment"), (20, 59, 9.5, "request → assignment → bill"), (20, 6, 5, "200 OK + X-Route-Source")]
for a, b, y, t in msgs:
    arrow(ax, (a, y), (b, y), t, ls="--" if b < a else "-", off=(0, 1.5), fs=7)
save(fig, "sequence")

# ------------------------------------------------------------------ 5. ER diagram
fig, ax = canvas(6.6, 2.6)
def table(x, y, name, cols, w=17):
    h = 3 + 2.6 * len(cols)
    ax.add_patch(Rectangle((x, y - h), w, h, fc="white", ec=INK, lw=1))
    ax.add_patch(Rectangle((x, y - 3.2), w, 3.2, fc=LIGHT, ec=INK, lw=1))
    ax.text(x + w / 2, y - 1.6, name, ha="center", va="center", weight="bold", fontsize=8.5)
    for i, c in enumerate(cols):
        ax.text(x + 1, y - 4.8 - i * 2.6, c, va="center", fontsize=7.2, family="DejaVu Sans Mono")
    return y - h
table(2, 25, "charge_requests", ["id  PK", "vehicle_id", "target_battery_percent", "status", "source", "requested_at"])
table(25, 25, "assignments", ["id  PK", "request_id  FK", "vehicle_id", "station_id", "time_slot", "est_cost", "created_at"])
table(48, 25, "billing", ["id  PK", "assignment_id  FK", "vehicle_id", "amount", "created_at"])
arrow(ax, (25, 17.6), (19, 20.2))
ax.text(22, 22.6, "1 : 1", ha="center", fontsize=7.2)
arrow(ax, (48, 17.6), (42, 20.2))
ax.text(45, 22.6, "1 : 0..1", ha="center", fontsize=7.2)
save(fig, "er")

# ------------------------------------------------------------------ 6. engine flowchart
fig, ax = canvas(6.6, 6.6)
cx = 22
def fb(y, t, s=None, fill="white", w=30, h=6):
    return box(ax, cx - w / 2, y, w, h, t, s, fill=fill, fs=8, subfs=7)
fb(58, "Build look-ups", "forecast, route, transformer per station")
fb(49, "Initialise per-slot state", "headroom[transformer][slot], freeChargers[station][slot]")
fb(40, "Order vehicles by urgency", "100 − battery %  (+1000 if fleet deadline)", fill=LIGHT)
fb(31, "For every station × slot: TIME gate", "reachable?  power ≥ 0.5 kW?  finishes in horizon?\ncharger + headroom free in every slot it spans?")
fb(22, "Rank feasible options", "convenience (±2 min)  →  cost  →  slot  →  station")
fb(13, "Commit best option", "reserve power + charger in slots start..end")
fb(4, "Emit Assignment row", "vehicle_id, station_id, time_slot, est_cost")
for y0, y1 in [(58, 55), (49, 46), (40, 37), (31, 28), (22, 19), (13, 10)]:
    arrow(ax, (cx, y0), (cx, y1))
# side box: fallback
box(ax, 42, 22, 21, 9.5, "No feasible option?", "best-effort row,\ndraws no grid power\n(vehicle queues)", fill="#f6f6f6", edge=GREY, fs=8, subfs=7)
arrow(ax, (37, 34), (42, 28.5), ls="--")
arrow(ax, (52.5, 22), (37, 7), ls="--")
# loop back
ax.plot([7, 3.5, 3.5], [7, 7, 43], color=GREY, lw=1)
ax.add_patch(FancyArrowPatch((3.5, 43), (7, 43), arrowstyle="-|>", mutation_scale=10, color=GREY, lw=1))
ax.text(2.2, 25, "next vehicle", rotation=90, ha="center", va="center", fontsize=7.2, color="#444")
ax.plot([7, 7], [7, 7], color=GREY)
save(fig, "engine_flow")

# ------------------------------------------------------------------ 7. slot reservation
fig, ax = canvas(6.6, 2.3)
S = 6; x0, sw = 8, 9
for k in range(S):
    ax.add_patch(Rectangle((x0 + k * sw, 4), sw, 15, fc="white", ec="#bbbbbb", lw=0.8))
    ax.text(x0 + k * sw + sw / 2, 2.4, f"slot {k}\n{k*20}–{k*20+20} min", ha="center", va="center", fontsize=6.8, color="#444")
# session from slot 1, 50 min at 60 kW -> spans 1..3 (20..70 min)
sx = x0 + 1 * sw; ex = x0 + sw * 70 / 20
ax.add_patch(Rectangle((sx, 12), ex - sx, 4, fc=ACC, ec=ACC))
ax.text((sx + ex) / 2, 14, "charging session: starts slot 1, lasts 50 min", ha="center", va="center", color="white", fontsize=7)
for k in (1, 2, 3):
    ax.add_patch(Rectangle((x0 + k * sw, 5.5), sw, 4.5, fc=LIGHT, ec=ACC, lw=0.8))
    ax.text(x0 + k * sw + sw / 2, 7.75, "−60 kW\n−1 charger", ha="center", va="center", fontsize=6.4, color=ACC)
ax.text(x0, 20.8, "Reserved in every slot the session touches (slots 1, 2 and 3), not only the start slot", fontsize=7.6, color="#333")
save(fig, "slots")

# ------------------------------------------------------------------ 8. scaling chart (re-render with clearer labels)
R = json.load(open(os.path.join(HERE, "results.json")))
BLUE, RED = "#1f4e79", "#b03a2e"
plt.rcParams.update({"axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False})
scal = R["scaling"]; ns_ = [s["n"] for s in scal]
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.7))
axs[0].plot(ns_, [max(s["naive"]["peak_util"].values()) for s in scal], "o-", color=RED, label="Naive")
axs[0].plot(ns_, [max(s["smart"]["peak_util"].values()) for s in scal], "s-", color=BLUE, label="Smart")
axs[0].axhline(100, color="#222", ls="--", lw=1)
axs[1].plot(ns_, [s["naive"]["overload_slots"] for s in scal], "o-", color=RED, label="Naive")
axs[1].plot(ns_, [s["smart"]["overload_slots"] for s in scal], "s-", color=BLUE, label="Smart")
for a in axs:
    a.set_xscale("log"); a.set_xticks(ns_); a.set_xticklabels(ns_); a.minorticks_off(); a.set_xlabel("Vehicles requesting a charge")
axs[0].set_ylabel("Peak load (% of rating)"); axs[0].legend()
axs[1].set_ylabel("Overloaded transformer-slots")
fig.tight_layout(); fig.savefig(os.path.join(FIG, "scaling.png"), dpi=200); plt.close(fig)
print("ok")
