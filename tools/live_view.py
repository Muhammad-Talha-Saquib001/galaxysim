"""Serve a local browser view of a running GalaxySim process."""

import argparse
import json
import os
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

from benchmark_panel import LocalBenchmark, published_results
from snapshot import read_snapshot


BODY_CHOICES = (6000, 12000, 25000, 50000, 100000)
DEFAULT_BODIES = BODY_CHOICES[0]
DISPLAY_STRIDE = 5
STEPS = 800
SAVE_EVERY = 5
COLLISION = ("--ic=galaxy-collision", "--dt=0.0125", "--eps=0.06", "--seed=42", "--separation=5")


def validate_bodies(bodies):
    if type(bodies) is not int or bodies not in BODY_CHOICES:
        raise ValueError("Choose one of the displayed body counts.")
    return bodies


def frame_from_snapshot(path):
    snapshot = read_snapshot(path)
    points = np.column_stack((snapshot.x[::DISPLAY_STRIDE], snapshot.y[::DISPLAY_STRIDE]))
    return {"step": snapshot.step, "time": snapshot.time, "points": np.round(points, 4).tolist()}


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


class Simulation:
    def __init__(self, binary, multi_workers):
        self.binary = binary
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
        self.latest = None
        self.frame = None
        self.error = None

    def is_running(self):
        with self.lock:
            return self.phase == "running"

    def start(self, workers, bodies=DEFAULT_BODIES):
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
            self.latest = self.frame = self.error = None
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

    def refresh_frame(self):
        if self.directory is None:
            return
        for path in sorted(Path(self.directory.name).glob("step-*.gsim"), reverse=True):
            if self.latest is not None and path <= self.latest:
                break
            try:
                frame = frame_from_snapshot(path)
            except (OSError, ValueError):
                # The simulator can still be writing the newest file.
                continue
            self.latest = path
            self.frame = frame
            break

    def state(self):
        with self.lock:
            self.refresh_frame()
            elapsed = (self.ended or time.monotonic()) - self.started if self.started else 0.0
            return {
                "phase": self.phase,
                "runId": self.run_id,
                "workers": self.workers,
                "workerChoices": self.worker_choices,
                "bodies": self.bodies,
                "bodyChoices": BODY_CHOICES,
                "steps": STEPS,
                "elapsed": round(elapsed, 3),
                "frame": self.frame,
                "error": self.error,
            }


class ViewerServer(ThreadingHTTPServer):
    def __init__(self, port, simulation, benchmark, source):
        super().__init__(("127.0.0.1", port), RequestHandler)
        self.simulation = simulation
        self.benchmark = benchmark
        self.workload_lock = threading.Lock()
        self.assets = {
            "/": ("text/html", source.with_suffix(".html").read_bytes()),
            "/viewer.css": ("text/css", source.with_suffix(".css").read_bytes()),
            "/simulation-panel.js": ("text/javascript", source.with_name("simulation_panel.js").read_bytes()),
            "/benchmark-panel.js": ("text/javascript", source.with_name("benchmark_panel.js").read_bytes()),
        }
        self.preview = initial_preview(simulation.binary)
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

    def do_GET(self):
        if not self.local_request():
            self.send_error(403)
        elif self.path in self.server.assets:
            content_type, data = self.server.assets[self.path]
            self.respond(200, data, content_type + "; charset=utf-8")
        elif self.path == "/preview":
            self.respond_json(200, {"frame": self.server.preview})
        elif self.path == "/state":
            self.respond_json(200, self.simulation_state())
        elif self.path == "/benchmarks/recorded":
            result = self.server.published
            self.respond_json(500 if "error" in result else 200, result)
        elif self.path == "/benchmarks/state":
            self.respond_json(200, self.benchmark_state())
        else:
            self.send_error(404)

    def do_POST(self):
        if not self.local_request():
            self.send_error(403)
            return
        if self.path not in ("/start", "/stop", "/benchmarks/start", "/benchmarks/stop"):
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
        state = self.benchmark_state() if self.path.startswith("/benchmarks/") else self.simulation_state()
        self.respond_json(200, state)

    def log_message(self, format, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin", type=Path, default=Path("build/native/galaxysim_cli"))
    parser.add_argument("--port", type=int, default=8765)
    max_workers = min(6, len(os.sched_getaffinity(0)))
    parser.add_argument("--multi-workers", type=int, default=max_workers)
    args = parser.parse_args()
    binary = args.bin.resolve()
    if not binary.is_file() or not os.access(binary, os.X_OK):
        parser.error(f"build the native simulator first or pass its path with --bin: {binary}")
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    if not 1 <= args.multi_workers <= len(os.sched_getaffinity(0)):
        parser.error("multi-workers must fit the available CPUs")

    simulation = Simulation(binary, args.multi_workers)
    benchmark = LocalBenchmark(binary.parent / "bench/galaxysim_bench", max_workers)
    try:
        with ViewerServer(args.port, simulation, benchmark, Path(__file__).resolve()) as server:
            print(f"GalaxySim live viewer at http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as exc:
        parser.exit(1, f"Could not serve the live viewer: {exc}\n")
    finally:
        benchmark.stop()
        simulation.close()


if __name__ == "__main__":
    main()
