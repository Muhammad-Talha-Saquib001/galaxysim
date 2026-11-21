"""Read campaign CSV data and identify comparable performance rows."""

import csv
import math
from pathlib import Path


SEQUENTIAL = ("seq", "seq_n3", "seq_simd")
PARALLEL = ("omp_basic", "n3_atomic", "n3_buffers", "n3_reduction", "tiled", "simd", "tiled_simd",
            "n3_simd")
KERNELS = SEQUENTIAL + PARALLEL
SIZES = (25000, 50000, 100000, 200000)
COMPARISON_FIELDS = (
    "git_commit", "git_dirty", "host", "cpu_model", "logical_cpus", "compiler", "build_type",
    "flags", "real_bytes", "steps", "warmup", "repeats", "omp_proc_bind", "omp_places",
    "omp_schedule", "seed",
)


def csv_rows(source):
    reader = csv.DictReader(source, strict=True)
    rows = list(reader)
    fields = reader.fieldnames
    if not fields or len(fields) != len(set(fields)) or any(
        None in row or None in row.values() for row in rows
    ):
        raise ValueError("invalid CSV header or row length")
    return fields, rows


def read_csv(path: Path):
    with path.open(encoding="utf-8", newline="") as source:
        return csv_rows(source)


def case_key(row):
    return int(row["n"]), row["kernel"], int(row["threads"])


def settings(row):
    return tuple(row[name] for name in COMPARISON_FIELDS) + (
        row.get("initial_condition", "plummer"),
    )


def index_timings(rows):
    indexed = {}
    reference = settings(rows[0]) if rows else None
    for row in rows:
        n, kernel, threads = key = case_key(row)
        if n < 2 or threads < 1 or kernel not in KERNELS or key in indexed:
            raise ValueError(f"invalid or duplicate benchmark configuration: {key}")
        if kernel in SEQUENTIAL and threads != 1:
            raise ValueError(f"sequential baseline must have one thread: {key}")
        if settings(row) != reference:
            raise ValueError("benchmark rows use different run settings or build metadata")
        low, median, high, per_step = (float(row[field]) for field in (
            "time_min_s", "time_median_s", "time_max_s", "time_per_step_s"
        ))
        steps = int(row["steps"])
        if not (steps >= 1 and all(math.isfinite(t) for t in (low, median, high, per_step))
                and 0 < low <= median <= high and per_step > 0
                and math.isclose(per_step, median / steps, rel_tol=1e-12)):
            raise ValueError(f"invalid timing in {key}")
        indexed[key] = per_step
    return indexed
