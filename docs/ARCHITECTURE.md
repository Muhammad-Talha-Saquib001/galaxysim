# Architecture

How galaxysim is put together: the data layout, the kernel interface, the physics and the file
formats. Status of each piece is in [ROADMAP.md](ROADMAP.md); the branch that builds each piece
is specified in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

> **Status:** everything below is implemented and merged, including all 12 kernels (`zero` plus
> the 11 in the ladder). `gs_bodies` and the kernel interface are **frozen**
> ([decision 12](DECISIONS.md)); changes need a new entry in [DECISIONS.md](DECISIONS.md).

## Big picture

```
galaxysim_cli (src/app)          galaxysim_bench (bench)          tests (tests)
        \                               |                              /
         +------------------ libgalaxysim (static library) -----------+
         |  core: real, memory, gs_bodies, timer, rng, version        |
         |  init: Plummer sphere, colliding disk galaxies             |
         |  kernels: seq, omp_basic, n3_*, tiled, simd ... + registry |
         |  integrator: leapfrog (KDK)                                |
         |  diagnostics: energy, momentum, virial ratio               |
         |  io: snapshots, CSV logs                                   |
         +------------------------------------------------------------+
```

- **Library plus thin programs.** All logic lives in the `galaxysim` static library. The CLI,
  the benchmark driver and the tests only parse arguments and call the library, so a future
  viewer, Python wrapper or MPI driver can reuse everything.
- Public headers are in `include/galaxysim/`; `galaxysim/galaxysim.h` includes all of them.
  Headers private to one module (for example `src/kernels/kernels.h`) stay next to their sources.
- All public names start with `gs_` (functions, types) or `GS_` (macros).

## Precision: the `real` type

`include/galaxysim/real.h` defines the floating-point type used for body data:

| | Default | With `-DGALAXYSIM_USE_FLOAT=ON` |
|---|---|---|
| `real` | `double` | `float` |
| macro defined | | `GALAXYSIM_REAL_FLOAT` |
| `GS_REAL_BYTES` | 8 | 4 |
| `GS_REAL(x)` (literal) | `x` | `x##f` |
| `gs_sqrt(x)` | `sqrt` | `sqrtf` |

Double is the default because energy-conservation checks need it. Float exists for the Stretch
float-versus-double experiment. **Diagnostics (energy, momentum) always accumulate in `double`**,
even in a float build, so the measurement is not less precise than the thing it measures.

## Memory: aligned, padded arrays

`include/galaxysim/memory.h`:

- `GS_ALIGNMENT` = 64 bytes, the cache-line size of current x86 and ARM CPUs and enough for
  AVX-512 vector loads.
- `void *gs_aligned_alloc(size_t bytes)`: returns zero-filled memory aligned to `GS_ALIGNMENT`,
  with the size rounded up to a multiple of `GS_ALIGNMENT`. Returns `NULL` for `bytes == 0` or
  on overflow / out of memory.
- `void gs_aligned_free(void *p)`: frees it; `NULL` is allowed.

Allocation uses C11 `aligned_alloc` on Linux. Windows uses `_aligned_malloc` paired with
`_aligned_free`, because its CRT does not provide the C11 aligned allocation pair.

Why aligned: a vector instruction loads, for example, 4 doubles (AVX2) at once, and it is
fastest when they start on a cache-line boundary. Aligned per-thread buffers also stop two
threads from writing to the same cache line (false sharing).

## Bodies: structure of arrays

`include/galaxysim/bodies.h`:

```c
typedef struct gs_bodies {
    size_t n;        /* number of real bodies */
    size_t n_padded; /* array length: n rounded up to a whole number of 64-byte blocks */
    real *x, *y, *z;    /* position */
    real *vx, *vy, *vz; /* velocity */
    real *ax, *ay, *az; /* acceleration, written by force kernels */
    real *mass;
} gs_bodies;
```

- **Structure of arrays (SoA):** one array per field instead of an array of
  `struct { x, y, z, ... }`. The force loop reads `x[j]`, `x[j+1]`, ... from consecutive memory,
  which is what SIMD loads and the cache want.
- **Padding:** each array has `n_padded` entries (a multiple of `GS_ALIGNMENT / sizeof(real)`:
  8 doubles or 16 floats). Entries `n .. n_padded-1` are zero, so padding bodies have **mass 0
  and exert no force**. Vectorized loops may run `j` up to `n_padded` with no remainder loop;
  results are only meaningful for `i < n`.
- Functions:
  - `int gs_bodies_alloc(gs_bodies *b, size_t n)`: allocates all arrays zero-filled; returns 0 on
    success, non-zero on failure (`n == 0`, overflow, out of memory), leaving `b` freed.
    `b` must be empty or uninitialized; free existing storage before allocating again.
    `gs_bodies_padded_count(n)` returns 0 for zero size or a count whose padded byte size overflows.
  - `void gs_bodies_free(gs_bodies *b)`: frees and sets pointers to `NULL`; safe to call twice.
  - `void gs_bodies_zero_accel(gs_bodies *b)`: zeroes `ax`, `ay`, `az` (all `n_padded` entries).
  - `int gs_bodies_copy(gs_bodies *dst, const gs_bodies *src)`: copies all fields; `dst` must be
    allocated with the same `n`; returns non-zero on mismatch.
