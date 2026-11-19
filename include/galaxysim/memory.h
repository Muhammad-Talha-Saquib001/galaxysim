#ifndef GALAXYSIM_MEMORY_H
#define GALAXYSIM_MEMORY_H

#include <stddef.h>

#define GS_ALIGNMENT 64

/* Zero-filled, 64-byte aligned storage. Zero size and overflow return NULL. */
void *gs_aligned_alloc(size_t bytes);
void gs_aligned_free(void *p);

#endif
