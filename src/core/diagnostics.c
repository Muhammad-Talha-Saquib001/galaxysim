#include "galaxysim/diagnostics.h"

void gs_diagnostics_compute(const gs_bodies *b, real G, real softening, gs_diagnostics *out) {
    *out = (gs_diagnostics){0};
    double total_mass = 0.0;
    for (size_t i = 0; i < b->n; ++i) {
        double m = b->mass[i];
        double x = b->x[i], y = b->y[i], z = b->z[i];
        double vx = b->vx[i], vy = b->vy[i], vz = b->vz[i];
        total_mass += m;
        out->kinetic += 0.5 * m * (vx * vx + vy * vy + vz * vz);
        out->momentum[0] += m * vx;
        out->momentum[1] += m * vy;
        out->momentum[2] += m * vz;
        out->angular_momentum[0] += m * (y * vz - z * vy);
        out->angular_momentum[1] += m * (z * vx - x * vz);
        out->angular_momentum[2] += m * (x * vy - y * vx);
        out->centre_of_mass[0] += m * x;
        out->centre_of_mass[1] += m * y;
        out->centre_of_mass[2] += m * z;
    }
    if (total_mass != 0.0) {
        for (int axis = 0; axis < 3; ++axis) {
            out->centre_of_mass[axis] /= total_mass;
        }
    }

    double potential = 0.0;
    double eps2 = (double)softening * softening;
#pragma omp parallel for schedule(static) reduction(+ : potential)
    for (size_t i = 0; i < b->n; ++i) {
        double x = b->x[i], y = b->y[i], z = b->z[i];
        double gm = (double)G * b->mass[i];
        for (size_t j = i + 1; j < b->n; ++j) {
            double dx = b->x[j] - x, dy = b->y[j] - y, dz = b->z[j] - z;
            potential -= gm * b->mass[j] / sqrt(dx * dx + dy * dy + dz * dz + eps2);
        }
    }
    out->potential = potential;
    out->total = out->kinetic + potential;
    out->virial_ratio = potential != 0.0 ? out->kinetic / fabs(potential) : 0.0;
}
