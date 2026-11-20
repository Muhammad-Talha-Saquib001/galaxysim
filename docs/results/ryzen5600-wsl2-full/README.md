# Ryzen 5 5600 WSL2 full-scale campaign

This checkpoint contains 2 of 316 configurations. Both are single-threaded baselines
at 25,000 bodies, using ten timed steps, one warm-up and five repeats with seed 42.
The median step took 1.001 s for `seq` and 0.695 s for `seq_n3`. The parallel sweep
and the 50k, 100k and 200k matrices are pending.

- [Machine and run settings](campaign.json)
- [Raw benchmark timings](benchmarks.csv)
- [Sequential energy trace](energy-seq.csv)
- [SIMD energy trace](energy-simd.csv)

The local working campaign is `bench/results/sprint5-full-ryzen5600/`. Resume with the
same native build and machine. See the [runner commands](../../../bench/README.md#sprint-5-campaign-and-figures).
