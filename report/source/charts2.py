"""Re-render result charts from results.json with cleaner legends/labels."""
import json, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
FIG = os.path.join(HERE, "fig")
R = json.load(open(os.path.join(HERE, "results.json")))
plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 9, "axes.titlesize": 10,
    "axes.spines.top": False, "axes.spines.right": False, "legend.frameon": False,
})
BLUE, RED, GREY = "#1f4e79", "#b03a2e", "#8c8c8c"
TX = [("TX-A", 250.0, 180.0), ("TX-B", 160.0, 120.0)]


def load_plot(sev, nev, nslots, name):
    fig, axs = plt.subplots(1, 2, figsize=(6.4, 2.9))
    for ax, (tid, cap, base) in zip(axs, TX):
        x = np.arange(nslots)
        sm = [base + e for e in sev[tid][:nslots]]
        nv = [base + e for e in (nev[tid] + [0] * nslots)[:nslots]]
        ax.bar(x - 0.2, nv, 0.4, color=RED, alpha=0.85, label="Naive (nearest station, charge now)")
        ax.bar(x + 0.2, sm, 0.4, color=BLUE, label="Smart (engine)")
        ax.axhline(cap, color="#222", lw=1, ls="--", label="Transformer rating")
        ax.axhline(base, color=GREY, lw=0.9, ls=":", label="Baseline (non-EV) load")
        ax.set_title(f"Transformer {tid} ({cap:.0f} kW)"); ax.set_xlabel("Time slot"); ax.set_ylabel("Load (kW)")
        ax.set_xticks(x); ax.set_ylim(0, max(max(nv), cap) * 1.1)
    h, l = axs[0].get_legend_handles_labels()
    fig.legend(h, l, loc="lower center", ncol=2, fontsize=7.5)
    fig.tight_layout(rect=(0, 0.13, 1, 1))
    fig.savefig(os.path.join(FIG, name + ".png"), dpi=200); plt.close(fig)


load_plot(R["seed"]["smart_ev"], R["seed"]["naive_ev"], 6, "seed_load")
s25 = [s for s in R["scaling"] if s["n"] == 25][0]
load_plot(s25["smart_ev"], s25["naive_ev"], 12, "fleet25_load")

# time of day
tod = R["time_of_day"]
fig, ax = plt.subplots(figsize=(6.2, 2.7))
labs = [t["time"] for t in tod]
ax.bar(labs, [t["headroom"] for t in tod], color="#c9d6e3", width=0.55, label="Free transformer capacity (kW)")
ax.set_ylabel("Free capacity (kW)"); ax.set_ylim(0, 140); ax.set_xlabel("Time of request (weekday in May)")
ax2 = ax.twinx(); ax2.spines["right"].set_visible(True)
ax2.plot(labs, [t["served"] for t in tod], "s-", color=BLUE, label="Vehicles scheduled (of 50)")
ax2.set_ylim(0, 20); ax2.set_ylabel("Vehicles scheduled")
h1, l1 = ax.get_legend_handles_labels(); h2, l2 = ax2.get_legend_handles_labels()
fig.legend(h1 + h2, l1 + l2, loc="lower center", ncol=2, fontsize=8)
fig.tight_layout(rect=(0, 0.09, 1, 1))
fig.savefig(os.path.join(FIG, "time_of_day.png"), dpi=200); plt.close(fig)
print("ok")
