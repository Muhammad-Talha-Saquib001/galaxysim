#include "galaxysim/bodies.h"
#include "galaxysim/memory.h"
#include "gs_test.h"

#include <stdlib.h>

static size_t allocation_calls;
static size_t fail_at;
static size_t live_allocations;

/* This executable supplies a failing allocator in place of the library allocator. */
void *gs_aligned_alloc(size_t bytes) {
    ++allocation_calls;
    if (allocation_calls == fail_at) {
        return NULL;
    }
    void *p = calloc(1, bytes);
    if (p != NULL) {
        ++live_allocations;
    }
    return p;
}

void gs_aligned_free(void *p) {
    if (p != NULL) {
        --live_allocations;
        free(p);
    }
}

int main(void) {
    for (fail_at = 1; fail_at <= 10; ++fail_at) {
        gs_bodies b;
        allocation_calls = 0;
        GS_CHECK(gs_bodies_alloc(&b, 7) != 0);
        GS_CHECK_EQ_INT(allocation_calls, fail_at);
        GS_CHECK_EQ_INT(live_allocations, 0);
        GS_CHECK_EQ_INT(b.n, 0);
        GS_CHECK_EQ_INT(b.n_padded, 0);
        GS_CHECK(b.x == NULL && b.y == NULL && b.z == NULL);
        GS_CHECK(b.vx == NULL && b.vy == NULL && b.vz == NULL);
        GS_CHECK(b.ax == NULL && b.ay == NULL && b.az == NULL);
        GS_CHECK(b.mass == NULL);
        gs_bodies_free(&b);
        GS_CHECK_EQ_INT(live_allocations, 0);
    }
    return gs_test_finish();
}
