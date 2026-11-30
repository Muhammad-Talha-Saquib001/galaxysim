"""Regenerate the Sprint 5 figures from campaign CSVs."""

import argparse
import csv
import json
import math
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import PercentFormatter

from campaign_data import KERNELS, PARALLEL, SEQUENTIAL, index_timings, read_csv


METRICS = (
    ("time", "Time per step", "Median time per step (ms)"),
    ("speedup", "Speedup", "Speedup vs best sequential (×)"),
    ("efficiency", "Parallel efficiency", "Parallel efficiency"),
)


def energy_data(folder, manifest):
    config = manifest["energy"]
    series = {}
    expected_steps = list(range(0, config["steps"] + 1, config["every"]))
    for kernel, threads in config["kernels"].items():
        _, rows = read_csv(folder / f"energy-{kernel}.csv")
        if [int(row["step"]) for row in rows] != expected_steps:
            raise ValueError(f"energy log length or cadence differs for {kernel}")
        times = [float(row["time"]) for row in rows]
        drift = [float(row["rel_energy_drift"]) for row in rows]
        if not all(math.isfinite(value) for value in drift) or not all(
            math.isclose(time, step * float(config["dt"]), rel_tol=1e-9, abs_tol=1e-12)
            for time, step in zip(times, expected_steps)
        ):
            raise ValueError(f"invalid energy log values for {kernel}")
        series[f"{kernel} ({threads} thread{'s' if threads != 1 else ''})"] = times, drift
    return series


def calculate(value, baseline, threads, metric):
    if metric == "time":
        return value * 1000.0
    speedup = baseline / value
    return speedup if metric == "speedup" else speedup / threads


def physical_cores(manifest):
    topology = manifest["machine"]["cpu_topology"]
    try:
        return int(topology["Core(s) per socket"]) * int(topology["Socket(s)"])
    except (KeyError, TypeError, ValueError):
        return None


def draw_scaling(out, timings, baselines, n, threads, status, colors, physical):
    for metric, title, ylabel in METRICS:
        fig, axes = plt.subplots(1, 2, figsize=(11, 4.8), layout="constrained")
        fig.suptitle(f"{title} · {status}")
        by_threads, by_size = axes
        by_threads.set_title(f"{n:,} bodies")
        by_threads.set_xlabel("OpenMP threads")
        by_size.set_title(f"{threads} OpenMP thread{'s' if threads != 1 else ''}")
        by_size.set_xlabel("Bodies")
        handles = {}
        shown_threads = set()
        shown_sizes = set()
        for kernel in PARALLEL:
            points = sorted((p, t) for (size, name, p), t in timings.items()
                            if size == n and name == kernel)
            if points:
                xs, ys = zip(*points)
                shown_threads.update(xs)
                handles[kernel], = by_threads.plot(
                    xs, [calculate(t, baselines[n], p, metric) for p, t in points],
                    "o-", color=colors[kernel], label=kernel,
                )
            points = sorted((size, t) for (size, name, p), t in timings.items()
                            if p == threads and name == kernel and size in baselines)
            if points:
                xs, ys = zip(*points)
                shown_sizes.update(xs)
                line, = by_size.plot(xs, [calculate(t, baselines[size], threads, metric)
                                         for size, t in points],
                                     "o-", color=colors[kernel], label=kernel)
                handles.setdefault(kernel, line)

        if metric == "time":
            best_line = by_threads.axhline(baselines[n] * 1000, color="0.35", linestyle="--",
                                           label="Best sequential")
            ns = sorted(baselines)
            by_size.plot(ns, [baselines[size] * 1000 for size in ns],
                         "d--", color="0.35", label="Best sequential")
            shown_sizes.update(ns)
            handles["Best sequential"] = best_line
        elif metric == "speedup":
            line = by_threads.axhline(1, color="0.55", linestyle="--",
                                      label="Sequential reference")
            by_size.axhline(1, color="0.55", linestyle="--")
            handles["Sequential reference"] = line
        else:
            for axis in axes:
                axis.yaxis.set_major_formatter(PercentFormatter(xmax=1))

        if physical is not None and shown_threads and max(shown_threads) > physical:
            line = by_threads.axvline(physical, color="0.45", linestyle=":",
                                      label=f"{physical} physical cores")
            handles["Physical cores"] = line
        if shown_threads:
            by_threads.set_xticks(sorted(shown_threads))
        else:
            by_threads.text(0.5, 0.45, "Parallel timings pending", transform=by_threads.transAxes,
                            ha="center")
        if shown_sizes:
            by_size.set_xscale("log", base=2)
            by_size.set_xticks(sorted(shown_sizes), [f"{size:,}" for size in sorted(shown_sizes)])
            by_size.minorticks_off()
        else:
            by_size.text(0.5, 0.45, "Parallel timings pending", transform=by_size.transAxes,
                         ha="center")

        for axis in axes:
            axis.set_ylabel(ylabel)
            axis.grid(axis="y", alpha=0.2)
        if handles:
            fig.legend(handles.values(), [line.get_label() for line in handles.values()],
                       loc="outside lower center", ncols=4, fontsize=9)
        fig.savefig(out / f"{metric}.png", dpi=160)
        plt.close(fig)