- **Ownership:** whoever calls `gs_bodies_alloc` calls `gs_bodies_free`. Library functions never
  keep pointers into a `gs_bodies` after they return, except a kernel workspace sized for `n`.

## Timer

`include/galaxysim/timer.h`: `double gs_wtime(void)` (wall-clock seconds from `omp_get_wtime()`)
and a small `gs_timer` with `gs_timer_start` / `gs_timer_stop` (returns elapsed seconds). Wall
time, not CPU time, because CPU time adds up across threads and hides the speedup.
`gs_timer` stores a `double start`; start and stop take a pointer to it. Stop reads elapsed time
without changing the start time. Both calls must occur on the same thread.

## Kernel interface

A **force kernel** computes the acceleration of every body from the positions and masses of all
bodies. Each kernel is one file in `src/kernels/`.

`include/galaxysim/kernel.h`:

```c
typedef struct gs_force_params {
    real G;         /* gravitational constant; 1 in our units */
    real softening; /* epsilon > 0, see Physics */
} gs_force_params;

typedef struct gs_kernel {
    const char *name;        /* used on the command line: --kernel=<name> */
    const char *description; /* one line, shown by --list-kernels */
    /* Allocate scratch memory for bodies of size b->n; store it in *workspace (may be NULL). */
    int (*init)(void **workspace, const gs_bodies *b, const gs_force_params *p);
    /* Overwrite b->ax/ay/az for i < b->n. Reads x, y, z, mass. Never allocates. */
    void (*compute)(void *workspace, gs_bodies *b, const gs_force_params *p);
    /* Free what init allocated; must accept NULL. */
    void (*cleanup)(void *workspace);
} gs_kernel;

const gs_kernel *gs_kernel_find(const char *name); /* NULL if unknown */
size_t gs_kernel_count(void);
const gs_kernel *gs_kernel_at(size_t index);
```

Contract every kernel follows:

1. `compute` **overwrites** accelerations (it does not add to them), for every `i < n`.
2. `compute` does **no allocation** and no I/O, so timings measure only the force computation.
   Scratch memory (for example per-thread force buffers) is allocated in `init` and owned by the
   workspace.
3. A workspace is valid for one `n`. If `n` changes, call `cleanup` then `init` again.
4. A kernel that reserves per-thread storage in its workspace reads `omp_get_max_threads()` in
   `init` and requests that count with `num_threads(...)` in `compute`. It uses only the buffers
   for threads that participate.
5. Results must match the `seq` kernel within the tolerance in [VALIDATION.md](VALIDATION.md) at
   every thread count.

The **registry** (`src/kernels/registry.c`) is a static table of pointers to every kernel, in
alphabetical order. `src/kernels/kernels.h` declares each `extern const gs_kernel gs_kernel_<name>`.
The CLI (`--kernel=<name>`, `--list-kernels`), the benchmark driver and the kernel-versus-reference
test all use the registry, so a registered kernel is automatically selectable and tested.

### Planned kernels (the optimization ladder)

| Kernel | Idea it adds | Branch |
|---|---|---|
| `zero` | Sets accelerations to 0; proves the registry works | `s0-kernel-interface` |
| `seq` | Sequential all-pairs reference, correctness baseline | `s1-force-seq` |
| `omp_basic` | `parallel for` over `i`; each thread owns its bodies, no races | `s2-force-omp-basic` |
| `seq_n3` | Sequential, each pair computed once and applied to both bodies | `s3-force-seq-n3` |
| `n3_atomic` | Pair-once in parallel, races fixed with `omp atomic` | `s3-force-n3-atomic` |
| `n3_buffers` | Pair-once, per-thread force buffers summed afterwards | `s3-force-n3-buffers` |
| `n3_reduction` | Pair-once, OpenMP array-section `reduction(+:...)` | `s3-force-n3-reduction` |
| `tiled` | Cache tiling and register blocking on top of `omp_basic` | `s4-force-tiled` |
| `simd` | `#pragma omp simd` inner loop on top of `omp_basic` | `s4-force-simd` |
| `tiled_simd` | Tiling plus SIMD | `s4-force-simd` |
| `seq_simd` | The `simd` loop on one thread, no parallel region: the fastest sequential baseline | `s5-seq-simd-n3-simd` |
| `n3_simd` | Pair-once with per-thread buffers (as `n3_buffers`) plus an `omp simd` row loop | `s5-seq-simd-n3-simd` |

Why each kernel adds one idea, and how they are compared: [BENCHMARKING.md](BENCHMARKING.md).

