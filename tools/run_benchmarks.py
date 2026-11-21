"""Run and resume the GalaxySim benchmark campaign on one Linux or WSL2 machine.

The campaign has two tiers. The scaling tier measures every parallel kernel at several thread
counts on moderate sizes; the large tier measures the largest size only at the physical-core and
logical-CPU counts. Sequential baselines run at every size. Thread counts come from the machine,
so the same command works on any CPU.
"""

import argparse
import csv
import fcntl
import hashlib
import io
import json
import os
import platform
import resource
import subprocess
import tempfile
from pathlib import Path

from campaign_data import KERNELS, SEQUENTIAL, csv_rows, index_timings, read_csv, settings


ENERGY = {"n": 1000, "steps": 240, "dt": "0.005", "eps": "0.02", "every": 20}
AFFINITY = {"OMP_PROC_BIND": "spread", "OMP_PLACES": "cores", "OMP_SCHEDULE": "static,1",
            "OMP_STACKSIZE": "16M"}


SCALING_SIZES = (25000, 50000, 100000)
LARGE_SIZES = (200000,)
TIMING_DEFAULTS = {"steps": 5, "warmup": 1, "repeats": 3, "seed": 42}


def positive(text):
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return value


def number_list(text):
    if text.strip().lower() == "none":
        return []
    return sorted({positive(part) for part in text.split(",")})


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def machine_info(cpus):
    summary = json.loads(subprocess.check_output(
        ["lscpu", "--json"], text=True, env=dict(os.environ, LC_ALL="C")
    ))
    wanted = {"Architecture", "Model name", "Thread(s) per core", "Core(s) per socket",
              "Socket(s)", "L1d cache", "L1i cache", "L2 cache", "L3 cache",
              "Hypervisor vendor", "Virtualization type"}
    topology = {row["field"].rstrip(":"): row["data"] for row in summary["lscpu"]
                if row["field"] and row["field"].rstrip(":") in wanted}
    return {
        "host": platform.node(),
        "kernel": platform.release(),
        "distribution": platform.freedesktop_os_release().get("PRETTY_NAME"),
        "cpu_affinity": cpus,
        "cpu_topology": topology,
        "guest_ram_bytes": os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE"),
        "main_stack_limit_bytes": resource.getrlimit(resource.RLIMIT_STACK)[0],
    }


def atomic_text(path, write):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="", delete=False,
                                     dir=path.parent, prefix=f".{path.name}.") as stream:
        temp = Path(stream.name)
        try:
            write(stream)
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def run_energy(args, cli, env, kernel, threads, path):
    if path.exists():
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", delete=False) as f:
        temp = Path(f.name)
    try:
        subprocess.run(
            [str(cli), "--ic=plummer", f"--kernel={kernel}", f"--seed={args.seed}",
             f"--n={ENERGY['n']}", f"--steps={ENERGY['steps']}", f"--dt={ENERGY['dt']}",
             f"--eps={ENERGY['eps']}", f"--energy-every={ENERGY['every']}", f"--energy-out={temp}"],
            env=dict(env, OMP_NUM_THREADS=str(threads)), capture_output=True, text=True, check=True,
        )
        _, rows = read_csv(temp)
        if [int(row["step"]) for row in rows] != list(range(0, ENERGY["steps"] + 1, ENERGY["every"])):
            raise ValueError(f"unexpected energy log cadence for {kernel}")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def saved_results(path, cases, args):
    fields, rows = read_csv(path) if path.exists() else (None, [])
    timings = index_timings(rows)
    if not set(timings).issubset(cases):
        raise ValueError("existing benchmark rows contain cases outside this campaign")
    expected = {"steps": str(args.steps), "warmup": str(args.warmup),
                "repeats": str(args.repeats), "seed": str(args.seed), "real_bytes": "8"}
    for row in rows:
        check_settings(row, expected)
    return fields, rows, set(timings), expected


def check_settings(row, expected):
    if (any(row.get(field) != value for field, value in expected.items())
            or row.get("initial_condition", "plummer") != "plummer"
            or any(row[key.lower()] != AFFINITY[key]
                   for key in ("OMP_PROC_BIND", "OMP_PLACES", "OMP_SCHEDULE"))):
        raise ValueError("benchmark row settings differ from the planned double-precision sweep")


def physical_core_count(machine):
    topology = machine["cpu_topology"]
    try:
        return int(topology["Core(s) per socket"]) * int(topology["Socket(s)"])
    except (KeyError, TypeError, ValueError):
        return None


