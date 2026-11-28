# Scheduling study, Ryzen 5 5600X (Arch Linux, WSL2)

How the OpenMP schedule and the body distribution affect the pair-once kernels. The reasoning
behind the design is in [BENCHMARKING.md](../../BENCHMARKING.md#scheduling-study-why-the-triangular-loop);
the summary is in the [report](../../REPORT.md#scheduling).

## Run

| Item | Value |
|---|---|
| CPU | AMD Ryzen 5 5600X, 6 cores, 12 logical CPUs, 32 MB L3 |
| System | Arch Linux under WSL2 |
| Build | Preset `native` at commit `fd7698b` (clean tree), GCC 16.2.1, `-O3 -march=native`, double precision |
| OpenMP | `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`, `OMP_STACKSIZE=16M`; `OMP_SCHEDULE` set per configuration |
| Timing | As in the final campaign: set-up and one warm-up step per configuration, then 3 repeats of 5 steps; median reported |
| Grid | 25,000 bodies at 6 and 12 threads, uniform cube and Plummer cluster; `n3_atomic`, `n3_buffers`, `n3_reduction`, `n3_simd` × 10 schedules, plus an `omp_basic` control (164 configurations) |
| Check | 100,000 bodies at 12 threads, Plummer; three pair-once kernels × 4 schedules, plus `omp_basic` (13 configurations) |
| Date | 2026-11-28, 17:48 to 18:07 local time (12.3 min for the grid, 7.0 min for the check) |

Only the pair-once kernels read `OMP_SCHEDULE`; `omp_basic` always uses `schedule(static)`.
The schedules are plain `static` (one contiguous block of rows per thread), and `static`,
`dynamic` and `guided` with chunks of 1, 16 and 64 rows. The median spread between the fastest
and slowest repeat is 3.9%, and the largest is 22.5%. Both are higher than in the campaign
(1.6%), because a step here lasts 0.07–0.9 s.

Timings from different days differ by a few percent: the 100k `static,1` times are 3–6% above
the campaign's. Compare schedules within this study, not against the campaign tables.

Regenerate the run (the output folder must not exist):

```sh
python3 tools/scheduling_study.py --out-dir <dir> --n 25000 --threads 6,12
python3 tools/scheduling_study.py --out-dir <dir> --n 100000 --threads 12 \
  --distributions plummer --kernels n3_buffers,n3_reduction,n3_simd \
  --schedules static static,1 dynamic,16 guided,16
```

## Files

- [grid-25k/scheduling.csv](grid-25k/scheduling.csv): the 25k grid, in the
  [campaign CSV format](../../BENCHMARKING.md#results-file-format), with `omp_schedule` and
  `initial_condition` columns
- [check-100k/scheduling.csv](check-100k/scheduling.csv): the 100k check
- [control-alternating.csv](control-alternating.csv): the `omp_basic` repeat check below
- Figures:
  - schedules at 25k for [12 threads](grid-25k/scheduling-25000-12t.png) and
    [6 threads](grid-25k/scheduling-25000-6t.png)
  - schedules at [100k](check-100k/scheduling-100000-12t.png)
  - distribution at 25k for [12 threads](grid-25k/distribution-25000-12t.png) and
    [6 threads](grid-25k/distribution-25000-6t.png)

## Results

Median milliseconds per step at 25,000 bodies, Plummer, **12 threads**. The fastest column
looks at all ten schedules:

| Kernel | `static` | `static,1` | `dynamic,16` | `guided,16` | Fastest |
|---|---:|---:|---:|---:|---|
| `n3_atomic` | 582.1 | 477.7 | 465.9 | 589.8 | `static,64`, 464.9 |
| `n3_buffers` | 151.3 | 113.6 | 109.0 | 154.6 | `dynamic,16`, 109.0 |
| `n3_reduction` | 146.1 | 120.7 | 114.7 | 162.0 | `dynamic,64`, 111.6 |
| `n3_simd` | 90.7 | 71.7 | 69.1 | 100.6 | `dynamic,16`, 69.1 |

The same at **6 threads**:

| Kernel | `static` | `static,1` | `dynamic,16` | `guided,16` | Fastest |
|---|---:|---:|---:|---:|---|
| `n3_atomic` | 927.7 | 695.5 | 693.6 | 878.8 | `dynamic,16`, 693.6 |
| `n3_buffers` | 225.6 | 146.0 | 138.5 | 223.1 | `dynamic,16`, 138.5 |
| `n3_reduction` | 224.2 | 157.0 | 143.9 | 232.9 | `dynamic,1`, 142.9 |
| `n3_simd` | 132.6 | 97.7 | 83.0 | 145.1 | `dynamic,16`, 83.0 |

Seconds per step at **100,000 bodies**, Plummer, 12 threads:

| Kernel | `static` | `static,1` | `dynamic,16` | `guided,16` |
|---|---:|---:|---:|---:|
| `n3_buffers` | 2.333 | 1.829 | 1.788 | 2.389 |
| `n3_reduction` | 2.273 | 1.808 | 1.790 | 2.385 |
| `n3_simd` | 1.396 | 1.218 | 1.201 | 1.513 |

Uniform cube vs Plummer cluster at 25,000 bodies, ms per step (`omp_basic` at its fixed
`static`, the pair-once kernels at `static,1`):

| Kernel | 6 t uniform | 6 t Plummer | 12 t uniform | 12 t Plummer |
|---|---:|---:|---:|---:|
| `omp_basic` | 220.6 | 213.3 | 182.9 | 162.8 |
| `n3_atomic` | 697.7 | 695.5 | 484.5 | 477.7 |
| `n3_buffers` | 144.3 | 146.0 | 120.9 | 113.6 |
| `n3_reduction` | 158.2 | 157.0 | 116.6 | 120.7 |
| `n3_simd` | 97.5 | 97.7 | 73.2 | 71.7 |

## Findings

**Plain `static` is unbalanced, as predicted, but by less than the row counts suggest.** Row
i of the pair-once loop has n − i − 1 pairs, so the first block of n/p rows holds
1 − (1 − 1/p)² of all pairs. That is 1.83× the average at 6 threads and 1.92× at 12.
Measured against the fastest schedule, plain `static` was:

- 1.34–1.68× slower at 6 threads
- 1.25–1.39× slower at 12 threads
- 1.15–1.28× slower than `static,1` at 100k

The penalty is smaller than predicted because the prediction assumes the heavy thread runs at
the same speed after the others finish. It probably runs faster then: the idle cores leave it
more boost clock, L3 cache and memory bandwidth, and at 12 threads its hyperthread sibling
stops competing for the core. With fewer threads still running, `n3_atomic` also has less
contention. These causes were not measured separately.

**`guided` is as slow as plain `static`.** At every chunk size it was 1.22–1.59× slower than
`static,1`. `guided` hands out large chunks first, and the first rows are the longest, so the
first threads again receive most of the work.

**Cyclic and dynamic schedules balance the loop.** The six chunked `static` and `dynamic`
schedules were within 1–20% of each other, all well ahead of plain `static` and `guided`. A
`dynamic` schedule was the fastest in 15 of the 16 kernel, thread and distribution cases.
`dynamic,16` was faster than the campaign's `static,1` by:

- 2–8% at 12 threads
- 0–17% at 6 threads, most for `n3_simd`
- 1–2% at 100k

`static,1` assigns rows in advance, so a thread that is slowed down (by another process,
WSL2, or a lower-clocked core) holds up the others at the barrier. `dynamic` gives the next
rows to whichever thread is free. The gain shrinks at 100k, where each step is long enough to
average such delays out.

This means the campaign's pair-once figures are slightly conservative, by about 1–2% at
100,000 bodies. No ranking changes: `n3_simd` benefits most and is already the fastest kernel
from 25k to 100k. The 5% threshold set in the pre-flight check kept `static,1`.

**The body distribution does not change the work.** In direct summation every pair costs the
same arithmetic wherever the bodies are, so uniform and Plummer bodies should time the same.
The pair-once kernels agreed within 1% at 6 threads and within 7% at 12 threads, inside their
repeat ranges.

The `omp_basic` control at 12 threads first measured 183 ms uniform vs 163 ms Plummer. All
uniform runs came about three minutes before the Plummer runs, so drift between the two blocks
was the suspect. Five alternating runs of each ([control-alternating.csv](control-alternating.csv))
gave 161–167 ms uniform and 163–179 ms Plummer, medians 163 and 166 ms, so there is no real
difference. Distribution would matter for a tree code such as Barnes–Hut, whose work depends
on how the bodies cluster.
