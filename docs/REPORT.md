# GalaxySim performance and validation

Muhammad Talha Saquib, Muhammad Ibrahim Kazmi, and Muhammad Burhan Farooq

Parallel and Distributed Computing course project · Final report

## Problem and design

GalaxySim computes softened Newtonian gravity for a Plummer star cluster or two colliding
galaxy disks. Direct summation costs O(N²) per step and O(N) body storage. The simulator uses
kick–drift–kick leapfrog and stores each field in a separate aligned array so the force loops
can read contiguous positions and masses. The CLI selects the force kernel and writes binary
snapshots or diagnostic CSVs. The Python renderer projects saved positions onto a fixed
plane. A local browser viewer runs the collision live at 6,000 to 100,000 bodies with
`n3_simd`, and shows the recorded timings next to a short thread sweep on the local machine.
[Architecture](ARCHITECTURE.md) · [Demo commands](USAGE.md#galaxy-collision-animation) ·
[Live viewer](USAGE.md#live-viewer)

## Force kernels

The table uses the final campaign on a Ryzen 5 5600X (6 cores, 12 logical CPUs, 32 MB L3)
under WSL2, at 100,000 bodies, in a native GCC 16.2.1 double-precision build. Each
configuration set up and warmed up once, then timed three repeats of five steps with seed 42;
the reported time is the median per step. Speedup is against the fastest sequential kernel at
this size, `seq_simd`; total gain is against `seq`.
[Raw measurements and machine settings](results/ryzen5600x-final/)

| Kernel | Design and expected effect | Threads | s/step | Speedup | Total gain |
|---|---|---:|---:|---:|---:|
| `seq` | Direct all-pairs reference | 1 | 15.237 | 0.56× | 1.0× |
| `seq_n3` | Apply each pair to both bodies and halve the force evaluations | 1 | 10.706 | 0.79× | 1.4× |
| `seq_simd` | The SIMD loop on one thread, the sequential baseline | 1 | 8.463 | 1.00× | 1.8× |
| `omp_basic` | Give each worker independent destination rows with equal work | 12 | 2.398 | 3.53× | 6.4× |
| `n3_atomic` | Evaluate each pair once and synchronize shared acceleration updates | 12 | 7.614 | 1.11× | 2.0× |
| `n3_buffers` | Store updates in per-thread buffers and combine them after the loop | 12 | 1.732 | 4.89× | 8.8× |
| `n3_reduction` | Use an OpenMP array reduction with private accumulators | 12 | 1.758 | 4.82× | 8.7× |
| `tiled` | Reuse source tiles across destination rows to improve locality | 12 | 2.298 | 3.68× | 6.6× |
| `simd` | Use packed arithmetic and SIMD reductions inside each worker's force loop | 12 | 1.501 | 5.64× | 10.2× |
| `tiled_simd` | Combine cache blocking with SIMD | 12 | 1.465 | 5.78× | 10.4× |
| `n3_simd` | Combine pair-once evaluation with per-thread buffers and SIMD | 12 | 1.161 | 7.29× | 13.1× |

![Optimization ladder at 100,000 bodies](results/ryzen5600x-final/optimization-ladder-100k.png)

Every kernel is built with `-fno-math-errno`, so the compiler vectorizes all plain loops
except `n3_atomic`'s. One-thread `omp_basic` therefore takes the same time as `seq`, and the
speedup column measures what threads add on top of the best single-core code.
[Auto-vectorization](BENCHMARKING.md#compiler-auto-vectorization)

Computing each pair once cut sequential time by 30%. Explicit SIMD on one core cut it by 44%.
`n3_simd`, which combines both, was the fastest kernel from 25,000 to 100,000 bodies, at
7.1–8.0× speedup and up to 14.4× total gain. Its efficiency exceeds 100% at low thread counts
because it does half the arithmetic of the baseline, not because of superlinear scaling.
The private-buffer kernels beat atomics by a wide margin. `n3_atomic` was 2.8× slower than
`seq_n3` on one thread and slower on two threads than on one, because workers update the same
acceleration entries and contend for their cache lines. Tiling gained 4% over `omp_basic` and
0–3% on top of SIMD.
[Tiling trials](BENCHMARKING.md#sprint-4-local-trials) · [Profiling](PROFILING.md)

## Scheduling

The pair-once loop is triangular: row i has n − i − 1 pairs. Plain `static` scheduling gives
the first thread the first n/p rows, which hold 1 − (1 − 1/p)² of all pairs: 1.92× its share
at 12 threads. The four pair-once kernels read `OMP_SCHEDULE`, so we timed ten schedules at
25,000 bodies on 6 and 12 threads, on uniform and Plummer bodies.

| Kernel, 12 threads | `static` | `static,1` | `dynamic,16` | `guided,16` |
|---|---:|---:|---:|---:|
| `n3_atomic` | 582.1 | 477.7 | 465.9 | 589.8 |
| `n3_buffers` | 151.3 | 113.6 | 109.0 | 154.6 |
| `n3_reduction` | 146.1 | 120.7 | 114.7 | 162.0 |
| `n3_simd` | 90.7 | 71.7 | 69.1 | 100.6 |

*Median ms per step, Plummer, 25,000 bodies.*

Plain `static` was 1.25–1.39× slower than the best schedule at 12 threads and 1.34–1.68× at
6. This is less than the row count predicts, probably because the heavy threads speed up once
the light ones finish and free cores, cache and boost clock. `guided` was as slow, because its
large first chunks also go to the longest rows. Cyclic `static,1` and `dynamic` balance the
loop. `dynamic,16` was 2–8% faster than the campaign's `static,1` at 12 threads, but only
1–2% at 100,000 bodies, so the campaign's results stand.

Uniform and Plummer bodies timed the same within repeat noise. In direct summation every pair
costs the same wherever the bodies are; clustering would matter only for a tree code such as
Barnes–Hut.
[Scheduling results](results/ryzen5600x-scheduling/)

## Scaling and scope

![Time per step by thread count and by size](results/ryzen5600x-final/time.png)

Kernel times grow fourfold when N doubles, as direct summation predicts: `simd` at 12 threads
took 0.093, 0.374, 1.501 and 6.016 s per step at 25k, 50k, 100k and 200k bodies. At 100,000
bodies `n3_simd` was the fastest kernel at every thread count. `n3_atomic` needed six threads
just to match the best sequential time (8.35 s against 8.46 s).

![Speedup by thread count and by size](results/ryzen5600x-final/speedup.png)

At 100,000 bodies, `simd` reached 4.52× on the six physical cores and 5.64× on twelve logical
CPUs; the second hardware thread per core added 25%.

![Parallel efficiency by thread count and by size](results/ryzen5600x-final/efficiency.png)

Efficiency is speedup divided by the thread count, against the same `seq_simd` baseline. At
100,000 bodies `simd` kept 88% on 4 threads and 75% on the six physical cores, then fell to 47%
on twelve logical CPUs, because two hardware threads share one core's floating-point units.
`omp_basic` and `tiled` stayed near 30% at 12 threads because they start from slower
one-thread code (56% and 62% on one thread). `simd` and `tiled_simd` held 47–49% at 12 threads
at every size, while the pair-once kernels fell to 20–26% at 200,000 bodies.

At 200,000 bodies the pair-once kernels behave differently. `n3_buffers`, `n3_reduction` and
`n3_simd` ran 1.5–1.75× slower on 12 threads than on 6, and `tiled_simd` became the fastest
kernel at 5.79×. Each worker keeps private acceleration arrays of 4.8 MB at this size: 29 MB for
6 workers fits the 32 MB L3 cache, while 58 MB for 12 does not. Hardware counters support
this: going from 6 to 12 threads tripled the cache misses per pair at 200,000 bodies for both
`n3_simd` and `n3_buffers`, with unchanged instruction counts, but raised them far less at
100,000, where the buffers total 29 MB at 12 threads and no slowdown appears. The generic
miss counter does not identify the cache level, so the evidence is the pattern rather than a
direct L3 measurement. [Final campaign results](results/ryzen5600x-final/) ·
[Profiling](PROFILING.md#ryzen-5-5600x-the-200k-slowdown-of-pair-once-kernels) ·
[Benchmark method](BENCHMARKING.md)

## Validation and limits

Tests check force agreement against the sequential reference at multiple thread counts
in both precisions, including incomplete tiles, unequal masses and a zero-mass body.
The two-body orbit, time reversal and Plummer equilibrium tests exercise the integrator
and conservation checks. In the final campaign's 1,000-body Plummer check, the absolute relative energy drift stayed
at most 4.90 × 10⁻⁶ over 240 steps for both `seq` and `simd`.
All 39 CTest cases passed locally in release, CI double, CI float and ASan/UBSan builds.

For the 12,000-body collision, the native SIMD build evolved 800 steps at `dt=0.0125`
and `eps=0.06`. The two disks approach and their populations mix in the X–Y projection.
The largest sampled absolute relative energy drift was 2.81 × 10⁻⁴. The MP4 and GIF
each contain 201 frames, including the initial and final states.
[Collision diagnostics](results/collision-demo-energy.csv)

The all-pairs method places a quadratic limit on usable body counts. The softened disk
model uses two massive central bodies and omits gas dynamics and dark matter halos.
The collision video shows one seeded trajectory and one plane. The CPU results describe
one Ryzen 5 5600X system under WSL2. The submitted version is the latest commit on `main`.
[Validation bounds](VALIDATION.md) · [Roadmap](ROADMAP.md)
