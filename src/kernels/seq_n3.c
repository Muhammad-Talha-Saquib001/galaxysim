#include "kernels.h"

static int seq_n3_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void seq_n3_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *ax = b->ax, *ay = b->ay, *az = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;
    gs_bodies_zero_accel(b);

    for (size_t i = 0; i < b->n; ++i) {
        const real xi = x[i], yi = y[i], zi = z[i], mi = mass[i];
        real sum_x = 0, sum_y = 0, sum_z = 0;
        for (size_t j = i + 1; j < b->n; ++j) {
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
}

static void seq_n3_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_seq_n3 = {
    .name = "seq_n3",
    .description = "Sequential gravity evaluating each pair once",
    .init = seq_n3_init,
    .compute = seq_n3_compute,
    .cleanup = seq_n3_cleanup,
};
