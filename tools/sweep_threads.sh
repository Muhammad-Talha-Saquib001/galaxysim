#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} == --help ]]; then
    echo 'Usage: bash tools/sweep_threads.sh [kernel] [bodies] [max-threads] [csv] [benchmark options]'
    exit 0
fi

repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
kernel=${1:-omp_basic}
bodies=${2:-10000}
max_threads=${3:-$(nproc)}
output=${4:-$repo/bench/results/${kernel}-${bodies}.csv}
bench=${GALAXYSIM_BENCH:-$repo/build/release/bench/galaxysim_bench}
if [[ $kernel == seq || $kernel == seq_n3 || $kernel == seq_simd || $kernel == zero ||
      ! $max_threads =~ ^[1-9][0-9]*$ || ! $bodies =~ ^[1-9][0-9]*$ ]]; then
    echo 'Provide a parallel kernel and positive body and thread counts.' >&2
    exit 2
fi
if [[ ! -x $bench ]]; then
    printf 'Build the benchmark executable first: %s\n' "$bench" >&2
    exit 1
fi
if [[ -e $output || -L $output ]]; then
    printf 'Output already exists: %s\n' "$output" >&2
    exit 1
fi

extra=()
if (( $# > 4 )); then
    for option in "${@:5}"; do
        case $option in
            --steps=*|--warmup=*|--repeats=*|--seed=*|--ic=*) extra+=("$option") ;;
            *) printf 'Unsupported sweep option: %s\n' "$option" >&2; exit 2 ;;
        esac
    done
fi
export OMP_PROC_BIND=${OMP_PROC_BIND:-spread}
export OMP_PLACES=${OMP_PLACES:-cores}
export OMP_SCHEDULE=${OMP_SCHEDULE:-static,1}

mkdir -p -- "$(dirname -- "$output")"
temp=$(mktemp -- "$output.tmp.XXXXXX")
trap 'rm -f -- "$temp"' EXIT
for sequential in seq seq_n3 seq_simd; do
    printf 'Timing %s with one thread\n' "$sequential" >&2
    OMP_NUM_THREADS=1 "$bench" --kernel="$sequential" --n="$bodies" --out="$temp" "${extra[@]}"
done
for (( threads = 1; threads <= max_threads; ++threads )); do
    printf 'Timing %s with %d thread(s)\n' "$kernel" "$threads" >&2
    OMP_NUM_THREADS=$threads "$bench" --kernel="$kernel" --n="$bodies" --out="$temp" "${extra[@]}"
done

# Publish only a complete sweep, while protecting an existing output from overwrite.
ln -T -- "$temp" "$output"
printf '%s\n' "$output"
