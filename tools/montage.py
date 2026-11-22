"""Render selected GalaxySim snapshots side by side as one PNG."""

import argparse
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from animate import BACKGROUND, COLORS, FOREGROUND, MUTED, inspect_frames, projection, read_frame


def pick_frames(frames, steps, panels):
    if steps is None:
        last = len(frames) - 1
        return [frames[round(i * last / (panels - 1))] for i in range(panels)]
    by_step = {frame[0]: frame for frame in frames}
    missing = [step for step in steps if step not in by_step]
    if missing:
        raise ValueError(f"no snapshot for step(s) {', '.join(map(str, missing))}")
    return [by_step[step] for step in steps]


def render(args):
    frames, count, extent = inspect_frames(args.snapshots, args.plane)
    if args.split_index is not None and not 0 < args.split_index < count:
        raise ValueError(f"split index must be between 1 and {count - 1}")
    chosen = pick_frames(frames, args.steps, args.panels)
    # One square view for every panel keeps them comparable. It covers 99.5% of the bodies in
    # the widest chosen frame, so a few ejected bodies do not shrink the galaxies.
    half = 1.1 * max(
        max(float(np.percentile(np.abs(c), 99.5)) for c in projection(read_frame(path), args.plane))
        for _, _, path in chosen)
    half = min(half, extent)

    fig, axes = plt.subplots(1, len(chosen), figsize=(3.2 * len(chosen), 3.45),
                             facecolor=BACKGROUND)
    fig.subplots_adjust(left=0.01, right=0.99, bottom=0.02, top=0.86, wspace=0.03)
    groups = [slice(None, args.split_index)]
    if args.split_index is not None:
        groups.append(slice(args.split_index, None))

    for axis, (step, time, path) in zip(np.atleast_1d(axes), chosen):
        x, y = projection(read_frame(path), args.plane)
        axis.set_facecolor(BACKGROUND)
        for group, color in zip(groups, COLORS):
            axis.scatter(x[group], y[group], s=0.6, color=color, linewidths=0, alpha=0.75)
        axis.set(xlim=(-half, half), ylim=(-half, half), aspect="equal", xticks=[], yticks=[])
        for spine in axis.spines.values():
            spine.set_color("#34445c")
        axis.text(0.04, 0.95, f"t = {time:.1f}", transform=axis.transAxes, va="top",
                  color=FOREGROUND, fontsize=10, family="monospace")

    fig.text(0.01, 0.93, args.title, color=FOREGROUND, fontsize=14, weight="bold", va="center")
    fig.text(0.99, 0.93, f"{count:,} bodies  /  {args.plane.upper()} projection", ha="right",
             color=MUTED, fontsize=10, va="center")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, dpi=args.dpi, facecolor=BACKGROUND)
    plt.close(fig)
    print(f"Wrote {len(chosen)} panels to {args.out}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshots", type=Path, help="Directory of GSIM snapshots from one run")
    parser.add_argument("--out", type=Path, required=True, help="Output .png")
    parser.add_argument("--steps", type=lambda s: [int(v) for v in s.split(",")],
                        help="Comma-separated snapshot steps to show (default: evenly spaced)")
    parser.add_argument("--panels", type=int, default=4,
                        help="Number of evenly spaced panels when --steps is omitted")
    parser.add_argument("--plane", choices=("xy", "xz", "yz"), default="xy")
    parser.add_argument("--split-index", type=int, help="Index of the first body in the second galaxy")
    parser.add_argument("--title", default="GalaxySim")
    parser.add_argument("--dpi", type=int, default=110)
    args = parser.parse_args()

    if args.out.suffix.lower() != ".png":
        parser.error("output path must end in .png")
    if args.steps is None and args.panels < 2:
        parser.error("panels must be at least 2")
    try:
        render(args)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Could not render montage: {exc}\n")


if __name__ == "__main__":
    main()
