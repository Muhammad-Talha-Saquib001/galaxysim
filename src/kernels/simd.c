#include "kernels.h"

#include "galaxysim/memory.h"

static int simd_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void simd_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const size_t n = b->n, sources = b->n_padded;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *out_x = b->ax, *out_y = b->ay, *out_z = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;

#pragma omp parallel for schedule(static) default(none)                                            \
    shared(n, sources, x, y, z, mass, out_x, out_y, out_z, eps2, G)
    for (size_t i = 0; i < n; ++i) {
        const real xi = x[i], yi = y[i], zi = z[i];
        real ax = 0, ay = 0, az = 0;
#pragma omp simd aligned(x, y, z, mass : GS_ALIGNMENT) reduction(+ : ax, ay, az)
        for (size_t j = 0; j < sources; ++j) {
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

static void simd_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_simd = {
    .name = "simd",
    .description = "OpenMP all-pairs gravity with SIMD reductions",
    .init = simd_init,
    .compute = simd_compute,
    .cleanup = simd_cleanup,
};
