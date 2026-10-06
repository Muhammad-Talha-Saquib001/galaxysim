# CLAUDE.md

galaxysim is a parallel all-pairs N-body gravity simulator written in **C11 + OpenMP**. It builds a
ladder of increasingly optimized force kernels (threading, Newton's 3rd law, cache tiling, SIMD)
with validated physics and reproducible benchmarks. Python is used **only** in `tools/` for plots.

## Build and test

Requires CMake >= 3.20, Ninja, and a C11 compiler with OpenMP. Presets are in
`CMakePresets.json`; each builds into `build/<preset>` (git-ignored).

```sh
cmake --preset release            # configure
cmake --build --preset release    # build
ctest --preset release            # test
./build/release/galaxysim_cli     # prints version and omp_get_max_threads()
```

Presets: `release`, `debug`, `asan` (Debug + sanitizers + `-Werror`), `native` (Release +
`-march=native`), `ci` (Release + `-Werror`). Personal overrides go in `CMakeUserPresets.json`
(git-ignored).

Options (OFF by default): `GALAXYSIM_WERROR` adds `-Werror`, `GALAXYSIM_NATIVE` adds
`-march=native`, `GALAXYSIM_SANITIZE` adds ASan + UBSan.

Thread count is controlled at runtime with `OMP_NUM_THREADS`.

## Directory layout

- `include/galaxysim/` — public headers of the `galaxysim` library.
- `src/core/` — core types, particle storage, version info.
- `src/init/` — initial-condition generators (e.g. Plummer sphere, disks).
- `src/integrator/` — time integrators (e.g. leapfrog).
- `src/kernels/` — force kernels, one force method per file.
- `src/io/` — snapshot and results output.
- `src/app/` — `galaxysim_cli` entry point.
- `tests/` — CTest correctness tests.
- `bench/` — benchmark drivers; results go to `bench/results/` (git-ignored).
- `tools/` — Python plotting and analysis scripts.
- `docs/` — design notes and reports.

## Rules

- Never use `-ffast-math` or `-Ofast` (physics validation relies on IEEE semantics).
- Keep hot code in plain C arrays (structure-of-arrays); no abstractions in inner loops.
- One force method per file under `src/kernels/`.
- Run `clang-format -i` on changed C files before committing (`.clang-format` in repo root).
- Never commit directly to `main` or `develop`. Never push.

## Git conventions

- Gitflow: create branches from `develop` named `feature/sN-short-name` (e.g. `feature/s2-tiling`).
- Commit messages are prefixed with one of `feat:`, `fix:`, `perf:`, `test:`, `docs:`, `build:`,
  `ci:`.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on pushes and PRs to `develop` and `main`:

- `format` — `clang-format --dry-run --Werror` on every tracked `*.c` / `*.h`.
- `build-test` — `ci` preset (Release + `-Werror`) build and ctest at `OMP_NUM_THREADS` 1, 2, 4.
- `sanitize` — `asan` preset build and ctest at `OMP_NUM_THREADS=2`.

Benchmarks are never run in CI: shared runners are too noisy for timing. All checks must be green
before merging.

## Kernel interface

_To be defined._
