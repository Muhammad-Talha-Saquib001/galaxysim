# Benchmarking

How performance is measured, so that every number in the report is reproducible and every
comparison is fair. The kernels themselves are listed in
[ARCHITECTURE.md](ARCHITECTURE.md#planned-kernels-the-optimization-ladder).

## The optimization ladder

Each kernel adds **exactly one idea** to the one before it, so one chart can show what each idea
is worth:

1. `seq`: sequential baseline, the reference for correctness.
2. `omp_basic`: `parallel for` over bodies; each thread computes full forces on its own bodies.
   No races. The headline kernel.
3. Newton's third law (`seq_n3`, `n3_atomic`, `n3_buffers`, `n3_reduction`): each pair computed
   once and applied to both bodies. Half the arithmetic, but scattered writes need
   synchronization. This is an **experiment, not a guaranteed win**: report honestly which
   strategy wins, even if none beats `omp_basic`.
4. `tiled`: cache tiling and register blocking.
5. `simd`, `tiled_simd`: explicit vectorization with `#pragma omp simd`.
6. Scheduling study on the triangular loop (below).
7. Alignment and padding against false sharing (built into `gs_bodies` and the `n3_buffers`
   workspace; shown in the analysis).
8. Stretch: float versus double, array-of-structs versus structure of arrays.

## Metrics

| Metric | Definition |
|---|---|
| Time per step | Median wall time of the timed steps divided by the number of steps |
| Speedup S(p) | T_best_seq / T(p) |
| Efficiency E(p) | S(p) / p |
| Interactions per second | N·(N-1) per step / time per step |
| GFLOP/s | interactions per second × 20 / 10⁹ |

- **T_best_seq** is the time of the fastest kernel that contains **no OpenMP parallel region**
  (currently `seq` or `seq_n3`), at the same N. It is **not** a parallel kernel run on one
  thread: that would include threading overhead and make the speedup look better than it is.
  Speedup relative to a kernel's own 1-thread time may be shown too, but labelled "relative
  speedup".
- **Interactions** are always counted as N·(N-1) per step, even for pair-once kernels that
  evaluate each pair once. That keeps "interactions per second" comparable as work done.
- **20 floating-point operations per interaction** is a stated convention (a common choice for
  softened gravity, counting the square root and division as one each), not a measurement.
  GFLOP/s is compared against a rough peak for the machine, computed and explained in the
  report.

## Method

- **Time only the force loop and integration**, never setup, initial conditions or file output.
  Use `gs_wtime()` (wall clock).
- **Warm-up:** run at least one untimed step first (page faults, CPU frequency ramp-up, thread
  pool creation).
- **Repeat 5 times and report the median**, plus min and max to show the noise.
- **Pin threads:** `OMP_PROC_BIND=close` (or `spread`) and `OMP_PLACES=cores` (or `threads` for
  the hyperthreading runs). Record which.
- **Fixed seed** for initial conditions.
- **Quiet machine:** plugged in, performance power mode, nothing heavy running, same conditions
  for every run in a comparison.
- **One official machine** for the final numbers, described in the report (CPU, cores and
  threads, caches, RAM, OS, compiler version, flags). **Never mix machines in one graph.**
- **Benchmarks never run in CI or tests:** shared runners are too noisy.
- **One command regenerates every graph** from the raw CSVs (`s5-plots`).

## Sizes

| Purpose | Bodies | Steps |
|---|---|---|
| Headline benchmarks | 100,000 – 200,000 | ~10 (each step is 10–40 billion interactions) |
| Scaling with N | 25k, 50k, 100k, 200k | ~10 |
| Validation | 1,000 – 2,000 | hundreds |
| Animation | 10,000 – 20,000 | hundreds |

The submitted proposal said 5,000 to 50,000 bodies; the course brief asks for 100,000+, so the
plan deliberately goes larger (see [DECISIONS.md](DECISIONS.md)). Memory is not a constraint:
about 80 bytes per body, so 200,000 bodies is about 16 MB.

Thread counts: 1, 2, 4, then every step up to the number of physical cores, then up to the
number of logical CPUs (to show the hyperthreading effect).

## Scheduling study: why the triangular loop

In the plain all-pairs loop (`omp_basic`), every body interacts with all N bodies, so **every
iteration does identical work regardless of where the bodies are**. Uniform and clustered
distributions therefore give the same load balance, and `schedule(static)` is already optimal.
An early idea that clustering would matter was wrong for all-pairs (it matters for tree codes
like Barnes-Hut).

The pair-once loop is different: body i handles pairs (i, j) with j > i, so body 0 does N-1
interactions and body N-1 does none. `schedule(static)` gives the first thread far more work.
That is where static, dynamic and guided scheduling (and chunk sizes) genuinely differ, so the
study runs on the `n3_*` kernels via `OMP_SCHEDULE`. A short uniform-versus-clustered run on
`omp_basic` is kept as a **control** that shows no difference, with the explanation above.

## Results file format

`galaxysim_bench` appends one CSV row per (kernel, N, threads) configuration. Columns:

```
timestamp,git_commit,git_dirty,host,cpu_model,logical_cpus,compiler,build_type,flags,
real_bytes,kernel,n,steps,warmup,repeats,threads,omp_proc_bind,omp_places,omp_schedule,seed,
time_median_s,time_min_s,time_max_s,time_per_step_s,interactions_per_s,gflops
```

- Working results go to `bench/results/` (git-ignored).
- Final results used in the report are copied to `docs/results/<machine>/` and committed, so the
  graphs can be regenerated from the repository.

## Platform notes

- **WSL2:** wall-clock timing works normally. `perf` hardware counters (cache misses, cycles)
  may be unavailable under WSL2; check `perf stat -e cycles,cache-misses true` before relying on
  them, and profile on native Linux if needed.
- **macOS:** Apple Clang ships without OpenMP; use Homebrew GCC or `libomp`. Not a supported
  benchmark platform.
