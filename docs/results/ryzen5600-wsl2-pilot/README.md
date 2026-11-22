# Ryzen 5 5600 WSL2 pilot

> **Historical.** Measured before `-fno-math-errno` applied to every kernel (decision 26 in
> [DECISIONS.md](../../DECISIONS.md)), on a different machine from the final campaign. The
> report uses [ryzen5600x-final/](../ryzen5600x-final/).

This local pilot exercises all nine production kernels at 4,096 and 8,192 bodies. It uses one
thread for each sequential baseline and 1, 2, 4, 6 and 12 threads for each parallel kernel.
Each configuration measures three integration steps after one warm-up, with five repeats
and the same seeded Plummer sphere. Use the report campaign for the 25k–200k measurements.

The test machine has an AMD Ryzen 5 5600 with 6 cores and 12 logical CPUs, 192 KiB total L1 data
cache, 3 MiB L2 and 32 MiB L3, and 16 GiB host RAM (7.72 GiB visible to Ubuntu WSL2).
The native double-precision build uses GCC 15.2.0. The CSV records the compiler flags and Git
state, and the manifest records the executable hashes and CPU placement.

- [Machine and run settings](campaign.json)
- [Raw benchmark timings](benchmarks.csv)
- [Sequential energy trace](energy-seq.csv)
- [SIMD energy trace](energy-simd.csv)
- [Hardware counter measurements](perf-stat.csv)
- [SIMD working-set measurements through 200,000 bodies](perf-size.csv)
- [Profiling notes](../../PROFILING.md)

Regenerate the five figures from the repository root.

```sh
python3 tools/make_plots.py --results docs/results/ryzen5600-wsl2-pilot \
  --out bench/results/sprint5-pilot-ryzen5600/figures
```
