#include "galaxysim/galaxysim.h"
#include "gs_test.h"

int main(void) {
    const gs_kernel *k = gs_kernel_find("seq");
    GS_REQUIRE(k != NULL);
    gs_force_params p = {.G = GS_REAL(2.0), .softening = GS_REAL(1.5)};
    gs_bodies b;
    void *ws = NULL;
    double tolerance = GS_REAL_BYTES == 4 ? 2e-6 : 1e-12;
    GS_REQUIRE(gs_bodies_alloc(&b, 2) == 0);
    b.x[1] = 2;
    b.mass[0] = 3;
    b.mass[1] = 4;
    b.ax[0] = b.ay[0] = b.az[0] = 100;
    GS_REQUIRE(k->init(&ws, &b, &p) == 0);
    k->compute(ws, &b, &p);
    GS_CHECK_NEAR(b.ax[0], 16.0 / 15.625, tolerance);
    GS_CHECK_NEAR(b.ax[1], -12.0 / 15.625, tolerance);
    GS_CHECK_NEAR(b.ay[0], 0.0, tolerance);
    GS_CHECK_NEAR(b.az[0], 0.0, tolerance);
    k->cleanup(ws);
    gs_bodies_free(&b);

    GS_REQUIRE(gs_bodies_alloc(&b, 3) == 0);
    b.x[0] = -2;
    b.x[2] = 2;
    b.mass[0] = b.mass[1] = b.mass[2] = 1;
    GS_REQUIRE(k->init(&ws, &b, &p) == 0);
    k->compute(ws, &b, &p);
    double expected = 4.0 / 15.625 + 8.0 / pow(18.25, 1.5);
    GS_CHECK_NEAR(b.ax[0], expected, tolerance);
    GS_CHECK_NEAR(b.ax[1], 0.0, tolerance);
    GS_CHECK_NEAR(b.ax[2], -expected, tolerance);
    k->cleanup(ws);
    gs_bodies_free(&b);

    GS_REQUIRE(gs_bodies_alloc(&b, 500) == 0);
    GS_REQUIRE(gs_init_plummer(&b, 42) == 0);
    p.softening = GS_REAL(0.01);
    GS_REQUIRE(k->init(&ws, &b, &p) == 0);
    k->compute(ws, &b, &p);
    double fx = 0.0, fy = 0.0, fz = 0.0, sum = 0.0;
    for (size_t i = 0; i < b.n; ++i) {
        double x = (double)b.mass[i] * b.ax[i];
        double y = (double)b.mass[i] * b.ay[i];
        double z = (double)b.mass[i] * b.az[i];
        fx += x;
        fy += y;
        fz += z;
        sum += sqrt(x * x + y * y + z * z);
    }
    GS_REQUIRE(sum > 0.0);
    double residual = sqrt(fx * fx + fy * fy + fz * fz) / sum;
    printf("relative net force=%.9g\n", residual);
    GS_CHECK_NEAR(residual, 0.0, tolerance);
    k->cleanup(ws);
    gs_bodies_free(&b);
    return gs_test_finish();
}
