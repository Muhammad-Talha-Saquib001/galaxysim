# galaxysim

GalaxySim is a gravitational N-body simulator in C11 and OpenMP. It runs a Plummer star
cluster or a two-galaxy collision and writes snapshots for plotting and animation.

Every body attracts every other body, so a time step costs O(N²) pair interactions. The project
measures the effect of OpenMP threading, Newton's third law, cache tiling and SIMD against
sequential references.

## Benchmark results

![Optimization ladder at 100,000 bodies. n3_simd leads at 1.161 s per step on 12 threads, 7.29 times faster than the fastest sequential kernel and 13.1 times faster than seq.](docs/results/ryzen5600x-final/optimization-ladder-100k.png)

The final campaign ran eleven kernels at 25k–200k bodies on a Ryzen 5 5600X (6 cores, 12
threads). At 100,000 bodies, `n3_simd` took 1.161 s per step on 12 threads: 7.29× faster than
the best sequential kernel (`seq_simd`) and 13.1× faster than the plain `seq` loop. At 200,000
bodies `tiled_simd` leads, because the pair-once kernels' per-thread buffers outgrow the L3
cache. [Final results](docs/results/ryzen5600x-final/) · [Report](docs/REPORT.md)

## Build and test

Requires CMake >= 3.20, Ninja and GCC with OpenMP >= 4.5 (Linux or WSL2).

```sh
cmake --preset release
cmake --build --preset release
ctest --preset release
./build/release/galaxysim_cli --n=200 --steps=10 --kernel=seq
```

Set the thread count with `OMP_NUM_THREADS`. Other presets (`debug`, `asan`, `native`, `ci`) are
described in [AGENTS.md](AGENTS.md#build-and-test).

To save diagnostics and snapshots from a seeded run, use

```sh
OMP_NUM_THREADS=1 ./build/release/galaxysim_cli --n=1000 --steps=100 --seed=42 \
  --energy-every=10 --energy-out=build/energy.csv --snapshot-every=25 --out=build/snapshots
```

Use `--help` for defaults and `--list-kernels` to see the available force methods.

## Galaxy collision demo

Install Python 3.10+, NumPy and Matplotlib from [tools/requirements.txt](tools/requirements.txt).
On Ubuntu or WSL2, the packages are `python3-numpy` and `python3-matplotlib`. Install `ffmpeg`
with the H.264 encoder `libx264` for MP4 output.

Generate 201 snapshots of a 12,000-body, equal-mass collision and encode them to an MP4.

```sh
cmake --preset native
cmake --build --preset native
mkdir -p build/sprint6
OMP_NUM_THREADS=12 OMP_PROC_BIND=spread OMP_PLACES=cores \
  ./build/native/galaxysim_cli --ic=galaxy-collision --kernel=simd \
  --n=12000 --steps=800 --dt=0.0125 --eps=0.06 --seed=42 --separation=5 \
  --snapshot-every=4 --out=build/sprint6/collision-snapshots \
  --energy-every=80 --energy-out=build/sprint6/collision-demo-energy.csv
python3 tools/animate.py build/sprint6/collision-snapshots --split-index=6000 \
  --title="Galaxy collision" --out=build/sprint6/galaxy-collision.mp4
```

Set `OMP_NUM_THREADS` to suit your CPU. Use a fresh snapshot directory when changing the
size or output interval. Set an output name ending in `.gif` to create a GIF with Matplotlib's
Pillow writer. Use `--plane=xz` or `--plane=yz` to change the projection. `--split-index`
colors the two galaxies by their original membership. For a single image, run
`python3 tools/view_snapshot.py` with a snapshot file.

## Watch a live run

After building the native simulator and installing NumPy, start the local viewer from the
repository root on Linux or WSL2.

```sh
python3 tools/live_view.py
```

Open [the local viewer](http://127.0.0.1:8765/), choose a CPU worker count and start the
simulation. Both worker counts use the same 6,000-body collision and the same SIMD kernel.
The browser samples positions as the solver produces them. Use Stop to end the current run
or Ctrl+C in the terminal to close the viewer.

## Reproduce the figures

```sh
python3 tools/make_plots.py --results docs/results/ryzen5600x-final \
  --out build/sprint6/figures --ladder-size 100000
```

The command makes the optimization ladder, time, speedup, efficiency and energy figures.
For fresh measurements or to resume a campaign, use the [benchmark runner guide](bench/README.md).

## Documentation

| Document | Contents |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup, picking up work, branches, pull requests |
| [AGENTS.md](AGENTS.md) | Rules for developers and AI coding tools: build, layout, coding, testing |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Sprints, schedule, status and owners |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Spec for each feature branch |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Data layout, kernel interface, physics, file formats |
| [docs/VALIDATION.md](docs/VALIDATION.md) | How correctness is tested |
| [docs/BENCHMARKING.md](docs/BENCHMARKING.md) | How performance is measured |
| [docs/PROFILING.md](docs/PROFILING.md) | Local hardware counters and scaling analysis |
| [docs/REPORT.md](docs/REPORT.md) | Course report draft and results |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Design decisions and their reasons |

## Team

Muhammad Talha Saquib, Muhammad Ibrahim Kazmi, Muhammad Burhan Farooq. Parallel and Distributed
Computing course project.

## License

[MIT](LICENSE)
