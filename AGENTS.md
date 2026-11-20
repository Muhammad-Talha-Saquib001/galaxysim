# AGENTS.md

Instructions for anyone working in this repository: human developers and AI coding tools (Claude
Code, Codex, Cursor, Copilot, Gemini and others). This file is the single source of rules.
`CLAUDE.md` only imports it.

## Project in one paragraph

galaxysim is a parallel all-pairs N-body gravity simulator in **C11 + OpenMP**, built as a
Parallel and Distributed Computing course project. Every body attracts every other body, so one
time step costs O(N²) pair interactions. The project builds a ladder of increasingly optimized
force kernels (OpenMP threading, Newton's third law, cache tiling, SIMD), checks the physics with
conservation tests, and measures each optimization with reproducible benchmarks. Python is used
**only** in `tools/` for plots and animation.

## Read before you start

1. [docs/ROADMAP.md](docs/ROADMAP.md): what is done, what is next, who owns what.
2. [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md): the spec for the branch you are
   working on.
3. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): data layout, kernel interface, physics.
4. Check the real state with `git status`, `git branch -a` and `git log --oneline -20`. If the
   docs and git disagree, **trust git** and fix the docs.

Other docs: [VALIDATION.md](docs/VALIDATION.md) (how correctness is tested),
[BENCHMARKING.md](docs/BENCHMARKING.md) (how performance is measured),
[DECISIONS.md](docs/DECISIONS.md) (why things are the way they are),
[CONTRIBUTING.md](CONTRIBUTING.md) (setup and git workflow for humans).

## Build and test

Requires CMake >= 3.20, Ninja, and a C11 compiler with OpenMP >= 4.5 (GCC is the reference compiler).
Presets live in `CMakePresets.json`; each builds into `build/<preset>` (git-ignored).

```sh
cmake --preset release            # configure
cmake --build --preset release    # build
ctest --preset release            # test
./build/release/galaxysim_cli --n=200 --steps=10 --kernel=seq
```

| Preset | Meaning |
|---|---|
| `release` | Release build |
| `debug` | Debug build |
| `asan` | Debug + AddressSanitizer + UBSan + `-Werror` |
| `native` | Release + `-march=native` (fastest, not portable) |
| `native-scalar` | `native` without compiler auto-vectorization in non-SIMD kernels (benchmark reference only) |
| `ci` | Release + `-Werror` (what CI builds) |

