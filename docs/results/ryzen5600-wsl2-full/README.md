# Ryzen 5 5600 WSL2 full-scale campaign

> **Superseded.** This checkpoint belongs to the original 316-configuration plan, measured before
> `-fno-math-errno` applied to every kernel. The final results come from the two-tier campaign
> (decisions 26 and 30 in [DECISIONS.md](../../DECISIONS.md)). Do not resume this directory.

This checkpoint contains 2 of 316 configurations. Both are single-threaded baselines
at 25,000 bodies, using ten timed steps, one warm-up and five repeats with seed 42.
The median step took 1.001 s for `seq` and 0.695 s for `seq_n3`. The parallel sweep
and the 50k, 100k and 200k matrices were never run.

- [Machine and run settings](campaign.json)
- [Raw benchmark timings](benchmarks.csv)
- [Sequential energy trace](energy-seq.csv)
- [SIMD energy trace](energy-simd.csv)
