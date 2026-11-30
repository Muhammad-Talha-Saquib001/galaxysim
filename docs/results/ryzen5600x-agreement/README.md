# Sequential versus parallel agreement at 100,000 bodies, Ryzen 5 5600X

Every parallel kernel reproduces the sequential reference at the project's required problem
size. The kernel tests in [VALIDATION.md](../../VALIDATION.md#kernel-versus-reference) check
this at 1,000 bodies on every CI run; this result repeats the check once at 100,000 bodies.

## Run

| Item | Value |
|---|---|
| CPU | AMD Ryzen 5 5600X, 6 cores, 12 logical CPUs, 32 MB L3 |
| System | Arch Linux under WSL2 |
| Build | Preset `release` at commit `80724fe`, GCC 16.2.1, double precision; the tree held only this check's uncommitted tool and docs files, and [agreement.json](agreement.json) records the simulator's SHA-256 |
| OpenMP | `OMP_PROC_BIND=spread`, `OMP_PLACES=cores`, `OMP_SCHEDULE=static,1`, `OMP_STACKSIZE=16M` |
| Problem | Plummer sphere, 100,000 bodies, seed 42, `dt=0.005`, `eps=0.02`, one leapfrog step |
| Reference | `seq` on one thread |
| Date | 2026-11-30, 3 min 20 s for all ten runs |

```sh
cmake --preset release && cmake --build --preset release
python3 tools/check_agreement.py --out-dir docs/results/ryzen5600x-agreement
```

The script runs the simulator once per kernel, compares the final snapshots and exits with
status 1 if any error exceeds the tolerance.

## Metric

For positions and for velocities separately, the error is the largest absolute difference in
any component of any body, divided by max(1, largest absolute reference component). Masses
must be identical. The tolerance is 1e-10, the same as the 1,000-body kernel test.

## Result

| Kernel | Threads | Position error | Velocity error | Masses |
|---|---:|---:|---:|---|
| `n3_simd` | 6 | 1.01e-17 | 2.82e-16 | identical |
| `omp_basic` | 12 | 0 | 0 | identical |
| `tiled` | 12 | 0 | 0 | identical |
| `n3_atomic`, `n3_buffers`, `n3_reduction`, `simd`, `tiled_simd`, `n3_simd` | 12 | 1.01e-17 | 2.82e-16 | identical |

All nine runs pass, with errors about a million times below the tolerance.
`omp_basic` and `tiled` match `seq` exactly, because each body still adds its sources in the
same order. The other kernels reorder the sum, through SIMD lanes or per-thread buffers, so
they differ from `seq` by rounding only. A follow-up comparison of `simd` and `n3_buffers`
found the largest differences to be exactly one unit in the last place (2.2e-16) of a position
near 1.04 and two units (4.4e-16) of a velocity near 1.3–1.6. Dividing by the largest
reference components (22.07 and 1.577) gives the errors in the table. Rounding differences
come in these whole steps, so every reordering kernel reaches the same maximum, at different
bodies.

A single step shows that the parallel force sums match the sequential one. It cannot show
that long runs stay physically correct; the Plummer energy check in the
[final campaign](../ryzen5600x-final/) and the [validation tests](../../VALIDATION.md) cover
that.

## Files

- [agreement.csv](agreement.csv): one row per compared run
- [agreement.json](agreement.json): settings, git commit, simulator SHA-256 and machine
