#include <string.h>

#include "galaxysim/galaxysim.h"
#include "gs_test.h"

int main(void) {
    enum { count = 1001 };
    gs_galaxy_params p = {.mass_ratio = GS_REAL(0.5),
                          .separation = GS_REAL(6.0),
                          .inclination = (real)(acos(-1.0) / 4.0),
                          .softening = GS_REAL(0.02)};
    gs_bodies b, repeat;
    GS_REQUIRE(gs_bodies_alloc(&b, count) == 0);
    GS_REQUIRE(gs_bodies_alloc(&repeat, count) == 0);
    GS_REQUIRE(gs_init_galaxy_collision(&b, &p, 12) == 0);
    GS_REQUIRE(gs_init_galaxy_collision(&repeat, &p, 12) == 0);

    const real *fields[] = {b.x, b.y, b.z, b.vx, b.vy, b.vz, b.ax, b.ay, b.az, b.mass};
    const real *same[] = {repeat.x,  repeat.y,  repeat.z,  repeat.vx, repeat.vy,
                          repeat.vz, repeat.ax, repeat.ay, repeat.az, repeat.mass};
    for (size_t i = 0; i < sizeof(fields) / sizeof(fields[0]); ++i) {
        GS_CHECK(memcmp(fields[i], same[i], b.n_padded * sizeof(real)) == 0);
    }
    gs_diagnostics d;
    gs_diagnostics_compute(&b, GS_REAL(1.0), p.softening, &d);
    double tolerance = GS_REAL_BYTES == 4 ? 3e-7 : 1e-12;
    for (int axis = 0; axis < 3; ++axis) {
        GS_CHECK_NEAR(d.centre_of_mass[axis], 0.0, tolerance);
        GS_CHECK_NEAR(d.momentum[axis], 0.0, tolerance);
    }
    size_t second_bulge = 1;
    double primary_mass = b.mass[0];
    while (second_bulge < b.n && b.mass[second_bulge] == b.mass[1]) {
        primary_mass += b.mass[second_bulge++];
    }
    GS_REQUIRE(second_bulge < b.n - 1);
    double secondary_mass = 0.0;
    for (size_t i = second_bulge; i < b.n; ++i) {
        secondary_mass += b.mass[i];
    }
    GS_CHECK_NEAR(primary_mass + secondary_mass, 1.0, tolerance);
    GS_CHECK_NEAR(secondary_mass / primary_mass, p.mass_ratio, tolerance);
    GS_CHECK_NEAR(b.mass[0] / primary_mass, 0.35, tolerance);
    GS_CHECK_NEAR(b.mass[second_bulge] / secondary_mass, 0.35, tolerance);

    double centres[2] = {0.0, 0.0}, bulk_vx[2] = {0.0, 0.0};
    for (size_t i = 0; i < b.n; ++i) {
        int galaxy = i < second_bulge ? 0 : 1;
        centres[galaxy] += (double)b.mass[i] * b.x[i];
        bulk_vx[galaxy] += (double)b.mass[i] * b.vx[i];
        if (galaxy == 0) {
            GS_CHECK(b.z[i] == 0);
        } else {
            double local_y = (double)b.y[i] - b.y[second_bulge];
            double local_z = (double)b.z[i] - b.z[second_bulge];
            GS_CHECK_NEAR(local_z * cos(p.inclination), local_y * sin(p.inclination), tolerance);
        }
    }
    GS_CHECK_NEAR(centres[1] / secondary_mass - centres[0] / primary_mass, p.separation,
                  3.0 * tolerance);
    GS_CHECK(bulk_vx[0] > 0.0 && bulk_vx[1] < 0.0);
    for (size_t i = b.n; i < b.n_padded; ++i) {
        GS_CHECK(b.mass[i] == 0);
    }

    p.mass_ratio = 0;
    GS_CHECK(gs_init_galaxy_collision(&b, &p, 12) != 0);
    gs_bodies_free(&repeat);
    gs_bodies_free(&b);
    return gs_test_finish();
}
