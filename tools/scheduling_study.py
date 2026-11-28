"""Compare OpenMP schedules for the pair-once kernels on uniform and clustered bodies.

Only the pair-once kernels read OMP_SCHEDULE: their outer loop is triangular, so row i has
n - i - 1 pairs and the way rows are handed to threads decides the load balance. omp_basic
always uses static scheduling and runs once per distribution as a control. The study uses the
same OpenMP binding and timing settings as the benchmark campaign.
"""

import argparse
import csv
import os
import subprocess
import time
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

from run_benchmarks import AFFINITY, TIMING_DEFAULTS, number_list


PAIR_ONCE = ("n3_atomic", "n3_buffers", "n3_reduction", "n3_simd")
CONTROL = "omp_basic"
KINDS = ("static", "dynamic", "guided")
SCHEDULES = ("static",) + tuple(f"{kind},{chunk}" for kind in KINDS for chunk in (1, 16, 64))
DISTRIBUTIONS = ("uniform", "plummer")
KIND_COLORS = {"blocks": "#7f7f7f", "static": "#1f77b4", "dynamic": "#ff7f0e",
               "guided": "#2ca02c"}


def choice_list(choices):
    def parse(text):
        values = list(dict.fromkeys(part.strip() for part in text.split(",") if part.strip()))
        unknown = [value for value in values if value not in choices]
        if not values or unknown:
            raise argparse.ArgumentTypeError(f"choose from {', '.join(choices)}")
        return values
    return parse


def plan_cases(args):
    cases = []
    for n in args.n:
        for threads in args.threads:
            for distribution in args.distributions:
                cases.append((CONTROL, n, threads, "static", distribution))
                cases += [(kernel, n, threads, schedule, distribution)
                          for kernel in args.kernels for schedule in args.schedules]
    return cases


def run_case(args, path, case):
    kernel, n, threads, schedule, distribution = case
    env = dict(os.environ, **AFFINITY, LC_ALL="C", OMP_NUM_THREADS=str(threads))
    env["OMP_SCHEDULE"] = schedule
    subprocess.run(
        [str(args.bench.resolve()), f"--kernel={kernel}", f"--ic={distribution}", f"--n={n}",
         f"--steps={args.steps}", f"--warmup={args.warmup}", f"--repeats={args.repeats}",
         f"--seed={args.seed}", f"--out={path.resolve()}"],
        env=env, stdin=subprocess.DEVNULL, check=True,
    )


def read_times(path, cases):
    """Return {case: (median, min, max)} in milliseconds per step."""
    with path.open(newline="", encoding="utf-8") as csv_file:
        rows = list(csv.DictReader(csv_file))
    times = {}
    for row in rows:
        case = (row["kernel"], int(row["n"]), int(row["threads"]), row["omp_schedule"],
                row["initial_condition"])
        if case in times:
            raise ValueError(f"duplicate configuration {case}")
        steps = int(row["steps"])
        times[case] = (float(row["time_per_step_s"]) * 1000,
                       float(row["time_min_s"]) * 1000 / steps,
                       float(row["time_max_s"]) * 1000 / steps)
    if set(times) != set(cases):
        raise ValueError("results do not match the planned configurations "
                         "(check that every run used the requested thread count)")
    return times


def kind_of(schedule):
    return "blocks" if schedule == "static" else schedule.split(",")[0]


def draw_schedules(args, times, n, threads, path):
    distribution = "plummer" if "plummer" in args.distributions else args.distributions[0]
    columns = 2 if len(args.kernels) > 1 else 1
    rows = (len(args.kernels) + columns - 1) // columns
    figure, axes = plt.subplots(rows, columns, figsize=(5.2 * columns, 3.4 * rows),
                                layout="constrained", squeeze=False)
    figure.suptitle(f"OpenMP schedules for the pair-once kernels · {n:,} bodies · "
                    f"{threads} threads · {distribution}")
    for kernel, axis in zip(args.kernels, axes.flat):
        medians, lows, highs = zip(*(times[kernel, n, threads, schedule, distribution]
                                     for schedule in args.schedules))
        errors = ([m - low for m, low in zip(medians, lows)],
                  [high - m for m, high in zip(medians, highs)])
        colors = [KIND_COLORS[kind_of(schedule)] for schedule in args.schedules]
        positions = range(len(args.schedules))
        axis.bar(positions, medians, yerr=errors, capsize=2, color=colors)
        axis.set_xticks(positions, args.schedules, rotation=45, ha="right")
        axis.set_title(kernel)
        axis.set_ylabel("Median time per step (ms)")
        axis.grid(axis="y", alpha=0.22)
        axis.set_axisbelow(True)
    for axis in list(axes.flat)[len(args.kernels):]:
        axis.set_visible(False)
    figure.savefig(path, dpi=150)
    plt.close(figure)


