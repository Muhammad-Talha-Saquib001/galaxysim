# Implementation plan

One spec per feature branch: goal, files, interface, tests and the conditions for "done". Status
and owners are in [ROADMAP.md](ROADMAP.md); the design these specs implement is in
[ARCHITECTURE.md](ARCHITECTURE.md); test methods are in [VALIDATION.md](VALIDATION.md).

**Level of detail.** Sprint 0 branches are fully specified because they define the interfaces
everything else depends on. Sprints 1–2 are specified enough to start. Sprints 3–6 list scope and
acceptance criteria; whoever picks one up fills in the details here (in their branch) before
writing code, and the team reviews that as part of the PR.

**Every branch, without exception:**

- Branches from an up-to-date `main`; named `feature/<branch>` from the roadmap.
- Builds with `release` and `asan` with no warnings; all tests pass at 1, 2 and 4 threads.
- `clang-format` clean; follows the rules in [AGENTS.md](../AGENTS.md).
- Updates its ROADMAP row, and any doc whose facts it changes.
- New library sources are added to the `galaxysim` target in `CMakeLists.txt`; new tests to
  `tests/CMakeLists.txt`.

---

## Sprint 0: foundation

### `s0-docs`

- **Goal:** shared documentation so every developer and AI tool follows one plan.
- **Files:** `AGENTS.md`, `CLAUDE.md` (imports AGENTS.md), `CONTRIBUTING.md`, `README.md`,
  `docs/{ROADMAP,IMPLEMENTATION_PLAN,ARCHITECTURE,VALIDATION,BENCHMARKING,DECISIONS}.md`,
  `.github/pull_request_template.md`.
- **Done when:** all relative links resolve; no rule from the previous `CLAUDE.md` is lost.

### `s0-core-types`

- **Goal:** the basic types every other module uses: precision, aligned memory, body storage and
  timing.
- **Files:**
  - `include/galaxysim/real.h`: `real`, `GS_REAL_BYTES`, `GS_REAL(x)`, `gs_sqrt(x)`, controlled by
    the `GALAXYSIM_REAL_FLOAT` macro.
  - `include/galaxysim/memory.h`, `src/core/memory.c`: `GS_ALIGNMENT` (64),
    `gs_aligned_alloc`, `gs_aligned_free`.
  - `include/galaxysim/bodies.h`, `src/core/bodies.c`: `gs_bodies`, `gs_bodies_alloc`,
    `gs_bodies_free`, `gs_bodies_zero_accel`, `gs_bodies_copy`, and
    `size_t gs_bodies_padded_count(size_t n)`.
  - `include/galaxysim/timer.h`, `src/core/timer.c`: `gs_wtime`, `gs_timer`, `gs_timer_start`,
    `gs_timer_stop`.
  - `include/galaxysim/galaxysim.h`: includes every public header.
  - `CMakeLists.txt`: option `GALAXYSIM_USE_FLOAT` (OFF) that adds
    `target_compile_definitions(galaxysim PUBLIC GALAXYSIM_REAL_FLOAT)`; link `m` publicly on
    non-Windows (needed for `sqrt`).
  - `AGENTS.md`: move `GALAXYSIM_USE_FLOAT` from "arrives with" to the options list.
