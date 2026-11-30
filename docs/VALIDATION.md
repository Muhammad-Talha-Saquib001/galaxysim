# Validation

How we show the simulator is correct. **Correctness comes before speed:** a kernel is not
benchmarked until it passes these checks. Test-writing mechanics (macros, registering tests) are
in [AGENTS.md](../AGENTS.md#testing); the physics being checked is in
[ARCHITECTURE.md](ARCHITECTURE.md#physics).

## Principles

- **Compare, don't trust.** Every optimized kernel is compared against the simple `seq` kernel.
  `seq` itself is checked against analytic answers.
- **Tolerances, never exact equality, for parallel results.** Floating-point addition is not
  associative: `(a + b) + c` can differ from `a + (b + c)` in the last bits. Different thread
  counts and SIMD widths add in different orders, so results legitimately differ slightly.
- **Single step for kernel comparisons, long runs only for conservation.** N-body systems are
  chaotic: tiny differences grow exponentially, so two correct kernels give different
  trajectories after many steps. Comparing positions after 1000 steps proves nothing. Compare
  one force evaluation; use long runs only for quantities that must stay constant (energy,
  momentum).
- **Write down every tolerance and why.** Tolerances are set from measured behaviour, recorded in
  this file, and not loosened to make a failing test pass without a written reason.

## Checks

### Initial conditions

| Check | Expected |
|---|---|
| Total mass (Plummer, galaxies) | 1 (N-body units), to rounding |
| Centre of mass, total momentum | ≈ 0 after the shift to the centre-of-mass frame |
| Plummer total energy | ≈ -1/4 (statistical scatter shrinks with N) |
| Plummer half-mass radius | ≈ 0.77 |
| Same seed twice | Bit-identical bodies |

### Reference kernel (`seq`)

- Two bodies: acceleration equals the analytic softened formula.
- Small known configurations (three bodies on a line, a square).
- Newton's third law: Σ mᵢaᵢ ≈ 0 relative to Σ mᵢ|aᵢ|.

### Kernel versus reference

For every registered kernel (except `zero`), on 1000 Plummer bodies, at 1, 2 and 4 threads:

```
err_i = |a_kernel,i - a_seq,i| / rms_j(|a_seq,j|)     must be <= tol for every body i
```

Dividing by the RMS (root-mean-square) acceleration instead of each body's own acceleration
avoids false failures for bodies near the centre, where the acceleration is close to zero and a
relative error per body would explode.

| Build | `tol` | Reason |
|---|---|---|
| double | 1e-10 | Reordering ~1000 additions changes results by roughly 1e-13; leaves a wide margin |
| float | 1e-4 | float has ~7 significant digits |

`tools/check_agreement.py` repeats the comparison at the project's required size: it runs
every parallel kernel at 100,000 bodies and compares the positions and velocities after one
step with `seq` ([result](results/ryzen5600x-agreement/)). It is run by hand, not in CI,
because it takes a few minutes.

Each kernel runs several times in the test. A **race condition** (two threads updating the same
value without synchronization) usually shows up as results that change from run to run or
exceed the tolerance at 2 or 4 threads.

**Why not ThreadSanitizer?** TSan reports false races inside GCC's OpenMP runtime (libgomp is
not built with TSan instrumentation), so its output is not trustworthy here. Repeated runs at
several thread counts plus the comparison above are used instead. AddressSanitizer and UBSan
(`asan` preset) do run on every test.

### Integrator

- No force: bodies move in straight lines.
- Time reversal: run forward, negate velocities, run the same number of steps, and the start
  state is recovered (leapfrog is time-reversible).

### Physics (end-to-end)

- **Two-body circular orbit:** two equal masses with the circular velocity computed from the
  *softened* force (otherwise the orbit is not circular). After one period the bodies return to
  their start within tolerance, and the separation stays constant during the orbit.
- **Plummer stability:** a Plummer sphere is in equilibrium, so over a few hundred steps the
  virial ratio K / |W| stays near 0.5, the half-mass radius stays roughly constant, and momentum
  stays ≈ 0.
- **Energy drift:** relative drift |E(t) - E(0)| / |E(0)| stays below a bound measured for the
  chosen `dt` and `eps` (expected around 1e-4 to 1e-3 for N = 1000 over a few hundred steps).
  With leapfrog the error should oscillate, not grow steadily; steady growth points to a bug or
  a time step that is too large.
- Energy is O(N²) to compute, so it is computed every K steps and only on validation-sized runs,
  never inside benchmark timings.

## Measured tolerances

Measurements below use seed 42 where applicable and GCC 15.2.0 on Ubuntu WSL2. Results were
recorded on 2026-11-19 with two OpenMP threads unless specified. Paired values are ordered
double, then float.

| Test | Quantity | Tolerance | Measured | Notes |
|---|---|---|---|---|
| Plummer initializer | Total energy, absolute error from −0.25 | 0.02 | 0.00704 in both builds | Allows statistical variation in the 2,000-body sample. |
| Plummer initializer | Half-mass radius, relative error from 0.77 | 5% | Radius 0.75405 in both builds | Allows sampling variation at fixed N. |
| Sequential gravity | Net force relative to sum of force magnitudes | 1e-12, 2e-6 | 1.81e-17, 3.40e-9 | The reference loop sums forces in the body storage precision. |
| `omp_basic` | Maximum normalized acceleration error against `seq` | 1e-10, 1e-4 | 0 in both builds at 1, 2 and 4 threads | Static scheduling changes the worker assignment while preserving the order of each body's sum. |
| Sprint 3 pair-once kernels | Maximum normalized acceleration error against `seq` | 1e-10, 1e-4 | 5.38e-15, 3.14e-6 | Local runs on 2026-11-20 at 1, 2 and 4 threads exercised 1,000 Plummer bodies and a 19-body case with unequal masses and one zero-mass body. The buffer workspace was also reused with a smaller active team. |
| Sprint 4 tiled and SIMD kernels | Maximum normalized acceleration error against `seq` | 1e-10, 1e-4 | 3.97e-15, 2.96e-6 | Native runs on 2026-11-20 at 1, 2 and 4 threads included partial destination blocks and source tiles. OpenMP SIMD reductions change the order of each sum. |
| All parallel kernels at 100,000 bodies | Maximum normalized position and velocity difference from `seq` after one step | 1e-10 | Positions 1.01e-17, velocities 2.82e-16; 0 for `omp_basic` and `tiled` | Release double build, GCC 16.2.1 on Arch WSL2, 2026-11-30, at 6 and 12 threads, run by `tools/check_agreement.py`. [Result](results/ryzen5600x-agreement/) |
| Two-body orbit | Maximum separation error and final position error | 5e-5 and 1e-4 | Separation 1.96e-5 and 2.20e-5. Final position 4.07e-5 and 4.64e-5. | The test integrates one period in 1,000 steps. Both bounds allow for discretization and roundoff. |
| Plummer stability | Maximum relative energy drift | 5e-5 | 4.90e-6, 4.89e-6 | Allows roughly ten times the measured drift for 1,000 bodies, 240 steps, dt = 0.005 and eps = 0.02. |
| Plummer stability | Maximum absolute virial ratio error from 0.5 | 0.02 | 0.00294 in both builds | Allows small oscillations in the finite cluster. |
| Plummer stability | Maximum relative half-mass radius change | 8% | 3.17% in both builds | Allows the half-mass shell to fluctuate over the run. |
| Plummer stability | Maximum total momentum magnitude | 1e-12, 1e-6 | 5.33e-17, 2.28e-8 | Allows roundoff at each storage precision. |
