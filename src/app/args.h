#ifndef GALAXYSIM_APP_ARGS_H
#define GALAXYSIM_APP_ARGS_H

#include <errno.h>
#include <float.h>
#include <inttypes.h>
#include <stdlib.h>

#include "galaxysim/real.h"

static inline int parse_uint64(const char *value, uint64_t *out) {
    if (*value < '0' || *value > '9') {
        return 0;
    }
    char *end;
    errno = 0;
    uintmax_t number = strtoumax(value, &end, 10);
    if (errno != 0 || *end != '\0' || number > UINT64_MAX) {
        return 0;
    }
    *out = (uint64_t)number;
    return 1;
}

static inline int parse_size(const char *value, size_t *out) {
    uint64_t number;
    if (!parse_uint64(value, &number) || number > SIZE_MAX) {
        return 0;
    }
    *out = (size_t)number;
    return 1;
}

static inline int parse_real(const char *value, real *out) {
    char *end;
    errno = 0;
    double number = strtod(value, &end);
    if (end == value || *end != '\0' || errno != 0 || !isfinite(number) ||
        (GS_REAL_BYTES == 4 && fabs(number) > FLT_MAX)) {
        return 0;
    }
    *out = (real)number;
    return 1;
}

static inline int parse_positive(const char *value, real *out) {
    return parse_real(value, out) && *out > 0;
}

#endif
