#ifndef GALAXYSIM_KERNELS_PRIVATE_H
#define GALAXYSIM_KERNELS_PRIVATE_H

#include "galaxysim/kernel.h"

extern const gs_kernel gs_kernel_n3_atomic;
extern const gs_kernel gs_kernel_n3_buffers;
extern const gs_kernel gs_kernel_n3_reduction;
extern const gs_kernel gs_kernel_n3_simd;
extern const gs_kernel gs_kernel_omp_basic;
extern const gs_kernel gs_kernel_seq;
extern const gs_kernel gs_kernel_seq_n3;
extern const gs_kernel gs_kernel_seq_simd;
extern const gs_kernel gs_kernel_simd;
extern const gs_kernel gs_kernel_tiled;
extern const gs_kernel gs_kernel_tiled_simd;
extern const gs_kernel gs_kernel_zero;

#endif
