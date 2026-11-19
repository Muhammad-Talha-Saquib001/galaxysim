#include "galaxysim/galaxysim.h"
#include "gs_test.h"
#include "plummer_checks.h"

int main(void) {
    enum { count = 1000, steps = 240, sample_every = 20 };
    gs_bodies b;
    GS_REQUIRE(gs_bodies_alloc(&b, count) == 0);
    GS_REQUIRE(gs_init_plummer(&b, 42) == 0);
    const gs_kernel *k = gs_kernel_find("seq");
    GS_REQUIRE(k != NULL);
    gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.02)};
    void *ws = NULL;
    GS_REQUIRE(k->init(&ws, &b, &p) == 0);
    gs_leapfrog_init(&b, k, ws, &p);
    gs_diagnostics initial;
    gs_diagnostics_compute(&b, p.G, p.softening, &initial);
    GS_REQUIRE(initial.total < 0.0);
    double radii[count];
    double initial_radius = half_mass_radius(&b, radii);
    double max_drift = 0.0, max_virial_error = 0.0, max_radius_change = 0.0, max_momentum = 0.0;
    for (int step = 1; step <= steps; ++step) {
        gs_leapfrog_step(&b, k, ws, &p, GS_REAL(0.005));
        if (step % sample_every == 0) {
            gs_diagnostics current;
            gs_diagnostics_compute(&b, p.G, p.softening, &current);
            GS_CHECK(isfinite(current.total));
            max_drift = fmax(max_drift, fabs((current.total - initial.total) / initial.total));
            max_virial_error = fmax(max_virial_error, fabs(current.virial_ratio - 0.5));
            double radius = half_mass_radius(&b, radii);
            max_radius_change = fmax(max_radius_change, fabs(radius / initial_radius - 1.0));
            double *momentum = current.momentum;
            max_momentum = fmax(max_momentum, hypot(hypot(momentum[0], momentum[1]), momentum[2]));
        }
    }
    printf("maximum energy drift=%.9g virial error=%.9g radius change=%.9g momentum=%.9g\n",
           max_drift, max_virial_error, max_radius_change, max_momentum);
    GS_CHECK_NEAR(max_drift, 0.0, 5e-5);
    GS_CHECK_NEAR(max_virial_error, 0.0, 0.02);
    GS_CHECK_NEAR(max_radius_change, 0.0, 0.08);
    GS_CHECK_NEAR(max_momentum, 0.0, GS_REAL_BYTES == 4 ? 1e-6 : 1e-12);
    k->cleanup(ws);
    gs_bodies_free(&b);
    return gs_test_finish();
}
