"""Black-and-white figures for the condensed report. Reads results.json; writes fig_bw/*.png."""
import json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "fig_bw"); os.makedirs(OUT, exist_ok=True)
R = json.load(open(os.path.join(HERE, "results.json")))
plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "DejaVu Serif"], "font.size": 9.5,
    "axes.titlesize": 10, "axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False,
    "axes.edgecolor": "black", "axes.linewidth": 0.8, "xtick.color": "black", "ytick.color": "black",
    "hatch.linewidth": 0.6,
})
INK, MID, LIGHT = "#000000", "#555555", "#e4e4e4"


def save(fig, name):
    fig.savefig(os.path.join(OUT, name + ".png"), dpi=250, bbox_inches="tight", pad_inches=0.05)
    plt.close(fig)


# ------------------------------------------------------------------ charts
TX = [("TX-A", 250.0, 180.0), ("TX-B", 160.0, 120.0)]
s25 = [s for s in R["scaling"] if s["n"] == 25][0]
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.75))
for ax, (tid, cap, base) in zip(axs, TX):
    x = np.arange(12)
    nv = [base + e for e in s25["naive_ev"][tid][:12]]
    sm = [base + e for e in s25["smart_ev"][tid][:12]]
    ax.bar(x - 0.2, nv, 0.4, color="white", edgecolor=INK, hatch="////", lw=0.6, label="Uncoordinated (nearest station, charge now)")
    ax.bar(x + 0.2, sm, 0.4, color="#3a3a3a", edgecolor=INK, lw=0.6, label="Coordinated (engine)")
    ax.axhline(cap, color=INK, lw=1.0, ls="--", label="Transformer rating")
    ax.axhline(base, color=MID, lw=0.8, ls=":", label="Baseline (non-EV) load")
    ax.set_title(f"Transformer {tid} ({cap:.0f} kW)"); ax.set_xlabel("Time slot (20 min each)")
    ax.set_ylabel("Load (kW)"); ax.set_xticks(x); ax.set_ylim(0, max(max(nv), cap) * 1.1)
h, l = axs[0].get_legend_handles_labels()
fig.legend(h, l, loc="lower center", ncol=2, fontsize=8.5, bbox_to_anchor=(0.5, -0.12))
fig.tight_layout()
save(fig, "fleet25_load")

sc = R["scaling"]; ns = [s["n"] for s in sc]
fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.6))
axs[0].plot(ns, [max(s["naive"]["peak_util"].values()) for s in sc], "o--", color=INK, mfc="white", label="Uncoordinated")
axs[0].plot(ns, [max(s["smart"]["peak_util"].values()) for s in sc], "s-", color=INK, label="Coordinated (engine)")
axs[0].axhline(100, color=MID, ls=":", lw=1)
axs[0].set_ylabel("Peak transformer load (% of rating)")
axs[1].plot(ns, [s["naive"]["overload_slots"] for s in sc], "o--", color=INK, mfc="white", label="Uncoordinated")
axs[1].plot(ns, [s["smart"]["overload_slots"] for s in sc], "s-", color=INK, label="Coordinated (engine)")
axs[1].set_ylabel("Overloaded transformer-slots")
for a in axs:
    a.set_xscale("log"); a.set_xticks(ns); a.set_xticklabels(ns); a.minorticks_off(); a.set_xlabel("Vehicles requesting a charge")
axs[0].legend(fontsize=8.5, loc="center right")
fig.tight_layout()
save(fig, "scaling")

dp = json.load(open(os.path.join(HERE, "..", "..", "data", "grid", "demand_profile_india.json"), encoding="utf-8"))
fig, ax = plt.subplots(figsize=(6.0, 2.4))
for m, dt, lab, ls in [("1", "weekday", "January, weekday", "--"), ("5", "weekday", "May, weekday", "-"), ("5", "weekend", "May, weekend", ":")]:
    ax.plot(range(24), dp["months"][m][dt]["shape"], color=INK, ls=ls, lw=1.3, label=lab)
ax.set_xlabel("Hour of day (IST)"); ax.set_ylabel("Demand / daily peak"); ax.set_xticks(range(0, 24, 3))
ax.set_ylim(0.6, 1.03); ax.legend(ncol=3, fontsize=8.5, loc="lower right")
fig.tight_layout()
save(fig, "demand_shape")


# ------------------------------------------------------------------ diagrams
plt.rcParams.update({"font.family": "serif", "font.size": 9.5})


def canvas(w, h):
    fig = plt.figure(figsize=(w, h))
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, w * 10); ax.set_ylim(0, h * 10); ax.axis("off")
    return fig, ax


def box(ax, x, y, w, h, title, sub=None, fill="white", lw=1.0, ls="-", fs=8.6, subfs=7.2):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0,rounding_size=0.8", fc=fill, ec=INK, lw=lw, ls=ls))
    if sub:
        ax.text(x + w / 2, y + h * 0.65, title, ha="center", va="center", fontsize=fs, weight="bold")
        ax.text(x + w / 2, y + h * 0.30, sub, ha="center", va="center", fontsize=subfs, color="#333", linespacing=1.25)
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontsize=fs, weight="bold", linespacing=1.25)


