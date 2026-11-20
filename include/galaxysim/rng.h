#ifndef GALAXYSIM_RNG_H
#define GALAXYSIM_RNG_H

#include <stdint.h>

typedef struct gs_rng {
    uint64_t state[4];
} gs_rng;

void gs_rng_seed(gs_rng *rng, uint64_t seed);
uint64_t gs_rng_next_u64(gs_rng *rng);
/* A double uniformly sampled in [0, 1). */
double gs_rng_uniform(gs_rng *rng);

#endif
