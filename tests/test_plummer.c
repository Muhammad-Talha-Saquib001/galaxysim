#include <string.h>

#include "galaxysim/galaxysim.h"
#include "gs_test.h"
#include "plummer_checks.h"

int main(void) {
    enum { count = 2000 };
    gs_bodies b, repeat;
    GS_REQUIRE(gs_bodies_alloc(&b, count) == 0);
    GS_REQUIRE(gs_bodies_alloc(&repeat, count) == 0);
    GS_REQUIRE(gs_init_plummer(&b, 42) == 0);
    GS_REQUIRE(gs_init_plummer(&repeat, 42) == 0);
    const real *fields[] = {b.x, b.y, b.z, b.vx, b.vy, b.vz, b.ax, b.ay, b.az, b.mass};
    const real *repeat_fields[] = {repeat.x,  repeat.y,  repeat.z,  repeat.vx, repeat.vy,
                                   repeat.vz, repeat.ax, repeat.ay, repeat.az, repeat.mass};
    for (size_t i = 0; i < sizeof(fields) / sizeof(fields[0]); ++i) {
        GS_CHECK(memcmp(fields[i], repeat_fields[i], b.n_padded * sizeof(real)) == 0);
    }
    double mass = 0.0;
    for (size_t i = 0; i < b.n; ++i) {
        GS_CHECK(b.mass[i] == (real)(1.0 / count));
        mass += b.mass[i];
    }
    for (size_t i = b.n; i < b.n_padded; ++i) {
        GS_CHECK(b.mass[i] == GS_REAL(0.0));
    }
    GS_CHECK_NEAR(mass, 1.0, GS_REAL_BYTES == 4 ? 1e-7 : 1e-12);

    gs_diagnostics d;
    gs_diagnostics_compute(&b, GS_REAL(1.0), GS_REAL(0.0), &d);
    double radii[count];
    double radius = half_mass_radius(&b, radii);
    printf("initial energy=%.9g half-mass radius=%.9g\n", d.total, radius);
    GS_CHECK_REL_NEAR(radius, 0.77, 0.05);
    GS_CHECK_NEAR(d.total, -0.25, 0.02);
    for (int axis = 0; axis < 3; ++axis) {
        double tolerance = GS_REAL_BYTES == 4 ? 1e-7 : 1e-12;
        GS_CHECK_NEAR(d.centre_of_mass[axis], 0.0, tolerance);
        GS_CHECK_NEAR(d.momentum[axis], 0.0, tolerance);
    }
    gs_bodies_free(&repeat);
    gs_bodies_free(&b);
    return gs_test_finish();
}