def arrow(ax, p, q, text=None, ls="-", off=(0, 1.2)):
    ax.add_patch(FancyArrowPatch(p, q, arrowstyle="-|>", mutation_scale=9, color=INK, lw=0.9, ls=ls, shrinkA=1, shrinkB=1))
    if text:
        ax.text((p[0] + q[0]) / 2 + off[0], (p[1] + q[1]) / 2 + off[1], text, ha="center", va="center", fontsize=6.9,
                bbox=dict(fc="white", ec="none", pad=0.5))


# architecture
fig, ax = canvas(6.6, 5.2)
box(ax, 3, 42, 18, 7.5, "Driver app / vehicle", "POST /requests")
box(ax, 24, 42, 18, 7.5, "Operations dashboard", "React, Leaflet, MapLibre")
box(ax, 45, 42, 18, 7.5, "Simulator (CLI)", "SimPy, scikit-learn")
ax.add_patch(FancyBboxPatch((3, 24.5), 60, 11.5, boxstyle="round,pad=0,rounding_size=0.8", fc="white", ec=INK, lw=1.4))
ax.text(33, 33.6, "FastAPI service", ha="center", fontsize=9.5, weight="bold")
for i, (t, s) in enumerate([("Endpoints", "REST, /ws/live"), ("travel.py", "OSRM routing"), ("realdata.py", "weather, demand"), ("livestate.py", "snapshot builder")]):
    box(ax, 5 + i * 14.5, 26, 13, 5.8, t, s, fs=7.8, subfs=6.6)
box(ax, 3, 8, 18, 9.5, "ev_engine", "C++17 optimizer\n(pybind11 module)", fill=LIGHT, lw=1.4)
box(ax, 24, 8, 18, 9.5, "PostgreSQL", "requests, assignments,\nbilling")
box(ax, 45, 8, 18, 9.5, "Redis", "live snapshot +\nupdate channel")
box(ax, 3, 0.8, 60, 4.6, "External data: OSRM routing  ·  Open-Meteo weather  ·  Grid-India demand curve  ·  OpenStreetMap substations",
    fs=7.2, fill="white", ls="--", lw=0.8)
arrow(ax, (12, 42), (12, 36.2), "charge request")
arrow(ax, (33, 36.2), (33, 42), "REST / WebSocket*", ls="--")
arrow(ax, (54, 42), (54, 36.2), "synthetic vehicles")
arrow(ax, (12, 24.5), (12, 17.7), "solve()")
arrow(ax, (33, 24.5), (33, 17.7), "SQLAlchemy")
arrow(ax, (54, 24.5), (54, 17.7), "SET / PUBLISH")
ax.plot([33, 33], [5.4, 7.8], color=INK, lw=0.8, ls=":")
save(fig, "architecture")

# ER
fig, ax = canvas(6.6, 2.4)
def table(x, y, name, cols, w=17):
    h = 3 + 2.5 * len(cols)
    ax.add_patch(Rectangle((x, y - h), w, h, fc="white", ec=INK, lw=0.9))
    ax.add_patch(Rectangle((x, y - 3.1), w, 3.1, fc=LIGHT, ec=INK, lw=0.9))
    ax.text(x + w / 2, y - 1.55, name, ha="center", va="center", weight="bold", fontsize=8.2)
    for i, c in enumerate(cols):
        ax.text(x + 1, y - 4.6 - i * 2.5, c, va="center", fontsize=7, family="DejaVu Sans Mono")
table(2, 23, "charge_requests", ["id  PK", "vehicle_id", "target_battery_percent", "status", "source", "requested_at"])
table(25, 23, "assignments", ["id  PK", "request_id  FK", "vehicle_id", "station_id", "time_slot", "est_cost", "created_at"])
table(48, 23, "billing", ["id  PK", "assignment_id  FK", "vehicle_id", "amount", "created_at"])
arrow(ax, (25, 15.9), (19, 18.4)); ax.text(22, 20.6, "1 : 1", ha="center", fontsize=7)
arrow(ax, (48, 15.9), (42, 18.4)); ax.text(45, 20.6, "1 : 0..1", ha="center", fontsize=7)
save(fig, "er")

# slot reservation
fig, ax = canvas(6.6, 2.1)
x0, sw = 8, 9
for k in range(6):
    ax.add_patch(Rectangle((x0 + k * sw, 4), sw, 13.5, fc="white", ec="#999999", lw=0.7))
    ax.text(x0 + k * sw + sw / 2, 2.3, f"slot {k}\n{k*20}–{k*20+20} min", ha="center", va="center", fontsize=6.7)
sx, ex = x0 + sw, x0 + sw * 70 / 20
ax.add_patch(Rectangle((sx, 11.2), ex - sx, 4, fc="#2b2b2b", ec=INK))
ax.text((sx + ex) / 2, 13.2, "session: starts in slot 1, lasts 50 min", ha="center", va="center", color="white", fontsize=6.9)
for k in (1, 2, 3):
    ax.add_patch(Rectangle((x0 + k * sw, 5.3), sw, 4.4, fc=LIGHT, ec=INK, lw=0.7))
    ax.text(x0 + k * sw + sw / 2, 7.5, "−60 kW\n−1 charger", ha="center", va="center", fontsize=6.3)
ax.text(x0, 19.2, "Power and a charger are reserved in every slot the session touches (1, 2 and 3), not only the start slot",
        fontsize=7.2)
save(fig, "slots")
print("ok")