def default_threads(cpus, physical):
    """Return (scaling, large) thread lists: 1, 2, 4, physical cores and logical CPUs."""
    logical = len(cpus)
    marks = {logical} | ({physical} if physical and physical <= logical else set())
    scaling = sorted({p for p in (1, 2, 4) if p <= logical} | marks)
    return scaling, sorted(marks)


def plan_cases(tiers):
    cases = []
    for tier in tiers:
        for n in tier["sizes"]:
            for kernel in KERNELS:
                for threads in ((1,) if kernel in SEQUENTIAL else tier["threads"]):
                    cases.append((n, kernel, threads))
    return cases


def evaluations_per_case(args):
    """Force evaluations per configuration: the initial one, the warm-up, then the timed steps."""
    return 1 + args.warmup + args.repeats * args.steps


def estimate_hours(cases, args, pilot_dir):
    """Scale a pilot's times by N squared; interpolate thread counts the pilot did not measure."""
    _, rows = read_csv(pilot_dir / "benchmarks.csv")
    timings = index_timings(rows)
    n0 = max(n for n, _, _ in timings)
    measured = {}
    for (n, kernel, threads), per_step in timings.items():
        if n == n0:
            measured.setdefault(kernel, {})[threads] = per_step
    total, missing = 0.0, set()
    for n, kernel, threads in cases:
        points = measured.get(kernel)
        if not points:
            missing.add(kernel)
            continue
        counts = sorted(points)
        lower = max((c for c in counts if c <= threads), default=counts[0])
        upper = min((c for c in counts if c >= threads), default=counts[-1])
        if lower == upper:
            per_step = points[lower]
        else:
            share = (threads - lower) / (upper - lower)
            per_step = points[lower] + share * (points[upper] - points[lower])
        total += per_step * (n / n0) ** 2 * evaluations_per_case(args)
    return total / 3600.0, n0, sorted(missing)


