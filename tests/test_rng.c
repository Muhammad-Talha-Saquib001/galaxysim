#include "galaxysim/rng.h"
#include "gs_test.h"

int main(void) {
    gs_rng a, b, different;
    gs_rng_seed(&a, 0);
    gs_rng_seed(&b, 0);
    gs_rng_seed(&different, 1);
    uint64_t first = gs_rng_next_u64(&a);
    GS_CHECK(first == gs_rng_next_u64(&b));
    GS_CHECK(first != gs_rng_next_u64(&different));

    gs_rng_seed(&a, 42);
    gs_rng_seed(&b, 42);
    double sum = 0.0;
    const int samples = 10000;
    for (int i = 0; i < samples; ++i) {
        GS_CHECK(gs_rng_next_u64(&a) == gs_rng_next_u64(&b));
        double value = gs_rng_uniform(&a);
        GS_CHECK(value == gs_rng_uniform(&b));
        GS_CHECK(value >= 0.0 && value < 1.0);
        sum += value;
    }
    GS_CHECK_NEAR(sum / samples, 0.5, 0.01);
    return gs_test_finish();
}
