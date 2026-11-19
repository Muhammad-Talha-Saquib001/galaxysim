#include "galaxysim/memory.h"
#include "gs_test.h"

#include <stdint.h>

int main(void) {
    const size_t sizes[] = {1, 7, 64, 1000, 1000000};
    for (size_t i = 0; i < sizeof(sizes) / sizeof(sizes[0]); ++i) {
        unsigned char *p = gs_aligned_alloc(sizes[i]);
        GS_REQUIRE(p != NULL);
        GS_CHECK((uintptr_t)p % GS_ALIGNMENT == 0);
        for (size_t j = 0; j < sizes[i]; ++j) {
            GS_CHECK_EQ_INT(p[j], 0);
            p[j] = 1;
        }
        gs_aligned_free(p);
    }
    GS_CHECK(gs_aligned_alloc(0) == NULL);
    GS_CHECK(gs_aligned_alloc(SIZE_MAX) == NULL);
    GS_CHECK(gs_aligned_alloc(SIZE_MAX - GS_ALIGNMENT + 2) == NULL);
    gs_aligned_free(NULL);
    return gs_test_finish();
}
