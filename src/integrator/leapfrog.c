#include "galaxysim/integrator.h"

#include <omp.h>

static inline void kick(gs_bodies *b, size_t i, real half_dt) {
    b->vx[i] += half_dt * b->ax[i];
    b->vy[i] += half_dt * b->ay[i];
    b->vz[i] += half_dt * b->az[i];
}

static inline void kick_drift(gs_bodies *b, size_t i, real half_dt, real dt) {
    kick(b, i, half_dt);
    b->x[i] += dt * b->vx[i];
    b->y[i] += dt * b->vy[i];
    b->z[i] += dt * b->vz[i];
}

void gs_leapfrog_init(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p) {
    k->compute(ws, b, p);
}

void gs_leapfrog_step(gs_bodies *b, const gs_kernel *k, void *ws, const gs_force_params *p,
                      real dt) {
    real half_dt = GS_REAL(0.5) * dt;
    if (omp_get_max_threads() == 1) {
        for (size_t i = 0; i < b->n; ++i) {
            kick_drift(b, i, half_dt, dt);
        }
        k->compute(ws, b, p);
        for (size_t i = 0; i < b->n; ++i) {
            kick(b, i, half_dt);
        }
        return;
    }
#pragma omp parallel for schedule(static)
    for (size_t i = 0; i < b->n; ++i) {
        kick_drift(b, i, half_dt, dt);
    }

    k->compute(ws, b, p);

#pragma omp parallel for schedule(static)
    for (size_t i = 0; i < b->n; ++i) {
        kick(b, i, half_dt);
    }
}
