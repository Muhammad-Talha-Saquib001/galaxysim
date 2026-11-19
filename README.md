# galaxysim

Parallel N-body gravity simulator in C11 + OpenMP: a ladder of optimized all-pairs force kernels
(threading, Newton's 3rd law, cache tiling, SIMD) with validated physics and reproducible
benchmarks.

Every body attracts every other body, so a time step costs O(N²) pair interactions: 10 billion
per step at 100,000 bodies. The project starts from a validated sequential version and adds one
optimization at a time, measuring what each is worth in speedup and efficiency. Initial
conditions are a Plummer sphere (a model star cluster, used for validation) and two colliding
disk galaxies (used for the animation).

## Status

Early development: the build system, CI and test harness are in place; the simulation code is
being written. See [docs/ROADMAP.md](docs/ROADMAP.md) for live status.

## Build and test

Requires CMake >= 3.20, Ninja and GCC with OpenMP (Linux or WSL2).

```sh
cmake --preset release
cmake --build --preset release
ctest --preset release
./build/release/galaxysim_cli
```

Set the thread count with `OMP_NUM_THREADS`. Other presets (`debug`, `asan`, `native`, `ci`) are
described in [AGENTS.md](AGENTS.md#build-and-test).

## Documentation

| Document | Contents |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup, picking up work, branches, pull requests |
| [AGENTS.md](AGENTS.md) | Rules for developers and AI coding tools: build, layout, coding, testing |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Sprints, schedule, status and owners |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Spec for each feature branch |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Data layout, kernel interface, physics, file formats |
| [docs/VALIDATION.md](docs/VALIDATION.md) | How correctness is tested |
| [docs/BENCHMARKING.md](docs/BENCHMARKING.md) | How performance is measured |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Design decisions and their reasons |

## Team

Muhammad Talha Saquib, Muhammad Ibrahim Kazmi, Muhammad Burhan Farooq. Parallel and Distributed
Computing course project.

## License

[MIT](LICENSE)
