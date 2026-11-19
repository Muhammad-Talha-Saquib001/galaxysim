"""Plot the precision and memory-layout experiments from their recorded CSVs."""

import argparse
import csv
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


def shade(axis):
    axis.set_axisbelow(True)
    axis.grid(axis="y", alpha=0.22)


def plot_precision(args):
    rows = read_csv(args.timing)
    if len(rows) != 2 or {row["real_bytes"] for row in rows} != {"4", "8"}:
        raise ValueError("expected one timing for each precision")
    same = ("kernel", "n", "steps", "warmup", "repeats", "threads", "seed",
            "host", "compiler", "omp_places", "omp_proc_bind", "omp_schedule")
    if any(rows[0][field] != rows[1][field] for field in same):
        raise ValueError("timing configurations differ apart from precision")
    timings = {row["real_bytes"]: float(row["time_per_step_s"]) * 1000 for row in rows}

    figure, (timing, drift) = plt.subplots(1, 2, figsize=(9.2, 3.8), layout="constrained")
    figure.suptitle(f"{rows[0]['kernel']} at {int(rows[0]['n']):,} bodies · "
                   f"{rows[0]['threads']} threads")
    timing.bar(("Double", "Float"), (timings["8"], timings["4"]))
    timing.set_ylabel("Median time per step (ms)")
    for label, path in (("Double", args.double_energy), ("Float", args.float_energy)):
        records = read_csv(path)
        steps = [int(row["step"]) for row in records]
        values = [float(row["rel_energy_drift"]) for row in records]
        drift.plot(steps, values, "o-", label=label)
    drift.set_xlabel("Simulation step")
    drift.set_ylabel("Relative energy drift")
    drift.legend()
    shade(timing)
    shade(drift)
    return figure


def plot_layout(args):
    rows = read_csv(args.timing)
    if len(rows) != 2 or {row["layout"] for row in rows} != {"soa", "aos"}:
        raise ValueError("expected one timing for each memory layout")
    if any(rows[0][field] != rows[1][field] for field in ("n", "seed", "real_bytes", "repeats")):
        raise ValueError("memory layout configurations differ")
    times = {row["layout"]: float(row["time_median_s"]) * 1000 for row in rows}

    figure, axis = plt.subplots(figsize=(6.4, 3.8), layout="constrained")
    axis.set_title(f"Sequential force evaluation at {int(rows[0]['n']):,} bodies")
    axis.bar(("Structure of arrays", "Array of structs"), (times["soa"], times["aos"]))
    axis.set_ylabel("Median time per evaluation (ms)")
    shade(axis)
    return figure


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="study", required=True)
    precision = subparsers.add_parser("precision")
    precision.add_argument("timing", type=Path)
    precision.add_argument("double_energy", type=Path)
    precision.add_argument("float_energy", type=Path)
    precision.add_argument("--out", type=Path, required=True)
    precision.set_defaults(plot=plot_precision)
    layout = subparsers.add_parser("layout")
    layout.add_argument("timing", type=Path)
    layout.add_argument("--out", type=Path, required=True)
    layout.set_defaults(plot=plot_layout)
    args = parser.parse_args()
    try:
        figure = args.plot(args)
        figure.savefig(args.out, dpi=160)
        plt.close(figure)
    except (OSError, ValueError, KeyError) as exc:
        parser.exit(1, f"Plot failed: {exc}\n")


if __name__ == "__main__":
    main()
