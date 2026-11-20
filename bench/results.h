#ifndef GALAXYSIM_BENCH_RESULTS_H
#define GALAXYSIM_BENCH_RESULTS_H

#include <stddef.h>
#include <stdint.h>

typedef struct bench_result {
    const char *kernel;
    const char *initial_condition;
    size_t n, steps, warmup, repeats;
    uint64_t seed;
    int threads;
    double median, min, max;
} bench_result;

int bench_write_result(const char *path, const bench_result *result);

#endif
