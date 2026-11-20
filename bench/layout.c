#include <stdio.h>
#include <string.h>

#include "args.h"
#include "galaxysim/galaxysim.h"

typedef struct body_aos {
    real x, y, z;
    real vx, vy, vz;
    real ax, ay, az;
    real mass;
} body_aos;

static void aos_compute(body_aos *bodies, size_t n, const gs_force_params *p) {
    real eps2 = p->softening * p->softening;
    const real G = p->G;
    for (size_t i = 0; i < n; ++i) {
        real ax = 0, ay = 0, az = 0;
        real xi = bodies[i].x, yi = bodies[i].y, zi = bodies[i].z;
        for (size_t j = 0; j < n; ++j) {
            real dx = bodies[j].x - xi, dy = bodies[j].y - yi, dz = bodies[j].z - zi;
            real r2 = dx * dx + dy * dy + dz * dz + eps2;
            real inv_r = GS_REAL(1.0) / gs_sqrt(r2);
            real scale = bodies[j].mass * inv_r * inv_r * inv_r;
            ax += dx * scale;
            ay += dy * scale;
            az += dz * scale;
        }
        bodies[i].ax = G * ax;
        bodies[i].ay = G * ay;
        bodies[i].az = G * az;
    }
}

static int agrees(const gs_bodies *soa, const body_aos *aos) {
    double tolerance = GS_REAL_BYTES == 4 ? 1e-5 : 1e-12;
    for (size_t i = 0; i < soa->n; ++i) {
        double dx = (double)soa->ax[i] - aos[i].ax;
        double dy = (double)soa->ay[i] - aos[i].ay;
        double dz = (double)soa->az[i] - aos[i].az;
        if (!(fabs(dx) <= tolerance && fabs(dy) <= tolerance && fabs(dz) <= tolerance)) {
            fprintf(stderr, "Layouts disagree on body %zu\n", i);
            return 0;
        }
    }
    return 1;
}

static int compare_seconds(const void *left, const void *right) {
    double a = *(const double *)left, b = *(const double *)right;
    return (a > b) - (a < b);
}

static void describe(const char *layout, size_t n, size_t repeats, double *samples) {
    qsort(samples, repeats, sizeof(*samples), compare_seconds);
    double median = 0.5 * (samples[repeats / 2] + samples[(repeats - 1) / 2]);
    printf("%s,%zu,%d,42,%zu,%.17g,%.17g,%.17g\n", layout, n, GS_REAL_BYTES, repeats, median,
           samples[0], samples[repeats - 1]);
}

static int run(size_t n, size_t repeats) {
    gs_bodies soa;
    body_aos *aos = gs_aligned_alloc(n * sizeof(*aos));
    double *samples = malloc(2 * repeats * sizeof(*samples));
    if (aos == NULL || samples == NULL || gs_bodies_alloc(&soa, n) != 0) {
        gs_aligned_free(aos);
        free(samples);
        fprintf(stderr, "Could not allocate layout comparison data\n");
        return 1;
    }
    gs_init_plummer(&soa, 42);
    for (size_t i = 0; i < n; ++i) {
        aos[i] = (body_aos){.x = soa.x[i],
                            .y = soa.y[i],
                            .z = soa.z[i],
                            .vx = soa.vx[i],
                            .vy = soa.vy[i],
                            .vz = soa.vz[i],
                            .mass = soa.mass[i]};
    }
    const gs_kernel *seq = gs_kernel_find("seq");
    void *workspace = NULL;
    const gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.01)};
    if (seq == NULL || seq->init(&workspace, &soa, &p) != 0) {
        gs_bodies_free(&soa);
        gs_aligned_free(aos);
        free(samples);
        return 1;
    }
    seq->compute(workspace, &soa, &p);
    aos_compute(aos, n, &p);

    int ok = agrees(&soa, aos);
    for (size_t repeat = 0; ok && repeat < repeats; ++repeat) {
        /* Alternate order so each layout runs first on about half of the repeats. */
        for (size_t trial = 0; trial < 2; ++trial) {
            size_t method = (repeat + trial) % 2;
            double start = gs_wtime();
            if (method == 0) {
                seq->compute(workspace, &soa, &p);
            } else {
                aos_compute(aos, n, &p);
            }
            double seconds = gs_wtime() - start;
            if (!isfinite(seconds) || seconds <= 0) {
                fprintf(stderr, "Measured duration was too short; increase the body count\n");
                ok = 0;
                break;
            }
            samples[method * repeats + repeat] = seconds;
        }
        ok = ok && agrees(&soa, aos);
    }
    if (ok) {
        puts("layout,n,real_bytes,seed,repeats,time_median_s,time_min_s,time_max_s");
        describe("soa", n, repeats, samples);
        describe("aos", n, repeats, samples + repeats);
    }

    seq->cleanup(workspace);
    gs_bodies_free(&soa);
    gs_aligned_free(aos);
    free(samples);
    return ok ? 0 : 1;
}

int main(int argc, char **argv) {
    const char *usage = "Usage: galaxysim_layout [bodies [repeats]] (defaults 4096 and 5)\n";
    if (argc == 2 && strcmp(argv[1], "--help") == 0) {
        fputs(usage, stdout);
        return 0;
    }
    size_t n = 4096, repeats = 5;
    if (argc > 3 || (argc > 1 && !parse_size(argv[1], &n)) ||
        (argc > 2 && !parse_size(argv[2], &repeats)) || n < 2 || n > SIZE_MAX / sizeof(body_aos) ||
        repeats == 0 || repeats > SIZE_MAX / sizeof(double) / 2) {
        fputs(usage, stderr);
        return 2;
    }
    return run(n, repeats);
}
