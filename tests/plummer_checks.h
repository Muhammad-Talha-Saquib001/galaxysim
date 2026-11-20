#ifndef GALAXYSIM_TESTS_PLUMMER_CHECKS_H
#define GALAXYSIM_TESTS_PLUMMER_CHECKS_H

#include "galaxysim/bodies.h"

#include <stdlib.h>

static int compare_radii(const void *left, const void *right) {
    double a = *(const double *)left, b = *(const double *)right;
    return (a > b) - (a < b);
}

static inline double half_mass_radius(const gs_bodies *body, double *radii) {
    for (size_t i = 0; i < body->n; ++i) {
        double x = body->x[i], y = body->y[i], z = body->z[i];
        radii[i] = sqrt(x * x + y * y + z * z);
    }
    qsort(radii, body->n, sizeof(*radii), compare_radii);
    return radii[(body->n - 1) / 2];
}

#endif
