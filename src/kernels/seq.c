#include "kernels.h"

static int seq_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void seq_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real eps2 = p->softening * p->softening;
    for (size_t i = 0; i < b->n; ++i) {
        real ax = 0, ay = 0, az = 0;
        real xi = x[i], yi = y[i], zi = z[i];
        for (size_t j = 0; j < b->n; ++j) {
            real dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
            real r2 = dx * dx + dy * dy + dz * dz + eps2;
            real inv_r = GS_REAL(1.0) / gs_sqrt(r2);
            real scale = mass[j] * inv_r * inv_r * inv_r;
            ax += dx * scale;
            ay += dy * scale;
            az += dz * scale;
        }
        b->ax[i] = p->G * ax;
        b->ay[i] = p->G * ay;
        b->az[i] = p->G * az;
    }
}

static void seq_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_seq = {
    .name = "seq",
    .description = "Sequential all-pairs gravity",
    .init = seq_init,
    .compute = seq_compute,
    .cleanup = seq_cleanup,
};
