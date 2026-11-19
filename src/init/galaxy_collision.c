#include "galaxysim/init.h"
#include "galaxysim/rng.h"

static const double two_pi = 6.28318530717958647692;

static void generate_galaxy(gs_bodies *b, size_t first, size_t end, double mass, double tilt,
                            double softening, gs_rng *rng) {
    const double disk_scale = 0.35;
    const double bulge_mass = 0.35 * mass;
    const double disk_mass = mass - bulge_mass;
    const double c = cos(tilt), s = sin(tilt);
    const real star_mass = (real)(disk_mass / (double)(end - first - 1));

    b->x[first] = b->y[first] = b->z[first] = 0;
    b->vx[first] = b->vy[first] = b->vz[first] = 0;
    b->mass[first] = (real)bulge_mass;
    for (size_t i = first + 1; i < end; ++i) {
        /* The surface density yields radial density u*exp(-u), with u = r/scale. */
        double u;
        do {
            u = -log1p(-gs_rng_uniform(rng)) - log1p(-gs_rng_uniform(rng));
        } while (u == 0.0 || u > 8.0);
        double radius = disk_scale * u;
        double angle = two_pi * gs_rng_uniform(rng);
        double cos_a = cos(angle), sin_a = sin(angle);

        /* Estimate circular speed from the softened bulge and enclosed disk mass. */
        double disk_cdf = -expm1(-u) - u * exp(-u);
        double enclosed = bulge_mass + disk_mass * disk_cdf / (1.0 - 9.0 * exp(-8.0));
        double softened = hypot(radius, softening);
        double speed = radius / softened * sqrt(enclosed / softened);

        b->x[i] = (real)(radius * cos_a);
        b->y[i] = (real)(radius * sin_a * c);
        b->z[i] = (real)(radius * sin_a * s);
        b->vx[i] = (real)(-speed * sin_a);
        b->vy[i] = (real)(speed * cos_a * c);
        b->vz[i] = (real)(speed * cos_a * s);
        b->mass[i] = star_mass;
    }
}

static void place_galaxy(gs_bodies *b, size_t first, size_t end, double x, double vx, double vy) {
    double mass = 0.0, px = 0.0, py = 0.0, pz = 0.0, ux = 0.0, uy = 0.0, uz = 0.0;
    for (size_t i = first; i < end; ++i) {
        double m = b->mass[i];
        mass += m;
        px += m * b->x[i];
        py += m * b->y[i];
        pz += m * b->z[i];
        ux += m * b->vx[i];
        uy += m * b->vy[i];
        uz += m * b->vz[i];
    }
    double offset_x = x - px / mass, offset_y = -py / mass, offset_z = -pz / mass;
    double offset_vx = vx - ux / mass, offset_vy = vy - uy / mass, offset_vz = -uz / mass;
    for (size_t i = first; i < end; ++i) {
        b->x[i] = (real)(b->x[i] + offset_x);
        b->y[i] = (real)(b->y[i] + offset_y);
        b->z[i] = (real)(b->z[i] + offset_z);
        b->vx[i] = (real)(b->vx[i] + offset_vx);
        b->vy[i] = (real)(b->vy[i] + offset_vy);
        b->vz[i] = (real)(b->vz[i] + offset_vz);
    }
}

int gs_init_galaxy_collision(gs_bodies *b, const gs_galaxy_params *p, uint64_t seed) {
    if (b == NULL || b->n < 4 || p == NULL || !isfinite(p->mass_ratio) || p->mass_ratio <= 0 ||
        !isfinite(p->separation) || p->separation <= 0 || !isfinite(p->inclination) ||
        !isfinite(p->softening) || p->softening <= 0) {
        return 1;
    }

    const double ratio = p->mass_ratio;
    const double primary = 1.0 / (1.0 + ratio);
    const double secondary = ratio / (1.0 + ratio);
    size_t disk_count = b->n - 2;
    size_t secondary_count = (size_t)round(secondary * (double)disk_count);
    if (secondary_count < 1) {
        secondary_count = 1;
    } else if (secondary_count >= disk_count) {
        secondary_count = disk_count - 1;
    }
    size_t primary_count = disk_count - secondary_count;
    if ((real)(0.35 * primary) == 0 || (real)(0.65 * primary / (double)primary_count) == 0 ||
        (real)(0.35 * secondary) == 0 || (real)(0.65 * secondary / (double)secondary_count) == 0) {
        return 1;
    }
    const size_t split = primary_count + 1;

    gs_rng rng;
    gs_rng_seed(&rng, seed);
    generate_galaxy(b, 0, split, primary, 0.0, p->softening, &rng);
    generate_galaxy(b, split, b->n, secondary, p->inclination, p->softening, &rng);

    /* Inward and tangential components give a bound, off-centre encounter. */
    double escape_speed = sqrt(2.0) / sqrt(hypot(p->separation, p->softening));
    double approach = 0.8 * escape_speed, tangent = 0.3 * escape_speed;
    place_galaxy(b, 0, split, -secondary * p->separation, secondary * approach,
                 -secondary * tangent);
    place_galaxy(b, split, b->n, primary * p->separation, -primary * approach, primary * tangent);
    gs_bodies_zero_accel(b);
    return 0;
}
