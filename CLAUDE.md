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
- `tests/` — CTest correctness tests and the `gs_test.h` check macros.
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

## Testing

- Tests are plain C programs using `tests/gs_test.h`. Never use `assert()` (it vanishes under
  `NDEBUG` in Release). Each `main()` ends with `return gs_test_finish();`.
- Checks: `GS_CHECK`, `GS_CHECK_EQ_INT`, `GS_CHECK_NEAR`, `GS_CHECK_REL_NEAR`, `GS_CHECK_NOT_NULL`
  record a failure and continue; `GS_REQUIRE` exits at once (use it when continuing would crash).
- `GS_CHECK_NEAR(a, e, tol)` uses an absolute tolerance (`|a - e| <= tol`), for values of known
  scale or near zero. `GS_CHECK_REL_NEAR(a, e, rel)` uses a relative one
  (`|a - e| <= rel * max(|a|, |e|)`, exact equality also passes), for values whose magnitude varies.
- Floating-point results from parallel kernels are always compared with a tolerance, never exact
  equality: summation order changes with the thread count.
- Add a test in `tests/CMakeLists.txt`:

  ```cmake
  galaxysim_add_test(NAME test_foo SOURCES test_foo.c)                  # one entry: test_foo
  galaxysim_add_test(NAME test_bar SOURCES test_bar.c THREADS 1 2 4)    # test_bar_t1, _t2, _t4
  ```

  `THREADS` registers one CTest entry per value with `OMP_NUM_THREADS` set. All get label `unit`.
- Tests run with every preset, including `asan`, and CI runs them at several thread counts.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on pushes and PRs to `develop` and `main`:

- `format` — `clang-format --dry-run --Werror` on every tracked `*.c` / `*.h`.
- `build-test` — `ci` preset (Release + `-Werror`) build and ctest at `OMP_NUM_THREADS` 1, 2, 4.
- `sanitize` — `asan` preset build and ctest at `OMP_NUM_THREADS=2`.

Benchmarks are never run in CI: shared runners are too noisy for timing. All checks must be green
before merging.

## Kernel interface

_To be defined._
