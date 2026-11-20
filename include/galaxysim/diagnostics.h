#ifndef GALAXYSIM_DIAGNOSTICS_H
#define GALAXYSIM_DIAGNOSTICS_H

#include "galaxysim/bodies.h"

typedef struct gs_diagnostics {
    double kinetic;
    double potential;
    double total;
    double momentum[3];
    double angular_momentum[3];
    double centre_of_mass[3];
    double virial_ratio;
} gs_diagnostics;

void gs_diagnostics_compute(const gs_bodies *b, real G, real softening, gs_diagnostics *out);

#endif
