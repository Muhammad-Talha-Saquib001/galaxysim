#include "kernels.h"

#include <omp.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "galaxysim/memory.h"

typedef struct n3_workspace {
    int threads;
    real *accel;
} n3_workspace;

static int n3_buffers_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)p;
    *workspace = NULL;
    int threads = omp_get_max_threads();
    if (b->n_padded == 0 || b->n_padded > SIZE_MAX / sizeof(real) / 3 / (size_t)threads) {
        return 1;
    }

    n3_workspace *ws = malloc(sizeof(*ws));
    if (ws == NULL) {
        return 1;
    }
    ws->threads = threads;
    ws->accel = gs_aligned_alloc((size_t)threads * 3 * b->n_padded * sizeof(real));
    if (ws->accel == NULL) {
        free(ws);
        return 1;
    }
    *workspace = ws;
    return 0;
}

static void n3_buffers_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    const n3_workspace *ws = workspace;
    const size_t n = b->n, stride = b->n_padded;
    const size_t worker_stride = 3 * stride;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *accel = ws->accel, *out_x = b->ax, *out_y = b->ay, *out_z = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;

#pragma omp parallel num_threads(ws->threads) default(none)                                        \
    shared(n, stride, worker_stride, x, y, z, mass, accel, out_x, out_y, out_z, G, eps2)
    {
        /* Padding keeps the start and end of each worker's arrays on cache-line boundaries. */
        real *ax = accel + (size_t)omp_get_thread_num() * worker_stride;
        real *ay = ax + stride, *az = ay + stride;
        memset(ax, 0, worker_stride * sizeof(*ax));

#pragma omp for schedule(runtime)
        for (size_t i = 0; i < n; ++i) {
            const real xi = x[i], yi = y[i], zi = z[i], mi = mass[i];
            real sum_x = 0, sum_y = 0, sum_z = 0;
            for (size_t j = i + 1; j < n; ++j) {
                real dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
                real r2 = dx * dx + dy * dy + dz * dz + eps2;
                real inv_r = GS_REAL(1.0) / gs_sqrt(r2);
                real strength = G * inv_r * inv_r * inv_r;
                real to_i = mass[j] * strength, to_j = mi * strength;
                sum_x += dx * to_i;
                sum_y += dy * to_i;
                sum_z += dz * to_i;
                ax[j] -= dx * to_j;
                ay[j] -= dy * to_j;
                az[j] -= dz * to_j;
            }
            ax[i] += sum_x;
            ay[i] += sum_y;
            az[i] += sum_z;
        }

        /* The worksharing barrier makes every active worker's buffer ready to read. */
        int active = omp_get_num_threads();
#pragma omp for schedule(static)
        for (size_t i = 0; i < n; ++i) {
            real sum_x = 0, sum_y = 0, sum_z = 0;
            const real *worker = accel;
            for (int t = 0; t < active; ++t, worker += worker_stride) {
                sum_x += worker[i];
                sum_y += worker[stride + i];
                sum_z += worker[2 * stride + i];
            }
            out_x[i] = sum_x;
            out_y[i] = sum_y;
            out_z[i] = sum_z;
        }
    }
}

static void n3_buffers_cleanup(void *workspace) {
    n3_workspace *ws = workspace;
    if (ws != NULL) {
        gs_aligned_free(ws->accel);
        free(ws);
    }
}

const gs_kernel gs_kernel_n3_buffers = {
    .name = "n3_buffers",
    .description = "OpenMP pair-once gravity with per-thread acceleration buffers",
    .init = n3_buffers_init,
    .compute = n3_buffers_compute,
    .cleanup = n3_buffers_cleanup,
};
