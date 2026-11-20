#include "kernels.h"

static int omp_basic_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void omp_basic_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const size_t n = b->n;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *out_x = b->ax, *out_y = b->ay, *out_z = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;

    // Workers share input arrays and each writes a disjoint range of accelerations.
#pragma omp parallel for schedule(static) default(none)                                            \
    shared(x, y, z, mass, out_x, out_y, out_z, n, G, eps2)
    for (size_t i = 0; i < n; ++i) {
        real ax = 0, ay = 0, az = 0;
        real xi = x[i], yi = y[i], zi = z[i];
        for (size_t j = 0; j < n; ++j) {
            real dx = x[j] - xi, dy = y[j] - yi, dz = z[j] - zi;
            real r2 = dx * dx + dy * dy + dz * dz + eps2;
            real inv_r = GS_REAL(1.0) / gs_sqrt(r2);
            real scale = mass[j] * inv_r * inv_r * inv_r;
            ax += dx * scale;
            ay += dy * scale;
            az += dz * scale;
        }
        out_x[i] = G * ax;
        out_y[i] = G * ay;
        out_z[i] = G * az;
    }
}

static void omp_basic_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_omp_basic = {
    .name = "omp_basic",
    .description = "OpenMP all-pairs gravity with static scheduling",
    .init = omp_basic_init,
    .compute = omp_basic_compute,
    .cleanup = omp_basic_cleanup,
};
