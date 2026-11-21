#include "kernels.h"

#include <string.h>

// clang-format off
static const gs_kernel *const kernels[] = {
    &gs_kernel_n3_atomic,
    &gs_kernel_n3_buffers,
    &gs_kernel_n3_reduction,
    &gs_kernel_n3_simd,
    &gs_kernel_omp_basic,
    &gs_kernel_seq,
    &gs_kernel_seq_n3,
    &gs_kernel_seq_simd,
    &gs_kernel_simd,
    &gs_kernel_tiled,
    &gs_kernel_tiled_simd,
    &gs_kernel_zero,
};
// clang-format on

size_t gs_kernel_count(void) { return sizeof(kernels) / sizeof(kernels[0]); }

const gs_kernel *gs_kernel_at(size_t index) {
    return index < gs_kernel_count() ? kernels[index] : NULL;
}

const gs_kernel *gs_kernel_find(const char *name) {
    if (name == NULL) {
        return NULL;
    }
    for (size_t i = 0; i < gs_kernel_count(); ++i) {
        if (strcmp(name, kernels[i]->name) == 0) {
            return kernels[i];
        }
    }
    return NULL;
}