CMake options, all OFF by default: `GALAXYSIM_WERROR` (`-Werror`), `GALAXYSIM_NATIVE`
(`-march=native`), `GALAXYSIM_SANITIZE` (ASan + UBSan), `GALAXYSIM_USE_FLOAT` (switch `real` to
`float`), `GALAXYSIM_NO_AUTOVEC` (adds `-fno-tree-vectorize` to the non-SIMD force kernels for
the scalar reference build; see [BENCHMARKING.md](docs/BENCHMARKING.md#compiler-auto-vectorization)).
`GALAXYSIM_TILE_SIZE` sets the source tile length for `tiled` and `tiled_simd`.
Use a positive multiple of 16. The default is 256. Personal presets go in
`CMakeUserPresets.json` (git-ignored).

Thread count is set at run time with `OMP_NUM_THREADS`.

Before opening a PR, at least run: `release` and `asan` builds with tests passing, and
`clang-format` on changed files:

```sh
git ls-files -z '*.c' '*.h' | xargs -0 clang-format --dry-run --Werror   # what CI checks
clang-format -i path/to/changed.c                                          # fix a file
```

## Directory layout

- `include/galaxysim/`: public headers of the `galaxysim` library.
- `src/core/`: core types, body storage, memory, timer, version.
- `src/init/`: initial-condition generators (Plummer sphere, colliding disk galaxies).
- `src/integrator/`: time integrators (leapfrog).
- `src/kernels/`: force kernels, **one force method per file**, plus the kernel registry.
- `src/io/`: snapshot and results output.
- `src/app/`: `galaxysim_cli`, a thin command-line wrapper around the library.
- `tests/`: CTest correctness tests and the `gs_test.h` check macros.
- `bench/`: benchmark drivers; results go to `bench/results/` (git-ignored).
- `tools/`: Python plotting, sweep and animation scripts.
- `docs/`: design notes, plan, roadmap, report material.

## Hard rules

- **Never use `-ffast-math` or `-Ofast`.** They let the compiler reorder floating-point maths,
  which can silently break the energy-conservation checks.
- **Never use `assert()`** in tests. Release builds define `NDEBUG`, which deletes it. Use the
  `gs_test.h` macros.
- Keep hot code in plain C arrays (structure of arrays: one array per field). No function
  pointers, allocations or abstractions inside inner loops.
- One force method per file under `src/kernels/`. A new optimization is a new kernel file, not an
  `#ifdef` inside an existing one.
- `gs_bodies` and the kernel interface are **frozen** once `s0-kernel-interface` merges. Changing
  them needs an entry in [docs/DECISIONS.md](docs/DECISIONS.md) and agreement from the team.
- Benchmarks never run in CI and never inside tests.
- Run `clang-format` (config in `.clang-format`: LLVM style, 4-space indent, 100 columns) on
  changed C files.
- Never commit directly to `main`. Never push, force-push or rewrite shared history
  from an AI tool; humans push.
- **No AI attribution anywhere**: no `Co-authored-by` trailers for AI tools, no "Generated
  with/by" lines, no AI-mention comments, in code, commits, PR descriptions or docs.

## Git conventions

- GitHub Flow. `main` is the only long-lived branch and must always build and pass the tests.
  There is no `develop` branch and there are no release branches; a release is a tag on `main`
  (e.g. `v1.0.0`).
- Branch from an up-to-date `main` as `feature/sN-short-name`, using the branch names in
  [docs/ROADMAP.md](docs/ROADMAP.md) (e.g. `feature/s1-force-seq`).
- Every PR targets `main`. Check the base branch before creating a PR.
- Commit prefixes: `feat:`, `fix:`, `perf:`, `test:`, `docs:`, `build:`, `ci:`. Imperative,
  lowercase after the prefix, e.g. `feat: add Plummer sphere generator`.
- Feature PRs are **squash merged** into `main`, so the PR title becomes the commit message
  and must follow the same prefix style.
- Use `git switch`, not `git checkout`.
- Details and the PR checklist: [CONTRIBUTING.md](CONTRIBUTING.md).

## Testing

- Tests are plain C programs using `tests/gs_test.h`. Each `main()` ends with
  `return gs_test_finish();`.
- Checks: `GS_CHECK`, `GS_CHECK_EQ_INT`, `GS_CHECK_NEAR`, `GS_CHECK_REL_NEAR`,
  `GS_CHECK_NOT_NULL` record a failure and continue; `GS_REQUIRE` exits at once (use it when
  continuing would crash).
- `GS_CHECK_NEAR(a, e, tol)` uses an absolute tolerance (`|a - e| <= tol`), for values of known
  scale or near zero. `GS_CHECK_REL_NEAR(a, e, rel)` uses a relative one
  (`|a - e| <= rel * max(|a|, |e|)`, exact equality also passes), for values whose magnitude
  varies.
- Floating-point results from parallel kernels are always compared with a tolerance, never exact
  equality: the order of additions changes with the thread count.
- Register a test in `tests/CMakeLists.txt`:

  ```cmake
  galaxysim_add_test(NAME test_foo SOURCES test_foo.c)                  # one entry: test_foo
  galaxysim_add_test(NAME test_bar SOURCES test_bar.c THREADS 1 2 4)    # test_bar_t1, _t2, _t4
  ```

  `THREADS` registers one CTest entry per value with `OMP_NUM_THREADS` set. All get label `unit`.
- Any test that touches a parallel kernel uses `THREADS 1 2 4`.
- Tests run with every preset, including `asan`. Keep each test under a few seconds in Debug:
  use small N (hundreds to a few thousand bodies).
- What to test for physics and kernels: [docs/VALIDATION.md](docs/VALIDATION.md).

## Adding a force kernel

The interface is specified in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#kernel-interface) and
is built by `s0-kernel-interface`. Once that branch has merged:

1. Create `src/kernels/<name>.c` defining `const gs_kernel gs_kernel_<name>` with `init`,
   `compute` and `cleanup`.
2. Declare it in `src/kernels/kernels.h` and add it to the table in `src/kernels/registry.c`
   (keep both lists alphabetical, one entry per line, to avoid merge conflicts).
3. Add the source file to the `galaxysim` library in `CMakeLists.txt`.
4. The kernel-versus-reference test (`test_kernels_match`, from Sprint 2) iterates the registry,
   so a registered kernel is tested automatically. Add kernel-specific tests if needed.
5. Add a row for it to the optimization ladder results when it is benchmarked.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on pushes and PRs to `main`:

- `format`: `clang-format --dry-run --Werror` on every tracked `*.c` / `*.h`.
- `build-test`: `ci` preset (Release + `-Werror`) and a single-precision Release build, with
  ctest at `OMP_NUM_THREADS` 1, 2, 4 for both precisions.
- `sanitize`: `asan` preset build and ctest at `OMP_NUM_THREADS=2`.

All checks must be green before merging. There are no branch protection rules, so this is
enforced by convention.

## Keep the docs current

- When your branch merges, its row in [docs/ROADMAP.md](docs/ROADMAP.md) must say `done` with
  the PR number. Do this in the same PR (set it to `done` just before merging) or immediately
  after.
- When you start a branch, put your name in its Owner column and set it to `in progress`.
- If you change an interface, a convention, a build option or a decision, update the doc that
  owns that fact (each fact lives in exactly one doc; others link to it).
