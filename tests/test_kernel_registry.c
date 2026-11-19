#include "galaxysim/galaxysim.h"
#include "gs_test.h"

#include <stdint.h>
#include <string.h>

int main(void) {
    GS_REQUIRE(gs_kernel_count() >= 1);
    for (size_t i = 0; i < gs_kernel_count(); ++i) {
        const gs_kernel *kernel = gs_kernel_at(i);
        GS_REQUIRE(kernel != NULL);
        GS_REQUIRE(kernel->name != NULL);
        GS_CHECK(kernel->name[0] != '\0');
        GS_REQUIRE(kernel->description != NULL);
        GS_CHECK(kernel->description[0] != '\0');
        GS_CHECK(kernel->init != NULL);
        GS_CHECK(kernel->compute != NULL);
        GS_CHECK(kernel->cleanup != NULL);
        GS_CHECK(gs_kernel_find(kernel->name) == kernel);
        for (size_t j = 0; j < i; ++j) {
            GS_CHECK(strcmp(kernel->name, gs_kernel_at(j)->name) != 0);
        }
    }
    GS_CHECK(gs_kernel_at(gs_kernel_count()) == NULL);
    GS_CHECK(gs_kernel_at(SIZE_MAX) == NULL);
    GS_CHECK(gs_kernel_find("nope") == NULL);
    GS_CHECK(gs_kernel_find("") == NULL);
    GS_CHECK(gs_kernel_find(NULL) == NULL);

    const gs_kernel *zero = gs_kernel_find("zero");
    GS_REQUIRE(zero != NULL);
    gs_bodies b;
    GS_REQUIRE(gs_bodies_alloc(&b, 100) == 0);
    gs_force_params params = {.G = GS_REAL(1.0), .softening = GS_REAL(0.01)};
    void *workspace = &b;
    GS_REQUIRE(zero->init(&workspace, &b, &params) == 0);
    GS_CHECK(workspace == NULL);
    for (int run = 0; run < 3; ++run) {
        for (size_t i = 0; i < b.n_padded; ++i) {
            b.ax[i] = b.ay[i] = b.az[i] = GS_REAL(3.0);
        }
        b.x[0] = GS_REAL(7.0);
        b.mass[0] = GS_REAL(1.0);
        zero->compute(workspace, &b, &params);
        for (size_t i = 0; i < b.n_padded; ++i) {
            GS_CHECK(b.ax[i] == GS_REAL(0.0));
            GS_CHECK(b.ay[i] == GS_REAL(0.0));
            GS_CHECK(b.az[i] == GS_REAL(0.0));
        }
        GS_CHECK(b.x[0] == GS_REAL(7.0));
        GS_CHECK(b.mass[0] == GS_REAL(1.0));
    }
    zero->cleanup(workspace);
    gs_bodies_free(&b);
    return gs_test_finish();
}
