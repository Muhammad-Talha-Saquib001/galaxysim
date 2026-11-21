"""Measure the pair-once schedules and the all-pairs distribution control."""

import argparse
import csv
import os
import subprocess
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt


KERNELS = ("n3_atomic", "n3_buffers", "n3_reduction", "n3_simd")
SCHEDULES = ("static", "dynamic", "guided")
CHUNKS = (1, 16, 64)


def positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return number


def run_case(args, path, kernel, schedule, initial_condition):
    env = os.environ.copy()
    env.setdefault("OMP_PROC_BIND", "close")
    env.setdefault("OMP_PLACES", "cores")
    env.setdefault("OMP_STACKSIZE", "16M")
    env.update(OMP_NUM_THREADS=str(args.threads), OMP_SCHEDULE=schedule)
    subprocess.run(
        [
            str(args.bench.resolve()), f"--kernel={kernel}", f"--ic={initial_condition}",
            f"--n={args.n}", f"--steps={args.steps}", f"--warmup={args.warmup}",
            f"--repeats={args.repeats}", f"--seed={args.seed}", f"--out={path.resolve()}",
        ],
        env=env,
        check=True,
    )


def read_times(path, threads):
    with path.open(newline="", encoding="utf-8") as csv_file:
        rows = list(csv.DictReader(csv_file))
    expected_threads = str(threads)
    if any(row["threads"] != expected_threads for row in rows):
        raise ValueError(f"Runtime team size differs from requested {threads} threads")
    times = {
        (row["kernel"], row["omp_schedule"], row["initial_condition"]):
        (float(row["time_per_step_s"]) * 1000,
         float(row["time_min_s"]) * 1000 / int(row["steps"]),
         float(row["time_max_s"]) * 1000 / int(row["steps"]))
        for row in rows
    }
    if len(times) != len(rows):
        raise ValueError("Duplicate benchmark configurations")
    return times


def draw(args, schedules, control, path):
    figure, axes = plt.subplots(2, 2, figsize=(9.2, 6.4), layout="constrained")
    figure.suptitle(f"OpenMP scheduling at {args.n:,} bodies · {args.threads} threads")
    for kernel, axis in zip(KERNELS, axes.flat):
        for schedule in SCHEDULES:
            times = [schedules[kernel, f"{schedule},{chunk}", "plummer"][0] for chunk in CHUNKS]
            axis.plot(CHUNKS, times, "o-", label=schedule)
        axis.set_title(kernel)
        axis.set_xlabel("Chunk size (destination rows)")
        axis.set_ylabel("Median time per step (ms)")
        axis.set_xscale("log")
        axis.set_xticks(CHUNKS, [str(chunk) for chunk in CHUNKS])
        axis.grid(axis="y", alpha=0.22)
    axes[0, 0].legend()

    axis = axes[1, 1]
    axis.set_title("omp_basic distribution control")
    distributions = ("uniform", "plummer")
    medians, lows, highs = zip(*(control["omp_basic", "static", case] for case in distributions))
    errors = ([median - low for median, low in zip(medians, lows)],
              [high - median for median, high in zip(medians, highs)])
    axis.bar(("Uniform cube", "Plummer cluster"), medians, yerr=errors, capsize=4)
    axis.set_ylabel("Median time per step (ms)")
    axis.grid(axis="y", alpha=0.22)
    figure.savefig(path, dpi=160)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    repo = Path(__file__).resolve().parent.parent
    parser.add_argument("--bench", type=Path, default=repo / "build/release/bench/galaxysim_bench")
    parser.add_argument("--out-dir", type=Path, required=True, help="New directory for CSVs and plot")
    parser.add_argument("--threads", type=positive_int, default=4)
    parser.add_argument("--n", type=positive_int, default=3072)
    parser.add_argument("--steps", type=positive_int, default=3)
    parser.add_argument("--warmup", type=positive_int, default=1)
    parser.add_argument("--repeats", type=positive_int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.n < 2 or not 0 <= args.seed < 2**64:
        parser.error("use at least two bodies and an unsigned 64-bit seed")
    if not args.bench.is_file():
        parser.error(f"benchmark executable not found: {args.bench}")

    try:
        args.out_dir.mkdir(parents=True)
        schedules = args.out_dir / "schedules.csv"
        control = args.out_dir / "distribution-control.csv"
        for kernel in KERNELS:
            for schedule in SCHEDULES:
                for chunk in CHUNKS:
                    run_case(args, schedules, kernel, f"{schedule},{chunk}", "plummer")
        for distribution in ("uniform", "plummer"):
            run_case(args, control, "omp_basic", "static", distribution)
        draw(args, read_times(schedules, args.threads), read_times(control, args.threads),
             args.out_dir / "scheduling.png")
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError) as exc:
        parser.exit(1, f"Scheduling study failed: {exc}\n")
    print(args.out_dir / "scheduling.png")


if __name__ == "__main__":
    main()
