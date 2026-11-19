#include "galaxysim/bodies.h"
#include "galaxysim/memory.h"
#include "gs_test.h"

#include <stdint.h>

static void check_empty(const gs_bodies *b) {
    GS_CHECK_EQ_INT(b->n, 0);
    GS_CHECK_EQ_INT(b->n_padded, 0);
    GS_CHECK(b->x == NULL && b->y == NULL && b->z == NULL);
    GS_CHECK(b->vx == NULL && b->vy == NULL && b->vz == NULL);
    GS_CHECK(b->ax == NULL && b->ay == NULL && b->az == NULL);
    GS_CHECK(b->mass == NULL);
}

static void check_size(size_t n) {
    gs_bodies b, copy, different;
    GS_REQUIRE(gs_bodies_alloc(&b, n) == 0);
    GS_REQUIRE(gs_bodies_alloc(&copy, n) == 0);
    GS_REQUIRE(gs_bodies_alloc(&different, n + 1) == 0);
    GS_CHECK_EQ_INT(b.n, n);
    GS_CHECK(b.n_padded >= n);
    GS_CHECK_EQ_INT(b.n_padded % (GS_ALIGNMENT / sizeof(real)), 0);
    GS_CHECK_EQ_INT(b.n_padded, gs_bodies_padded_count(n));

    real *fields[] = {b.x, b.y, b.z, b.vx, b.vy, b.vz, b.ax, b.ay, b.az, b.mass};
    real *copied[] = {copy.x,  copy.y,  copy.z,  copy.vx, copy.vy,
                      copy.vz, copy.ax, copy.ay, copy.az, copy.mass};
    for (size_t f = 0; f < sizeof(fields) / sizeof(fields[0]); ++f) {
        GS_CHECK((uintptr_t)fields[f] % GS_ALIGNMENT == 0);
        for (size_t i = 0; i < b.n_padded; ++i) {
            GS_CHECK(fields[f][i] == GS_REAL(0.0));
        }
        for (size_t i = 0; i < n; ++i) {
            fields[f][i] = (real)(f + i + 1);
        }
    }
    for (size_t i = 0; i < n; ++i) {
        b.mass[i] = GS_REAL(1.0);
    }
    for (size_t i = n; i < b.n_padded; ++i) {
        GS_CHECK(b.mass[i] == GS_REAL(0.0));
    }
    GS_CHECK_EQ_INT(gs_bodies_copy(&copy, &b), 0);
    GS_CHECK_EQ_INT(gs_bodies_copy(&b, &b), 0);
    GS_CHECK(gs_bodies_copy(&different, &b) != 0);
    GS_CHECK(different.x[0] == GS_REAL(0.0));
    for (size_t f = 0; f < sizeof(fields) / sizeof(fields[0]); ++f) {
        for (size_t i = 0; i < b.n_padded; ++i) {
            GS_CHECK(copied[f][i] == fields[f][i]);
        }
    }

    for (size_t i = 0; i < b.n_padded; ++i) {
        b.ax[i] = b.ay[i] = b.az[i] = GS_REAL(2.0);
    }
    gs_bodies_zero_accel(&b);
    for (size_t i = 0; i < b.n_padded; ++i) {
        GS_CHECK(b.ax[i] == GS_REAL(0.0));
        GS_CHECK(b.ay[i] == GS_REAL(0.0));
        GS_CHECK(b.az[i] == GS_REAL(0.0));
    }
    GS_CHECK(b.mass[0] == GS_REAL(1.0));
    GS_CHECK(b.x[0] == GS_REAL(1.0));
    gs_bodies_free(&b);
    check_empty(&b);
    gs_bodies_free(&b);
    check_empty(&b);
    gs_bodies_zero_accel(&b);
    gs_bodies_free(&copy);
    gs_bodies_free(&different);
}

int main(void) {
    const size_t sizes[] = {1, 7, 64, 1000};
    for (size_t i = 0; i < sizeof(sizes) / sizeof(sizes[0]); ++i) {
        check_size(sizes[i]);
    }
    gs_bodies invalid;
    GS_CHECK(gs_bodies_alloc(&invalid, 0) != 0);
    check_empty(&invalid);
    GS_CHECK(gs_bodies_alloc(&invalid, SIZE_MAX) != 0);
    check_empty(&invalid);
    GS_CHECK(gs_bodies_alloc(&invalid, SIZE_MAX / sizeof(real)) != 0);
    check_empty(&invalid);
    GS_CHECK_EQ_INT(gs_bodies_padded_count(0), 0);
    GS_CHECK_EQ_INT(gs_bodies_padded_count(SIZE_MAX), 0);
    GS_CHECK(gs_bodies_copy(&invalid, &invalid) != 0);
    return gs_test_finish();
}
