"""Serve a local browser view of a running GalaxySim process."""

import argparse
import json
import os
import re
import signal
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import numpy as np

from benchmark_panel import LocalBenchmark, published_results
from snapshot import read_snapshot


BODY_CHOICES = (6000, 12000, 25000, 50000, 100000)
DEFAULT_BODIES = BODY_CHOICES[0]
DISPLAY_STRIDE = 5
STEPS = 800
SAVE_EVERY = 5
DT = 0.0125
COLLISION = ("--ic=galaxy-collision", f"--dt={DT}", "--eps=0.06", "--seed=42", "--separation=5")
SNAPSHOT_HEADER_BYTES = 36
RATE_WINDOW = 6
RATE_HISTORY = 30
RECORDING_ID = re.compile(r"^[0-9a-z-]{1,64}$")


def validate_bodies(bodies):
    if type(bodies) is not int or bodies not in BODY_CHOICES:
        raise ValueError("Choose one of the displayed body counts.")
    return bodies


def frame_from_snapshot(path):
    """Every DISPLAY_STRIDE-th body: position (x, y, z) and speed, for drawing only."""
    snapshot = read_snapshot(path)
    sample = slice(None, None, DISPLAY_STRIDE)
    points = np.column_stack((snapshot.x[sample], snapshot.y[sample], snapshot.z[sample]))
    speed = np.sqrt(snapshot.vx[sample] ** 2 + snapshot.vy[sample] ** 2 + snapshot.vz[sample] ** 2)
    return {"step": snapshot.step, "time": snapshot.time, "points": np.round(points, 4).tolist(),
            "speed": np.round(speed, 3).tolist()}


def snapshot_complete(path, bodies):
    """True once the simulator has written the whole file, in either precision."""
    size = path.stat().st_size
    return any(size == SNAPSHOT_HEADER_BYTES + 7 * bodies * width for width in (4, 8))


def wall_times(marks):
    """Seconds from the first snapshot to each later one, in step order."""
    steps = sorted(marks)
    return [round(marks[step] - marks[steps[0]], 4) for step in steps] if steps else []


def measure_rate(marks, bodies, running):
    """Time per step from when each snapshot file was finished. It only observes the run."""
    # The first interval also contains the initial force evaluation, so it is left out.
    points = sorted((step, written) for step, written in marks.items() if step > 0)
    if len(points) < 2:
        return None
    intervals = [(later[1] - earlier[1]) / (later[0] - earlier[0])
                 for earlier, later in zip(points, points[1:])]
    window = points[-RATE_WINDOW:]
    seconds = (window[-1][1] - window[0][1]) / (window[-1][0] - window[0][0])
    if seconds <= 0:
        return None
    return {
        "msPerStep": round(seconds * 1000, 3),
        "stepsPerSecond": round(1 / seconds, 3),
        "interactionsPerSecond": round(bodies * (bodies - 1) / seconds),
        "remainingSeconds": round((STEPS - points[-1][0]) * seconds, 1) if running else None,
        "history": [round(value * 1000, 3) for value in intervals[-RATE_HISTORY:]],
    }


def initial_preview(binary):
    try:
        with tempfile.TemporaryDirectory(prefix="galaxysim-preview-") as folder:
            subprocess.run(
                [str(binary), *COLLISION, "--kernel=zero", f"--n={DEFAULT_BODIES}", "--steps=0",
                 f"--out={folder}"],
                env=dict(os.environ, OMP_NUM_THREADS="1", OMP_THREAD_LIMIT="1"),
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                timeout=5, check=True,
            )
            return frame_from_snapshot(Path(folder) / "step-00000000.gsim")
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def cpu_model():
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return "Unknown CPU"


def git_commit(folder):
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=folder, text=True,
                                       stderr=subprocess.DEVNULL, timeout=5).strip()
    except (OSError, subprocess.SubprocessError):
        return None


