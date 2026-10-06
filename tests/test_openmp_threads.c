#include <omp.h>
#include <stdlib.h>

#include "gs_test.h"

int main(void) {
    int max_threads = omp_get_max_threads();
    GS_CHECK(max_threads >= 1);

    const char *env = getenv("OMP_NUM_THREADS");
    if (env != NULL) {
        /* OMP_NUM_THREADS may be a nesting list like "4,2"; the first value is the top level. */
        char *end = NULL;
        long requested = strtol(env, &end, 10);
        GS_REQUIRE(end != env && (*end == '\0' || *end == ',') && requested > 0);
        GS_CHECK_EQ_INT(max_threads, requested);
    }
    return gs_test_finish();
}
