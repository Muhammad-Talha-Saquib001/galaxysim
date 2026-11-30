# Usage guide

How to build GalaxySim, run simulations, make animations and reproduce the benchmark figures.
Commands run from the repository root on Linux or WSL2.

## Building

```sh
cmake --preset native
cmake --build --preset native
ctest --preset native
```

`native` adds `-march=native` and is the fastest build for the machine it runs on; the final
benchmarks used it. `release` is the portable equivalent. All presets and CMake options are
listed in [AGENTS.md](../AGENTS.md#build-and-test). Each preset builds into `build/<preset>/`.

Set the number of OpenMP threads at run time with `OMP_NUM_THREADS`. For repeatable timings,
also pin the threads:

```sh
export OMP_NUM_THREADS=12 OMP_PROC_BIND=spread OMP_PLACES=cores
```

## Running a simulation

`galaxysim_cli` sets up the bodies, integrates them and optionally writes energy diagnostics and
snapshots.

```sh
./build/native/galaxysim_cli --n=1000 --steps=100 --seed=42 --kernel=simd \
  --energy-every=10 --energy-out=build/demo/energy.csv \
  --snapshot-every=25 --out=build/demo/snapshots
```

| Option | Meaning | Default |
|---|---|---|
| `--ic=NAME` | Initial conditions: `plummer` or `galaxy-collision` | `plummer` |
| `--n=N` | Number of bodies | 1000 |
| `--steps=N` | Time steps; 0 writes only the initial state | 100 |
| `--dt=VALUE` | Time step | 0.01 |
| `--eps=VALUE` | Gravitational softening length | 0.01 |
| `--seed=N` | Random seed; the same seed gives the same initial state | 42 |
| `--kernel=NAME` | Force kernel; list them with `--list-kernels` | `seq` |
| `--energy-out=PATH` | Energy CSV, written at the first and last step | none |
| `--energy-every=N` | Also write energy every N steps | 0 |
| `--out=DIR` | Snapshot directory, written at the first and last step | none |
| `--snapshot-every=N` | Also write a snapshot every N steps | 0 |
| `--mass-ratio=VALUE` | Collision only: second galaxy's mass relative to the first | 1 |
| `--separation=VALUE` | Collision only: initial distance between the galaxies | 6 |
| `--inclination=DEG` | Collision only: tilt of the second disk, 0 to 180 degrees | 35 |

The energy CSV columns (kinetic, potential and total energy, relative drift, momentum, angular
momentum, virial ratio) and the snapshot format are described in
[ARCHITECTURE.md](ARCHITECTURE.md). `--help` prints the full option list.

## Galaxy collision animation

Install Python 3.10+ with NumPy and Matplotlib ([tools/requirements.txt](../tools/requirements.txt);
on Arch `python-numpy python-matplotlib`, on Ubuntu `python3-numpy python3-matplotlib`). MP4
output also needs `ffmpeg` with the `libx264` encoder.

Simulate 12,000 bodies in two equal-mass galaxies for 800 steps, then encode the snapshots:

```sh
OMP_NUM_THREADS=12 OMP_PROC_BIND=spread OMP_PLACES=cores \
  ./build/native/galaxysim_cli --ic=galaxy-collision --kernel=simd \
  --n=12000 --steps=800 --dt=0.0125 --eps=0.06 --seed=42 --separation=5 \
  --snapshot-every=4 --out=build/demo/collision-snapshots \
  --energy-every=80 --energy-out=build/demo/collision-energy.csv
python3 tools/animate.py build/demo/collision-snapshots --split-index=6000 \
  --title="Galaxy collision" --out=build/demo/galaxy-collision.mp4
```

The simulation takes about 20 seconds on 12 threads of a Ryzen 5 5600X.

- `--split-index=6000` colours the two galaxies by their original membership (the first 6,000
  bodies belong to the first galaxy).
- An output name ending in `.gif` makes a GIF instead of an MP4.
- `--plane=xz` or `--plane=yz` changes the projection.
- Use a fresh snapshot directory when you change the body count or output interval.

For still images, `tools/view_snapshot.py <file>` plots one snapshot, and `tools/montage.py`
places several side by side. The README image was made with:

```sh
python3 tools/montage.py build/demo/collision-snapshots --split-index=6000 \
  --steps=0,300,500,800 --title="Two-galaxy collision" --out=docs/media/collision.png
```

It needs snapshots at those steps, for example from the collision run above with
`--snapshot-every=20`.

## Live viewer

Start the viewer from the repository folder (or by its full path from anywhere):

```sh
./galaxysim
```

It prints the address, whether live runs are available and how many saved runs it found.
Open <http://127.0.0.1:8765/> and pick **Live run** or **Saved runs** at the top of the
settings panel. To finish, select **Shut down** in the page header (or press Ctrl+C in the
terminal); either way any run in progress stops and the terminal returns to the prompt. `./galaxysim --help` lists the options below. (`python3 tools/live_view.py` does
the same.)

For a live run, choose 6,000, 12,000, 25,000, 50,000 or 100,000 bodies
and a CPU worker count, then press **Start simulation**. The `n3_simd` kernel computes
every body. The plot shows one in five bodies and moves smoothly between the snapshots
saved every five steps. Larger collisions take longer to update. **Stop** ends the run.
The plot opens with a preview of the initial conditions.

- **Measured speed**: time per step, steps per second, pair interactions per second and time
  remaining, worked out from when each snapshot file is finished, with a sparkline of the
  run. It only observes the simulator; compare one worker with several to see the speedup.
- **View**: **Centre** (C, on by default) keeps the collision in the middle of the view,
  including while zooming; dragging or the arrow keys pan and turn it off, and **Reset view**
  (R) turns it back on. Scroll or use the buttons to zoom. **3D** (O, or Shift-drag) rotates the view to show the
  tilted disk. **Trails** (T) leaves faint motion trails, **Stars** hides the background, and
  **Colour → Speed** colours bodies from slow (blue) to fast (orange). **Full screen** (F)
  fills the screen; Space starts or stops.
- **Replay**: after a run finishes or stops, the timeline replays or scrubs through its
  snapshots at 0.5× to 16×, without running the simulation again. A new run replaces them.
  **Even frames** plays every saved frame at a steady rate; **As computed** plays them at the
  pace they were written during the run, so a slower run also replays more slowly.
- **Saved runs**: **Save this run** keeps a finished or stopped run in `bench/recordings/`
  (git-ignored): the drawn sample of bodies for every saved step, plus its measured speed,
  CPU and date. About 3 MB at 6,000 bodies, 13 MB at 25,000 and 52 MB at 100,000. Choose
  **Saved runs** to replay one; nothing is computed. Copy the folder to another computer to
  present there: the viewer starts without a simulator build, opens on the saved runs and
  only disables live runs. `--recordings DIR` uses another folder.
- **Compare**: in **Saved runs**, choose a second run under **Compare with** to show both side
  by side, each centred in its half. **Replay** plays both as computed on one clock, so a run
  on six workers finishes while the same run on one worker is still going; each half shows
  its clock and then how long it took. Record the same body count with 1 and with 6 workers
  to show the speedup without computing anything.

The **Benchmarks** tab explains the recorded Ryzen 5 5600X campaign for any reader. Pick a
body count at the top; four cards give the fastest step, the speedup over the best
single-core code, the total gain over the plain loop and how fully the six cores were used.
**How to read these results** defines a step, a method, a worker, speedup and efficiency.
Methods are named in plain words (for example "Pair once + buffers + vectors") with the code
name (`n3_simd`) underneath, and coloured by family. Four tabs follow:

- **Overview**: **Race one step** replays one recorded step of every method at that size,
  slowed so the slowest takes 8 seconds; below it, every method fastest first.
- **Adding workers**: speedup against workers for the methods you pick, with the six-core
  line marked, a table with efficiency, and short findings worked out from the data. Switch
  **Compare with** to measure against the same method on one worker instead.
- **Problem size**: the same methods from 25,000 to 200,000 bodies on 12 workers, showing
  where a different method becomes fastest and how the time grows with the square of N.
- **This computer**: times `n3_simd` at the selected body count with one through six workers,
  limited by the available CPUs, using the median of three single-step timings per worker
  count after warm-up. At 25,000, 50,000 and 100,000 bodies the recorded curve is drawn
  dashed beside it, both against their own one-worker time.
It requires the `galaxysim_bench` target in the same build as `galaxysim_cli`.
The viewer runs one workload at a time and keeps local results until the next
benchmark or viewer restart.

| Option | Meaning | Default |
|---|---|---|
| `--bin PATH` | Simulator for live runs; without it only saved runs play | `build/native/galaxysim_cli` |
| `--recordings DIR` | Folder for saved runs | `bench/recordings` |
| `--port N` | Local port | 8765 |
| `--multi-workers N` | Thread count for the multi-worker run | min(6, available CPUs) |

## Benchmarks and figures

The committed results can be turned back into every figure in the report:

```sh
python3 tools/make_plots.py --results docs/results/ryzen5600x-final \
  --out build/demo/figures --ladder-size 100000
```

This writes the time, speedup and efficiency plots, the optimization ladder, the energy
drift plot and the report's three-panel scaling figure (`scaling-summary.png`; choose its
kernels with `--summary-kernels`). Without `--ladder-size`, the ladder uses the largest
measured size.

To check that the parallel kernels reproduce the sequential result at 100,000 bodies, build
the `release` preset and run:

```sh
python3 tools/check_agreement.py --out-dir bench/results/agreement
```

It runs `seq` on one thread, `n3_simd` on six and every parallel kernel on twelve, compares
the snapshots after one step and exits with status 1 if any error exceeds `--tol` (default
1e-10). It takes a few minutes. [Committed result](results/ryzen5600x-agreement/)

To measure your own machine, run the campaign with a native build. The full campaign takes
about 3.5 hours on a 6-core CPU, saves after every configuration and resumes where it stopped:

```sh
python3 tools/run_benchmarks.py --out-dir bench/results/my-machine --dry-run
python3 tools/run_benchmarks.py --out-dir bench/results/my-machine
```

`--dry-run` prints the planned configurations without running them. Options, smaller pilot runs
and the measurement method are in the [benchmark runner guide](../bench/README.md) and
[BENCHMARKING.md](BENCHMARKING.md).

The OpenMP scheduling study takes about 12 minutes at 25,000 bodies:

```sh
python3 tools/scheduling_study.py --out-dir bench/results/scheduling --n 25000 --threads 6,12
```
