# Sprint 5 profiling

The Ryzen 5 5600 WSL2 pilot measured six physical cores and twelve logical CPUs. The
benchmark distributed workers with `OMP_PROC_BIND=spread` and `OMP_PLACES=cores`.
For the profiling runs, the native double-precision build used 8,192 seeded Plummer
bodies, ten measured steps, one warm-up and three repeats. Each `perf stat` invocation
recorded the whole process and its workers, including initialization and warm-up.
The median step times come from the benchmark's timed region.

| Kernel | ms/step at 6 threads | ms/step at 12 threads | 6-thread instructions | 6-thread cache misses |
|---|---:|---:|---:|---:|
| `omp_basic` | 58.97 | 43.28 | 67.97 billion | 114.0 million |
| `n3_atomic` | 101.84 | 67.16 | 75.26 billion | 509.1 million |
| `n3_reduction` | 43.47 | 39.51 | 51.00 billion | 106.6 million |
| `simd` | 15.69 | 14.45 | 15.87 billion | 129.2 million |

The counters were enabled throughout each run on this WSL2 guest. The CSV also includes
the single-thread `seq_n3` control. [Hardware counter measurements](results/ryzen5600-wsl2-pilot/perf-stat.csv)

- At six threads, `simd` issued about one quarter of `omp_basic`'s instructions and ran
  3.76× faster with a comparable cache-miss count. The native build uses packed double
  square-root and division for the force loop. The comparison points to arithmetic
  throughput as a major limit for the scalar loop at this size.
- `n3_atomic` must update shared acceleration arrays three times per pair. At six threads
  it incurred 4.78× as many cache misses as `n3_reduction` and took 2.34× as long per step.
  The source and counters suggest a cost from synchronization and shared writes.
  Measuring memory bandwidth or isolating coherence stalls would require more specific
  events than the generic cache-miss counter.
- Using both SMT siblings improved throughput relative to six threads in the unprofiled
  five-repeat pilot at 8,192 bodies. The gains were 1.42× for `omp_basic`, 1.76× for
  `n3_atomic`, 1.44× for `n3_reduction` and 1.43× for `simd`. The longer three-repeat
  profiled runs showed smaller and kernel-dependent gains of 1.36×, 1.52×, 1.10× and 1.09×.
  Adding six logical workers also reduced SIMD efficiency against the best sequential
  time, from 74.7% to 53.6% in the unprofiled pilot.

## Cycle samples

At six threads, `perf record` attributed 91.61% of sampled cycles to the
`omp_basic` force worker, 97.06% to the `n3_atomic` force worker, and 83.00% to the
`simd` force worker in their respective runs. Each run recorded zero lost samples.
The first sampling attempt failed when writing to the Windows-mounted drive. Saving the
capture under `/tmp` on the Linux filesystem produced readable reports with the same event.

## Larger SIMD workloads

A separate check ran `simd` with 12 threads, three timed steps, one warm-up and one repeat.
The double-precision source arrays occupy 256 KiB at 8,192 bodies and 6.10 MiB at 200,000,
where they exceed each core's L2 cache. The timed step grew close to the expected
quadratic rate from 100,000 to 200,000, while generic cache misses per 1,000 evaluated pairs
stayed near 15. This covers one kernel on one machine with one repeat per size.
[Working-set measurements](results/ryzen5600-wsl2-pilot/perf-size.csv)

| Bodies | Seconds per step | Cache misses per 1,000 pair evaluations |
|---:|---:|---:|
| 8,192 | 0.0135 | 25.81 |
| 100,000 | 1.773 | 15.61 |
| 200,000 | 6.777 | 15.12 |

The reported miss rate uses whole-process counts divided by five force evaluations,
including initialization and warm-up. Repeat the `perf stat` example below with
`OMP_NUM_THREADS=12`, `--steps=3` and `--repeats=1` at each body count.

## Reproduce

Run these commands from the root of a native double-precision build on Linux or WSL2.
Repeat with `OMP_NUM_THREADS=12` and the other kernel names to compare scaling and counters.
[Linux kernel perf documentation](https://www.kernel.org/doc/html/latest/admin-guide/workload-tracing.html)

```sh
export OMP_NUM_THREADS=6 OMP_PROC_BIND=spread OMP_PLACES=cores
export OMP_SCHEDULE=static,1 OMP_STACKSIZE=16M
perf stat -e task-clock,cycles,instructions,cache-references,cache-misses,context-switches \
  -- ./build/native/bench/galaxysim_bench \
  --kernel=simd --n=8192 --steps=10 --warmup=1 --repeats=3 --seed=42
capture=$(mktemp -d /tmp/galaxysim-perf.XXXXXXXX)
perf record -e cycles:u -F 199 -o "$capture/simd.data" \
  -- ./build/native/bench/galaxysim_bench \
  --kernel=simd --n=8192 --steps=10 --warmup=1 --repeats=3 --seed=42
perf report --stdio --no-children --sort=symbol,dso --percent-limit 1 -i "$capture/simd.data"
```
