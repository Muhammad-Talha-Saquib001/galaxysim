# Architecture

How galaxysim is put together: the data layout, the kernel interface, the physics and the file
formats. Status of each piece is in [ROADMAP.md](ROADMAP.md); the branch that builds each piece
is specified in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

> **Status:** only the build, test harness and version function exist today. Everything below is
> the agreed design. `gs_bodies` and the kernel interface become **frozen** when
> `s0-kernel-interface` merges; after that, changes need an entry in
> [DECISIONS.md](DECISIONS.md).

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
4. A kernel that needs per-thread storage reads `omp_get_max_threads()` in `init` and uses
   `num_threads(...)` with that count in `compute`, so the buffers always match the team size.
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

Why each kernel adds one idea, and how they are compared: [BENCHMARKING.md](BENCHMARKING.md).

## Physics

**Units.** G = 1 and total mass M = 1 ("N-body units"). For a Plummer sphere in these units the
total energy is E = -1/4, which gives an exact check on the initial conditions.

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
5. For each step: `gs_leapfrog_step` (one `compute` call). Every K steps write a diagnostics row
   to the energy CSV; every S steps write a snapshot.
6. Call `cleanup`, free bodies, print a summary (time per step, interactions per second, final
   energy drift).

## File formats

**Energy log (CSV):** one header line, then one row per diagnostics step:
`step,time,kinetic,potential,total,rel_energy_drift,px,py,pz,lx,ly,lz,virial_ratio`.

**Benchmark results (CSV):** described in [BENCHMARKING.md](BENCHMARKING.md#results-file-format).

**Snapshots (binary, little-endian, native layout):**

| Field | Type | Notes |
|---|---|---|
| magic | 4 bytes | `GSIM` |
| version | uint32 | 1 |
| real_bytes | uint32 | 4 or 8 |
| n | uint64 | number of bodies (no padding) |
| step | uint64 | |
| time | float64 | simulation time |
| arrays | `real[n]` each | `x, y, z, vx, vy, vz, mass`, in that order |

Readers must check magic, version and real_bytes and refuse files they do not understand. The
Python reader in `tools/` uses NumPy to map the arrays directly.
