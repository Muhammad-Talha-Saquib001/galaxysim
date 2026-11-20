"""View one GSIM snapshot as a 2D scatter plot."""

import argparse
from pathlib import Path

import matplotlib.pyplot as plt

from snapshot import read_snapshot


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--plane", choices=("xy", "xz", "yz"), default="xy")
    parser.add_argument("--out", type=Path, help="Save a figure instead of opening a window")
    args = parser.parse_args()
    try:
        state = read_snapshot(args.snapshot)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))

    horizontal, vertical = args.plane
    fig, axis = plt.subplots(figsize=(6.6, 6.0), layout="constrained")
    axis.scatter(getattr(state, horizontal), getattr(state, vertical),
                 s=max(2, min(13, 3200 / state.n)), alpha=0.7, linewidths=0)
    axis.set_title(f"Step {state.step:,} · Time {state.time:.3g} · {state.n:,} bodies")
    axis.set_xlabel(f"{horizontal.upper()} (simulation units)")
    axis.set_ylabel(f"{vertical.upper()} (simulation units)")
    axis.set_aspect("equal", adjustable="box")
    axis.grid(alpha=0.2)

    if args.out:
        fig.savefig(args.out, dpi=160)
    else:
        plt.show()


if __name__ == "__main__":
    main()
