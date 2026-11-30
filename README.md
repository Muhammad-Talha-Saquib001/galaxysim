# GalaxySim

**A parallel gravitational N-body simulator in C11 and OpenMP, with a measured path from a
plain loop to a 13× faster multicore kernel.**

[![CI](https://github.com/Muhammad-Talha-Saquib001/galaxysim/actions/workflows/ci.yml/badge.svg)](https://github.com/Muhammad-Talha-Saquib001/galaxysim/actions/workflows/ci.yml)
![C11](https://img.shields.io/badge/C-C11-blue)
![OpenMP](https://img.shields.io/badge/OpenMP-4.5%2B-blue)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

![Two galaxy disks, 12,000 bodies in total, approach, develop spiral arms, pass through each other and merge into one remnant.](docs/media/collision.png)

GalaxySim computes softened Newtonian gravity between every pair of bodies, the direct O(N²)
method, and integrates the motion with a kick–drift–kick leapfrog. It simulates a Plummer star
cluster or two colliding disk galaxies. The project builds a ladder of force kernels, adding
one optimization per step, and measures what each one is worth on a real multicore CPU.
Conservation tests check that every kernel still gets the physics right.

## Highlights

- **11 force kernels**: from the plain all-pairs loop through OpenMP threading, Newton's third
  law, cache tiling and SIMD, to a kernel that combines pair-once evaluation with SIMD.
- **13.1× faster than the plain loop** at 100,000 bodies on a 6-core Ryzen 5 5600X, and 7.3×
  faster than the best single-core kernel.
- **Validated physics**: every kernel matches the reference at 1, 2 and 4 threads in double and
  single precision. Energy drift stays below 5 × 10⁻⁶ over 240 steps.
- **Reproducible benchmarks**: one command runs the whole campaign and resumes after an
  interruption; another regenerates every figure from the committed CSVs.
- **Visual output**: binary snapshots, MP4 or GIF animation, and a live browser viewer.

## Results

Final campaign on a Ryzen 5 5600X (6 cores, 12 threads) under WSL2, at 100,000 bodies. Speedup
is against the fastest single-core kernel, `seq_simd`; total gain is against `seq`.

| Kernel | Idea | Threads | Time per step | Speedup | Total gain |
|---|---|---:|---:|---:|---:|
| `seq` | Plain all-pairs loop | 1 | 15.24 s | 0.56× | 1.0× |
| `seq_simd` | Same loop with explicit SIMD | 1 | 8.46 s | 1.00× | 1.8× |
| `omp_basic` | Each thread computes its own bodies | 12 | 2.40 s | 3.53× | 6.4× |
| `n3_buffers` | Each pair once, per-thread buffers | 12 | 1.73 s | 4.89× | 8.8× |
| `simd` | Threads plus SIMD | 12 | 1.50 s | 5.64× | 10.2× |
| `n3_simd` | Each pair once, plus SIMD | 12 | 1.16 s | 7.29× | 13.1× |

![Optimization ladder at 100,000 bodies: time per step for all eleven kernels, with n3_simd fastest.](docs/results/ryzen5600x-final/optimization-ladder-100k.png)

At 200,000 bodies the ranking changes: the pair-once kernels' per-thread buffers (58 MB at
12 threads) no longer fit the 32 MB L3 cache, hardware counters show their cache misses
tripling, and `tiled_simd` becomes the fastest.

[Report](docs/REPORT.md) · [All results](docs/results/ryzen5600x-final/) ·
[Profiling](docs/PROFILING.md)

## Quick start

Requires Linux or WSL2, CMake 3.20+, Ninja, and GCC with OpenMP 4.5+.

```sh
cmake --preset release
cmake --build --preset release
ctest --preset release

./build/release/galaxysim_cli --n=1000 --steps=100 --kernel=simd
./build/release/galaxysim_cli --list-kernels
```

Set the number of threads with `OMP_NUM_THREADS`. For the fastest build on your own machine, use
the `native` preset (`-march=native`).

## Usage

| Task | Command | Guide |
|---|---|---|
| Run a simulation with diagnostics and snapshots | `galaxysim_cli --energy-out=… --out=…` | [Simulation](docs/USAGE.md#running-a-simulation) |
| Animate a galaxy collision | `tools/animate.py <snapshots> --out=collision.mp4` | [Animation](docs/USAGE.md#galaxy-collision-animation) |
| Watch a run live or replay a saved one in the browser | `./galaxysim` | [Live viewer](docs/USAGE.md#live-viewer) |
| Benchmark the kernels | `tools/run_benchmarks.py --out-dir=…` | [Benchmarks](docs/USAGE.md#benchmarks-and-figures) |
| Regenerate the figures | `tools/make_plots.py --results=…` | [Figures](docs/USAGE.md#benchmarks-and-figures) |

## How it works

Bodies are stored as a structure of arrays: one 64-byte-aligned array per field, padded with
zero-mass bodies so SIMD loops never need a remainder. Each force method is a separate kernel
file behind a common `init` / `compute` / `cleanup` interface, selected by name from a registry.
The integrator, tests and benchmarks work with any kernel unchanged.
[Architecture](docs/ARCHITECTURE.md)

<details>
<summary>All eleven kernels</summary>

| Kernel | Method |
|---|---|
| `seq` | Sequential all-pairs gravity, the correctness reference |
| `seq_n3` | Sequential, evaluating each pair once (Newton's third law) |
| `seq_simd` | Sequential all-pairs with SIMD reductions |
| `omp_basic` | OpenMP all-pairs with static scheduling |
| `n3_atomic` | OpenMP pair-once with atomic acceleration updates |
| `n3_buffers` | OpenMP pair-once with per-thread acceleration buffers |
| `n3_reduction` | OpenMP pair-once with array-section reductions |
| `n3_simd` | OpenMP pair-once with per-thread buffers and SIMD rows |
| `tiled` | OpenMP cache-tiled, two destinations per source load |
| `simd` | OpenMP all-pairs with SIMD reductions |
| `tiled_simd` | OpenMP cache-tiled with SIMD reductions |

</details>

## Project layout

```
include/galaxysim/   public headers
src/core/            body storage, memory, timing
src/init/            Plummer sphere and colliding-galaxy initial conditions
src/integrator/      kick–drift–kick leapfrog
src/kernels/         one file per force kernel, plus the registry
src/io/              snapshots and results output
src/app/             galaxysim_cli command-line program
tests/               CTest correctness and physics tests
bench/               benchmark driver
tools/               Python plotting, animation, benchmark runner, live viewer
docs/                design, method, report and committed results
```

## Documentation

| | |
|---|---|
| **Results** | [Report](docs/REPORT.md) · [Benchmark method](docs/BENCHMARKING.md) · [Profiling](docs/PROFILING.md) · [Validation](docs/VALIDATION.md) |
| **Design** | [Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md) · [Usage guide](docs/USAGE.md) |
| **Contributing** | [Contributing guide](CONTRIBUTING.md) · [Project rules](AGENTS.md) · [Roadmap](docs/ROADMAP.md) · [Implementation plan](docs/IMPLEMENTATION_PLAN.md) |

## Team

Built for the Parallel and Distributed Computing course, 2026, by
Muhammad Talha Saquib ([@Muhammad-Talha-Saquib001](https://github.com/Muhammad-Talha-Saquib001)),
Muhammad Ibrahim Kazmi ([@ibk9k](https://github.com/ibk9k)) and
Muhammad Burhan Farooq ([@SM-Burhan-508](https://github.com/SM-Burhan-508)).

## License

[MIT](LICENSE)
