#ifndef GALAXYSIM_REAL_H
#define GALAXYSIM_REAL_H

#include <math.h>

#ifdef GALAXYSIM_REAL_FLOAT
typedef float real;
#define GS_REAL_BYTES 4
#define GS_REAL(x) x##f
#define gs_sqrt(x) sqrtf(x)
#else
typedef double real;
#define GS_REAL_BYTES 8
#define GS_REAL(x) x
#define gs_sqrt(x) sqrt(x)
#endif

#endif
