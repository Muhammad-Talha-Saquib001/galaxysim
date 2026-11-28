# GalaxySim benchmarks

Build the C benchmark in Linux or WSL2 with `cmake --preset release` and
`cmake --build --preset release`. Configure again when changing revisions or build flags so the
benchmark captures fresh Git and build metadata.

Run a thread sweep from the repository root.

```sh
bash tools/sweep_threads.sh omp_basic 6500 4 bench/results/sweep.csv
python3 tools/plot_sweep.py bench/results/sweep.csv --out=bench/results/sweep.png
```

The sweep runs `seq`, `seq_n3` and `seq_simd` on one thread and the selected parallel kernel at each count.
Omit the maximum to use all logical CPUs available to `nproc`. The script defaults to
`OMP_PROC_BIND=spread`, `OMP_PLACES=cores` and `OMP_SCHEDULE=static,1`, matching the campaign. Set these in the environment
to choose a different thread placement or loop schedule. Each sweep writes a new CSV. Add
`--steps=N`, `--warmup=N`, `--repeats=N`, `--seed=N` or `--ic=plummer|uniform` after the CSV path
to give every kernel identical settings.

To time one configuration directly, use

```sh
mkdir -p bench/results
OMP_NUM_THREADS=4 OMP_PROC_BIND=spread OMP_PLACES=cores \
  ./build/release/bench/galaxysim_bench --kernel=omp_basic --n=6500 \
  --steps=5 --warmup=1 --repeats=5 --seed=42 --out=bench/results/one-run.csv
```

The executable appends to a matching CSV or writes to standard output when `--out` is omitted.
Each run starts from the seeded Plummer distribution. After the initial force evaluation and
the warm-up, the repeats are timed back to back on the same run. For the sequential baseline, the timed integrator steps run
serially. Parallel results record actual OpenMP team size. The default step length and softening
are both 0.01.

For large `n3_reduction` runs with GCC, allow stack space for three acceleration arrays per
thread. At 200,000 double-precision bodies the arrays occupy 4.8 MB per worker. On Linux or
WSL2, `OMP_STACKSIZE=16M` gives worker threads headroom. Keep the main thread's stack at 8 MiB
or more for the same run. [GCC worker stack setting](https://gcc.gnu.org/onlinedocs/libgomp/OMP_005fSTACKSIZE.html)

See the [benchmark method](../docs/BENCHMARKING.md) for timing and CSV definitions.
NumPy and Matplotlib are the plotting dependencies in [requirements.txt](../tools/requirements.txt).

## Sprint 4 studies

Use the native preset to measure the SIMD kernels with the host instruction set. Change
`GALAXYSIM_TILE_SIZE` in separately configured build directories to compare tile lengths.
Every benchmark row records the configured tile size in its flags.

```sh
cmake --preset native
cmake --build --preset native
python3 tools/scheduling_study.py --out-dir bench/results/scheduling-run --n 25000 --threads 6,12
```

The scheduling command times every pair-once kernel with ten `OMP_SCHEDULE` values on uniform
and Plummer bodies, plus an `omp_basic` control, using the campaign's OpenMP settings. It writes
one CSV and, per size and thread count, a schedule plot and a distribution plot. `--kernels`,
`--schedules` and `--distributions` narrow the grid; the committed run is in
[ryzen5600x-scheduling/](../docs/results/ryzen5600x-scheduling/). For the layout experiment,
keep a separate output file.

```sh
mkdir -p bench/results
./build/native/bench/galaxysim_layout 8192 5 > bench/results/layout-run.csv
python3 tools/plot_experiments.py layout bench/results/layout-run.csv \
  --out bench/results/layout-run.png
```

To compare precision, build the same native configuration with `GALAXYSIM_USE_FLOAT=ON` in a
separate directory. Write one benchmark row from each build to a new CSV with matching kernel,
body count and OpenMP settings. Run each build's CLI with matching simulation options and
separate `--energy-out` paths. Pass the timing CSV and both energy logs to
`python3 tools/plot_experiments.py precision TIMING DOUBLE_ENERGY FLOAT_ENERGY --out FIGURE`.

## Sprint 5 campaign and figures

Build the native double-precision binaries on the machine that will produce the report data.
The runner needs Python 3.10 or later on Linux or WSL2. The plotter needs Matplotlib 3.7 or later.

```sh
cmake --preset native
cmake --build --preset native
python3 tools/run_benchmarks.py --out-dir bench/results/report-machine --dry-run \
  --estimate-from bench/results/pilot
python3 tools/run_benchmarks.py --out-dir bench/results/report-machine
```

The final campaign has two tiers ([method](../docs/BENCHMARKING.md#sizes)): 25k, 50k and 100k
bodies at 1, 2, 4, physical-core and logical-CPU thread counts, and 200k bodies at the
physical-core and logical-CPU counts. The sequential baselines run at every size. Thread counts
come from the machine. It records the actual team size, the median and range of three repeats of
five steps, and machine, build and OpenMP settings. The runner saves one row after each completed configuration.
Remove `--max-cases` to run every remaining configuration, or keep it to collect data in batches.
Run one benchmark campaign at a time and keep the same binaries, CPU affinity and machine when
resuming. At 200k bodies a sequential configuration takes several minutes.

Use a separate directory for a smaller pilot. To regenerate the report figures from the final
campaign, run `python3 tools/make_plots.py --results docs/results/ryzen5600x-final --out <dir>`
(add `--ladder-size 100000` for the report's ladder).

```sh
python3 tools/run_benchmarks.py --out-dir bench/results/pilot \
  --sizes=4096,8192 --large-sizes=none --steps=3
python3 tools/make_plots.py --results bench/results/pilot \
  --out bench/results/pilot/figures
```

The plotter writes time, speedup and efficiency scaling figures, an optimization ladder, and
energy drift. By default the thread-scaling panels use the largest size measured at several
thread counts, and the size-scaling panels and ladder use the highest thread count. Pass `--size`,
`--ladder-size` or `--threads` to show a different measured configuration. Ladder labels give
the speedup against the best sequential kernel and the total gain against `seq`.