- **Interface:** exactly as in [ARCHITECTURE.md](ARCHITECTURE.md#bodies-structure-of-arrays).
  Implementation notes:
  - `gs_aligned_alloc` uses C11 `aligned_alloc` (which requires the size to be a multiple of the
    alignment, hence the rounding) and `memset` to zero. Check `bytes + GS_ALIGNMENT - 1` for
    overflow before rounding.
  - `gs_bodies_alloc` rejects `n == 0` and any `n` where `n_padded * sizeof(real)` would
    overflow `size_t`. On any partial failure it frees what it allocated and leaves all
    pointers `NULL`.
  - `gs_bodies_free` sets every pointer to `NULL` and `n`, `n_padded` to 0, which is what makes
    a second call safe.
- **Tests** (`galaxysim_add_test`, no THREADS needed):
  - `test_memory`: alignment `((uintptr_t)p % 64 == 0)` for sizes 1, 7, 64, 1000, 10⁶; memory
    is zero-filled; `bytes == 0` and `SIZE_MAX` return `NULL`; `gs_aligned_free(NULL)` is safe.
  - `test_bodies`: for n = 1, 7, 64, 1000: `n_padded` is a multiple of `64 / sizeof(real)` and
    `>= n`; every array aligned and zero; padding keeps mass 0
    (check `mass[n..n_padded-1] == 0` after setting `mass[0..n-1] = 1`); `gs_bodies_copy`
    copies all fields and rejects a size mismatch; `n == 0` and a huge `n` fail cleanly;
    `gs_bodies_free` twice does not crash (ASan catches double frees).
  - `test_timer`: elapsed time is `>= 0` and increases across a short busy loop.
  - CI coverage of the float build: add one job step or a local check that
    `cmake -B build/float -G Ninja -DGALAXYSIM_USE_FLOAT=ON` builds and passes tests. A full
    float preset is optional.
- **Done when:** both precisions build and pass; `galaxysim.h` compiles on its own in a test.

### `s0-kernel-interface`

- **Goal:** the pluggable force-kernel interface and registry, proven with a trivial kernel and
  selectable from the CLI. **After this merges, `gs_bodies` and `gs_kernel` are frozen.**
- **Files:**
  - `include/galaxysim/kernel.h`: `gs_force_params`, `gs_kernel`, `gs_kernel_find`,
    `gs_kernel_count`, `gs_kernel_at`, exactly as in
    [ARCHITECTURE.md](ARCHITECTURE.md#kernel-interface).
  - `src/kernels/kernels.h` (private): `extern const gs_kernel gs_kernel_zero;` (one line per
    kernel, alphabetical).
  - `src/kernels/registry.c`: static array `{ &gs_kernel_zero, ... }` and the three lookup
    functions (linear search with `strcmp`; there will be about ten kernels).
  - `src/kernels/zero.c`: the `zero` kernel. `init` sets `*workspace = NULL` and returns 0,
    `compute` zeroes `ax/ay/az`, `cleanup` does nothing.
  - `src/app/main.c`: hand-written parsing of `--kernel=<name>` (default `zero` for now) and
    `--list-kernels`; unknown options or kernel names print usage to stderr and exit 2. No
    `getopt` (it is POSIX, not C11, and the build uses strict C11).
  - `AGENTS.md`: confirm the "Adding a force kernel" steps match the real files.
- **Tests:**
  - `test_kernel_registry`: `gs_kernel_count() >= 1`; every kernel has a non-empty unique name,
    a description and all three function pointers; `gs_kernel_find("zero")` returns it;
    `gs_kernel_find("nope")` returns `NULL`; `init` → `compute` → `cleanup` on 100 bodies with
    non-zero accelerations leaves them zero.
  - CTest: `cli_list_kernels` (runs `galaxysim_cli --list-kernels`, output contains `zero`
    via `PASS_REGULAR_EXPRESSION`) and `cli_bad_kernel` (`--kernel=nope`, `WILL_FAIL TRUE`).
- **Done when:** a new kernel can be added by following the AGENTS.md steps without touching
  anything else; ROADMAP marks Sprint 0 complete and DECISIONS records the freeze.

---

## Sprint 1: correct sequential baseline

### `s1-init-plummer`

- **Goal:** reproducible Plummer-sphere initial conditions.
- **Files:** `include/galaxysim/rng.h`, `src/core/rng.c` (xoshiro256** seeded through
  splitmix64: `gs_rng_seed`, `gs_rng_next_u64`, `gs_rng_uniform` in [0, 1));
  `include/galaxysim/init.h`, `src/init/plummer.c`:
  `int gs_init_plummer(gs_bodies *b, uint64_t seed)` filling an allocated `b` with equal masses
  1/n.
- **Method:** Aarseth, Hénon and Wielen (1974) sampling in N-body units: radius from the
  cumulative mass, velocity by rejection sampling, scaled so E = -1/4; discard radii beyond the
  99.9 % mass radius; shift to the centre-of-mass frame (zero total momentum).
- **Tests:** `test_rng` (same seed gives the same sequence; values in range; mean ≈ 0.5);
  `test_plummer` (n = 2000: total mass 1, centre of mass and momentum ≈ 0, half-mass radius
  ≈ 0.77 in these units within a few percent, same seed gives identical bodies).

### `s1-diagnostics`

- **Goal:** conservation quantities for validation.
- **Files:** `include/galaxysim/diagnostics.h`, `src/core/diagnostics.c`: a `gs_diagnostics`
  struct (all `double`: kinetic, potential, total, momentum[3], angular_momentum[3],
  centre_of_mass[3], virial_ratio) and
  `void gs_diagnostics_compute(const gs_bodies *b, real G, real softening, gs_diagnostics *out)`.
  Potential is O(N²); parallelize it with `reduction(+:...)` so validation runs stay fast.
- **Tests:** `test_diagnostics` (THREADS 1 2 4): two bodies at known separation give the exact
  K, W, momentum; results agree across thread counts within `GS_CHECK_REL_NEAR(…, 1e-12)`.

### `s1-force-seq`

- **Goal:** the reference kernel every other kernel is compared to.
- **Files:** `src/kernels/seq.c` (`gs_kernel_seq`): double loop over i and j (`j` over all
  bodies, no `j != i` branch, see Physics in ARCHITECTURE), plain C, no OpenMP pragmas.
  Accumulate each body's acceleration in local variables, then store once.
- **Tests:** `test_force_seq`: two bodies give the analytic acceleration; three bodies in a
  known configuration; total force Σ mᵢaᵢ ≈ 0 (Newton's third law) on 500 random bodies.

### `s1-integrator-leapfrog`

- **Goal:** kick-drift-kick time stepping.
- **Files:** `include/galaxysim/integrator.h`, `src/integrator/leapfrog.c`:
  `void gs_leapfrog_init(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p)`
  (computes initial accelerations) and
  `void gs_leapfrog_step(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p, real dt)`.
  The kick and drift loops are `parallel for` (they are O(N), cheap, but must not become the
  bottleneck at high thread counts).
- **Tests:** `test_leapfrog`: a body with zero force moves in a straight line; time reversal
  (run 100 steps, negate velocities, run 100 steps, back to the start within 1e-10 relative).

### `s1-cli-run`

- **Goal:** `galaxysim_cli` runs a full simulation.
- **Options:** `--ic=plummer`, `--n=`, `--steps=`, `--dt=`, `--eps=`, `--seed=`, `--kernel=`,
  `--energy-every=`, `--energy-out=<file.csv>` (format in ARCHITECTURE), `--snapshot-every=`,
  `--out=<dir>` (snapshots once `s1-snapshot-io` merges). Defaults chosen and documented in
  `--help`; suggested starting point `--dt=0.01 --eps=0.01`.
- **Output:** summary line with total time, time per step, interactions per second, final
  relative energy drift.
- **Tests:** CTest smoke run (`--n=200 --steps=10 --kernel=seq`) passes; bad arguments exit 2.

### `s1-physics-tests`

- **Goal:** end-to-end physics validation from [VALIDATION.md](VALIDATION.md).
- **Tests:** `test_two_body_orbit` (circular orbit closes after one period);
  `test_plummer_stability` (n = 1000, a few hundred steps: |ΔE/E| below the chosen bound,
  virial ratio stays near 0.5, half-mass radius roughly constant, momentum ≈ 0). Tolerances are
  set from measured behaviour and written down in VALIDATION.md with the reason.

### `s1-snapshot-io` (Target)

- **Goal:** snapshot files for visualization.
- **Files:** `include/galaxysim/snapshot.h`, `src/io/snapshot.c`: `gs_snapshot_write`,
  `gs_snapshot_read`, format from ARCHITECTURE.
- **Tests:** `test_snapshot`: write then read gives identical bodies; wrong magic or version is
  rejected.

---

## Sprint 2: first parallel version and benchmarking

### `s2-force-omp-basic`

- **Goal:** the headline parallel kernel.
- **Files:** `src/kernels/omp_basic.c`: `seq` plus `#pragma omp parallel for schedule(static)`
  over `i`. Each thread writes only its own bodies' accelerations, so there are no races.
- **Tests:** `test_kernels_match` (THREADS 1 2 4): for every registered kernel except `zero`,
  one force evaluation on 1000 Plummer bodies matches `seq` using the kernel-comparison criterion
  in [VALIDATION.md](VALIDATION.md#kernel-versus-reference); run each kernel several times to
  expose races. This test then covers every later kernel automatically.

### `s2-bench-harness`

- **Goal:** reproducible timings, method in [BENCHMARKING.md](BENCHMARKING.md).
- **Files:** `bench/bench.c` → `galaxysim_bench` (`--kernel`, `--n`, `--steps`, `--warmup`,
  `--repeats`, `--seed`, `--out`); appends CSV rows with metadata. `tools/sweep_threads.sh`
  runs a thread sweep for one kernel and size. `bench/README.md` explains usage.
- **Done when:** one command produces a CSV for threads 1..max, and a quick plot script shows
  time and speedup.

### `s2-init-galaxy-collision` (Target)

- **Goal:** two disk galaxies on a collision course.
- **Scope:** each galaxy is a central mass (bulge) plus a thin exponential disk on circular
  orbits; the two are placed on an approaching orbit with configurable mass ratio, separation,
  inclination and seed. `gs_init_galaxy_collision(gs_bodies *b, const gs_galaxy_params *p,
  uint64_t seed)`.
- **Tests:** total mass, centre-of-mass frame, momentum ≈ 0, reproducible from a seed.

### `s2-snapshot-viewer` (Target)

- **Goal:** look at snapshots.
- **Files:** `tools/snapshot.py` (NumPy reader honouring the header), `tools/view_snapshot.py`
  (2D scatter of one snapshot), `tools/requirements.txt`.

---

## Sprint 3: Newton's third law

Each pair (i, j) is computed once and its force is applied to both bodies, halving the
arithmetic. In parallel this creates **races**: two threads may update the same body's
acceleration at the same time. Each branch implements one way to handle that.

| Branch | Kernel | Approach | Acceptance |
|---|---|---|---|
| `s3-force-seq-n3` | `seq_n3` | Sequential triangular loop `j > i`; no races. The fairest sequential baseline | Matches `seq`; benchmarked at 1 thread |
| `s3-force-n3-atomic` | `n3_atomic` | `#pragma omp atomic` on each scattered update | Matches `seq` at 1/2/4 threads |
| `s3-force-n3-buffers` | `n3_buffers` | Per-thread acceleration arrays (allocated in `init`, 64-byte aligned so threads never share a cache line), then a parallel sum | Matches `seq`; no allocation in `compute` |
| `s3-force-n3-reduction` | `n3_reduction` | `reduction(+: ax[:n], ay[:n], az[:n])` (OpenMP 4.5 array sections) | Matches `seq`; check memory use at 200k bodies |

The triangular loop gives early `i` much more work than late `i`, so these kernels use
`schedule(runtime)` and are run with an explicit `OMP_SCHEDULE`; the scheduling study in Sprint
4 relies on that. Results (which strategy wins and why) go into the report even if pair-once is
slower than `omp_basic`.

### Implementation and verification

- **`seq_n3`** starts with zero accelerations and traverses `j > i` in plain C. It computes the
  softened geometric factor once per pair. The acceleration of each body uses the other body's
  mass, so this also works for unequal and zero masses.
- **`n3_atomic`** uses the same pair order within a row. It accumulates each row's contribution
  to body `i` in local scalars, then commits them atomically. It applies each update to body `j`
  atomically as the pair is processed.
- **`n3_buffers`** allocates three `n_padded` arrays per requested worker in `init`, checking the
  byte count for overflow. Each participating worker clears and writes its own aligned arrays.
  The implicit barrier after the pair loop precedes a parallel sum over the active workers.
  `cleanup` frees the workspace. The active team can be smaller than the reserved capacity.
- **`n3_reduction`** clears the destination arrays and uses an OpenMP array-section reduction
  over the first `n` elements of each acceleration array. OpenMP manages the temporary copies.
  Record peak RSS for a 200,000-body run with the worker count and stack settings.
- Register all four kernels and use the existing comparison test in double and float. Also
  exercise uneven body counts, unequal masses, a zero-mass body and a smaller team reusing
  a buffer workspace. Measure the sequential kernels at one thread and compare the parallel
  methods with identical settings. Use `OMP_SCHEDULE=static,1` for this trial.

## Sprint 4: optimizations

| Branch | Scope | Acceptance |
|---|---|---|
| `s4-force-tiled` | `tiled`: process the `j` loop in blocks that fit in L1/L2 cache and compute several `i` bodies per loaded `j` body (register blocking) | Matches `seq`; tile size documented and benchmarked over a few values |
| `s4-force-simd` | `simd` (`#pragma omp simd reduction(+:...)` on the inner loop of `omp_basic`) and `tiled_simd`; loops may run to `n_padded` | Matches `seq`; compiler vectorization report (`-fopt-info-vec`) confirms the loop vectorized |
| `s4-scheduling-study` | static / dynamic / guided with several chunk sizes on the `n3_*` kernels (via `OMP_SCHEDULE`), plus a short uniform-versus-clustered control on `omp_basic` | Script + CSVs + a plot; the expected "no difference" in the control is explained |
| `s4-float-experiment` (Stretch) | Float build: speed and energy drift versus double | Plot + paragraph |
| `s4-layout-study` (Stretch) | Small standalone benchmark: array-of-structs vs structure of arrays | Plot + paragraph |

### Implementation and verification

- **`tiled`** gives each worker disjoint blocks of 32 destination bodies. Within a block,
  it works through source tiles and reuses each loaded source across two destination bodies.
  Measure 128, 256, and 512-source tiles using the CMake option `GALAXYSIM_TILE_SIZE`.
- **`simd` and `tiled_simd`** use OpenMP SIMD reductions over aligned, padded source arrays.
  Apply `-fno-math-errno` so GCC can emit vector square roots (now applied to every kernel source; decision 26). Verify
  the generated force loops with `-fopt-info-vec-optimized` and the object code. Use the
  existing float and double force checks, including partial blocks and tiles.
- **Scheduling** runs the three `n3_*` kernels with static, dynamic and guided schedules at
  chunks 1, 16 and 64. Keep the seed, size, thread count and affinity fixed. Run the same
  `omp_basic` kernel on uniform and Plummer inputs as the control. Save raw CSVs and a plot.
- **Precision** compares matching float and double builds for time per step and energy drift
  across a fixed seeded evolution. Save timings and the energy logs alongside the figure.
- **Layout** times one sequential force evaluation using the same seeded data and arithmetic in
  AoS and SoA. Check the accelerations against each other before reporting the timing figure.

## Sprint 5: evaluation

| Branch | Scope | Acceptance |
|---|---|---|
| `s5-benchmark-sweeps` | Final two-tier campaign on the one official machine ([method](BENCHMARKING.md#sizes)): every kernel at 25k, 50k and 100k bodies with 1, 2, 4, physical and logical thread counts, and at 200k with physical and logical counts | Raw CSVs committed under `docs/results/` (small, with metadata); machine described |
| `s5-plots` | `tools/make_plots.py` regenerates every figure from the raw CSVs in one command | Time, speedup, efficiency vs threads and vs N; optimization-ladder chart; energy drift plot |
| `s5-profiling` (Target) | `perf stat` / `perf record` on the main kernels; compute-bound vs memory-bound discussion; hyperthreading effect | Notes + figures for the report |
| `s5-uniform-math-flags` | `-fno-math-errno` on every kernel source (decision 26) | One-thread `omp_basic` matches `seq`; results unchanged |
| `s5-seq-simd-n3-simd` | `seq_simd` (the `simd` loop on one thread, a third sequential baseline) and `n3_simd` (`n3_buffers` structure with an `omp simd` row loop) | Both match `seq` in double and float at 1, 2 and 4 threads, including the smaller-team workspace reuse; packed square root and division in the default and `native-scalar` builds; registered in the campaign tools |
| `s5-campaign-tiers` | Two tiers in `tools/run_benchmarks.py` (thread counts from the machine, 3 × 5 steps, `--estimate-from`), set-up-once timing in `bench/bench.c`, tier-aware `tools/make_plots.py` | Mini campaign runs end to end, resumes after interruption, and every figure is produced; CSV schema unchanged |

### Implementation and verification

- `tools/run_benchmarks.py` runs the native build serially across the campaign matrix. It
  records the machine, build hashes and settings in `campaign.json`. Each completed configuration
  is validated and saved to `benchmarks.csv` before the next begins. A resume uses the same
  manifest and skips completed configurations.
- The final campaign defaults to two tiers (decision 30): 25k, 50k and 100k bodies with every
  parallel kernel at 1, 2, 4, physical-core and logical-CPU thread counts, and 200k bodies at the
  physical and logical counts. Five timed steps, three repeats, one warm-up and seed 42. At every
  size it measures `seq`, `seq_n3` and `seq_simd` at one thread. A pilot can use other sizes and
  has its own manifest and results directory.
- `tools/make_plots.py` reads the saved CSVs and generates time, speedup and efficiency
  against thread count and N, the optimization ladder, and energy drift over time. Use the
  fastest sequential time measured at each N. A partial campaign only contributes measured
  points at sizes with a baseline, and the charts identify the campaign as partial.
- Profile representative kernels at physical-core and logical-thread counts. Probe `perf` for
  hardware and software events first. Record available counters and sample the executable
  with a supported event. Document the limits of the host and use measured scaling and
  generated code when assigning causes to performance differences.

## Sprint 6: presentation and release

| Branch | Scope | Acceptance |
|---|---|---|
| `s6-animation` (Target) | `tools/animate.py`: galaxy collision video (10k–20k bodies, hundreds of steps) | MP4/GIF produced from snapshots in one command |
| `s6-readme` | Final README: what, results (ladder chart), how to build, run and reproduce | Reviewed by the team |
| `s6-report` | Report: problem, design, each optimization (idea, expected, measured), scaling analysis, validation, limitations | Submitted format agreed with the course |
| `s6-report-checks` (Target) | `tools/check_agreement.py` compares final snapshots of every parallel kernel with `seq` at 100,000 bodies; `tools/make_plots.py` adds the three-panel scaling figure | Both regenerate their committed results in one command |
| `s6-demo-visuals` (Target) | Live viewer display: interpolated motion, fading trails, parallax background, wheel zoom, full screen, 3D rotation, speed colour, speed measured from snapshot write times, replay of the run's snapshots via `GET /frame?step=N`, and saved runs in `bench/recordings/` that replay with no simulator build; same simulator command and kernel | One worker against several shows the difference in measured time per step; a saved run replays on a machine without the build |
| `s6-benchmark-view` (Target) | Benchmarks tab in `tools/benchmark_panel.js`: speedup against the best sequential kernel by default, an inline SVG speedup chart, an all-kernels view, a kernel ladder, a kernel race replayed from the recorded times and the recorded curve over local runs; display only, no server or simulation changes | Recorded n3_simd at 100k on 12 workers shows 7.29× and 60.7%, as in the report |
| tag `v1.0.0` | Tag the submitted commit on `main` as `v1.0.0` | CI green on `main` |

### Implementation and verification

- Read version 1 snapshots in either precision with `tools/snapshot.py`. Check that a
  sequence has the same body count and strictly increasing step numbers and times. Animate
  the selected coordinate plane with fixed axes so particle motion can be compared across frames.
- Encode MP4 with FFmpeg and GIF with the Pillow writer. Keep the two disk populations
  identifiable by the body index where the second disk starts. Generate a reproducible
  12,000-body collision over 800 steps, save a frame every fourth step, and verify the rendered
  MP4 and GIF.
- Put the optimization ladder and the build, demo and reproduction commands in the README.
  Write a report draft with the measured benchmark and validation results and explicit
  coverage of the remaining full-scale sweep.
- Run the local CI checks on the release candidate. The team reviews the README and report
  and merges and tags the release after the integration branch and hosted CI are ready.
