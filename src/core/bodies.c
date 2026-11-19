#include "galaxysim/bodies.h"
#include "galaxysim/memory.h"

#include <stdint.h>
#include <string.h>

size_t gs_bodies_padded_count(size_t n) {
    const size_t block = GS_ALIGNMENT / sizeof(real);
    if (n == 0 || n > SIZE_MAX - (block - 1)) {
        return 0;
    }
    size_t padded = (n + block - 1) / block * block;
    return padded <= SIZE_MAX / sizeof(real) ? padded : 0;
}

int gs_bodies_alloc(gs_bodies *b, size_t n) {
    *b = (gs_bodies){0};
    size_t padded = gs_bodies_padded_count(n);
    if (padded == 0) {
        return 1;
    }

    real **fields[] = {&b->x,  &b->y,  &b->z,  &b->vx, &b->vy,
                       &b->vz, &b->ax, &b->ay, &b->az, &b->mass};
    for (size_t i = 0; i < sizeof(fields) / sizeof(fields[0]); ++i) {
        *fields[i] = gs_aligned_alloc(padded * sizeof(real));
        if (*fields[i] == NULL) {
            gs_bodies_free(b);
            return 1;
        }
    }
    b->n = n;
    b->n_padded = padded;
    return 0;
}

void gs_bodies_free(gs_bodies *b) {
    gs_aligned_free(b->x);
    gs_aligned_free(b->y);
    gs_aligned_free(b->z);
    gs_aligned_free(b->vx);
    gs_aligned_free(b->vy);
    gs_aligned_free(b->vz);
    gs_aligned_free(b->ax);
    gs_aligned_free(b->ay);
    gs_aligned_free(b->az);
    gs_aligned_free(b->mass);
    *b = (gs_bodies){0};
}

void gs_bodies_zero_accel(gs_bodies *b) {
    if (b->n_padded == 0) {
        return;
    }
    size_t bytes = b->n_padded * sizeof(real);
    memset(b->ax, 0, bytes);
    memset(b->ay, 0, bytes);
    memset(b->az, 0, bytes);
}

int gs_bodies_copy(gs_bodies *dst, const gs_bodies *src) {
    if (dst->n == 0 || dst->n != src->n || dst->n_padded != src->n_padded) {
        return 1;
    }
    if (dst == src) {
        return 0;
    }
    real *destinations[] = {dst->x,  dst->y,  dst->z,  dst->vx, dst->vy,
                            dst->vz, dst->ax, dst->ay, dst->az, dst->mass};
    const real *sources[] = {src->x,  src->y,  src->z,  src->vx, src->vy,
                             src->vz, src->ax, src->ay, src->az, src->mass};
    for (size_t i = 0; i < sizeof(sources) / sizeof(sources[0]); ++i) {
        memcpy(destinations[i], sources[i], src->n_padded * sizeof(real));
    }
    return 0;
}
