#include "galaxysim/galaxysim.h"
#include "gs_test.h"

int main(void) {
    enum { steps = 1000 };
    gs_bodies b;
    GS_REQUIRE(gs_bodies_alloc(&b, 2) == 0);
    const gs_kernel *k = gs_kernel_find("seq");
    GS_REQUIRE(k != NULL);
    gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.05)};
    double omega = pow(1.0 + (double)p.softening * p.softening, -0.75);
    real dt = (real)(2.0 * acos(-1.0) / (steps * omega));
    b.x[0] = GS_REAL(-0.5);
    b.x[1] = GS_REAL(0.5);
    b.vy[0] = (real)(-0.5 * omega);
    b.vy[1] = (real)(0.5 * omega);
    b.mass[0] = b.mass[1] = GS_REAL(0.5);
    void *ws = NULL;
    GS_REQUIRE(k->init(&ws, &b, &p) == 0);
    gs_leapfrog_init(&b, k, ws, &p);

    double max_separation_error = 0.0;
    for (int i = 0; i < steps; ++i) {
        gs_leapfrog_step(&b, k, ws, &p, dt);
        double separation = hypot((double)b.x[1] - b.x[0], (double)b.y[1] - b.y[0]);
        max_separation_error = fmax(max_separation_error, fabs(separation - 1.0));
    }
    double end_position_error = fmax(hypot(b.x[0] + 0.5, b.y[0]), hypot(b.x[1] - 0.5, b.y[1]));
    printf("orbit separation error=%.9g closure error=%.9g\n", max_separation_error,
           end_position_error);
    GS_CHECK_NEAR(max_separation_error, 0.0, 5e-5);
    GS_CHECK_NEAR(end_position_error, 0.0, 1e-4);
    GS_CHECK_NEAR(b.vx[0], 0.0, 1e-4);
    GS_CHECK_NEAR(b.vy[0], -0.5 * omega, 1e-4);
    k->cleanup(ws);
    gs_bodies_free(&b);
    return gs_test_finish();
}