class Recordings:
    """Saved runs: the sampled frames the viewer draws, replayable without the simulator."""

    def __init__(self, folder, repository):
        self.folder = folder
        self.repository = repository
        self.lock = threading.Lock()
        self.loaded_id = None
        self.loaded = None

    def list(self):
        found = []
        for path in sorted(self.folder.glob("*.json"), reverse=True):
            if not RECORDING_ID.match(path.stem) or not path.with_suffix(".npz").is_file():
                continue
            try:
                found.append(json.loads(path.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                continue
        return found

    def save(self, simulation):
        snapshot = simulation.saved_run()
        frames = [frame_from_snapshot(path) for path in snapshot["paths"]]
        stamp = time.strftime("%Y%m%d-%H%M%S")
        recording_id = f"{snapshot['bodies']}-{snapshot['workers']}w-{stamp}"
        meta = {
            "id": recording_id,
            "bodies": snapshot["bodies"],
            "workers": snapshot["workers"],
            "kernel": "n3_simd",
            "steps": STEPS,
            "lastStep": frames[-1]["step"],
            "complete": snapshot["complete"],
            "saveEvery": SAVE_EVERY,
            "elapsed": snapshot["elapsed"],
            "rate": snapshot["rate"],
            "wall": snapshot["wall"],
            "cpu": cpu_model(),
            "date": time.strftime("%Y-%m-%d %H:%M"),
            "commit": git_commit(self.repository),
            "settings": list(COLLISION),
        }
        self.folder.mkdir(parents=True, exist_ok=True)
        data = self.folder / f"{recording_id}.npz"
        np.savez(data,
                 steps=np.array([frame["step"] for frame in frames], dtype=np.int32),
                 times=np.array([frame["time"] for frame in frames], dtype=np.float64),
                 xyz=np.array([frame["points"] for frame in frames], dtype=np.float32),
                 speed=np.array([frame["speed"] for frame in frames], dtype=np.float32))
        # The JSON is written last, so a listed recording always has its data.
        (self.folder / f"{recording_id}.json").write_text(json.dumps(meta, indent=2) + "\n",
                                                         encoding="utf-8")
        return meta

    def frame(self, recording_id, step):
        if not RECORDING_ID.match(recording_id):
            raise ValueError("Unknown recording.")
        path = self.folder / f"{recording_id}.npz"
        with self.lock:
            if self.loaded_id != recording_id:
                if not path.is_file() or not path.with_suffix(".json").is_file():
                    raise LookupError("That recording does not exist.")
                with np.load(path) as data:
                    self.loaded = {name: data[name] for name in ("steps", "times", "xyz", "speed")}
                self.loaded_id = recording_id
            matches = np.flatnonzero(self.loaded["steps"] == step)
            if not matches.size:
                raise LookupError("That step is not in the recording.")
            index = int(matches[0])
            return {"recording": recording_id, "frame": {
                "step": step,
                "time": float(self.loaded["times"][index]),
                "points": np.round(self.loaded["xyz"][index].astype(np.float64), 4).tolist(),
                "speed": np.round(self.loaded["speed"][index].astype(np.float64), 3).tolist(),
            }}


class Simulation:
    def __init__(self, binary, multi_workers):
        self.binary = binary
        self.available = binary.is_file() and os.access(binary, os.X_OK)
        self.worker_choices = sorted({1, multi_workers})
        self.lock = threading.Lock()
        self.process = None
        self.directory = None
        self.phase = "ready"
        self.workers = None
        self.bodies = DEFAULT_BODIES
        self.run_id = 0
        self.started = None
        self.ended = None
        self.marks = {}
        self.error = None

    def is_running(self):
        with self.lock:
            return self.phase == "running"

    def start(self, workers, bodies=DEFAULT_BODIES):
        if not self.available:
            raise RuntimeError("Build the native preset to simulate live; saved runs still work.")
        if type(workers) is not int or workers not in self.worker_choices:
            raise ValueError("Choose one of the displayed worker counts.")
        validate_bodies(bodies)

        with self.lock:
            if self.phase == "running":
                raise RuntimeError("Stop the current run before starting another one.")
            if self.directory is not None:
                self.directory.cleanup()

            self.directory = tempfile.TemporaryDirectory(prefix="galaxysim-live-")
            folder = Path(self.directory.name)
            self.started = time.monotonic()
            self.ended = None
            self.workers = workers
            self.bodies = bodies
            self.run_id += 1
            self.marks = {}
            self.error = None
            env = dict(os.environ, OMP_NUM_THREADS=str(workers), OMP_THREAD_LIMIT=str(workers),
                       OMP_DYNAMIC="FALSE", OMP_PROC_BIND="spread", OMP_PLACES="cores")
            try:
                with (folder / "run.log").open("wb") as log:
                    self.process = subprocess.Popen(
                        [str(self.binary), *COLLISION, "--kernel=n3_simd",
                         f"--n={bodies}", f"--steps={STEPS}", f"--snapshot-every={SAVE_EVERY}",
                         f"--out={folder}"],
                        stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, env=env,
                    )
            except OSError as exc:
                self.phase = "error"
                self.ended = time.monotonic()
                self.error = f"Could not start GalaxySim. {exc}"
                return
            self.phase = "running"
            threading.Thread(target=self.wait_for_exit, args=(self.process, folder),
                             daemon=True).start()

    def wait_for_exit(self, process, folder):
        exit_code = process.wait()
        finished_at = time.monotonic()
        with self.lock:
            if self.process is process and self.phase == "running":
                self.ended = finished_at
                self.phase = "error" if exit_code else "finished"
                if exit_code:
                    self.error = (folder / "run.log").read_text(errors="replace").strip()[-500:]

    def stop(self):
        with self.lock:
            if self.phase != "running":
                return
            self.process.terminate()
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
            self.phase = "stopped"
            self.ended = time.monotonic()

    def close(self):
        self.stop()
        with self.lock:
            if self.directory is not None:
                self.directory.cleanup()

    def refresh_marks(self):
        """Record when each new snapshot was finished, from the file's modification time."""
        if self.directory is None:
            return
        for path in Path(self.directory.name).glob("step-*.gsim"):
            step = int(path.stem.removeprefix("step-"))
            if step in self.marks:
                continue
            try:
                # The simulator can still be writing the newest file.
                if snapshot_complete(path, self.bodies):
                    self.marks[step] = path.stat().st_mtime_ns / 1e9
            except (OSError, ValueError):
                continue

    def saved_run(self):
        """The finished or stopped run's snapshot files and measurements, for saving."""
        with self.lock:
            if self.phase == "running":
                raise RuntimeError("Wait for the run to finish or stop it before saving.")
            self.refresh_marks()
            if self.directory is None or len(self.marks) < 2:
                raise RuntimeError("There is no run with saved frames to keep.")
            folder = Path(self.directory.name)
            steps = sorted(self.marks)
            return {
                "paths": [folder / f"step-{step:08d}.gsim" for step in steps],
                "bodies": self.bodies,
                "workers": self.workers,
                "complete": self.phase == "finished",
                "elapsed": round((self.ended or time.monotonic()) - self.started, 3),
                "rate": measure_rate(self.marks, self.bodies, False),
                "wall": wall_times(self.marks),
            }

    def frame(self, step):
        """One finished snapshot of the current run, sampled for drawing."""
        with self.lock:
            self.refresh_marks()
            if step not in self.marks:
                raise LookupError("That step is not available in the current run.")
            path = Path(self.directory.name) / f"step-{step:08d}.gsim"
            run_id = self.run_id
        return {"runId": run_id, "frame": frame_from_snapshot(path)}

    def state(self):
        with self.lock:
            self.refresh_marks()
            elapsed = (self.ended or time.monotonic()) - self.started if self.started else 0.0
            latest = max(self.marks, default=None)
            return {
                "phase": self.phase,
                "runId": self.run_id,
                "liveAvailable": self.available,
                "workers": self.workers,
                "workerChoices": self.worker_choices,
                "bodies": self.bodies,
                "bodyChoices": BODY_CHOICES,
                "steps": STEPS,
                "elapsed": round(elapsed, 3),
                "frame": None if latest is None else {"step": latest, "time": round(latest * DT, 4)},
                "saveEvery": SAVE_EVERY,
                "rate": measure_rate(self.marks, self.bodies, self.phase == "running"),
                "wall": None if self.phase == "running" else wall_times(self.marks),
                "error": self.error,
            }


class ViewerServer(ThreadingHTTPServer):
    def __init__(self, port, simulation, benchmark, recordings, source):
        super().__init__(("127.0.0.1", port), RequestHandler)
        self.simulation = simulation
        self.benchmark = benchmark
        self.recordings = recordings
        self.closed_from_page = False
        self.workload_lock = threading.Lock()
        self.assets = {
            "/": ("text/html", source.with_suffix(".html").read_bytes()),
            "/viewer.css": ("text/css", source.with_suffix(".css").read_bytes()),
            "/simulation-panel.js": ("text/javascript", source.with_name("simulation_panel.js").read_bytes()),
            "/benchmark-panel.js": ("text/javascript", source.with_name("benchmark_panel.js").read_bytes()),
        }
        self.preview = initial_preview(simulation.binary) if simulation.available else None
        if self.preview is None:
            # Without the simulator, the newest saved run's first frame is the preview.
            saved = recordings.list()
            if saved:
                try:
                    self.preview = recordings.frame(saved[0]["id"], 0)["frame"]
                except (LookupError, OSError, ValueError):
                    self.preview = None
        self.published = published_results(
            source.parents[1] / "docs/results/ryzen5600x-final/benchmarks.csv"
        )
        self.local_hosts = {f"127.0.0.1:{self.server_port}", f"localhost:{self.server_port}"}


class RequestHandler(BaseHTTPRequestHandler):
    def local_request(self):
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        return host in self.server.local_hosts and (origin is None or origin == f"http://{host}")

    def respond(self, status, data, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; connect-src 'self'; style-src 'self'; "
                         "script-src 'self'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(data)

    def respond_json(self, status, data):
        self.respond(status, json.dumps(data, allow_nan=False).encode(), "application/json")

    def simulation_state(self):
        state = self.server.simulation.state()
        state["benchmarkRunning"] = self.server.benchmark.is_running()
        return state

    def benchmark_state(self):
        state = self.server.benchmark.state()
        state["simulationRunning"] = self.server.simulation.is_running()
        state["bodyChoices"] = BODY_CHOICES
        return state

    def frame_request(self, query):
        fields = parse_qs(query)
        values = fields.get("step", [])
        recording = fields.get("recording", [])
        if len(values) != 1 or not values[0].isdigit():
            self.respond_json(400, {"error": "Expected one whole-number step."})
            return
        step = int(values[0])
        if step > STEPS or step % SAVE_EVERY:
            self.respond_json(400, {"error": f"Steps are saved every {SAVE_EVERY} up to {STEPS}."})
            return
        try:
            if len(recording) > 1:
                raise ValueError("Expected one recording.")
            if recording:
                self.respond_json(200, self.server.recordings.frame(recording[0], step))
            else:
                self.respond_json(200, self.server.simulation.frame(step))
        except ValueError as exc:
            self.respond_json(400, {"error": str(exc)})
        except LookupError as exc:
            self.respond_json(404, {"error": str(exc)})
        except OSError:
            self.respond_json(409, {"error": "That frame could not be read yet. Try again."})

    def do_GET(self):
        url = urlsplit(self.path)
        if not self.local_request():
            self.send_error(403)
        elif self.path in self.server.assets:
            content_type, data = self.server.assets[self.path]
            self.respond(200, data, content_type + "; charset=utf-8")
        elif url.path == "/frame":
            self.frame_request(url.query)
        elif self.path == "/preview":
            self.respond_json(200, {"frame": self.server.preview})
        elif self.path == "/state":
            self.respond_json(200, self.simulation_state())
        elif self.path == "/benchmarks/recorded":
            result = self.server.published
            self.respond_json(500 if "error" in result else 200, result)
        elif self.path == "/recordings":
            self.respond_json(200, {"recordings": self.server.recordings.list()})
        elif self.path == "/benchmarks/state":
            self.respond_json(200, self.benchmark_state())
        else:
            self.send_error(404)

    def do_POST(self):
        if not self.local_request():
            self.send_error(403)
            return
        if self.path not in ("/start", "/stop", "/benchmarks/start", "/benchmarks/stop",
                             "/recordings/save", "/shutdown"):
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 256 or self.headers.get_content_type() != "application/json":
                raise ValueError("Expected a small JSON request.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Expected a JSON object.")
            with self.server.workload_lock:
                if self.path == "/start":
                    if self.server.benchmark.is_running():
                        raise RuntimeError("Stop the local benchmark before starting a simulation.")
                    self.server.simulation.start(
                        data.get("workers"), data.get("bodies", DEFAULT_BODIES)
                    )
                elif self.path == "/stop":
                    self.server.simulation.stop()
                elif self.path == "/shutdown":
                    self.respond_json(200, {"closed": True})
                    # serve_forever() returns once the request ends; main() then stops any run.
                    self.server.closed_from_page = True
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                    return
                elif self.path == "/recordings/save":
                    saved = self.server.recordings.save(self.server.simulation)
                    self.respond_json(200, {"saved": saved,
                                            "recordings": self.server.recordings.list()})
                    return
                elif self.path == "/benchmarks/start":
                    if self.server.simulation.is_running():
                        raise RuntimeError("Stop the simulation before running a local benchmark.")
                    self.server.benchmark.start(validate_bodies(data.get("bodies")))
                else:
                    self.server.benchmark.stop()
        except ValueError as exc:
            self.respond_json(400, {"error": str(exc)})
            return
        except RuntimeError as exc:
            self.respond_json(409, {"error": str(exc)})
            return
        except OSError as exc:
            self.respond_json(500, {"error": f"Could not save the run. {exc}"})
            return
        state = self.benchmark_state() if self.path.startswith("/benchmarks/") else self.simulation_state()
        self.respond_json(200, state)

    def log_message(self, format, *args):
        pass


def main(prog=None):
    repository = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(prog=prog, description="Start the GalaxySim viewer: run a "
                                     "galaxy collision live, replay saved runs and compare benchmarks.")
    parser.add_argument("--bin", type=Path, default=repository / "build/native/galaxysim_cli",
                        help="Simulator to run live (default: build/native/galaxysim_cli)")
    parser.add_argument("--port", type=int, default=8765, help="Local port (default: 8765)")
    max_workers = min(6, len(os.sched_getaffinity(0)))
    parser.add_argument("--multi-workers", type=int, default=max_workers,
                        help=f"Largest worker count offered for live runs (default: {max_workers})")
    parser.add_argument("--recordings", type=Path, default=repository / "bench/recordings",
                        help="Folder for saved runs (default: bench/recordings)")
    args = parser.parse_args()
    binary = args.bin.resolve()
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    if not 1 <= args.multi_workers <= len(os.sched_getaffinity(0)):
        parser.error("multi-workers must fit the available CPUs")

    # Ctrl+C and a plain kill both end the viewer cleanly, even when started from a script.
    def stop_viewer(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGINT, stop_viewer)
    signal.signal(signal.SIGTERM, stop_viewer)

    simulation = Simulation(binary, args.multi_workers)
    benchmark = LocalBenchmark(binary.parent / "bench/galaxysim_bench", max_workers)
    recordings = Recordings(args.recordings.resolve(), repository)
    try:
        with ViewerServer(args.port, simulation, benchmark, recordings, Path(__file__).resolve()) as server:
            saved = len(recordings.list())
            live = (f"on ({binary})" if simulation.available
                    else f"off, no simulator at {binary} (build the native preset)")
            print(f"GalaxySim viewer   http://127.0.0.1:{server.server_port}/\n"
                  f"  Live runs        {live}\n"
                  f"  Saved runs       {saved} in {recordings.folder}\n"
                  f"Stop it with Shut down in the page, or Ctrl+C here.", flush=True)
            server.serve_forever()
            if server.closed_from_page:
                print("GalaxySim viewer stopped from the page.", flush=True)
    except KeyboardInterrupt:
        print("\nGalaxySim viewer stopped.", flush=True)
    except OSError as exc:
        parser.exit(1, f"Could not start the viewer on port {args.port}: {exc}\n")
    finally:
        benchmark.stop()
        simulation.close()


if __name__ == "__main__":
    main()
