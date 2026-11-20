"""Render a sequence of GalaxySim snapshots as an MP4 or GIF."""

import argparse
import math
import subprocess
import tempfile
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.animation import FFMpegWriter, PillowWriter

from snapshot import read_snapshot


BACKGROUND = "#0a101c"
FOREGROUND = "#e7efff"
MUTED = "#a4b4cd"
COLORS = ("#67d8fa", "#ffb878")
VIEW_ASPECT = 1.6


def read_frame(path):
    try:
        return read_snapshot(path)
    except (OSError, ValueError) as exc:
        raise ValueError(f"{path}: {exc}") from exc


def projection(state, plane):
    return getattr(state, plane[0]), getattr(state, plane[1])


def inspect_frames(folder, plane):
    frames = []
    counts = set()
    width = 0.0
    for path in sorted(folder.glob("*.gsim")):
        state = read_frame(path)
        x, y = projection(state, plane)
        if not np.isfinite(x).all() or not np.isfinite(y).all():
            raise ValueError(f"{path}: projection contains a non-finite coordinate")
        frames.append((state.step, state.time, path))
        counts.add(state.n)
        width = max(width, float(np.abs(x).max()), float(np.abs(y).max()) * VIEW_ASPECT)

    if len(frames) < 2:
        raise ValueError(f"{folder}: at least two GSIM snapshots are required")
    if len(counts) != 1:
        raise ValueError(f"{folder}: snapshot body counts differ")
    frames.sort()
    if any(step1 >= step2 or time1 >= time2
           for (step1, time1, _), (step2, time2, _) in zip(frames, frames[1:])):
        raise ValueError(f"{folder}: snapshot steps and times must strictly increase")
    return frames, counts.pop(), width * 1.06 or 1.0


def render(args, writer, dpi):
    frames, count, auto_extent = inspect_frames(args.snapshots, args.plane)
    if args.split_index is not None and not 0 < args.split_index < count:
        raise ValueError(f"split index must be between 1 and {count - 1}")
    extent = args.extent or auto_extent
    fig, axis = plt.subplots(figsize=(12.8, 7.2), facecolor=BACKGROUND)
    fig.subplots_adjust(left=0.07, right=0.97, bottom=0.11, top=0.80)
    axis.set_facecolor(BACKGROUND)
    axis.set(xlim=(-extent, extent), ylim=(-extent / VIEW_ASPECT, extent / VIEW_ASPECT),
             xlabel=args.plane[0].upper(), ylabel=args.plane[1].upper(), aspect="equal")
    axis.xaxis.label.set_color(MUTED)
    axis.yaxis.label.set_color(MUTED)
    axis.tick_params(colors=MUTED)
    for spine in axis.spines.values():
        spine.set_color("#34445c")
    axis.grid(color="#34445c", alpha=0.38)
    axis.set_axisbelow(True)

    fig.text(0.07, 0.924, args.title, color=FOREGROUND, fontsize=27, weight="bold")
    fig.text(0.07, 0.870, f"{count:,} bodies  /  {args.plane.upper()} projection",
             color=MUTED, fontsize=12)
    status = fig.text(0.97, 0.916, "", ha="right", color=FOREGROUND, fontsize=15,
                      family="monospace")

    first_group = slice(None, args.split_index)
    groups = [first_group]
    points = [axis.scatter([], [], s=2.3, color=COLORS[0], linewidths=0, alpha=0.72)]
    if args.split_index is not None:
        groups.append(slice(args.split_index, None))
        points.append(axis.scatter([], [], s=2.3, color=COLORS[1], linewidths=0, alpha=0.72))
        axis.legend(points, ("Galaxy 1", "Galaxy 2"), loc="upper right", frameon=False,
                    labelcolor=FOREGROUND, markerscale=3)

    try:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=args.out.parent) as temp:
            output = Path(temp) / args.out.name
            with writer.saving(fig, str(output), dpi=dpi):
                for step, time, path in frames:
                    x, y = projection(read_frame(path), args.plane)
                    for group, cloud in zip(groups, points):
                        cloud.set_offsets(np.column_stack((x[group], y[group])))
                    status.set_text(f"STEP {step:,}   /   t = {time:.2f}")
                    writer.grab_frame(facecolor=BACKGROUND)
            output.replace(args.out)
    finally:
        plt.close(fig)
    print(f"Wrote {len(frames)} frames at {args.fps} fps to {args.out}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshots", type=Path, help="Directory of GSIM snapshots from one run")
    parser.add_argument("--out", type=Path, required=True, help="Output .mp4 or .gif")
    parser.add_argument("--plane", choices=("xy", "xz", "yz"), default="xy")
    parser.add_argument("--fps", type=int, default=24)
    parser.add_argument("--extent", type=float, help="Fixed horizontal half-width in simulation units")
    parser.add_argument("--split-index", type=int, help="Index of the first body in the second galaxy")
    parser.add_argument("--title", default="GalaxySim")
    args = parser.parse_args()

    if not 1 <= args.fps <= 60:
        parser.error("fps must be between 1 and 60")
    if args.extent is not None and not (math.isfinite(args.extent) and args.extent > 0):
        parser.error("extent must be positive and finite")
    suffix = args.out.suffix.lower()
    if suffix == ".mp4":
        if not FFMpegWriter.isAvailable():
            parser.error("MP4 needs FFmpeg on PATH")
        writer = FFMpegWriter(fps=args.fps, codec="libx264",
                              extra_args=["-pix_fmt", "yuv420p", "-movflags", "+faststart"])
        dpi = 100
    elif suffix == ".gif":
        writer = PillowWriter(fps=args.fps)
        dpi = 65
    else:
        parser.error("output path must end in .mp4 or .gif")

    try:
        render(args, writer, dpi)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"Could not render animation: {exc}\n")


if __name__ == "__main__":
    main()
