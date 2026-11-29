# Benchmarking

How performance is measured, so that every number in the report is reproducible and every
comparison is fair. The kernels themselves are listed in
[ARCHITECTURE.md](ARCHITECTURE.md#planned-kernels-the-optimization-ladder).
See [bench/README.md](../bench/README.md) for commands to run and plot a sweep.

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
5. `simd`, `tiled_simd`: explicit vectorization with `#pragma omp simd`. `seq_simd` is the same
   loop on one thread, so the gain from threads can be separated from the gain from SIMD.
6. `n3_simd`: the two largest ideas combined, pair-once (half the arithmetic) with per-thread
   buffers and an `omp simd` row loop. It answers whether halving the work survives
   vectorization, given the extra reads and writes of the acceleration buffers.
7. Scheduling study on the triangular loop (below).
8. Alignment and padding against false sharing (built into `gs_bodies` and the `n3_buffers`
   workspace; shown in the analysis).
9. Stretch: float versus double, array-of-structs versus structure of arrays.

## Metrics

| Metric | Definition |
|---|---|
| Time per step | Median wall time of the timed steps divided by the number of steps |
| Speedup S(p) | T_best_seq / T(p) |
| Efficiency E(p) | S(p) / p |
| Interactions per second | N·(N-1) per step / time per step |
| GFLOP/s | interactions per second × 20 / 10⁹ |

- **T_best_seq** is the time of the fastest kernel that contains **no OpenMP parallel region**
  (`seq`, `seq_n3` or `seq_simd`), at the same N. It is **not** a parallel kernel run on one
  thread: that would include threading overhead and make the speedup look better than it is.
  Because `seq_simd` is a candidate, S(p) measures what threads add on top of the best
  single-core code. Speedup relative to a kernel's own 1-thread time may be shown too, but
  labelled "relative speedup".
- **Total gain** is T(`seq`) / T(p): the whole ladder against the plain reference loop, shown
  separately from S(p) so the two are never confused.
- **Interactions** are always counted as N·(N-1) per step, even for pair-once kernels that
  evaluate each pair once. That keeps "interactions per second" comparable as work done.
- **20 floating-point operations per interaction** is a stated convention (a common choice for
  softened gravity, counting the square root and division as one each), not a measurement.
  GFLOP/s is recorded in the results CSV for reference only. It is not compared against a
  machine peak, because the roofline analysis was cut
  ([roadmap](ROADMAP.md#sprint-4-optimizations-week-15)).

## Method

- **Time only the force loop and integration**, never setup, initial conditions or file output.
  Use `gs_wtime()` (wall clock).
- **Set up and warm up once per configuration:** one initial force evaluation and one untimed
  warm-up step (page faults, CPU frequency ramp-up, thread pool creation), then the timed repeats
  back to back. The all-pairs cost does not depend on where the bodies are, so continuing the run
  keeps the repeats comparable.
- **3 repeats of 5 steps; report the median**, plus min and max to show the noise. Each step at
  the campaign sizes is 0.6–40 billion interactions, so one repeat already lasts long enough to
  average out short disturbances (decision 30).
- **Pin threads:** the campaign runner sets `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`,
  `OMP_SCHEDULE=static,1` and `OMP_STACKSIZE=16M`, and records them in every row.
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
| Thread scaling (scaling tier) | 25k, 50k, 100k | 3 × 5 |
| Large size (large tier) | 200k | 3 × 5 |
| Validation | 1,000 – 2,000 | hundreds |
| Animation | 10,000 – 20,000 | hundreds |

The submitted proposal said 5,000 to 50,000 bodies; the course brief asks for 100,000+, so the
plan deliberately goes larger (see [DECISIONS.md](DECISIONS.md)). Memory is not a constraint:
about 80 bytes per body, so 200,000 bodies is about 16 MB.

**Two tiers** (decision 30) keep the campaign to one evening:

- **Scaling tier:** 25k, 50k and 100k bodies; every parallel kernel at 1, 2, 4, the physical-core
  count and the logical-CPU count. These points show the speedup curve and the hyperthreading
  step (physical → logical).
- **Large tier:** 200k bodies; every parallel kernel at the physical-core and logical-CPU counts
  only. Single-thread runs of slow kernels at 200k take tens of minutes each and add nothing the
  scaling tier does not already show.
- **Sequential baselines** (`seq`, `seq_n3`, `seq_simd`) run at every size.

The runner derives the thread counts from the machine, so the same command works on any CPU.
`python3 tools/run_benchmarks.py --out-dir <dir> --dry-run --estimate-from <pilot-dir>` prints
the matrix and an estimated runtime, scaled by N² from a pilot on the same machine. The original
plan (every thread count, 4 sizes, 5 × 10 steps) was estimated at about 53 hours on the
5600X.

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
The final run on the 5600X is in [ryzen5600x-scheduling/](results/ryzen5600x-scheduling/).

## Compiler auto-vectorization

**What happened.** With `-O3`, GCC vectorizes loops on its own when it can, computing several
bodies in one instruction. Originally only `simd.c` and `tiled_simd.c` were built with
`-fno-math-errno`. Without that flag, `sqrt` must be able to set the global `errno` on invalid
input. That was enough to stop GCC from vectorizing the loops inside `#pragma omp parallel for`,
while it still vectorized the plain loops of `seq` and `seq_n3`. So `omp_basic` on one thread
took about twice as long as `seq` despite identical code, and threading looked like a much
smaller gain than it is. An earlier explanation blamed OpenMP's outlined loops themselves. The
measurements below show the flag was the cause.

**The fix.** `-fno-math-errno` now applies to every kernel source (decision 26 in
[DECISIONS.md](DECISIONS.md)). It changes no results, because the kernels only take square roots
of positive softened distances. With it, the normal build compares like with like: every kernel
written as a plain loop is auto-vectorized, except `n3_atomic`, whose atomic updates cannot be.

| Kernel (one thread, 4,096 bodies, 5600X) | Before the fix | After the fix |
|---|---:|---:|
| `seq` | 25.83 ms | 25.93 ms |
| `omp_basic` | 58.06 ms | 25.85 ms |
| `n3_buffers` | 42.07 ms | 17.90 ms |
| `tiled` | 56.30 ms | 23.17 ms |
| `simd` | 14.38 ms | 14.17 ms |

**Which kernels are vectorized** (packed square root and division in the object code):

| Kernel | Default build | Scalar build (`native-scalar`) |
|---|---|---|
| `seq`, `seq_n3`, `omp_basic`, `tiled`, `n3_buffers`, `n3_reduction` | yes, by the compiler | no |
| `n3_atomic` | no (atomic updates) | no |
| `simd`, `tiled_simd` | yes, by `omp simd` | yes, by `omp simd` |

**The scalar build** (`GALAXYSIM_NO_AUTOVEC=ON`, preset `native-scalar`, decision 23) adds
`-fno-tree-vectorize` to the kernels without explicit SIMD. It is no longer needed to make the
ladder fair. It stays as a reference that shows what vectorization is worth: in it, `seq` and
`omp_basic` both take about 57–59 ms per step at 4,096 bodies, roughly 2.2× slower than the
default build.

The first paired pilot ([data](results/ryzen5600x-arch-autovec/)) was measured before this fix.
It documents the problem and is superseded by the
[pre-flight pilots](results/ryzen5600x-preflight/) rerun before the final campaign.

Checking a build: count packed versus scalar instructions with
`objdump -d <kernel>.c.o | grep -cE 'v?(sqrt|div)p[sd]'` (packed) and `'v?(sqrt|div)s[sd]'`
(scalar).

## Final campaign

The two-tier campaign ran on 2026-11-22 on the Ryzen 5 5600X under WSL2: 148 of 148
configurations in about 3 h 20 min, against a 3.6 h estimate. The pre-flight checks (build and
tests, a 200k crash check, the scheduling check that kept `static,1`, and the default-versus-
scalar pilots) passed first. `seq_simd` was the fastest sequential kernel at every size, so it
is the speedup baseline throughout.

The report's ladder figure uses 100,000 bodies, the largest size where every kernel follows the
normal pattern. At 200,000 bodies and 12 threads the pair-once kernels' per-thread buffers
outgrow the L3 cache, which is shown and explained separately rather than in the ladder.
Results, figures and the regeneration commands:
[ryzen5600x-final/](results/ryzen5600x-final/) · [pre-flight](results/ryzen5600x-preflight/) ·
[report](REPORT.md#scaling-and-scope)

## Results file format

`galaxysim_bench` appends one CSV row per (kernel, N, threads) configuration. Columns:

```
timestamp,git_commit,git_dirty,host,cpu_model,logical_cpus,compiler,build_type,flags,
real_bytes,kernel,n,steps,warmup,repeats,threads,omp_proc_bind,omp_places,omp_schedule,seed,
time_median_s,time_min_s,time_max_s,time_per_step_s,interactions_per_s,gflops,initial_condition
```

- Working results go to `bench/results/` (git-ignored).
- The benchmark defaults to `initial_condition=plummer`. Older CSVs imply `plummer` and accept
  Plummer rows. Write uniform-control rows to a new-format CSV.
- Final results used in the report are copied to `docs/results/<machine>/` and committed, so the
  graphs can be regenerated from the repository.

## Platform notes

- **WSL2:** wall-clock timing works normally. `perf` hardware counters (cache misses, cycles)
  may be unavailable under WSL2; check `perf stat -e cycles,cache-misses true` before relying on
  them, and profile on native Linux if needed.
- **macOS:** Apple Clang ships without OpenMP; use Homebrew GCC or `libomp`. Not a supported
  benchmark platform.

## Sprint 3 local trial

Measured on 2026-11-20 on an AMD Ryzen 5 5600 under Ubuntu WSL2 with GCC 15.2.0, Release
and double precision. Each configuration used 4,096 bodies, seed 42, one warm-up step and four
timed steps per repeat. The table gives the median per step in milliseconds from five repeats.
The trial used `OMP_PROC_BIND=close`, `OMP_PLACES=cores`, `OMP_SCHEDULE=static,1` and
`OMP_STACKSIZE=16M`. The all-pairs `omp_basic` kernel uses its own fixed static schedule.

| Kernel | 1 thread | 2 threads | 4 threads | 8 threads |
|---|---:|---:|---:|---:|
| `seq` | 44.99 | | | |
| `seq_n3` | 33.10 | | | |
| `omp_basic` | 76.53 | 41.42 | 27.80 | 24.93 |
| `n3_atomic` | 93.54 | 65.66 | 39.75 | 30.33 |
| `n3_buffers` | 59.35 | 32.16 | 23.28 | 20.38 |
| `n3_reduction` | 58.27 | 32.62 | 18.68 | 19.17 |

`seq_n3` was 1.36× as fast as `seq`. The fastest configuration was `n3_reduction` at four
threads, 1.77× the speed of `seq_n3`. Atomics were slower than both private-array
implementations at each tested thread count. That is consistent with the synchronization cost of
updating shared accelerations for each pair. The trial measures one size and schedule.

A separate one-force-evaluation run of `n3_reduction` at 200,000 double-precision bodies
and four threads reached 36,848 KiB peak resident memory, measured with GNU `time -v`. It
used the affinity, schedule and worker stack settings above and an 8 MiB main thread stack.
All accelerations were finite, with relative net force 1.74e-17. Each worker's three private
acceleration arrays occupy 4.8 MB in total.

## Sprint 4 local trials

Measured on 2026-11-20 with GCC 15.2.0 and `-march=native` on the Ryzen 5 5600 under Ubuntu
WSL2. Timings used seed 42, one warm-up step and five repeats of three timed steps. OpenMP
used `OMP_PROC_BIND=close`, `OMP_PLACES=cores` and `OMP_STACKSIZE=16M`. The kernel comparison
used the Plummer distribution, `OMP_SCHEDULE=static,1` for `n3_reduction`, and double precision.

### Tiling and SIMD at 8,192 bodies

| Kernel | Threads | Source tile | Median ms per step |
|---|---:|---:|---:|
| `seq` | 1 | | 137.59 |
| `seq_n3` | 1 | | 87.06 |
| `omp_basic` | 4 | | 101.12 |
| `n3_reduction` | 4 | | 74.37 |
| `tiled` | 4 | 128 | 94.17 |
| `tiled` | 4 | 256 | 103.15 |
| `tiled` | 4 | 512 | 95.03 |
| `simd` | 4 | | 24.50 |
| `tiled_simd` | 4 | 128 | 27.85 |
| `tiled_simd` | 4 | 256 | 25.07 |
| `tiled_simd` | 4 | 512 | 26.69 |

`simd` was fastest in this trial, at 3.55× the best sequential speed and 4.13× the
`omp_basic` speed at the same thread count. The 256-body tile was fastest for `tiled_simd`,
and 128 was fastest for `tiled`. GCC's `-fopt-info-vec-optimized` reported 32-byte vectors in
both SIMD force loops. The double-precision object code contained packed `vsqrtpd` and
`vdivpd` instructions. The raw timings are in `bench/results/sprint4/kernels.csv`.

### OpenMP scheduling at 3,072 bodies (pilot)

This early pilot is superseded by the
[final scheduling study](results/ryzen5600x-scheduling/) on the 5600X. Its raw CSVs stayed in
the git-ignored `bench/results/` folder and were never committed.

Each pair-once kernel ran at four threads with static, dynamic and guided schedules at chunk
sizes 1, 16 and 64. The fastest measured combination for each kernel was

| Kernel | Schedule | Median ms per step |
|---|---|---:|
| `n3_atomic` | `dynamic,64` | 23.82 |
| `n3_buffers` | `dynamic,1` | 10.13 |
| `n3_reduction` | `dynamic,16` | 8.62 |

Every `omp_basic` destination row evaluates the same number of sources regardless of the
positions, so the distribution leaves the static assignment's interaction counts unchanged.
The control measured 14.61 ms for the uniform cube and 16.64 ms for the Plummer cluster.
The repeat ranges overlapped at 15.73–16.91 ms. This trial measures timing variability alongside
the distribution comparison.

### Precision and memory layout

At 4,096 bodies and four threads, `simd` took 6.42 ms per step in double and 3.01 ms in float,
a 2.13× speedup. The matching 120-step simulations sampled energy every 10 steps with
`dt=0.005` and `eps=0.02`. The largest sampled absolute relative energy drift was
1.728e-6 in double and 1.722e-6 in float. These measurements cover the short seeded run.

At 8,192 bodies and one thread, the force-only layout benchmark measured 126.71 ms for
structure of arrays and 143.97 ms for array of structs, a 12% lower median time for structure
of arrays. Both used the same Plummer positions, masses and force arithmetic. The benchmark
checked accelerations before timing and after each paired repeat. The CSVs and plots are in
`bench/results/sprint4/`.

## Sprint 5 local pilot

The Ryzen 5 5600 WSL2 pilot completed 74 configurations across all nine production kernels
at 4,096 and 8,192 bodies. At 8,192, the fastest sequential kernel was `seq_n3` at 73.00 ms
per step. The 12-thread `simd` kernel led at 11.35 ms per step, a 6.43× speedup and 53.6%
efficiency on 12 logical CPUs. At six threads, it took 16.28 ms per step, a 4.48× speedup
and 74.7% efficiency. `tiled_simd` led by about 0.13 ms at six threads and trailed by about
0.55 ms at 12 threads.

In the seeded 1,000-body Plummer check, both `seq` and `simd` stayed within a maximum absolute
relative energy drift of 4.90 × 10⁻⁶ over 240 steps. The traces overlap at the scale of the
energy-drift plot. The benchmark timings and separate energy
traces are available with the [pilot metadata](results/ryzen5600-wsl2-pilot/).

The full campaign then planned 316 configurations on this 12-logical-CPU machine, estimated at
65 hours by extrapolating the 8,192-body pilot times with N², interpolating unmeasured thread
counts and allowing twelve force evaluations per repeat. That plan is superseded by the two-tier
campaign ([Sizes](#sizes), decision 30). Cache effects,
contention and host load can change that duration. See the [profiling notes](PROFILING.md)
for the measured scaling and hardware counters.

The first 25,000-body batch of that plan recorded 1.001 s per step for `seq` and 0.695 s per
step for `seq_n3`, before `-fno-math-errno` applied to every kernel (decision 26). The energy traces use a separate 1,000-body check.
[Full-scale checkpoint](results/ryzen5600-wsl2-full/)
