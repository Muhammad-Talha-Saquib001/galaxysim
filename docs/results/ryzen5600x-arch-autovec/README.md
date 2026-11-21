# Auto-vectorization check, Ryzen 5 5600X (Arch Linux, WSL2)

> **Historical.** Measured before `-fno-math-errno` applied to every kernel (decision 26 in
> [DECISIONS.md](../../DECISIONS.md)). It documents the original problem; the explanation and
> current numbers are in [BENCHMARKING.md](../../BENCHMARKING.md#compiler-auto-vectorization).

Two identical pilots that differ in one build setting, used to compare the optimization-ladder
rungs fairly. The background is in
[BENCHMARKING.md](../../BENCHMARKING.md#compiler-auto-vectorization). This is a separate
machine from the Ryzen 5 5600 pilot, so these numbers must not be mixed into its graphs.

| Folder | Preset | What differs |
|---|---|---|
| [default/](default/) | `native` | Normal build: GCC may vectorize any loop it can |
| [scalar/](scalar/) | `native-scalar` | `-fno-tree-vectorize` on the non-SIMD force kernels (`GALAXYSIM_NO_AUTOVEC=ON`) |

Both used commit `4aab832`, GCC 16.2.1, `-O3 -march=native`, double precision, seed 42,
4,096 and 8,192 Plummer bodies, three timed steps, one warm-up, five repeats (median), threads
1, 2, 4, 6, 12, `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`. They ran back to back on
2026-11-20 and took 100 s and 106 s.

[vectorization.csv](vectorization.csv) counts packed (several values at once) and scalar
(one value) square-root and division instructions in each kernel's object code, in both builds.

## Result at 8,192 bodies (ms per step)

| Kernel | Threads | Default build | Scalar build |
|---|---:|---:|---:|
| `seq` | 1 | 105.28 | 225.91 |
| `seq_n3` | 1 | 70.10 | 164.29 |
| `omp_basic` | 1 | 229.24 | 228.90 |
| `omp_basic` | 12 | 43.15 | 46.12 |
| `tiled` | 12 | 41.21 | 39.71 |
| `simd` | 12 | 9.96 | 9.84 |
| `tiled_simd` | 12 | 9.83 | 9.84 |

- Only `seq` and `seq_n3` change between builds (2.15× and 2.34× slower without
  auto-vectorization). The parallel kernels were already scalar, and the explicit SIMD kernels
  stay vectorized.
- In the scalar build, `seq` and one-thread `omp_basic` take the same time, as their identical
  loops should.
- Identical code differs by up to about 7% between the two runs (for example `omp_basic` at 12
  threads), which is the noise level of a single pilot under WSL2.

Plots can be generated with `tools/make_plots.py --results <folder> --out <dir>` (needs NumPy
and Matplotlib).
