"""Run and resume the GalaxySim benchmark campaign on one Linux or WSL2 machine."""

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

from campaign_data import KERNELS, SEQUENTIAL, SIZES, csv_rows, index_timings, read_csv, settings


ENERGY = {"n": 1000, "steps": 240, "dt": "0.005", "eps": "0.02", "every": 20}
AFFINITY = {"OMP_PROC_BIND": "spread", "OMP_PLACES": "cores", "OMP_SCHEDULE": "static,1",
            "OMP_STACKSIZE": "16M"}


def positive(text):
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return value


def number_list(text):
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


def run_campaign(args, cpus, cases, is_full):
    out = args.out_dir.resolve()
    bench = args.bin_dir.resolve() / "bench/galaxysim_bench"
    cli = args.bin_dir.resolve() / "galaxysim_cli"
    env = dict(os.environ, **AFFINITY, LC_ALL="C")
    energy_threads = min(4, len(cpus))
    manifest = {
        "schema": 1,
        "kind": "full" if is_full else "pilot",
        "machine": machine_info(cpus),
        "executables": {"benchmark_sha256": digest(bench), "cli_sha256": digest(cli)},
        "affinity": AFFINITY,
        "sizes": args.sizes,
        "threads": args.threads,
        "kernels": list(KERNELS),
        "timing": {"steps": args.steps, "warmup": args.warmup, "repeats": args.repeats,
                   "seed": args.seed, "real_bytes": 8, "initial_condition": "plummer"},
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin-dir", type=Path, default=Path("build/native"))
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--sizes", type=number_list, default=list(SIZES))
    parser.add_argument("--threads", type=number_list)
    parser.add_argument("--steps", type=positive, default=10)
    parser.add_argument("--warmup", type=positive, default=1)
    parser.add_argument("--repeats", type=positive, default=5)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--max-cases", type=positive, help="Maximum new configurations this invocation")
    parser.add_argument("--dry-run", action="store_true", help="Print the planned matrix without running")
    args = parser.parse_args()

    cpus = sorted(os.sched_getaffinity(0))
    default_threads = [count for count in (1, 2, 4, *range(5, len(cpus) + 1)) if count <= len(cpus)]
    if len(cpus) not in default_threads:
        default_threads.append(len(cpus))
    args.threads = args.threads or default_threads
    if args.sizes[0] < 2 or args.threads[-1] > len(cpus) or not 0 <= args.seed < 2**64:
        parser.error("use at least two bodies, available thread counts and an unsigned 64-bit seed")

    is_full = (args.sizes == list(SIZES) and args.threads == default_threads
               and (args.steps, args.warmup, args.repeats, args.seed) == (10, 1, 5, 42))
    cases = [(n, kernel, threads) for n in args.sizes for kernel in KERNELS
             for threads in ((1,) if kernel in SEQUENTIAL else args.threads)]
    print(f"{'Full' if is_full else 'Pilot'} campaign: {len(cases)} configurations, "
          f"sizes {args.sizes}, parallel threads {args.threads}", flush=True)
    if args.dry_run:
        return
    try:
        run_campaign(args, cpus, cases, is_full)
    except subprocess.CalledProcessError as exc:
        parser.exit(1, f"Campaign failed: {exc}\n{exc.stderr or ''}")
    except (OSError, ValueError, KeyError, csv.Error) as exc:
        parser.exit(1, f"Campaign failed: {exc}\n")


if __name__ == "__main__":
    main()
