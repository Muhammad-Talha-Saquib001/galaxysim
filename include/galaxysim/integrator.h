#ifndef GALAXYSIM_INTEGRATOR_H
#define GALAXYSIM_INTEGRATOR_H

#include "galaxysim/kernel.h"

void gs_leapfrog_init(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p);
void gs_leapfrog_step(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p,
                      real dt);

#endif
