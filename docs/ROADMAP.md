# Roadmap

This file is the **source of truth for plan and status**. Git decides what is actually merged: if
this file disagrees with `git log develop`, trust git and fix this file.

- Start a branch: put your name in **Owner**, set **Status** to `in progress`.
- Merge a branch: set **Status** to `done` and fill in **PR**, in the same PR or right after.
- Status values: `not started`, `in progress`, `in review`, `done`, `cut`.
- Each branch's spec (files, API, tests, acceptance criteria) is in
  [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Rules are in [AGENTS.md](../AGENTS.md).

_Last reconciled with git: 2026-11-19._

## Deadline and schedule

The final submission (code, report, performance analysis, viva) is in **week 16** of the
semester. As of 19 Nov 2026 (week 13) about three weeks remain, so the schedule puts the **Must**
tier first. Week dates below are approximate and assume week 16 is 7–13 Dec 2026; adjust them if
the official date differs.

| Week | Dates (approx.) | Goal |
|---|---|---|
| 13 | 19–22 Nov | Finish Sprint 0: docs, core types, kernel interface (then freeze them) |
| 14 | 23–29 Nov | Sprint 1 (validated sequential baseline) and Sprint 2 (first OpenMP kernel, benchmark harness) |
| 15 | 30 Nov–6 Dec | Sprint 3 (Newton's third law kernels) and Sprint 4 (tiling, SIMD, scheduling); start the report |
| 16 | 7–13 Dec | Sprint 5 (sweeps, profiling, plots) and Sprint 6 (animation, README, report, release) |

**Cut order if we fall behind:** Stretch items first, then `s4-scheduling-study`, then
`s2-init-galaxy-collision` + `s6-animation` (validation and benchmarks use the Plummer sphere, so
they do not depend on the galaxy collision), then `s4-force-tiled`. Must items are never cut.

## Tiers

- **Must:** validated sequential baseline, simple OpenMP kernel, Newton's-third-law kernels (three
  race-handling strategies), benchmark harness, time / speedup / efficiency graphs against thread
  count and problem size, report, README.
- **Target:** cache tiling, SIMD, scheduling study, profiling analysis, galaxy-collision
  animation, passing CI.
- **Stretch:** float versus double experiment, array-of-structs versus structure-of-arrays
  micro-benchmark, roofline-style analysis.
- **Out of scope:** Barnes-Hut, MPI, GPU, graphical interface (see Future work).

## Status board

Branch names are `feature/<name>` unless shown otherwise.

### Sprint 0: foundation (week 13)

Ends when `gs_bodies` and the kernel interface are merged and frozen.

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s0-scaffold` | Layout, CMake, presets, CLI stub | Must | | Talha | done | #1 |
| `s0-ci` | GitHub Actions, PR template | Must | | Talha | done | #2 |
| `s0-test-harness` | `gs_test.h`, `galaxysim_add_test` | Must | | Talha | done | #3 |
| `s0-docs` | AGENTS.md, roadmap, plan, architecture docs | Must | | Talha | done | #4 |
| `s0-core-types` | `real`, aligned memory, `gs_bodies`, timer | Must | | Ibrahim | in progress | |
| `s0-kernel-interface` | Kernel struct, registry, `zero` kernel, `--kernel` | Must | core-types | Ibrahim | in progress | |

Core types and the kernel interface are implemented locally for Sprint 0. Local validation on
2026-11-19 passes all 18 CTest entries with `OMP_NUM_THREADS` set to 1, 2 and 4 for every preset
(`release`, `debug`, `asan`, `native`, `ci`) and the single-precision Release build. Builds use
GCC 15.2.0, OpenMP 4.5 and CMake 4.2.3 on Ubuntu 26.04.1 under WSL2. Formatting passes with
clang-format 21.1.8; invalid CLI options and kernel names return status 2.

Feature PRs are pending. Sprint 0 completes and the interfaces freeze when those changes merge.

### Sprint 1: correct sequential baseline (week 14)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s1-init-plummer` | Seeded RNG + Plummer sphere generator | Must | core-types | Ibrahim | in progress | |
| `s1-diagnostics` | Energy, momentum, angular momentum, virial ratio | Must | core-types | Ibrahim | in progress | |
| `s1-force-seq` | `seq` reference kernel | Must | kernel-interface | Ibrahim | in progress | |
| `s1-integrator-leapfrog` | Kick-drift-kick leapfrog | Must | kernel-interface | Ibrahim | in progress | |
| `s1-cli-run` | CLI runs a simulation, writes energy log CSV | Must | all of the above | Ibrahim | in progress | |
| `s1-physics-tests` | Two-body orbit, Plummer stability, energy drift | Must | `s1-cli-run` | Ibrahim | in progress | |
| `s1-snapshot-io` | Versioned binary snapshot writer/reader | Target | core-types | Ibrahim | in progress | |

These tasks are implemented and validated locally alongside the pending Sprint 0 prerequisites.
See the measured physics errors in
[VALIDATION.md](VALIDATION.md#measured-tolerances).

### Sprint 2: first parallel version and benchmarking (week 14)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s2-force-omp-basic` | `omp_basic` kernel + `test_kernels_match` | Must | `s1-force-seq` | Ibrahim | in progress | |
| `s2-bench-harness` | `galaxysim_bench`, CSV with metadata, thread sweep script | Must | `s1-force-seq` | Ibrahim | in progress | |
| `s2-init-galaxy-collision` | Two colliding disk galaxies | Target | `s1-init-plummer` | Ibrahim | in progress | |
| `s2-snapshot-viewer` | Python snapshot reader + scatter plot | Target | `s1-snapshot-io` | Ibrahim | in progress | |

The four tasks are implemented together in the local `feature/s2-force-omp-basic` checkout,
which includes the pending Sprint 0 and Sprint 1 work. Local release, ASan/UBSan, and
single-precision builds passed 39 tests at 1, 2 and 4 threads. A 6,500-body trial verified
the sweep and plotting workflow from 1 to 12 threads. The full benchmark campaign is in Sprint 5.

### Sprint 3: Newton's third law (week 15)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s3-force-seq-n3` | `seq_n3` sequential pair-once kernel (fair baseline) | Must | `s1-force-seq` | Ibrahim | in progress | |
| `s3-force-n3-atomic` | `n3_atomic`: `omp atomic` updates | Must | `s2-force-omp-basic` | Ibrahim | in progress | |
| `s3-force-n3-buffers` | `n3_buffers`: per-thread buffers, padded against false sharing | Must | `s2-force-omp-basic` | Ibrahim | in progress | |
| `s3-force-n3-reduction` | `n3_reduction`: OpenMP array reduction | Must | `s2-force-omp-basic` | Ibrahim | in progress | |

The four kernels are implemented together in the local `feature/s3-force-seq-n3` checkout
alongside the pending Sprint 0–2 work. All 39 tests pass in release, ASan/UBSan and
single-precision builds at 1, 2 and 4 OpenMP threads. The local timing comparison and
200,000-body memory check are in [BENCHMARKING.md](BENCHMARKING.md#sprint-3-local-trial).

### Sprint 4: optimizations (week 15)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s4-force-tiled` | `tiled`: cache tiling + register blocking | Target | `s2-force-omp-basic` | Ibrahim | in progress | |
| `s4-force-simd` | `simd` and `tiled_simd` with `#pragma omp simd` | Target | `s4-force-tiled` | Ibrahim | in progress | |
| `s4-scheduling-study` | static / dynamic / guided on the triangular loop | Target | Sprint 3 | Ibrahim | in progress | |
| `s4-float-experiment` | Float vs double speed and energy drift | Stretch | `s2-bench-harness` | Ibrahim | in progress | |
| `s4-layout-study` | Array-of-structs vs structure-of-arrays micro-benchmark | Stretch | `s2-bench-harness` | Ibrahim | in progress | |

The five tasks are implemented together in the local `feature/s4-force-tiled` checkout
alongside the pending Sprint 0–3 work. All 39 tests pass in release, native, ASan/UBSan and
single-precision builds at 1, 2 and 4 OpenMP threads. Force comparisons also pass for the
128- and 512-body tile builds. Vectorization and the local benchmark studies are recorded in
[BENCHMARKING.md](BENCHMARKING.md#sprint-4-local-trials).

### Sprint 5: evaluation (week 16)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s5-benchmark-sweeps` | Full sweeps on the official machine, raw CSVs | Must | kernels to be reported | Ibrahim | in progress | |
| `s5-plots` | One command regenerates every graph | Must | `s5-benchmark-sweeps` | Ibrahim | in progress | |
| `s5-profiling` | `perf` profiles, bottleneck analysis | Target | `s5-benchmark-sweeps` | Ibrahim | in progress | |
| `s5-scalar-reference` | Scalar build and pilot so each ladder rung adds one idea | Must | Sprint 4 kernels | Talha | in review | #6 |

The local pilot and plot scripts are available on `feature/s5-benchmark-sweeps`. The first two
25k baselines are recorded, with 314 full-scale configurations pending.
[Pilot data](results/ryzen5600-wsl2-pilot/) · [Full-scale checkpoint](results/ryzen5600-wsl2-full/) ·
[Profiling notes](PROFILING.md)

### Sprint 6: presentation and release (week 16)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s6-animation` | Galaxy collision animation | Target | `s2-snapshot-viewer`, `s2-init-galaxy-collision` | Ibrahim | in progress | |
| `s6-readme` | Final README, ladder chart as main figure | Must | `s5-plots` | Ibrahim | in progress | |
| `s6-report` | Written report and performance analysis | Must | `s5-plots` | Ibrahim | in progress | |
| `release/1.0` | Merge into `main`, tag `v1.0.0` | Must | everything kept | | not started | |

The local `feature/s6-animation` checkout contains the renderer, demo instructions and report
draft. Team review, the remaining full-scale measurements and the release merge are pending.

## Critical path and parallel work

The critical path (the chain that decides when we finish) is:

`s0-core-types` → `s0-kernel-interface` → `s1-force-seq` + `s1-integrator-leapfrog` →
`s1-cli-run` → `s2-force-omp-basic` + `s2-bench-harness` → Sprint 3 kernels →
`s5-benchmark-sweeps` → `s5-plots` → `s6-report`.

Once `s0-core-types` merges, work can split into tracks that touch different files:

- **Kernels track:** `s0-kernel-interface` → `s1-force-seq` → `s2-force-omp-basic` → Sprint 3 →
  Sprint 4 kernels.
- **Physics and I/O track:** `s1-init-plummer`, `s1-diagnostics`, `s1-snapshot-io`,
  `s2-init-galaxy-collision`.
- **Tools track:** `s2-bench-harness`, `s2-snapshot-viewer`, sweep scripts, plot scripts,
  `s6-animation`.

The report should grow alongside the code: when a kernel merges, write its paragraph (idea,
expected effect, measured effect) instead of leaving everything for week 16.

## Future work (not in this project)

- **Barnes-Hut (tree method):** a new kernel, with all-pairs as the accuracy reference and the
  same tests and benchmarks.
- **MPI hybrid:** a new driver that splits bodies across processes and shares positions each step,
  with the kernels unchanged.
- **GPU:** an OpenMP offload kernel behind the same interface.
- **Float and mixed precision:** through the `real` typedef and the existing validation tests.
- **Live viewer and Python bindings:** built on the library and the snapshot format.
- **Adaptive time steps:** a separate project, because they change how the parallelism works.