def draw_ladder(path, timings, baselines, n, threads, status, colors):
    rows = [(kernel, 1 if kernel in SEQUENTIAL else threads) for kernel in KERNELS]
    rows = [(kernel, p, timings[n, kernel, p])
            for kernel, p in rows if (n, kernel, p) in timings]
    plain = timings.get((n, "seq", 1))
    fig, ax = plt.subplots(figsize=(8.4, max(3.5, len(rows) * 0.42 + 1.2)), layout="constrained")
    ax.set_title(f"Optimization ladder · {n:,} bodies\n{status}")
    bars = ax.barh([f"{kernel} · {p}t" for kernel, p, _ in rows],
                   [value * 1000 for _, _, value in rows],
                   color=[colors[kernel] for kernel, _, _ in rows])
    labels = [f"{baselines[n] / value:.2f}×" + (f" · {plain / value:.1f}× vs seq" if plain else "")
              for _, _, value in rows]
    ax.bar_label(bars, labels, padding=5)
    ax.set_xlim(0, max(value * 1000 for _, _, value in rows) * 1.35)
    ax.invert_yaxis()
    ax.set_xlabel("Median time per step (ms) · labels: speedup vs best sequential · total gain vs seq")
    ax.set_axisbelow(True)
    ax.grid(axis="x", alpha=0.2)
    fig.savefig(path, dpi=160)
    plt.close(fig)


def draw_summary(path, timings, baselines, n, kernels, colors):
    """Report figure: time, speedup and efficiency against threads for a few kernels at size n."""
    panels = (
        ("time", "A   Execution time", "Seconds per step", baselines[n]),
        ("speedup", "B   Speedup", "Speedup (×)", 1.0),
        ("efficiency", "C   Baseline-relative efficiency", "Efficiency", 1.0),
    )
    best = min((k for k in SEQUENTIAL if (n, k, 1) in timings), key=lambda k: timings[n, k, 1])
    fig, axes = plt.subplots(3, 1, figsize=(7.5, 8.6), sharex=True, layout="constrained")
    fig.suptitle(f"Strong scaling at {n:,} bodies")
    shown = set()
    for axis, (metric, title, ylabel, reference) in zip(axes, panels):
        for kernel in kernels:
            points = sorted((p, t) for (size, name, p), t in timings.items()
                            if size == n and name == kernel)
            if not points:
                raise ValueError(f"no timings for {kernel} at N={n}")
            shown.update(p for p, _ in points)
            values = [calculate(t, baselines[n], p, metric) for p, t in points]
            if metric == "time":
                values = [value / 1000.0 for value in values]
            axis.plot([p for p, _ in points], values, "o-", color=colors[kernel], label=kernel)
        axis.axhline(reference, color="0.3", linestyle="--", label=f"{best} reference")
        axis.set_title(title, loc="left", fontweight="bold")
        axis.set_ylabel(ylabel)
        axis.set_ylim(bottom=0)
        axis.grid(axis="y", alpha=0.2)
    axes[2].yaxis.set_major_formatter(PercentFormatter(xmax=1))
    axes[2].set_xlabel("OpenMP threads")
    axes[2].set_xticks(sorted(shown))
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="outside lower center", ncols=len(labels), frameon=False)
    fig.savefig(path, dpi=160)
    plt.close(fig)


