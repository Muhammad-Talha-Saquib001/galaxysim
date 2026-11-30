# Final campaign, Ryzen 5 5600X (Arch Linux, WSL2)

The measurements behind the report. Method, metrics and the two-tier design are in
[BENCHMARKING.md](../../BENCHMARKING.md); the checks run beforehand are in
[ryzen5600x-preflight/](../ryzen5600x-preflight/).

## Run

| Item | Value |
|---|---|
| CPU | AMD Ryzen 5 5600X, 6 cores, 12 logical CPUs, 32 MB L3 |
| System | Arch Linux under WSL2, 7.7 GiB guest RAM |
| Build | Preset `native` at commit `683566d`, GCC 16.2.1, `-O3 -march=native`, `-fno-math-errno` on kernel sources, double precision |
| OpenMP | `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`, `OMP_SCHEDULE=static,1`, `OMP_STACKSIZE=16M` |
| Timing | Seed 42 Plummer sphere; set-up and one warm-up step once per configuration, then 3 repeats of 5 steps; median reported |
| Matrix | Scaling tier 25k, 50k, 100k bodies at 1, 2, 4, 6, 12 threads; large tier 200k at 6 and 12; sequential baselines at every size |
| Date | 2026-11-22, 17:37 to 20:57 local time (about 3 h 20 min), 148 of 148 configurations |

Every row has the same commit (clean tree), compiler, flags and OpenMP settings, and
[campaign.json](campaign.json) records the SHA-256 of both executables. The median spread
between the fastest and slowest repeat is 1.6%. The largest, 11–17%, are at 25,000 bodies,
where a step lasts about 0.1 s; at 200,000 bodies every spread is below 3%.

## Files

- [benchmarks.csv](benchmarks.csv): one row per configuration, format in
  [BENCHMARKING.md](../../BENCHMARKING.md#results-file-format)
- [campaign.json](campaign.json): machine, executables, tiers and timing settings
- [energy-seq.csv](energy-seq.csv), [energy-simd.csv](energy-simd.csv): 1,000-body Plummer
  energy traces over 240 steps
- [perf-cache.csv](perf-cache.csv): `perf stat` counters for the 200k cache check in
  [PROFILING.md](../../PROFILING.md)
- Figures: [speedup](speedup.png), [time per step](time.png), [efficiency](efficiency.png),
  [optimization ladder at 100k](optimization-ladder-100k.png) (the report figure),
  [optimization ladder at 200k](optimization-ladder-200k.png), [energy drift](energy-drift.png),
  [three-panel scaling summary at 100k](scaling-summary.png) (the report's scaling figure)

Regenerate the figures from this folder (needs NumPy and Matplotlib):

```sh
python3 tools/make_plots.py --results docs/results/ryzen5600x-final --out <dir>
python3 tools/make_plots.py --results docs/results/ryzen5600x-final --out <dir> --ladder-size 100000
```

The first command draws the ladder at the largest size (saved here as
`optimization-ladder-200k.png`), the second at 100k (`optimization-ladder-100k.png`).

## Results

Time per step in seconds. Speedup S is against the fastest sequential kernel at the same size,
which is `seq_simd` at every size; total gain is against `seq`.

| Kernel | 25k, 12 t | 50k, 12 t | 100k, 12 t | 200k, 6 t | 200k, 12 t | S at 100k, 12 t | Gain at 100k |
|---|---:|---:|---:|---:|---:|---:|---:|
| `seq` (1 t) | 0.956 | 3.823 | 15.237 | | 60.988 | 0.56× | 1.0× |
| `seq_n3` (1 t) | 0.666 | 2.632 | 10.706 | | 42.436 | 0.79× | 1.4× |
| `seq_simd` (1 t) | 0.534 | 2.120 | 8.463 | | 33.897 | 1.00× | 1.8× |
| `omp_basic` | 0.157 | 0.599 | 2.398 | 12.662 | 9.547 | 3.53× | 6.4× |
| `n3_atomic` | 0.458 | 1.646 | 7.614 | 31.311 | 21.724 | 1.11× | 2.0× |
| `n3_buffers` | 0.108 | 0.428 | 1.732 | 9.136 | 13.526 | 4.89× | 8.8× |
| `n3_reduction` | 0.117 | 0.446 | 1.758 | 9.049 | 13.929 | 4.82× | 8.7× |
| `tiled` | 0.151 | 0.584 | 2.298 | 11.674 | 9.189 | 3.68× | 6.6× |
| `simd` | 0.093 | 0.374 | 1.501 | 7.363 | 6.016 | 5.64× | 10.2× |
| `tiled_simd` | 0.091 | 0.373 | 1.465 | 7.450 | 5.858 | 5.78× | 10.4× |
| `n3_simd` | 0.075 | 0.266 | 1.161 | 6.224 | 10.864 | 7.29× | 13.1× |

- **`n3_simd` is fastest from 25k to 100k bodies** (7.1–8.0× speedup, 12.7–14.4× total gain).
  At 200k, `tiled_simd` is fastest (5.79×, 10.4× total gain).
- **Doubling N quadruples the time**, as direct summation predicts: `simd` at 12 threads goes
  0.093, 0.374, 1.501, 6.016 s.
- **Efficiency above 100%** for `n3_simd` at low thread counts is expected, not superlinear
  scaling: it computes each pair once, so on one thread it is already 1.38× faster than the
  `seq_simd` baseline.

## Findings to explain

**Pair-once kernels slow down at 200k bodies and 12 threads.** `n3_buffers`, `n3_reduction`
and `n3_simd` are about 1.5–1.75× slower at 12 threads than at 6. The repeats agree within 3%,
and the pre-flight crash check showed the same, so this is not noise. Each thread keeps private
x, y and z acceleration arrays: 3 × 200,000 × 8 B = 4.8 MB per thread. At 6 threads that is
29 MB, which fits the 32 MB L3 cache; at 12 threads it is 58 MB, which does not, so the
scattered writes and the final sum go to main memory. At 100k bodies (29 MB at 12 threads)
the slowdown does not occur. `perf` counters support this: from 6 to 12 threads the cache
misses per pair triple at 200k but rise far less at 100k, with unchanged instruction counts
([perf-cache.csv](perf-cache.csv), [analysis](../../PROFILING.md#ryzen-5-5600x-the-200k-slowdown-of-pair-once-kernels)).

**`n3_atomic` loses to every other parallel kernel**, and at 2 threads it is slower than at 1
(37.4 vs 30.4 s at 100k). Every pair does three atomic updates to body j's shared
acceleration, so cores compete for the same cache lines. On one thread the atomics alone make it 2.8× slower than
`seq_n3`.

**Hyperthreading helps the compute-bound kernels.** From 6 to 12 threads at 100k, `simd`
improves 1.25× and `n3_simd` 1.21× on the same 6 physical cores.
