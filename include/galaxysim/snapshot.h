#ifndef GALAXYSIM_SNAPSHOT_H
#define GALAXYSIM_SNAPSHOT_H

#include <stdint.h>

#include "galaxysim/bodies.h"

/* Version 1 stores positions, velocities, and masses in the build's precision. */
int gs_snapshot_write(const char *path, const gs_bodies *b, uint64_t step, double time);

/* b must be empty or uninitialized. On failure the outputs are untouched. */
int gs_snapshot_read(const char *path, gs_bodies *b, uint64_t *step, double *time);

#endif
