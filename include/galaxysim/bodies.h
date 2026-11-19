#ifndef GALAXYSIM_BODIES_H
#define GALAXYSIM_BODIES_H

#include <stddef.h>

#include "galaxysim/real.h"

typedef struct gs_bodies {
    size_t n;
    size_t n_padded;
    real *x, *y, *z;
    real *vx, *vy, *vz;
    real *ax, *ay, *az;
    real *mass;
} gs_bodies;

/* Returns zero for zero size or overflow. */
size_t gs_bodies_padded_count(size_t n);
/* b must be empty or uninitialized. Free an existing allocation before reusing b. */
int gs_bodies_alloc(gs_bodies *b, size_t n);
void gs_bodies_free(gs_bodies *b);
void gs_bodies_zero_accel(gs_bodies *b);
/* Both systems must be allocated with equal n. Self-copy is supported. */
int gs_bodies_copy(gs_bodies *dst, const gs_bodies *src);

#endif