def draw_energy(path, series, manifest, status):
    fig, ax = plt.subplots(figsize=(8.3, 4.4), layout="constrained")
    energy = manifest["energy"]
    ax.set_title(f"Plummer energy drift · {energy['n']:,} bodies\n{status}")
    for index, (label, (times, drift)) in enumerate(series.items()):
        style = ("o-", "s--")[index % 2]
        ax.plot(times, drift, style, label=label, markerfacecolor="none")
    ax.axhline(0, color="0.55", linewidth=1)
    ax.set_xlabel("Time (simulation units)")
    ax.set_ylabel("Signed relative energy drift")
    ax.ticklabel_format(axis="y", style="sci", scilimits=(-2, 2))
    ax.grid(alpha=0.2)
    ax.legend()
    fig.savefig(path, dpi=160)
    plt.close(fig)


def generate(args):
    manifest = json.loads((args.results / "campaign.json").read_text(encoding="utf-8"))
    _, rows = read_csv(args.results / "benchmarks.csv")
    timings = index_timings(rows)
    sizes = sorted({n for n, _, _ in timings})
    # The best sequential time uses every sequential kernel measured at that size, so results
    # recorded before seq_simd existed still plot (with the baselines they have).
    baselines = {n: min(timings[n, k, 1] for k in SEQUENTIAL if (n, k, 1) in timings)
                 for n in sizes if any((n, k, 1) in timings for k in SEQUENTIAL)}
    if not baselines:
        raise ValueError("need a sequential baseline at one body count")

    def thread_counts(size):
        return {p for s, k, p in timings if s == size and k in PARALLEL}

    # Thread-scaling panels need a size measured at several thread counts (the scaling tier);
    # the size-scaling panels and the ladder use the highest thread count, measured at every size.
    scaling_sizes = [s for s in baselines if len(thread_counts(s)) >= 3]
    n = args.size or max(scaling_sizes or baselines)
    if n not in baselines:
        raise ValueError(f"a sequential baseline is required at N={n}")
    all_threads = {p for _, k, p in timings if k in PARALLEL}
    threads = args.threads or max(all_threads, default=1)
    if args.threads is not None and threads not in all_threads:
        raise ValueError(f"no measured parallel configuration at {threads} threads")
    ladder_sizes = [s for s in baselines if threads in thread_counts(s)]
    ladder_n = args.ladder_size or max(ladder_sizes or [n])
    if ladder_n not in baselines:
        raise ValueError(f"a sequential baseline is required at N={ladder_n}")
    energy = energy_data(args.results, manifest)
    # Ten distinct hues, then black, so no two kernels share a colour.
    palette = [plt.get_cmap("tab10")(i) for i in range(10)] + ["black"]
    colors = {kernel: palette[i % len(palette)] for i, kernel in enumerate(KERNELS)}
    planned = int(manifest["planned_cases"])
    status = f"{manifest['kind'].title()} · {len(timings)}/{planned} configurations"
    if len(timings) < planned:
        status = f"Partial {status.lower()}"
    args.out.mkdir(parents=True, exist_ok=True)
    draw_scaling(args.out, timings, baselines, n, threads, status, colors, physical_cores(manifest))
    draw_ladder(args.out / "optimization-ladder.png", timings, baselines, ladder_n, threads, status,
                colors)
    draw_energy(args.out / "energy-drift.png", energy, manifest, status)
    draw_summary(args.out / "scaling-summary.png", timings, baselines, n, args.summary_kernels,
                 colors)
    print(f"Six figures written to {args.out} (thread scaling at N={n:,}, "
          f"ladder at N={ladder_n:,}, {threads} threads)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, required=True, help="Campaign CSV and manifest directory")
    parser.add_argument("--out", type=Path, required=True, help="Directory for generated PNGs")
    parser.add_argument("--size", type=int, help="Measured size used for the thread-scaling panels")
    parser.add_argument("--ladder-size", type=int, help="Measured size used for the optimization ladder")
    parser.add_argument("--threads", type=int,
                        help="Measured thread count used for the size-scaling and ladder panels")
    parser.add_argument("--summary-kernels", nargs="+", choices=PARALLEL,
                        default=["omp_basic", "simd", "n3_simd"],
                        help="Parallel kernels in the three-panel report figure, drawn at the "
                             "thread-scaling size (default: omp_basic simd n3_simd)")
    args = parser.parse_args()
    try:
        generate(args)
    except (OSError, ValueError, TypeError, KeyError, csv.Error) as exc:
        parser.exit(1, f"Could not plot campaign: {exc}\n")


if __name__ == "__main__":
    main()
