"""Plot timing and speedup from a single thread sweep."""

import argparse
import csv
import math
from pathlib import Path

import matplotlib.pyplot as plt

from campaign_data import SEQUENTIAL

COMPARISON_FIELDS = (
    "git_commit", "git_dirty", "host", "cpu_model", "logical_cpus", "compiler", "build_type",
    "flags", "real_bytes", "n", "steps", "warmup", "repeats", "omp_proc_bind", "omp_places",
    "omp_schedule", "seed",
)


def read_sweep(path: Path, kernel: str):
    with path.open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))

    sequential = [row for row in rows if row["kernel"] in SEQUENTIAL]
    parallel = [row for row in rows if row["kernel"] == kernel]
    if not sequential or not parallel:
        raise ValueError(f"Need a sequential baseline and results for {kernel}")

    def settings(row):
        return tuple(row[field] for field in COMPARISON_FIELDS) + (
            row.get("initial_condition", "plummer"),
        )

    reference = settings(sequential[0])
    if any(settings(row) != reference for row in sequential + parallel):
        raise ValueError("Results use different run settings or build metadata")

    def timing(row):
        value = float(row["time_per_step_s"])
        if not math.isfinite(value) or value <= 0:
            raise ValueError("Encountered a nonpositive or nonfinite time per step")
        return value

    if any(int(row["threads"]) != 1 for row in sequential):
        raise ValueError("Sequential baseline rows must have one thread")
    baseline = min(timing(row) for row in sequential)

    points = sorted((int(row["threads"]), timing(row)) for row in parallel)
    threads, seconds = zip(*points)
    if threads[0] < 1 or len(set(threads)) != len(threads):
        raise ValueError("Expected one parallel result per positive thread count")
    return int(parallel[0]["n"]), baseline, threads, seconds


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--kernel", default="omp_basic")
    parser.add_argument("--out", type=Path, help="Save a figure instead of opening a window")
    args = parser.parse_args()

    try:
        bodies, baseline, threads, seconds = read_sweep(args.csv, args.kernel)
    except (OSError, KeyError, TypeError, ValueError, csv.Error) as exc:
        parser.error(str(exc))

    fig, (time_axis, speed_axis) = plt.subplots(2, 1, sharex=True, figsize=(7.0, 5.5),
                                               layout="constrained")
    fig.suptitle(f"{args.kernel} at {bodies:,} bodies")
    time_axis.plot(threads, [t * 1000 for t in seconds], "o-", label=args.kernel)
    time_axis.axhline(baseline * 1000, color="0.4", linestyle="--", label="Sequential baseline")
    time_axis.set_ylabel("Median time per step (ms)")
    time_axis.legend()
    speed_axis.plot(threads, [baseline / t for t in seconds], "o-")
    speed_axis.axhline(1, color="0.4", linestyle="--")
    speed_axis.set_ylabel("Speedup vs sequential (×)")
    speed_axis.set_xlabel("OpenMP threads")
    if len(threads) <= 16:
        speed_axis.set_xticks(threads)
    for axis in (time_axis, speed_axis):
        axis.grid(axis="y", alpha=0.25)

    if args.out:
        fig.savefig(args.out, dpi=160)
    else:
        plt.show()


if __name__ == "__main__":
    main()
