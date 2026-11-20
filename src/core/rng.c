#include "galaxysim/rng.h"

static uint64_t splitmix64(uint64_t *state) {
    *state += UINT64_C(0x9e3779b97f4a7c15);
    uint64_t z = *state;
    z = (z ^ (z >> 30)) * UINT64_C(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)) * UINT64_C(0x94d049bb133111eb);
    return z ^ (z >> 31);
}

static uint64_t rotate_left(uint64_t x, unsigned int bits) {
    return (x << bits) | (x >> (64 - bits));
}

void gs_rng_seed(gs_rng *rng, uint64_t seed) {
    for (int i = 0; i < 4; ++i) {
        rng->state[i] = splitmix64(&seed);
    }
}

uint64_t gs_rng_next_u64(gs_rng *rng) {
    uint64_t *s = rng->state;
    uint64_t result = rotate_left(s[1] * 5, 7) * 9;
    uint64_t t = s[1] << 17;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotate_left(s[3], 45);
    return result;
}

double gs_rng_uniform(gs_rng *rng) { return (double)(gs_rng_next_u64(rng) >> 11) * 0x1p-53; }
