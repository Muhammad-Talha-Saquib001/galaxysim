#include <omp.h>

#include "galaxysim/galaxysim.h"
#include "gs_test.h"

int main(void) {
    gs_bodies b;
    GS_REQUIRE(gs_bodies_alloc(&b, 2) == 0);
    b.x[0] = -1;
    b.x[1] = 1;
    b.vy[0] = 2;
    b.vy[1] = -1;
    b.mass[0] = 3;
    b.mass[1] = 4;
    gs_diagnostics d;
    gs_diagnostics_compute(&b, GS_REAL(2.0), GS_REAL(1.5), &d);
    GS_CHECK_NEAR(d.kinetic, 8.0, 1e-12);
    GS_CHECK_NEAR(d.potential, -9.6, 1e-12);
    GS_CHECK_NEAR(d.total, -1.6, 1e-12);
    GS_CHECK_NEAR(d.momentum[1], 2.0, 1e-12);
    GS_CHECK_NEAR(d.angular_momentum[2], -10.0, 1e-12);
    GS_CHECK_NEAR(d.centre_of_mass[0], 1.0 / 7.0, 1e-12);
    GS_CHECK_NEAR(d.virial_ratio, 8.0 / 9.6, 1e-12);
    GS_CHECK_NEAR(d.momentum[0], 0.0, 1e-12);
    GS_CHECK_NEAR(d.momentum[2], 0.0, 1e-12);
    gs_bodies_free(&b);

    GS_REQUIRE(gs_bodies_alloc(&b, 300) == 0);
    GS_REQUIRE(gs_init_plummer(&b, 42) == 0);
    gs_diagnostics result, reference;
    int threads = omp_get_max_threads();
    omp_set_num_threads(1);
    gs_diagnostics_compute(&b, GS_REAL(1.0), GS_REAL(0.01), &reference);
    omp_set_num_threads(threads);
    gs_diagnostics_compute(&b, GS_REAL(1.0), GS_REAL(0.01), &result);
    GS_CHECK_REL_NEAR(result.kinetic, reference.kinetic, 1e-12);
    GS_CHECK_REL_NEAR(result.potential, reference.potential, 1e-12);
    GS_CHECK_REL_NEAR(result.total, reference.total, 1e-12);
    GS_CHECK_REL_NEAR(result.virial_ratio, reference.virial_ratio, 1e-12);
    gs_bodies_free(&b);
    return gs_test_finish();
}
