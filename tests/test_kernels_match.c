#include <omp.h>
#include <string.h>

#include "galaxysim/galaxysim.h"
#include "gs_test.h"

static double acceleration_rms(const gs_bodies *b) {
    double sum = 0.0;
    for (size_t i = 0; i < b->n; ++i) {
        double x = b->ax[i], y = b->ay[i], z = b->az[i];
        sum += x * x + y * y + z * z;
    }
    return sqrt(sum / (double)b->n);
}

static double compare(const gs_bodies *working, const gs_bodies *reference, double rms) {
    const double tolerance = GS_REAL_BYTES == 4 ? 1e-4 : 1e-10;
    double max_error = 0.0;
    for (size_t i = 0; i < working->n; ++i) {
        double dx = (double)working->ax[i] - reference->ax[i];
        double dy = (double)working->ay[i] - reference->ay[i];
        double dz = (double)working->az[i] - reference->az[i];
        double error = sqrt(dx * dx + dy * dy + dz * dz) / rms;
        GS_CHECK(error <= tolerance);
        max_error = fmax(max_error, error);
    }
    return max_error;
}

static void check_kernels(gs_bodies *reference, const gs_force_params *p, int check_smaller_team) {
    gs_bodies working;
    GS_REQUIRE(gs_bodies_alloc(&working, reference->n) == 0);
    const gs_kernel *seq = gs_kernel_find("seq");
    GS_REQUIRE(seq != NULL && gs_kernel_find("omp_basic") != NULL);

    void *ws = NULL;
    GS_REQUIRE(seq->init(&ws, reference, p) == 0);
    seq->compute(ws, reference, p);
    seq->cleanup(ws);
    const double rms = acceleration_rms(reference);
    GS_REQUIRE(isfinite(rms) && rms > 0.0);
    for (size_t j = 0; j < gs_kernel_count(); ++j) {
        const gs_kernel *candidate = gs_kernel_at(j);
        if (strcmp(candidate->name, "zero") == 0) {
            continue;
        }
        GS_REQUIRE(gs_bodies_copy(&working, reference) == 0);
        ws = NULL;
        GS_REQUIRE(candidate->init(&ws, &working, p) == 0);
        double max_error = 0.0;
        for (int repeat = 0; repeat < 5; ++repeat) {
            for (size_t i = 0; i < working.n; ++i) {
                working.ax[i] = working.ay[i] = working.az[i] = (real)(repeat + 7);
            }
            candidate->compute(ws, &working, p);
            max_error = fmax(max_error, compare(&working, reference, rms));
        }
        if (check_smaller_team && omp_get_max_threads() > 1 &&
            (strcmp(candidate->name, "n3_buffers") == 0 ||
             strcmp(candidate->name, "n3_simd") == 0)) {
            /* An active outer region serializes the inner compute, reusing the same workspace. */
            int outer_team = 0;
#pragma omp parallel num_threads(2)
            {
#pragma omp single
                {
                    outer_team = omp_get_num_threads();
                    candidate->compute(ws, &working, p);
                }
            }
            GS_CHECK_EQ_INT(outer_team, 2);
            max_error = fmax(max_error, compare(&working, reference, rms));
            candidate->compute(ws, &working, p);
            max_error = fmax(max_error, compare(&working, reference, rms));
        }
        printf("%s, %zu bodies: maximum normalized force error=%.9g\n", candidate->name,
               reference->n, max_error);
        candidate->cleanup(ws);
    }
    gs_bodies_free(&working);
}

int main(void) {
    GS_REQUIRE(gs_kernel_find("seq_n3") != NULL);
    GS_REQUIRE(gs_kernel_find("n3_atomic") != NULL);
    GS_REQUIRE(gs_kernel_find("n3_buffers") != NULL);
    GS_REQUIRE(gs_kernel_find("n3_reduction") != NULL);
    GS_REQUIRE(gs_kernel_find("n3_simd") != NULL);
    GS_REQUIRE(gs_kernel_find("seq_simd") != NULL);
    GS_REQUIRE(gs_kernel_find("simd") != NULL);
    GS_REQUIRE(gs_kernel_find("tiled") != NULL);
    GS_REQUIRE(gs_kernel_find("tiled_simd") != NULL);
    omp_set_dynamic(0);
    omp_set_max_active_levels(1);
    omp_set_schedule(omp_sched_static, 1);

    gs_bodies reference;
    GS_REQUIRE(gs_bodies_alloc(&reference, 1000) == 0);
    GS_REQUIRE(gs_init_plummer(&reference, 42) == 0);
    const gs_force_params p = {.G = GS_REAL(1.0), .softening = GS_REAL(0.01)};
    check_kernels(&reference, &p, 0);
    gs_bodies_free(&reference);

    GS_REQUIRE(gs_bodies_alloc(&reference, 19) == 0);
    GS_REQUIRE(gs_init_plummer(&reference, 7) == 0);
    for (size_t i = 0; i < reference.n; ++i) {
        reference.mass[i] = (real)i / GS_REAL(171.0);
    }
    const gs_force_params unequal = {.G = GS_REAL(0.75), .softening = GS_REAL(0.125)};
    check_kernels(&reference, &unequal, 1);
    gs_bodies_free(&reference);
    return gs_test_finish();
}
