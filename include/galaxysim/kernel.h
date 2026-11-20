#ifndef GALAXYSIM_KERNEL_H
#define GALAXYSIM_KERNEL_H

#include "galaxysim/bodies.h"

typedef struct gs_force_params {
    real G;
    real softening; /* Must be positive. */
} gs_force_params;

typedef struct gs_kernel {
    const char *name;
    const char *description;
    int (*init)(void **workspace, const gs_bodies *b, const gs_force_params *p);
    /* Overwrites accelerations for i < n. No allocation or I/O. */
    void (*compute)(void *workspace, gs_bodies *b, const gs_force_params *p);
    void (*cleanup)(void *workspace);
} gs_kernel;

/* Unknown names (including NULL) and out-of-range indices return NULL. */
const gs_kernel *gs_kernel_find(const char *name);
size_t gs_kernel_count(void);
const gs_kernel *gs_kernel_at(size_t index);

#endif
