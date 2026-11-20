# Contributing

How to set up, pick up work, and get it merged. The project rules (build presets, coding and
testing rules) are in [AGENTS.md](AGENTS.md); read that too. If you use an AI coding tool, it
reads `AGENTS.md` (or `CLAUDE.md`, which imports it) automatically.

## 1. Set up

Linux or WSL2 on Windows. macOS works only with Homebrew GCC or `libomp` (Apple Clang has no
OpenMP) and is not used for benchmarks.

| | Arch / Manjaro | Ubuntu / Debian |
|---|---|---|
| Compiler, CMake, Ninja | `sudo pacman -S --needed base-devel cmake ninja` | `sudo apt install build-essential cmake ninja-build` |
| clang-format | `sudo pacman -S --needed clang` | `sudo apt install clang-format` |
| Debugger, profiler | `sudo pacman -S --needed gdb perf` | `sudo apt install gdb linux-tools-generic` |
| Python tools (from Sprint 2) | `sudo pacman -S --needed python python-numpy python-matplotlib` | `sudo apt install python3 python3-numpy python3-matplotlib` |
| Animation (Sprint 6) | `sudo pacman -S --needed ffmpeg` | `sudo apt install ffmpeg` |

Needs CMake >= 3.20 and GCC with OpenMP. Make sure `git config user.name` and `user.email` are
set, then:

```sh
git clone <repo-url> galaxysim && cd galaxysim     # checks out main
cmake --preset release && cmake --build --preset release && ctest --preset release
cmake --preset asan && cmake --build --preset asan && ctest --preset asan
```

All tests should pass. `./build/release/galaxysim_cli` prints the version and the number of
OpenMP threads.

## 2. Pick up work

1. Open [docs/ROADMAP.md](docs/ROADMAP.md) and choose a `not started` branch whose dependencies
   are `done`. Prefer Must items and the critical path.
2. Tell the team, then claim it: put your name in **Owner** and set **Status** to
   `in progress`. Commit that change on your feature branch as the first commit.
3. Read the branch's spec in [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). If it is
   only an outline (Sprints 3–6), write the detailed spec there first and get a quick review
   before writing code.

## 3. Branch and commit

```sh
git switch main
git pull --ff-only
git switch -c feature/s1-force-seq        # name from the roadmap
```

- Commit prefixes: `feat:`, `fix:`, `perf:`, `test:`, `docs:`, `build:`, `ci:`. Imperative,
  e.g. `feat: add seq reference kernel`.
- Small, focused commits; one branch per roadmap row.
- Keep your branch current with `git rebase main` (or merge `main` in) before opening the
  PR, and re-run the tests afterwards.
- No AI attribution in commits, code or PR text (no `Co-authored-by` lines for AI tools, no
  "Generated with" footers).

## 4. Open a pull request

- Target `main`, the default branch. Check the base before creating the PR (for example
  `gh pr create --base main`). Fill in the PR template (`.github/pull_request_template.md`).
- Before opening: `release` and `asan` build with no warnings and all tests pass;
  `clang-format` is clean; the ROADMAP row and any affected docs are updated.
- For kernel or physics changes, describe the validation (which tests, measured tolerances) and
  add any new tolerance to [docs/VALIDATION.md](docs/VALIDATION.md#measured-tolerances).
- CI must be green. Ask a teammate to review anything that touches shared interfaces.
- Merge with **Squash and merge**. The squash commit title must follow the prefix style. Delete
  the branch after merging.
- Docs-only and config-only PRs may be merged as soon as CI is green.

## 5. Avoid merge conflicts on shared files

Several branches add lines to the same few files. To keep conflicts trivial:

- `CMakeLists.txt` (library sources), `tests/CMakeLists.txt`, `src/kernels/kernels.h`,
  `src/kernels/registry.c`: **one entry per line, in alphabetical order**. Never reorder or
  reformat existing lines in these files.
- `docs/ROADMAP.md`: only edit your own rows.
- Do not change `gs_bodies` or the kernel interface after the Sprint 0 freeze without a team
  decision recorded in [docs/DECISIONS.md](docs/DECISIONS.md).

## 6. Releases

There are no release branches. When the project is submitted, the final commit on `main` is
tagged by a human:

```sh
git switch main && git pull --ff-only
git tag -a v1.0.0 -m "Course submission"
git push origin v1.0.0
```

## Where things are explained

| Question | Document |
|---|---|
| What's done, what's next, who owns it? | [docs/ROADMAP.md](docs/ROADMAP.md) |
| What exactly should my branch contain? | [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) |
| How is the code structured? What's the kernel interface? | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| How do we prove it's correct? | [docs/VALIDATION.md](docs/VALIDATION.md) |
| How do we measure performance? | [docs/BENCHMARKING.md](docs/BENCHMARKING.md) |
| Why was it done this way? | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Build, coding and testing rules | [AGENTS.md](AGENTS.md) |
