"""Check that the parallel kernels reproduce the sequential reference at a large problem size.

The CLI runs the same seeded Plummer sphere once with the reference kernel and once per
candidate, each for a few leapfrog steps, and saves the final snapshot. Positions and
velocities are compared as the largest absolute difference divided by max(1, largest reference
magnitude); masses must match exactly. Parallel kernels add forces in a different order, so
small round-off differences are expected and the tolerance allows for them.
"""

import argparse
import csv
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from campaign_data import KERNELS, PARALLEL
from run_benchmarks import AFFINITY, digest, machine_info
from snapshot import read_snapshot


POSITION = ("x", "y", "z")
VELOCITY = ("vx", "vy", "vz")
DEFAULT_CANDIDATES = ("n3_simd:6",) + tuple(f"{kernel}:12" for kernel in PARALLEL)
FIELDS = ("kernel", "threads", "position_error", "velocity_error", "masses_equal", "passed")


def run_spec(text):
    kernel, sep, threads = text.partition(":")
    if not sep or kernel not in KERNELS or not threads.isdigit() or int(threads) < 1:
        raise argparse.ArgumentTypeError(f"expected KERNEL:THREADS with a known kernel: {text}")
    return kernel, int(threads)


def run_cli(args, kernel, threads, folder):
    env = dict(os.environ, **AFFINITY, LC_ALL="C", OMP_NUM_THREADS=str(threads))
    subprocess.run(
        [str(args.cli), "--ic=plummer", f"--n={args.n}", f"--steps={args.steps}",
         f"--seed={args.seed}", f"--dt={args.dt}", f"--eps={args.eps}", f"--kernel={kernel}",
         f"--out={folder}"],
        env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, check=True,
    )
    return read_snapshot(folder / f"step-{args.steps:08d}.gsim")


def normalized_error(reference, candidate, fields):
    scale = max(1.0, max(float(np.max(np.abs(getattr(reference, f)))) for f in fields))
    worst = max(float(np.max(np.abs(getattr(candidate, f) - getattr(reference, f))))
                for f in fields)
    return worst / scale


def compare(reference, candidate):
    if (candidate.n, candidate.step, candidate.time) != (reference.n, reference.step,
                                                        reference.time):
        raise ValueError("snapshots differ in body count, step or time")
    return (normalized_error(reference, candidate, POSITION),
            normalized_error(reference, candidate, VELOCITY),
            bool(np.array_equal(reference.mass, candidate.mass)))


def git_state():
    def git(*command):
        return subprocess.check_output(["git", *command], text=True).strip()
    return {"commit": git("rev-parse", "HEAD"), "dirty": bool(git("status", "--porcelain"))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, default=Path("build/release/galaxysim_cli"))
    parser.add_argument("--out-dir", type=Path, required=True,
                        help="Directory for agreement.csv and agreement.json")
    parser.add_argument("--n", type=int, default=100000)
    parser.add_argument("--steps", type=int, default=1)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--dt", default="0.005")
    parser.add_argument("--eps", default="0.02")
    parser.add_argument("--tol", type=float, default=1e-10,
                        help="Largest accepted normalized error (default: 1e-10)")
    parser.add_argument("--reference", type=run_spec, default=run_spec("seq:1"),
                        help="KERNEL:THREADS for the reference run (default: seq:1)")
    parser.add_argument("--candidates", type=run_spec, nargs="+",
                        default=[run_spec(text) for text in DEFAULT_CANDIDATES],
                        help="KERNEL:THREADS runs to compare (default: n3_simd:6 and every "
                             "parallel kernel at 12 threads)")
    args = parser.parse_args()
    if args.n < 2 or args.steps < 1:
        parser.error("--n must be at least 2 and --steps at least 1")

    rows = []
    try:
        with tempfile.TemporaryDirectory(prefix="galaxysim-agreement-") as scratch:
            scratch = Path(scratch)
            kernel, threads = args.reference
            print(f"reference {kernel} on {threads} thread(s)", flush=True)
            reference = run_cli(args, kernel, threads, scratch / f"{kernel}-{threads}t")
            for kernel, threads in args.candidates:
                print(f"candidate {kernel} on {threads} thread(s)", flush=True)
                snapshot = run_cli(args, kernel, threads, scratch / f"{kernel}-{threads}t")
                position, velocity, masses = compare(reference, snapshot)
                passed = position <= args.tol and velocity <= args.tol and masses
                rows.append({"kernel": kernel, "threads": threads,
                             "position_error": f"{position:.3e}",
                             "velocity_error": f"{velocity:.3e}",
                             "masses_equal": int(masses), "passed": int(passed)})
        args.out_dir.mkdir(parents=True, exist_ok=True)
        with (args.out_dir / "agreement.csv").open("w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(out, fieldnames=FIELDS, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        manifest = {
            "settings": {"ic": "plummer", "n": args.n, "steps": args.steps, "seed": args.seed,
                         "dt": args.dt, "eps": args.eps, "tolerance": args.tol,
                         "reference": {"kernel": args.reference[0],
                                       "threads": args.reference[1]},
                         "openmp": AFFINITY},
            "git": git_state(),
            "cli_sha256": digest(args.cli),
            "machine": machine_info(sorted(os.sched_getaffinity(0))),
        }
        (args.out_dir / "agreement.json").write_text(json.dumps(manifest, indent=2) + "\n",
                                                     encoding="utf-8")
    except (OSError, subprocess.CalledProcessError, ValueError) as exc:
        parser.exit(2, f"Agreement check failed to run: {exc}\n")

    for row in rows:
        masses = "equal" if row["masses_equal"] else "DIFFER"
        print(f"{row['kernel']:>12} {row['threads']:>2}t  position {row['position_error']}  "
              f"velocity {row['velocity_error']}  masses {masses}  "
              f"{'ok' if row['passed'] else 'FAIL'}")
    failed = [row for row in rows if not row["passed"]]
    print(f"{len(rows) - len(failed)} of {len(rows)} runs within {args.tol:g}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
