#include <omp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "args.h"
#include "galaxysim/galaxysim.h"
#include "results.h"

typedef struct options {
    const gs_kernel *kernel;
    const char *out;
    const char *initial_condition;
    size_t n, steps, warmup, repeats;
    uint64_t seed;
} options;

static void usage(FILE *file) {
    fputs("Usage: galaxysim_bench [--kernel=NAME] [--n=N] [--steps=N] [--warmup=N]\n"
          "                       [--repeats=N] [--seed=N] [--ic=plummer|uniform] [--out=PATH]\n"
          "Defaults: omp_basic, 10000 bodies, 5 timed steps, 1 warm-up step, 5 repeats,\n"
          "          seed 42, Plummer distribution, CSV to standard output (-).\n"
          "Set threads with OMP_NUM_THREADS.\n",
          file);
}

static int parse_option(const char *arg, options *opts) {
    const char *equals = strchr(arg, '=');
    if (equals == NULL || equals[1] == '\0') {
        return 0;
    }
    const char *value = equals + 1;
    size_t prefix_length = (size_t)(value - arg);
    if (strncmp(arg, "--kernel=", prefix_length) == 0) {
        opts->kernel = gs_kernel_find(value);
        return opts->kernel != NULL && strcmp(value, "zero") != 0;
    }
    if (strncmp(arg, "--n=", prefix_length) == 0) {
        return parse_size(value, &opts->n) && opts->n >= 2 && gs_bodies_padded_count(opts->n) != 0;
    }
    if (strncmp(arg, "--steps=", prefix_length) == 0) {
        return parse_size(value, &opts->steps) && opts->steps > 0;
    }
    if (strncmp(arg, "--warmup=", prefix_length) == 0) {
        return parse_size(value, &opts->warmup) && opts->warmup > 0;
    }
    if (strncmp(arg, "--repeats=", prefix_length) == 0) {
        return parse_size(value, &opts->repeats) && opts->repeats > 0 &&
               opts->repeats <= SIZE_MAX / sizeof(double);
    }
    if (strncmp(arg, "--seed=", prefix_length) == 0) {
        return parse_uint64(value, &opts->seed);
    }
    if (strncmp(arg, "--ic=", prefix_length) == 0) {
        opts->initial_condition = value;
        return strcmp(value, "plummer") == 0 || strcmp(value, "uniform") == 0;
    }
    if (strncmp(arg, "--out=", prefix_length) == 0) {
        opts->out = value;
        return 1;
    }
    return 0;
}

static int benchmark_threads(const gs_kernel *kernel) {
    omp_set_dynamic(0);
    if (strcmp(kernel->name, "seq") == 0 || strcmp(kernel->name, "seq_n3") == 0 ||
        strcmp(kernel->name, "seq_simd") == 0) {
        omp_set_num_threads(1);
        return 1;
    }
    int threads = 1;
#pragma omp parallel
    {
#pragma omp single
        threads = omp_get_num_threads();
    }
    omp_set_num_threads(threads);
    return threads;
}

static void make_uniform(gs_bodies *b, uint64_t seed) {
    gs_rng rng;
    gs_rng_seed(&rng, seed);
    const real mass = GS_REAL(1.0) / (real)b->n;
    for (size_t i = 0; i < b->n; ++i) {
        b->x[i] = (real)(2.0 * gs_rng_uniform(&rng) - 1.0);
        b->y[i] = (real)(2.0 * gs_rng_uniform(&rng) - 1.0);
        b->z[i] = (real)(2.0 * gs_rng_uniform(&rng) - 1.0);
        b->mass[i] = mass;
    }
}

static int time_repeats(const options *opts, double *seconds) {
    gs_bodies initial = {0}, working = {0};
    if (gs_bodies_alloc(&initial, opts->n) != 0 || gs_bodies_alloc(&working, opts->n) != 0) {
        fprintf(stderr, "Could not allocate %zu bodies\n", opts->n);
        gs_bodies_free(&initial);
        gs_bodies_free(&working);
        return 0;
    }

    if (strcmp(opts->initial_condition, "uniform") == 0) {
        make_uniform(&initial, opts->seed);
    } else {
        gs_init_plummer(&initial, opts->seed);
    }
    gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.01)};
    const real dt = GS_REAL(0.01);
    const gs_kernel *kernel = opts->kernel;
    /* Set up and warm up once, then time the repeats back to back. The all-pairs cost does not
       depend on where the bodies are, so continuing the same run keeps every repeat comparable
       while skipping a re-initialization and extra warm-up per repeat. */
    gs_bodies_copy(&working, &initial);
    void *workspace = NULL;
    if (kernel->init(&workspace, &working, &p) != 0) {
        fprintf(stderr, "Could not initialize %s\n", kernel->name);
        gs_bodies_free(&working);
        gs_bodies_free(&initial);
        return 0;
    }
    gs_leapfrog_init(&working, kernel, workspace, &p);
    for (size_t i = 0; i < opts->warmup; ++i) {
        gs_leapfrog_step(&working, kernel, workspace, &p, dt);
    }
    for (size_t repeat = 0; repeat < opts->repeats; ++repeat) {
        double start = gs_wtime();
        for (size_t i = 0; i < opts->steps; ++i) {
            gs_leapfrog_step(&working, kernel, workspace, &p, dt);
        }
        seconds[repeat] = gs_wtime() - start;
    }
    kernel->cleanup(workspace);
    gs_bodies_free(&working);
    gs_bodies_free(&initial);
    return 1;
}

static int compare_seconds(const void *a, const void *b) {
    double left = *(const double *)a, right = *(const double *)b;
    return (left > right) - (left < right);
}

int main(int argc, char **argv) {
    if (argc == 2 && strcmp(argv[1], "--help") == 0) {
        usage(stdout);
        return 0;
    }
    options opts = {.kernel = gs_kernel_find("omp_basic"),
                    .out = "-",
                    .initial_condition = "plummer",
                    .n = 10000,
                    .steps = 5,
                    .warmup = 1,
                    .repeats = 5,
                    .seed = 42};
    for (int i = 1; i < argc; ++i) {
        if (!parse_option(argv[i], &opts)) {
            fprintf(stderr, "Invalid benchmark option or value: %s\n", argv[i]);
            usage(stderr);
            return 2;
        }
    }

    bench_result r = {.kernel = opts.kernel->name,
                      .initial_condition = opts.initial_condition,
                      .n = opts.n,
                      .steps = opts.steps,
                      .warmup = opts.warmup,
                      .repeats = opts.repeats,
                      .seed = opts.seed,
                      .threads = benchmark_threads(opts.kernel)};
    double *seconds = malloc(opts.repeats * sizeof(*seconds));
    if (seconds == NULL) {
        fprintf(stderr, "Could not allocate benchmark timings\n");
        return 1;
    }
    if (!time_repeats(&opts, seconds)) {
        free(seconds);
        return 1;
    }
    qsort(seconds, opts.repeats, sizeof(*seconds), compare_seconds);
    r.min = seconds[0];
    r.max = seconds[opts.repeats - 1];
    r.median = 0.5 * (seconds[opts.repeats / 2] + seconds[(opts.repeats - 1) / 2]);
    free(seconds);
    if (!isfinite(r.median) || r.median <= 0.0) {
        fprintf(stderr, "Could not measure a positive duration. Increase the number of steps.\n");
        return 1;
    }
    if (!bench_write_result(opts.out, &r)) {
        fprintf(stderr, "Could not write benchmark CSV: %s\n", opts.out);
        return 1;
    }
    return 0;
}
