#ifndef GALAXYSIM_INIT_H
#define GALAXYSIM_INIT_H

#include <stdint.h>

#include "galaxysim/bodies.h"

/* Fill preallocated bodies with a seeded equal-mass Plummer sphere in N-body units. */
int gs_init_plummer(gs_bodies *b, uint64_t seed);

typedef struct gs_galaxy_params {
    real mass_ratio;  /* Secondary mass divided by primary mass. */
    real separation;  /* Distance between the galaxies' centres of mass. */
    real inclination; /* Secondary disk tilt around X, in radians. */
    real softening;   /* Positive length, matching the force kernel. */
} gs_galaxy_params;

/* Fill at least four preallocated bodies with two approaching disk galaxies. */
int gs_init_galaxy_collision(gs_bodies *b, const gs_galaxy_params *p, uint64_t seed);

#endif
