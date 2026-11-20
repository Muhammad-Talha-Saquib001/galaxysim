# Decisions

Why the project is the way it is. Each entry: date, decision, reason. Add an entry whenever a
design choice, convention or frozen interface changes, and never silently reverse one: add a new
entry that supersedes the old one.

Every team member should be able to explain these in the viva. "planning" means decided during the initial planning, September to October 2026.

| # | Date | Decision | Why |
|---|---|---|---|
| 1 | planning | **Direct all-pairs method, not Barnes-Hut.** | All-pairs is simple to verify and its O(N²) arithmetic makes it a clean showcase for shared-memory optimizations (threading, races, cache, SIMD). Barnes-Hut is future work, with all-pairs as its accuracy reference. |
| 2 | planning | **OpenMP only, no MPI.** Depth comes from optimizing inside OpenMP. | The course allows OpenMP-only projects; it runs on any laptop; the scope is deepened through the optimization ladder instead of adding a second model. |
| 3 | planning | **C11, not C++.** | Nothing needs C++: `malloc` + AddressSanitizer replace `std::vector`, a `typedef` replaces templates, `omp_get_wtime()` replaces `std::chrono`. C keeps the inner loops transparent and easy to explain. |
| 4 | planning | **Python only for tools** (plots, sweeps, animation). | Keeps the measured code in one language. |
| 5 | planning | **Benchmark at 100k–200k bodies**, above the proposal's 5k–50k. | The course brief asks for 100,000+ bodies and a noticeably slow sequential version. Exceeding a proposal is safe; falling short of the brief is not. |
| 6 | planning | **Never `-ffast-math` / `-Ofast`.** | They allow reordering and approximations that can silently break energy-conservation checks and make results unreproducible. |
| 7 | planning | **`double` by default, `float` as a build option** (`real` typedef). | Energy validation needs double; float is kept for a Stretch experiment. Diagnostics always accumulate in double. |
| 8 | planning | **Structure of arrays, 64-byte aligned, padded with zero-mass bodies.** | Contiguous fields suit SIMD and caches; alignment avoids split loads and false sharing; zero-mass padding lets vector loops skip remainder handling. |
| 9 | planning | **Softening ε > 0 always; no `j != i` branch.** | Keeps close encounters finite, and makes the self-interaction term exactly zero, so inner loops have no branch and vectorize. |
| 10 | planning | **Kick-drift-kick leapfrog, fixed time step.** | Symplectic and time-reversible: energy error stays bounded, which makes energy drift a meaningful test. Adaptive steps would change the parallel structure and are future work. |
| 11 | planning | **Kernel interface with `init` / `compute` / `cleanup` and a registry.** | Each kernel owns its scratch memory (allocated outside the timed region) and is selectable by name, so the CLI, benchmarks and tests treat all kernels identically. |
| 12 | planning | **Freeze `gs_bodies` and the kernel interface at the end of Sprint 0.** | Every kernel, test and tool depends on them; changing them mid-project would break parallel work. Changes after the freeze need a new entry here. |
| 13 | planning | **Speedup is measured against the best sequential version**, not the parallel code on one thread. | The honest baseline; a parallel kernel on one thread includes overhead and inflates speedup. |
| 14 | planning | **Scheduling study on the triangular (pair-once) loop**, with uniform-vs-clustered only as a control. | In all-pairs every body does identical work, so distribution cannot affect load balance; the triangular loop is where schedules genuinely differ. Corrects an idea in the proposal. |
| 15 | planning | **No ThreadSanitizer.** | It reports false races inside GCC's OpenMP runtime. Races are caught by repeated runs at several thread counts and comparison against `seq`. |
| 16 | planning | **Never assert(); always-on check macros in `tests/gs_test.h`.** | Release builds define `NDEBUG`, which removes `assert`. |
| 17 | planning | **Gitflow with squash-merged feature PRs; no branch protection.** (Superseded by 25.) | Clean one-commit-per-feature history on `develop`. Private repos on the free plan have no branch protection, so the rules are followed by convention. |
| 18 | planning | **Private repository until grading, public afterwards.** | A public repo during the semester invites copying, which the course penalizes. |
| 19 | 2026-11-19 | **`AGENTS.md` is the single rules file; `CLAUDE.md` imports it; `docs/ROADMAP.md` is the status source of truth.** | Several developers and AI tools must follow one plan; one file per fact prevents drift. Replaces the earlier private roadmap page. |
| 20 | 2026-11-19 | **Add a sequential pair-once kernel `seq_n3`.** | The best sequential version (entry 13) may be the pair-once loop, which does half the arithmetic. Without it the speedup baseline would be unfairly slow. |
| 21 | 2026-11-19 | **Must tier first, with week targets** (about three weeks left). | Guarantees the graded essentials are finished; Target and Stretch items are cut in the order given in ROADMAP if time runs out. |
| 22 | 2026-11-19 | **Use the Windows CRT aligned allocation pair on Windows.** | `_aligned_malloc` and `_aligned_free` preserve the 64-byte, zero-filled storage contract on Windows. Linux uses the specified C11 `aligned_alloc` and `free`. |
| 23 | 2026-11-20 | **Sequential baselines keep compiler auto-vectorization; a separate scalar build (`GALAXYSIM_NO_AUTOVEC`, preset `native-scalar`) is used only to compare ladder rungs.** | GCC vectorizes the outer loop of `seq` and `seq_n3` on its own but not the OpenMP kernels, so `omp_basic` on one thread was about twice as slow as `seq` with identical code. Slowing the baselines would inflate every speedup, so the official baseline stays the fastest sequential code, and the scalar build shows what threads, tiling and SIMD each add. |
| 24 | 2026-11-20 | **`-fno-math-errno` on `simd.c` and `tiled_simd.c` only.** | It lets GCC use vector square-root instructions. It is not fast-math: it changes no results and only stops `sqrt` from setting `errno` on invalid input, which cannot occur because softened distances are always positive. |
| 25 | 2026-11-21 | **GitHub Flow instead of gitflow: `main` is the only long-lived branch, feature PRs are squash merged into `main`, a release is a tag (`v1.0.0`) on `main`, and `develop` is deleted.** Supersedes 17. | The project ships one release, so `develop` added a step without a benefit and was easy to miss: PR #5 was merged into `main` (with a merge commit), leaving `develop` behind. One branch removes that class of mistake; feature branches, reviews, CI and squash merges stay. |