def draw_distributions(args, times, n, threads, path):
    schedule = "static,1" if "static,1" in args.schedules else args.schedules[0]
    labels = [CONTROL] + list(args.kernels)
    keys = [(CONTROL, "static")] + [(kernel, schedule) for kernel in args.kernels]
    figure, axis = plt.subplots(figsize=(7.6, 3.8), layout="constrained")
    width = 0.8 / len(args.distributions)
    for index, distribution in enumerate(args.distributions):
        medians, lows, highs = zip(*(times[kernel, n, threads, sched, distribution]
                                     for kernel, sched in keys))
        errors = ([m - low for m, low in zip(medians, lows)],
                  [high - m for m, high in zip(medians, highs)])
        offsets = [i + (index - (len(args.distributions) - 1) / 2) * width
                   for i in range(len(keys))]
        label = {"uniform": "Uniform cube", "plummer": "Plummer cluster"}[distribution]
        axis.bar(offsets, medians, width, yerr=errors, capsize=3, label=label)
    axis.set_xticks(range(len(keys)), labels)
    axis.set_ylabel("Median time per step (ms)")
    axis.set_title(f"Body distribution · {n:,} bodies · {threads} threads · "
                   f"pair-once kernels at {schedule}")
    axis.grid(axis="y", alpha=0.22)
    axis.set_axisbelow(True)
    axis.legend()
    figure.savefig(path, dpi=150)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    repo = Path(__file__).resolve().parent.parent
    parser.add_argument("--bench", type=Path,
                        default=repo / "build/native/bench/galaxysim_bench")
    parser.add_argument("--out-dir", type=Path, required=True,
                        help="New directory for the CSV and plots")
    parser.add_argument("--n", type=number_list, default=[25000],
                        help="Comma-separated body counts")
    parser.add_argument("--threads", type=number_list, default=[12],
                        help="Comma-separated thread counts")
    parser.add_argument("--kernels", type=choice_list(PAIR_ONCE), default=list(PAIR_ONCE),
                        help="Comma-separated pair-once kernels (default: all four)")
    parser.add_argument("--schedules", nargs="+", choices=SCHEDULES, default=list(SCHEDULES),
                        metavar="SCHEDULE",
                        help="Space-separated OMP_SCHEDULE values such as static dynamic,16 "
                             "(default: all ten)")
    parser.add_argument("--distributions", type=choice_list(DISTRIBUTIONS),
                        default=list(DISTRIBUTIONS), help="uniform, plummer or both")
    parser.add_argument("--steps", type=int, default=TIMING_DEFAULTS["steps"])
    parser.add_argument("--warmup", type=int, default=TIMING_DEFAULTS["warmup"])
    parser.add_argument("--repeats", type=int, default=TIMING_DEFAULTS["repeats"])
    parser.add_argument("--seed", type=int, default=TIMING_DEFAULTS["seed"])
    args = parser.parse_args()
    if not args.n or not args.threads:
        parser.error("give at least one body count and one thread count")
    if min(args.n) < 2 or min(args.steps, args.warmup, args.repeats) < 1:
        parser.error("use at least two bodies and positive steps, warm-up and repeats")
    if not 0 <= args.seed < 2**64:
        parser.error("seed must be an unsigned 64-bit integer")
    if max(args.threads) > len(os.sched_getaffinity(0)):
        parser.error("thread counts must fit the available CPUs")
    if not args.bench.is_file():
        parser.error(f"benchmark executable not found: {args.bench}")

    cases = plan_cases(args)
    try:
        args.out_dir.mkdir(parents=True)
        results = args.out_dir / "scheduling.csv"
        started = time.monotonic()
        for number, case in enumerate(cases, 1):
            kernel, n, threads, schedule, distribution = case
            print(f"[{number}/{len(cases)}] N={n:,} {threads}t {distribution} {kernel} "
                  f"{schedule}", flush=True)
            run_case(args, results, case)
        times = read_times(results, cases)
        for n in args.n:
            for threads in args.threads:
                draw_schedules(args, times, n, threads,
                               args.out_dir / f"scheduling-{n}-{threads}t.png")
                if len(args.distributions) > 1:
                    draw_distributions(args, times, n, threads,
                                       args.out_dir / f"distribution-{n}-{threads}t.png")
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError) as exc:
        parser.exit(1, f"Scheduling study failed: {exc}\n")
    minutes = (time.monotonic() - started) / 60
    print(f"{len(cases)} configurations in {minutes:.1f} min, saved in {args.out_dir}")


if __name__ == "__main__":
    main()
