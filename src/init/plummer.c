#include "galaxysim/init.h"
#include "galaxysim/rng.h"

static const double pi = 3.14159265358979323846;

static void isotropic_vector(gs_rng *rng, double length, real *x, real *y, real *z) {
    double cosine = 2.0 * gs_rng_uniform(rng) - 1.0;
    double angle = 2.0 * pi * gs_rng_uniform(rng);
    double projected = length * sqrt(1.0 - cosine * cosine);
    *x = (real)(projected * cos(angle));
    *y = (real)(projected * sin(angle));
    *z = (real)(length * cosine);
}

int gs_init_plummer(gs_bodies *b, uint64_t seed) {
    if (b == NULL || b->n == 0) {
        return 1;
    }

    /* The continuous model has E = -3*pi/(64*a) for G = M = 1. */
    const double a = 3.0 * pi / 16.0;
    gs_rng rng;
    gs_rng_seed(&rng, seed);
    double mean_x = 0.0, mean_y = 0.0, mean_z = 0.0;
    double mean_vx = 0.0, mean_vy = 0.0, mean_vz = 0.0;
    real mass = (real)(1.0 / (double)b->n);
    for (size_t i = 0; i < b->n; ++i) {
        /* Sample the cumulative mass up to the radius enclosing 99.9% of the model. */
        double u = pow(0.999 * gs_rng_uniform(&rng), 2.0 / 3.0);
        double radius = a * sqrt(u / (1.0 - u));
        isotropic_vector(&rng, radius, &b->x[i], &b->y[i], &b->z[i]);

        /* Speed divided by escape speed has density proportional to q^2*(1-q^2)^3.5. */
        double q, height;
        do {
            q = gs_rng_uniform(&rng);
            height = 0.1 * gs_rng_uniform(&rng);
        } while (height >= q * q * pow(1.0 - q * q, 3.5));
        double speed = q * sqrt(2.0 / hypot(radius, a));
        isotropic_vector(&rng, speed, &b->vx[i], &b->vy[i], &b->vz[i]);
        b->mass[i] = mass;

        mean_x += b->x[i];
        mean_y += b->y[i];
        mean_z += b->z[i];
        mean_vx += b->vx[i];
        mean_vy += b->vy[i];
        mean_vz += b->vz[i];
    }

    double inv_n = 1.0 / (double)b->n;
    for (size_t i = 0; i < b->n; ++i) {
        b->x[i] = (real)(b->x[i] - mean_x * inv_n);
        b->y[i] = (real)(b->y[i] - mean_y * inv_n);
        b->z[i] = (real)(b->z[i] - mean_z * inv_n);
        b->vx[i] = (real)(b->vx[i] - mean_vx * inv_n);
        b->vy[i] = (real)(b->vy[i] - mean_vy * inv_n);
        b->vz[i] = (real)(b->vz[i] - mean_vz * inv_n);
    }
    gs_bodies_zero_accel(b);
    return 0;
}
