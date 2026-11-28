"""Load published timings and run a short local OpenMP scaling sweep."""

import csv
import io
import os
import subprocess
import threading

from campaign_data import KERNELS, csv_rows, index_timings, read_csv
from run_benchmarks import AFFINITY, TIMING_DEFAULTS


LOCAL_KERNEL = "n3_simd"
LOCAL_TIMING = dict(TIMING_DEFAULTS, steps=1)


def published_results(path):
    try:
        _, rows = read_csv(path)
        timings = index_timings(rows)
        if not rows:
            raise ValueError("The results file has no timings.")
        return {
            "cpu": rows[0]["cpu_model"],
            "initialCondition": rows[0].get("initial_condition", "plummer"),
            "repeats": int(rows[0]["repeats"]),
            "steps": int(rows[0]["steps"]),
            "kernels": [kernel for kernel in KERNELS if any(key[1] == kernel for key in timings)],
            "rows": [
                {"bodies": bodies, "kernel": kernel, "workers": workers, "seconds": seconds}
                for (bodies, kernel, workers), seconds in sorted(timings.items())
            ],
        }
    except (OSError, ValueError, KeyError, csv.Error) as exc:
        return {"error": f"Could not load the recorded benchmark results. {exc}"}


class LocalBenchmark:
    def __init__(self, binary, max_workers):
        self.binary = binary
        self.max_workers = max_workers
        self.lock = threading.Lock()
        self.phase = "ready"
        self.run_id = 0
        self.bodies = None
        self.worker = None
        self.process = None
        self.rows = []
        self.error = None

    def available(self):
        return self.binary.is_file() and os.access(self.binary, os.X_OK)

    def is_running(self):
        with self.lock:
            return self.phase == "running"

    def state(self):
        with self.lock:
            return {
                "phase": self.phase,
                "available": self.available(),
                "bodies": self.bodies,
                "worker": self.worker,
                "maxWorkers": self.max_workers,
                "kernel": LOCAL_KERNEL,
                "repeats": LOCAL_TIMING["repeats"],
                "steps": LOCAL_TIMING["steps"],
                "rows": list(self.rows),
                "error": self.error,
            }

    def start(self, bodies):
        with self.lock:
            if self.phase == "running":
                raise RuntimeError("A local benchmark is already running.")
            if not self.available():
                raise RuntimeError("Build galaxysim_bench alongside galaxysim_cli to run local benchmarks.")
            self.run_id += 1
            self.bodies = bodies
            self.worker = None
            self.rows = []
            self.error = None
            self.phase = "running"
            threading.Thread(target=self.run, args=(self.run_id, bodies), daemon=True).start()

    def run(self, run_id, bodies):
        args = [
            str(self.binary), f"--kernel={LOCAL_KERNEL}", f"--n={bodies}", "--ic=plummer",
            *(f"--{key}={value}" for key, value in LOCAL_TIMING.items()),
        ]
        try:
            for workers in range(1, self.max_workers + 1):
                with self.lock:
                    if run_id != self.run_id:
                        return
                    self.worker = workers
                    env = dict(os.environ, **AFFINITY, LC_ALL="C", OMP_DYNAMIC="FALSE",
                               OMP_NUM_THREADS=str(workers), OMP_THREAD_LIMIT=str(workers))
                    self.process = process = subprocess.Popen(
                        args, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE, text=True,
                    )
                stdout, stderr = process.communicate()
                with self.lock:
                    if run_id != self.run_id:
                        return
                    self.process = None
                    if process.returncode != 0:
                        raise ValueError(stderr.strip()[-500:] or f"Exit status {process.returncode}.")
                    _, rows = csv_rows(io.StringIO(stdout))
                    timings = index_timings(rows)
                    key = bodies, LOCAL_KERNEL, workers
                    if set(timings) != {key}:
                        raise ValueError("The benchmark did not report the requested configuration.")
                    self.rows.append({"workers": workers, "seconds": timings[key]})
        except (OSError, ValueError, KeyError, csv.Error) as exc:
            with self.lock:
                if run_id == self.run_id:
                    self.error = f"Benchmark failed. {exc}"
                    self.phase = "error"
                    self.worker = None
            return
        with self.lock:
            if run_id == self.run_id:
                self.phase = "finished"
                self.worker = None

    def stop(self):
        with self.lock:
            if self.phase != "running":
                return
            self.run_id += 1
            if self.process is not None:
                self.process.terminate()
                try:
                    self.process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait()
                self.process = None
            self.phase = "stopped"
            self.worker = None
