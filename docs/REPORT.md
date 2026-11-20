# GalaxySim performance and validation

Muhammad Talha Saquib, Muhammad Ibrahim Kazmi, and Muhammad Burhan Farooq

Parallel and Distributed Computing course project · Draft for team review

## Problem and design

GalaxySim computes softened Newtonian gravity for a Plummer star cluster or two colliding
galaxy disks. Direct summation costs O(N²) per step and O(N) body storage. The simulator uses
kick–drift–kick leapfrog and stores each field in a separate aligned array so the force loops
can read contiguous positions and masses. The CLI selects the force kernel and writes binary
snapshots or diagnostic CSVs. The Python renderer projects saved positions onto a fixed
plane. [Architecture](ARCHITECTURE.md) · [Demo commands](../README.md#galaxy-collision-demo)

## Force kernels

The table uses the Ryzen 5 5600 WSL2 pilot at 8,192 bodies in a native GCC 15.2.0
double-precision build. Each configuration ran five repeats of three timed steps with one
warm-up and seed 42. The reported time is the median elapsed time divided by three.
Speedup uses the fastest sequential kernel at this size, `seq_n3`.
[Raw measurements and machine settings](results/ryzen5600-wsl2-pilot/)

| Kernel | Design and expected effect | Threads | ms/step | Speedup |
|---|---|---:|---:|---:|
| `seq` | Direct all-pairs reference | 1 | 106.64 | 0.68× |
| `seq_n3` | Apply each pair to both bodies and halve the force evaluations | 1 | 73.00 | 1.00× |
| `omp_basic` | Give each worker independent destination rows with equal work | 12 | 41.08 | 1.78× |
| `n3_atomic` | Evaluate each pair once and synchronize shared acceleration updates | 12 | 59.99 | 1.22× |
| `n3_buffers` | Store updates in per-thread buffers and combine them after the loop | 12 | 34.77 | 2.10× |
| `n3_reduction` | Use an OpenMP array reduction with private accumulators | 12 | 29.91 | 2.44× |
| `tiled` | Reuse source tiles across destination rows to improve locality | 12 | 42.38 | 1.72× |
| `simd` | Use packed arithmetic and SIMD reductions inside each worker's force loop | 12 | 11.35 | 6.43× |
| `tiled_simd` | Combine cache blocking with SIMD | 12 | 11.90 | 6.13× |

![Optimization ladder at 8,192 bodies](results/ryzen5600-wsl2-pilot/optimization-ladder.png)

The sequential pair-once loop lowered wall time by 32%. The two private-array kernels
outperformed atomics. At six threads, atomics recorded 4.78× the cache misses of the array
reduction with matching workload settings, consistent with costs from shared updates.
At the same thread count, `simd` used about one quarter of `omp_basic`'s retired
instructions, and cycle samples put 83% of its sampled cycles in the force worker.
The compiler emitted packed double-precision square root and division. Tiling alone
raised the step time slightly at 8,192 bodies. Its effect depends on the working set and
tile size. [Profiling](PROFILING.md) · [Tiling and scheduling studies](BENCHMARKING.md#sprint-4-local-trials)

The table above understates what threading contributes. GCC vectorizes the outer loop of `seq`
and `seq_n3` automatically, computing several bodies per instruction, but leaves the loops inside
OpenMP parallel regions scalar. As a result `omp_basic` on one thread is about twice as slow as
`seq`, despite identical loops. A second build that disables auto-vectorization in the non-SIMD
kernels makes each rung comparable. On a Ryzen 5 5600X at 8,192 bodies and 12 threads, it
shows threads giving 4.90× over scalar `seq` and SIMD a further 4.69×. Against the vectorized
`seq`, threads had appeared to give only 2.44×. Tiling stayed within the run-to-run noise. The
official speedups above still use the fastest sequential code, so they are unaffected.
[Auto-vectorization check](BENCHMARKING.md#compiler-auto-vectorization)

## Scaling and scope

On the six-core, twelve-logical-CPU pilot machine, `simd` took 16.28 ms/step at six threads
and 11.35 ms/step at twelve. The additional logical workers improved throughput by 1.43×. Parallel
efficiency against the best sequential baseline fell from 74.7% to 53.6%. A single-repeat
12-thread SIMD check recorded 1.77 s/step at 100,000 bodies and 6.78 s/step at 200,000,
close to the fourfold work increase predicted by direct summation. The full campaign
currently has two 25,000-body sequential measurements out of 316 configurations. Final
speedup and kernel rankings at larger sizes require the remaining measurements.
[Benchmark method](BENCHMARKING.md) · [Full-scale checkpoint](results/ryzen5600-wsl2-full/)

## Validation and limits

Tests check force agreement against the sequential reference at multiple thread counts
in both precisions, including incomplete tiles, unequal masses and a zero-mass body.
The two-body orbit, time reversal and Plummer equilibrium tests exercise the integrator
and conservation checks. The 1,000-body Plummer pilot sampled absolute relative energy
drift of at most 4.90 × 10⁻⁶ over 240 steps for both `seq` and `simd`.
All 39 CTest cases passed locally in release, CI double, CI float and ASan/UBSan builds.

For the 12,000-body collision, the native SIMD build evolved 800 steps at `dt=0.0125`
and `eps=0.06`. The two disks approach and their populations mix in the X–Y projection.
The largest sampled absolute relative energy drift was 2.81 × 10⁻⁴. The MP4 and GIF
each contain 201 frames, including the initial and final states.
[Collision diagnostics](results/collision-demo-energy.csv)

The all-pairs method places a quadratic limit on usable body counts. The softened disk
model uses two massive central bodies and omits gas dynamics and dark matter halos.
The collision video shows one seeded trajectory and one plane. The CPU results describe
one Ryzen 5 system under WSL2. The hosted release and course submission remain pending
team review. [Validation bounds](VALIDATION.md) · [Roadmap](ROADMAP.md)