The pair-once kernels traverse `j > i`. From the shared softened geometry, body `i` receives
acceleration proportional to `mass[j]` and body `j` receives acceleration in the opposite
direction proportional to `mass[i]`. The contribution uses the other body's mass directly, so
zero-mass test particles can accelerate. `n3_buffers` reserves one aligned slab of three padded
acceleration arrays per requested worker and combines only the participating workers' slabs.
`n3_reduction` leaves the private array copies and combination to OpenMP.

`tiled` assigns each OpenMP worker blocks of 32 destination bodies. It keeps a source tile in
cache while iterating across that destination block, loading each source once per two destination
bodies. The default 256-body tile occupies 8 KiB across the four source arrays in double
precision. `tiled_simd` vectorizes the two-destination force loop, while `simd` vectorizes the
single-destination loop. The SIMD kernels read through `n_padded`, where zero-mass bodies
contribute zero acceleration. Every kernel's square-root inputs are positive softened distances,
so the build disables math-library `errno` updates for all kernel sources (decision 26 in
[DECISIONS.md](DECISIONS.md)). [GCC optimization options](https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html)

## Physics

**Units.** G = 1 and total mass M = 1. The continuous Plummer model has energy E = −1/4 at
scale radius a = 3π/16. The initializer uses this scale, samples the inner 99.9% of the mass
distribution, and recenters positions and velocities. Finite samples scatter around the model
energy. [Plummer model in N-body units](https://academic.oup.com/mnras/article/374/2/703/988807)

**Galaxy collision.** Each galaxy starts with 35% of its mass in a central bulge particle and the
rest in a thin exponential disk. Disk particles start on circular orbits estimated from the
softened, enclosed mass. The secondary disk tilts about X. The two galaxies start on a bound,
off-centre approach, with the combined centre of mass and net momentum near zero.

**Softened gravity.** Acceleration of body i:

```
a_i = G * sum over j of  m_j * (r_j - r_i) / (|r_j - r_i|^2 + eps^2)^(3/2)
```

The softening length `eps` (epsilon) keeps close encounters finite. It must be **> 0**, which has
a useful side effect: the `j == i` term is exactly zero (its numerator is zero), so kernels need
no `if (j != i)` branch, and the inner loop vectorizes.

The matching potential energy, used in diagnostics, is

```
W = -G * sum over pairs i<j of  m_i * m_j / sqrt(|r_j - r_i|^2 + eps^2)
```

**Integrator.** Kick-drift-kick (KDK) leapfrog with a fixed time step `dt`:

```
v += a * dt/2        (kick, using accelerations from the previous step)
x += v * dt          (drift)
a  = kernel(x)       (one force computation per step)
v += a * dt/2        (kick)
```

Leapfrog is time-reversible and symplectic: energy error oscillates instead of growing
steadily, which is why energy drift is a meaningful correctness test. Before the first step,
accelerations are computed once (`gs_leapfrog_init`). Adaptive time steps are future work.

**Diagnostics** (computed every K steps, never inside a timed region, O(N²) for the potential):
kinetic energy K, potential energy W, total E = K + W, relative energy drift
(E - E0) / |E0|, total momentum, total angular momentum, centre of mass, and the virial ratio
K / |W| (0.5 for a system in equilibrium).

## How one simulation run flows

1. Parse options (`galaxysim_cli`), allocate `gs_bodies`.
2. Generate initial conditions (Plummer or galaxy collision) from a fixed seed, shift to the
   centre-of-mass frame.
3. Look up the kernel in the registry, call `init`.
4. `gs_leapfrog_init`, then record diagnostics at step 0.
5. For each step, call `gs_leapfrog_step` for one force computation. Requested energy logs and
   snapshots include the initial and final states, plus any steps set by their output intervals.
6. Call `cleanup`, free bodies, print a summary (time per step, interactions per second, final
   energy drift).

## File formats

**Energy log (CSV):** one header line, then one row per diagnostics step:
`step,time,kinetic,potential,total,rel_energy_drift,px,py,pz,lx,ly,lz,virial_ratio`.

**Benchmark results (CSV):** described in [BENCHMARKING.md](BENCHMARKING.md#results-file-format).

**Snapshots (binary, little-endian):**

| Field | Type | Notes |
|---|---|---|
| magic | 4 bytes | `GSIM` |
| version | uint32 | 1 |
| real_bytes | uint32 | 4 or 8 |
| n | uint64 | number of bodies (no padding) |
| step | uint64 | |
| time | float64 | simulation time |
| arrays | `real[n]` each | `x, y, z, vx, vy, vz, mass`, in that order |

The header fields are written in order without padding. The C reader validates the header and
payload size, accepts snapshots with the current build's precision, and initializes accelerations
to zero. Recompute accelerations with `gs_leapfrog_init` before resuming integration. The Python
reader uses `real_bytes` to select the NumPy type.
