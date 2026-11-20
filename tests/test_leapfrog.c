#include "galaxysim/galaxysim.h"
#include "gs_test.h"

int main(void) {
    gs_bodies b;
    const gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.1)};
    const gs_kernel *zero = gs_kernel_find("zero"), *seq = gs_kernel_find("seq");
    GS_REQUIRE(zero != NULL && seq != NULL);
    GS_REQUIRE(gs_bodies_alloc(&b, 2) == 0);
    double tolerance = GS_REAL_BYTES == 4 ? 5e-6 : 1e-10;
    void *ws = NULL;
    b.x[0] = 3;
    b.vx[0] = 2;
    b.ax[0] = 100;
    GS_REQUIRE(zero->init(&ws, &b, &p) == 0);
    gs_leapfrog_init(&b, zero, ws, &p);
    gs_leapfrog_step(&b, zero, ws, &p, GS_REAL(0.25));
    GS_CHECK_NEAR(b.x[0], 3.5, tolerance);
    GS_CHECK_NEAR(b.vx[0], 2.0, tolerance);
    zero->cleanup(ws);

    b.x[0] = -0.5;
    b.x[1] = 0.5;
    b.vx[0] = 0;
    b.vy[0] = -0.5;
    b.vy[1] = 0.5;
    b.mass[0] = b.mass[1] = 0.5;
    GS_REQUIRE(seq->init(&ws, &b, &p) == 0);
    gs_leapfrog_init(&b, seq, ws, &p);
    for (int i = 0; i < 100; ++i) {
        gs_leapfrog_step(&b, seq, ws, &p, GS_REAL(0.01));
    }
    for (size_t i = 0; i < b.n; ++i) {
        b.vx[i] = -b.vx[i];
        b.vy[i] = -b.vy[i];
    }
    for (int i = 0; i < 100; ++i) {
        gs_leapfrog_step(&b, seq, ws, &p, GS_REAL(0.01));
    }
    GS_CHECK_REL_NEAR(b.x[0], -0.5, tolerance);
    GS_CHECK_REL_NEAR(b.x[1], 0.5, tolerance);
    GS_CHECK_REL_NEAR(b.vy[0], 0.5, tolerance);
    GS_CHECK_REL_NEAR(b.vy[1], -0.5, tolerance);
    for (size_t i = 0; i < b.n; ++i) {
        GS_CHECK_NEAR(b.y[i], 0.0, tolerance);
        GS_CHECK_NEAR(b.vx[i], 0.0, tolerance);
        GS_CHECK_NEAR(b.z[i], 0.0, tolerance);
        GS_CHECK_NEAR(b.vz[i], 0.0, tolerance);
    }
    seq->cleanup(ws);
    gs_bodies_free(&b);
    return gs_test_finish();
}
