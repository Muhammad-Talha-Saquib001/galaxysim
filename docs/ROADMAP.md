# Roadmap

This file is the **source of truth for plan and status**. Git decides what is actually merged: if
this file disagrees with `git log main`, trust git and fix this file.

- Start a branch: put your name in **Owner**, set **Status** to `in progress`.
- Merge a branch: set **Status** to `done` and fill in **PR**, in the same PR or right after.
- Status values: `not started`, `in progress`, `in review`, `done`, `cut`.
- Each branch's spec (files, API, tests, acceptance criteria) is in
  [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Rules are in [AGENTS.md](../AGENTS.md).

_Last reconciled with git: 2026-11-21._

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
- **Out of scope:** Barnes-Hut, MPI, GPU, graphical interface (see Future work). The local
  browser viewer is a demo tool, not a full interface.

## Status board

Branch names are `feature/<name>`. Every branch is created from and merged into `main`
(GitHub Flow, [decision 25](DECISIONS.md)). PR #5 merged Sprints 0–6 together on 2026-11-20.

### Sprint 0: foundation (week 13)

Ends when `gs_bodies` and the kernel interface are merged and frozen.

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s0-scaffold` | Layout, CMake, presets, CLI stub | Must | | Talha | done | #1 |
| `s0-ci` | GitHub Actions, PR template | Must | | Talha | done | #2 |
| `s0-test-harness` | `gs_test.h`, `galaxysim_add_test` | Must | | Talha | done | #3 |
| `s0-docs` | AGENTS.md, roadmap, plan, architecture docs | Must | | Talha | done | #4 |
| `s0-core-types` | `real`, aligned memory, `gs_bodies`, timer | Must | | Ibrahim | done | #5 |
| `s0-kernel-interface` | Kernel struct, registry, `zero` kernel, `--kernel` | Must | core-types | Ibrahim | done | #5 |

Core types and the kernel interface merged in #5, so Sprint 0 is complete and `gs_bodies` and
the kernel interface are frozen ([decision 12](DECISIONS.md)). Invalid CLI options and kernel
names return status 2.

### Sprint 1: correct sequential baseline (week 14)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s1-init-plummer` | Seeded RNG + Plummer sphere generator | Must | core-types | Ibrahim | done | #5 |
| `s1-diagnostics` | Energy, momentum, angular momentum, virial ratio | Must | core-types | Ibrahim | done | #5 |
| `s1-force-seq` | `seq` reference kernel | Must | kernel-interface | Ibrahim | done | #5 |
| `s1-integrator-leapfrog` | Kick-drift-kick leapfrog | Must | kernel-interface | Ibrahim | done | #5 |
| `s1-cli-run` | CLI runs a simulation, writes energy log CSV | Must | all of the above | Ibrahim | done | #5 |
| `s1-physics-tests` | Two-body orbit, Plummer stability, energy drift | Must | `s1-cli-run` | Ibrahim | done | #5 |
| `s1-snapshot-io` | Versioned binary snapshot writer/reader | Target | core-types | Ibrahim | done | #5 |

Merged in #5. See the measured physics errors in
[VALIDATION.md](VALIDATION.md#measured-tolerances).

### Sprint 2: first parallel version and benchmarking (week 14)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s2-force-omp-basic` | `omp_basic` kernel + `test_kernels_match` | Must | `s1-force-seq` | Ibrahim | done | #5 |
| `s2-bench-harness` | `galaxysim_bench`, CSV with metadata, thread sweep script | Must | `s1-force-seq` | Ibrahim | done | #5 |
| `s2-init-galaxy-collision` | Two colliding disk galaxies | Target | `s1-init-plummer` | Ibrahim | done | #5 |
| `s2-snapshot-viewer` | Python snapshot reader + scatter plot | Target | `s1-snapshot-io` | Ibrahim | done | #5 |

Merged in #5. Release, ASan/UBSan and single-precision builds pass 39 tests at 1, 2 and 4
threads. A 6,500-body trial verified
the sweep and plotting workflow from 1 to 12 threads. The full benchmark campaign is in Sprint 5.

### Sprint 3: Newton's third law (week 15)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s3-force-seq-n3` | `seq_n3` sequential pair-once kernel (fair baseline) | Must | `s1-force-seq` | Ibrahim | done | #5 |
| `s3-force-n3-atomic` | `n3_atomic`: `omp atomic` updates | Must | `s2-force-omp-basic` | Ibrahim | done | #5 |
| `s3-force-n3-buffers` | `n3_buffers`: per-thread buffers, padded against false sharing | Must | `s2-force-omp-basic` | Ibrahim | done | #5 |
| `s3-force-n3-reduction` | `n3_reduction`: OpenMP array reduction | Must | `s2-force-omp-basic` | Ibrahim | done | #5 |

Merged in #5. The local timing comparison and
200,000-body memory check are in [BENCHMARKING.md](BENCHMARKING.md#sprint-3-local-trial).

### Sprint 4: optimizations (week 15)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s4-force-tiled` | `tiled`: cache tiling + register blocking | Target | `s2-force-omp-basic` | Ibrahim | done | #5 |
| `s4-force-simd` | `simd` and `tiled_simd` with `#pragma omp simd` | Target | `s4-force-tiled` | Ibrahim | done | #5 |
| `s4-scheduling-study` | static / dynamic / guided on the triangular loop | Target | Sprint 3 | Ibrahim, Talha | done | #5, #15 |
| `s4-float-experiment` | Float vs double speed and energy drift | Stretch | `s2-bench-harness` | Ibrahim | done | #5 |
| `s4-layout-study` | Array-of-structs vs structure-of-arrays micro-benchmark | Stretch | `s2-bench-harness` | Ibrahim | done | #5 |
| `s4-roofline` | Roofline-style analysis (GFLOP/s against machine peak) | Stretch | `s5-benchmark-sweeps` | | cut | |

Merged in #5. Force comparisons also pass for the
128- and 512-body tile builds. Vectorization and the local benchmark studies are recorded in
[BENCHMARKING.md](BENCHMARKING.md#sprint-4-local-trials). The roofline analysis was cut to
leave time for the report and viva; the campaign CSV keeps the `gflops` column, so it can be
added later.

### Sprint 5: evaluation (week 16)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s5-benchmark-sweeps` | Full sweeps on the official machine, raw CSVs | Must | kernels to be reported | Ibrahim, Talha | done | #5, #12 |
| `s5-plots` | One command regenerates every graph | Must | `s5-benchmark-sweeps` | Ibrahim, Talha | done | #5, #12 |
| `s5-profiling` | `perf` profiles, bottleneck analysis | Target | `s5-benchmark-sweeps` | Ibrahim, Talha | done | #5, #13 |
| `s5-scalar-reference` | Scalar build and pilot so each ladder rung adds one idea | Must | Sprint 4 kernels | Talha | done | #6 |
| `s5-uniform-math-flags` | `-fno-math-errno` on every kernel so all plain loops auto-vectorize | Must | Sprint 4 kernels | Talha | done | #8 |
| `s5-seq-simd-n3-simd` | `seq_simd` baseline and `n3_simd` (pair-once + SIMD) kernels | Must | `s5-uniform-math-flags` | Talha | done | #9 |
| `s5-campaign-tiers` | Two-tier campaign runner, set-up-once timing, tier-aware plots | Must | `s5-seq-simd-n3-simd` | Talha | done | #10 |

The benchmark runner, plot scripts, pilot results and profiling notes merged in #5. #8–#10
finalized all benchmark-affecting code, replacing the original 316-configuration plan with the
two-tier campaign ([decision 30](DECISIONS.md)). #6 added the scalar reference build
([auto-vectorization](BENCHMARKING.md#compiler-auto-vectorization)). The final campaign ran on
the Ryzen 5 5600X on 2026-11-22 and its results, figures and pre-flight pilots merged in #12.
Profiling on the final machine, which confirmed the
200k cache effect, merged in #13.
[Final results](results/ryzen5600x-final/) · [Pre-flight](results/ryzen5600x-preflight/) ·
[Profiling notes](PROFILING.md)

### Sprint 6: presentation and release (week 16)

| Branch | Goal | Tier | Depends on | Owner | Status | PR |
|---|---|---|---|---|---|---|
| `s6-animation` | Galaxy collision animation | Target | `s2-snapshot-viewer`, `s2-init-galaxy-collision` | Ibrahim | done | #5 |
| `s6-readme` | Final README, ladder chart as main figure | Must | `s5-plots` | Ibrahim, Talha | done | #5, #14 |
| `s6-report` | Written report and performance analysis | Must | `s5-plots` | Ibrahim, Talha | done | #5, #17 |
| `s6-live-viewer-benchmarks` | Selectable simulation size and a browser view of recorded and local CPU timings | Target | `s6-animation`, `s5-benchmark-sweeps` | Ibrahim | done | #16 |
| `s6-report-checks` | Reproducible 100k agreement check and the report's scaling figure | Target | `s6-report` | Talha | done | #19 |
| `s6-demo-visuals` | Live viewer: smooth motion, trails, 3D view, speed colour, measured speed, replay and saved runs | Target | `s6-live-viewer-benchmarks` | Talha | done | #20 |
| `s6-benchmark-view` | Benchmarks tab for any reader: key results, plain method names, race, worker and size charts with findings, recorded overlay | Target | `s6-live-viewer-benchmarks` | Talha | done | #20 |
| tag `v1.0.0` | Tag the submitted commit on `main` | Must | everything kept | | cut | |

The renderer, demo instructions, README and report draft merged in #5. The report uses the
final campaign (#12), and #14 rewrote the README with a usage guide ([USAGE.md](USAGE.md)).
#16 added the live viewer sizes and the Benchmarks tab. #17 finalized the report with the
time, speedup and efficiency figures. `s6-report-checks` added a scripted sequential-versus-parallel
check at 100,000 bodies and the three-panel scaling figure used in the report. Two viewer
branches changed only how results are shown, not the simulation: `s6-demo-visuals` (smooth
motion, 3D, speed colour, measured speed, replay, saved runs that play without a simulator,
side-by-side comparison, the `./galaxysim` launcher) and `s6-benchmark-view` (a Benchmarks
tab for any reader: key results, plain method names, race, worker and size charts with
findings). The submission is the latest commit on `main`; no release tag was made.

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
- **Python bindings:** built on the library and the snapshot format.
- **Adaptive time steps:** a separate project, because they change how the parallelism works.
