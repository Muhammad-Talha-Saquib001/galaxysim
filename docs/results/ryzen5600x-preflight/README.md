# Pre-flight pilots, Ryzen 5 5600X (Arch Linux, WSL2)

Checks run on 2026-11-22, just before the [final campaign](../ryzen5600x-final/), on the same
machine, commit `683566d` and GCC 16.2.1. They replace the earlier
[auto-vectorization pilot](../ryzen5600x-arch-autovec/), which predates decision 26.

| Folder | Preset | What differs |
|---|---|---|
| [default/](default/) | `native` | The campaign build |
| [scalar/](scalar/) | `native-scalar` | `-fno-tree-vectorize` on the kernels without explicit SIMD |

Both pilots: 4,096 and 8,192 Plummer bodies, seed 42, threads 1, 2, 4, 6, 12, one warm-up and
3 repeats of 3 steps, `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`, `OMP_SCHEDULE=static,1`.
86 configurations each; they took 36 s and 88 s.

## Result at 8,192 bodies (ms per step)

| Kernel | Threads | Default build | Scalar build |
|---|---:|---:|---:|
| `seq` | 1 | 101.99 | 224.88 |
| `seq_n3` | 1 | 69.54 | 162.71 |
| `seq_simd` | 1 | 56.51 | 56.60 |
| `omp_basic` | 1 | 101.96 | 224.57 |
| `omp_basic` | 12 | 17.95 | 41.50 |
| `n3_atomic` | 12 | 58.87 | 59.19 |
| `n3_buffers` | 12 | 11.34 | 25.52 |
| `n3_reduction` | 12 | 11.43 | 34.58 |
| `tiled` | 12 | 19.29 | 37.55 |
| `simd` | 12 | 9.63 | 9.59 |
| `tiled_simd` | 12 | 9.73 | 11.69 |
| `n3_simd` | 12 | 7.65 | 7.76 |

- In the default build, one-thread `omp_basic` matches `seq` (101.96 vs 101.99 ms), and
  `seq_simd` matches one-thread `simd`, so every ladder rung compares like with like.
- Turning off auto-vectorization makes the plain loops about 2.2× slower; the explicit SIMD
  kernels (`seq_simd`, `simd`, `n3_simd`) are unchanged.

## Other pre-flight checks (no data files kept)

- **Build and test:** `native` and `native-scalar` built clean; all 39 tests passed at 1, 2
  and 4 threads.
- **Crash check at 200,000 bodies:** every kernel ran one step at its campaign thread count
  without error; peak memory was 88 MiB. At 12 threads, `n3_simd` took 8.5 s per step against
  6.1 s for `simd`, the first sign of the cache effect described in the final results.
- **Scheduling:** at 25,000 bodies and 12 threads, `dynamic,16` was 0–3% faster than
  `static,1` for the `n3_*` kernels and `guided` was 35–53% slower. Below the 5% threshold set
  beforehand, so the campaign kept `static,1`.