def run_campaign(args, cpus, machine, tiers, cases, kind):
    out = args.out_dir.resolve()
    bench = args.bin_dir.resolve() / "bench/galaxysim_bench"
    cli = args.bin_dir.resolve() / "galaxysim_cli"
    env = dict(os.environ, **AFFINITY, LC_ALL="C")
    energy_threads = min(4, len(cpus))
    manifest = {
        "schema": 2,
        "kind": kind,
        "machine": machine,
        "executables": {"benchmark_sha256": digest(bench), "cli_sha256": digest(cli)},
        "affinity": AFFINITY,
        "sizes": sorted({n for tier in tiers for n in tier["sizes"]}),
        "tiers": tiers,
        "kernels": list(KERNELS),
        "timing": {"steps": args.steps, "warmup": args.warmup, "repeats": args.repeats,
                   "seed": args.seed, "real_bytes": 8, "initial_condition": "plummer",
                   "force_evaluations_per_case": evaluations_per_case(args)},
        "energy": dict(ENERGY, kernels={"seq": 1, "simd": energy_threads}),
        "planned_cases": len(cases),
    }
    out.mkdir(parents=True, exist_ok=True)
    with (out / ".campaign.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest_path = out / "campaign.json"
        csv_path = out / "benchmarks.csv"
        if manifest_path.exists():
            if json.loads(manifest_path.read_text(encoding="utf-8")) != manifest:
                raise ValueError("campaign settings, machine or executables changed; use a new directory")
        else:
            if csv_path.exists() or any(out.glob("energy-*.csv")):
                raise ValueError("results directory contains CSVs without a campaign manifest")
            atomic_text(manifest_path, lambda f: json.dump(manifest, f, indent=2))

        fields, rows, completed, expected = saved_results(csv_path, set(cases), args)
        for kernel, threads in manifest["energy"]["kernels"].items():
            run_energy(args, cli, env, kernel, threads, out / f"energy-{kernel}.csv")
        remaining = [case for case in cases if case not in completed]
        for n, kernel, threads in remaining[:args.max_cases]:
            print(f"[{len(rows) + 1}/{len(cases)}] N={n:,} {kernel}, {threads} thread(s)", flush=True)
            result = subprocess.run(
                [str(bench), f"--n={n}", f"--kernel={kernel}", f"--steps={args.steps}",
                 f"--warmup={args.warmup}", f"--repeats={args.repeats}", f"--seed={args.seed}"],
                env=dict(env, OMP_NUM_THREADS=str(threads)), stdout=subprocess.PIPE,
                text=True, check=True,
            )
            new_fields, new_rows = csv_rows(io.StringIO(result.stdout))
            if list(index_timings(new_rows)) != [(n, kernel, threads)]:
                raise ValueError("benchmark emitted an unexpected configuration or thread count")
            row = new_rows[0]
            check_settings(row, expected)
            if fields is not None and (new_fields != fields or settings(row) != settings(rows[0])):
                raise ValueError("benchmark settings or CSV schema changed during this campaign")
            fields = new_fields
            rows.append(row)

            def write_csv(stream):
                writer = csv.DictWriter(stream, fieldnames=fields)
                writer.writeheader()
                writer.writerows(rows)

            atomic_text(csv_path, write_csv)
        print(f"{len(rows)}/{len(cases)} configurations saved in {out}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bin-dir", type=Path, default=Path("build/native"))
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--sizes", type=number_list, default=list(SCALING_SIZES),
                        help="Scaling-tier body counts (default: 25000,50000,100000)")
    parser.add_argument("--threads", type=number_list,
                        help="Scaling-tier thread counts (default: 1,2,4, physical cores, logical CPUs)")
    parser.add_argument("--large-sizes", type=number_list, default=list(LARGE_SIZES),
                        help="Large-tier body counts, or 'none' (default: 200000)")
    parser.add_argument("--large-threads", type=number_list,
                        help="Large-tier thread counts (default: physical cores and logical CPUs)")
    parser.add_argument("--steps", type=positive, default=TIMING_DEFAULTS["steps"])
    parser.add_argument("--warmup", type=positive, default=TIMING_DEFAULTS["warmup"])
    parser.add_argument("--repeats", type=positive, default=TIMING_DEFAULTS["repeats"])
    parser.add_argument("--seed", type=int, default=TIMING_DEFAULTS["seed"])
    parser.add_argument("--max-cases", type=positive, help="Maximum new configurations this invocation")
    parser.add_argument("--dry-run", action="store_true", help="Print the planned matrix without running")
    parser.add_argument("--estimate-from", type=Path, metavar="PILOT_DIR",
                        help="With --dry-run, estimate the runtime by scaling a pilot's times by N squared")
    args = parser.parse_args()

    cpus = sorted(os.sched_getaffinity(0))
    machine = machine_info(cpus)
    physical = physical_core_count(machine)
    scaling_threads, large_threads = default_threads(cpus, physical)
    uses_defaults = (args.sizes == list(SCALING_SIZES) and args.threads is None
                     and args.large_sizes == list(LARGE_SIZES) and args.large_threads is None
                     and all(getattr(args, key) == value for key, value in TIMING_DEFAULTS.items()))
    args.threads = args.threads or scaling_threads
    args.large_threads = args.large_threads or large_threads
    all_threads = args.threads + args.large_threads
    if (not args.sizes or args.sizes[0] < 2 or (args.large_sizes and args.large_sizes[0] < 2)
            or max(all_threads) > len(cpus) or not 0 <= args.seed < 2**64):
        parser.error("use at least two bodies, available thread counts and an unsigned 64-bit seed")
    if set(args.sizes) & set(args.large_sizes):
        parser.error("a size cannot be in both the scaling and the large tier")

    tiers = [{"name": "scaling", "sizes": args.sizes, "threads": args.threads}]
    if args.large_sizes:
        tiers.append({"name": "large", "sizes": args.large_sizes, "threads": args.large_threads})
    kind = "final" if uses_defaults else "pilot"
    cases = plan_cases(tiers)
    print(f"{kind.title()} campaign: {len(cases)} configurations on {len(cpus)} logical CPUs "
          f"({physical or 'unknown'} physical cores)", flush=True)
    for tier in tiers:
        print(f"  {tier['name']} tier: sizes {tier['sizes']}, parallel threads {tier['threads']}",
              flush=True)
    print(f"  {evaluations_per_case(args)} force evaluations per configuration "
          f"({args.warmup} warm-up, {args.repeats} x {args.steps} timed steps)", flush=True)
    if args.dry_run:
        if args.estimate_from:
            try:
                hours, n0, missing = estimate_hours(cases, args, args.estimate_from)
            except (OSError, ValueError, KeyError, csv.Error) as exc:
                parser.exit(1, f"Could not estimate from {args.estimate_from}: {exc}\n")
            note = f"; no pilot data for {', '.join(missing)}" if missing else ""
            print(f"  estimated runtime: {hours:.1f} h (pilot at N={n0:,} scaled by N squared"
                  f"{note})", flush=True)
        return
    try:
        run_campaign(args, cpus, machine, tiers, cases, kind)
    except subprocess.CalledProcessError as exc:
        parser.exit(1, f"Campaign failed: {exc}\n{exc.stderr or ''}")
    except (OSError, ValueError, KeyError, csv.Error) as exc:
        parser.exit(1, f"Campaign failed: {exc}\n")


if __name__ == "__main__":
    main()
