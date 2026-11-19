#include "galaxysim/memory.h"

#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <malloc.h>
#endif

void *gs_aligned_alloc(size_t bytes) {
    if (bytes == 0 || bytes > SIZE_MAX - (GS_ALIGNMENT - 1)) {
        return NULL;
    }
    size_t rounded = (bytes + GS_ALIGNMENT - 1) / GS_ALIGNMENT * GS_ALIGNMENT;
#ifdef _WIN32
    void *p = _aligned_malloc(rounded, GS_ALIGNMENT);
#else
    void *p = aligned_alloc(GS_ALIGNMENT, rounded);
#endif
    if (p != NULL) {
        memset(p, 0, rounded);
    }
    return p;
}

void gs_aligned_free(void *p) {
#ifdef _WIN32
    _aligned_free(p);
#else
    free(p);
#endif
}
