#include "kernels.h"

static int zero_init(void **workspace, const gs_bodies *b, const gs_force_params *p) {
    (void)b;
    (void)p;
    *workspace = NULL;
    return 0;
}

static void zero_compute(void *workspace, gs_bodies *b, const gs_force_params *p) {
    (void)workspace;
    (void)p;
    gs_bodies_zero_accel(b);
}

static void zero_cleanup(void *workspace) { (void)workspace; }

const gs_kernel gs_kernel_zero = {
    .name = "zero",
    .description = "Set accelerations to zero",
    .init = zero_init,
    .compute = zero_compute,
    .cleanup = zero_cleanup,
};
