#include "kernels.h"

#include "galaxysim/memory.h"

enum { destination_block = 32 };

static int tiled_simd_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void tiled_simd_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    const size_t n = b->n, sources = b->n_padded;
    const real *x = b->x, *y = b->y, *z = b->z, *mass = b->mass;
    real *out_x = b->ax, *out_y = b->ay, *out_z = b->az;
    const real eps2 = p->softening * p->softening;
    const real G = p->G;
    gs_bodies_zero_accel(b);

#pragma omp parallel for schedule(static) default(none)                                            \
    shared(n, sources, x, y, z, mass, out_x, out_y, out_z, eps2, G)
    for (size_t ib = 0; ib < n; ib += destination_block) {
        const size_t i_end = n - ib < destination_block ? n : ib + destination_block;
        for (size_t jb = 0; jb < sources; jb += GS_TILE_SIZE) {
            const size_t j_end = sources - jb < GS_TILE_SIZE ? sources : jb + GS_TILE_SIZE;
            for (size_t i = ib; i < i_end; i += 2) {
                /* A final odd destination uses the first lane only. */
                const size_t next = i + 1 < i_end ? i + 1 : i;
                const real x0 = x[i], y0 = y[i], z0 = z[i];
                const real x1 = x[next], y1 = y[next], z1 = z[next];
                real ax0 = out_x[i], ay0 = out_y[i], az0 = out_z[i];
                real ax1 = out_x[next], ay1 = out_y[next], az1 = out_z[next];
#pragma omp simd aligned(x, y, z, mass : GS_ALIGNMENT) reduction(+ : ax0, ay0, az0, ax1, ay1, az1)
                for (size_t j = jb; j < j_end; ++j) {
                    const real xj = x[j], yj = y[j], zj = z[j], mj = mass[j];
                    real dx0 = xj - x0, dy0 = yj - y0, dz0 = zj - z0;
                    real dx1 = xj - x1, dy1 = yj - y1, dz1 = zj - z1;
                    real r0 = dx0 * dx0 + dy0 * dy0 + dz0 * dz0 + eps2;
                    real r1 = dx1 * dx1 + dy1 * dy1 + dz1 * dz1 + eps2;
                    real inv0 = GS_REAL(1.0) / gs_sqrt(r0);
                    real inv1 = GS_REAL(1.0) / gs_sqrt(r1);
                    real scale0 = mj * inv0 * inv0 * inv0;
                    real scale1 = mj * inv1 * inv1 * inv1;
                    ax0 += dx0 * scale0;
                    ay0 += dy0 * scale0;
                    az0 += dz0 * scale0;
                    ax1 += dx1 * scale1;
                    ay1 += dy1 * scale1;
                    az1 += dz1 * scale1;
                }
                out_x[i] = ax0;
                out_y[i] = ay0;
                out_z[i] = az0;
                if (next != i) {
                    out_x[next] = ax1;
                    out_y[next] = ay1;
                    out_z[next] = az1;
                }
            }
        }
        for (size_t i = ib; i < i_end; ++i) {
            out_x[i] *= G;
            out_y[i] *= G;
            out_z[i] *= G;
        }
    }
}

static void tiled_simd_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_tiled_simd = {
    .name = "tiled_simd",
    .description = "OpenMP cache-tiled gravity with SIMD reductions",
    .init = tiled_simd_init,
    .compute = tiled_simd_compute,
    .cleanup = tiled_simd_cleanup,
};
