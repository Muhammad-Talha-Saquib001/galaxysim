"""Read version 1 GSIM snapshots in either precision."""

import math
import os
import struct
from dataclasses import dataclass
from pathlib import Path

import numpy as np


HEADER = struct.Struct("<4sIIQQd")
FIELDS = ("x", "y", "z", "vx", "vy", "vz", "mass")


@dataclass(frozen=True)
class Snapshot:
    n: int
    step: int
    time: float
    x: np.ndarray
    y: np.ndarray
    z: np.ndarray
    vx: np.ndarray
    vy: np.ndarray
    vz: np.ndarray
    mass: np.ndarray


def read_snapshot(path: Path | str) -> Snapshot:
    with Path(path).open("rb") as file:
        header = file.read(HEADER.size)
        if len(header) != HEADER.size:
            raise ValueError("Incomplete GSIM header")
        magic, version, real_bytes, n, step, time = HEADER.unpack(header)
        if magic != b"GSIM" or version != 1:
            raise ValueError("Unsupported GSIM file or version")
        if real_bytes not in (4, 8):
            raise ValueError(f"Unsupported real width: {real_bytes}")
        if not n or not math.isfinite(time):
            raise ValueError("Invalid body count or simulation time")

        count = len(FIELDS) * n
        if os.fstat(file.fileno()).st_size != HEADER.size + count * real_bytes:
            raise ValueError("GSIM payload size does not match the header")
        data = np.fromfile(file, dtype=f"<f{real_bytes}", count=count)
        if data.size != count:
            raise ValueError("GSIM payload ended while reading the arrays")

    return Snapshot(n, step, time, *data.reshape(len(FIELDS), n))
