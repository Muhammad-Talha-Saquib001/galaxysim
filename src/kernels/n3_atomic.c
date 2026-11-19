#include "kernels.h"

static int n3_atomic_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void n3_atomic_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const size_t n = b->n;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *ax = b->ax, *ay = b->ay, *az = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;
    gs_bodies_zero_accel(b);

#pragma omp parallel for schedule(runtime) default(none)                                           \
    shared(n, x, y, z, mass, ax, ay, az, G, eps2)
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
#pragma omp atomic update
            ax[j] -= dx * to_j;
#pragma omp atomic update
            ay[j] -= dy * to_j;
#pragma omp atomic update
            az[j] -= dz * to_j;
        }
        /* Another row may have already updated body i. */
#pragma omp atomic update
        ax[i] += sum_x;
#pragma omp atomic update
        ay[i] += sum_y;
#pragma omp atomic update
        az[i] += sum_z;
    }
}

static void n3_atomic_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_n3_atomic = {
    .name = "n3_atomic",
    .description = "OpenMP pair-once gravity with atomic acceleration updates",
    .init = n3_atomic_init,
    .compute = n3_atomic_compute,
    .cleanup = n3_atomic_cleanup,
};
