#include <errno.h>
#include <omp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#ifdef _WIN32
#include <direct.h>
#endif

#include "args.h"
#include "galaxysim/galaxysim.h"

typedef enum initial_condition { IC_PLUMMER, IC_GALAXY_COLLISION } initial_condition;

typedef struct options {
    size_t n, steps;
    real dt, eps;
    uint64_t seed;
    initial_condition ic;
    gs_galaxy_params galaxy;
    const gs_kernel *kernel;
    size_t energy_every, snapshot_every;
    const char *energy_out, *snapshot_dir;
    int help, list_kernels;
} options;

static void usage(FILE *stream) {
    fprintf(stream, "Usage: galaxysim_cli [options]\n"
                    "  --ic=NAME          plummer (default) or galaxy-collision\n"
                    "  --mass-ratio=VALUE Secondary/primary galaxy mass ratio (default: 1)\n"
                    "  --separation=VALUE Initial galaxy separation (default: 6)\n"
                    "  --inclination=DEG  Secondary disk tilt, 0 to 180 degrees (default: 35)\n"
                    "  --n=N              Number of bodies (default: 1000)\n"
                    "  --steps=N          Time steps (default: 100, 0 writes initial state only)\n"
                    "  --dt=VALUE         Positive time step (default: 0.01)\n"
                    "  --eps=VALUE        Positive gravitational softening (default: 0.01)\n"
                    "  --seed=N           Unsigned 64-bit random seed (default: 42)\n"
                    "  --kernel=NAME      Force kernel (default: seq)\n"
                    "  --energy-out=PATH  Write energy CSV at step 0 and at the final step\n"
                    "  --energy-every=N   Also write energy every N steps (default: 0)\n"
                    "  --out=DIR          Write binary snapshots at step 0 and at the final step\n"
                    "  --snapshot-every=N Also write snapshots every N steps (default: 0)\n"
                    "                     Uses ./snapshots if --out is omitted\n"
                    "  --list-kernels     List available force kernels\n"
                    "  --help             Show this help\n");
}

static int parse_option(const char *arg, options *opts) {
    if (strcmp(arg, "--help") == 0) {
        opts->help = 1;
        return 1;
    }
    if (strcmp(arg, "--list-kernels") == 0) {
        opts->list_kernels = 1;
        return 1;
    }

    const char *equals = strchr(arg, '=');
    if (equals == NULL || equals[1] == '\0') {
        return 0;
    }
    const char *value = equals + 1;
    size_t prefix_length = (size_t)(value - arg);
    if (strncmp(arg, "--n=", prefix_length) == 0) {
        return parse_size(value, &opts->n) && gs_bodies_padded_count(opts->n) != 0;
    }
    if (strncmp(arg, "--steps=", prefix_length) == 0) {
        return parse_size(value, &opts->steps);
    }
    if (strncmp(arg, "--dt=", prefix_length) == 0) {
        return parse_positive(value, &opts->dt);
    }
    if (strncmp(arg, "--eps=", prefix_length) == 0) {
        if (!parse_positive(value, &opts->eps)) {
            return 0;
        }
        real eps2 = opts->eps * opts->eps;
        real inv_r = GS_REAL(1.0) / opts->eps;
        return eps2 > 0 && isfinite(eps2) && isfinite(inv_r * inv_r * inv_r);
    }
    if (strncmp(arg, "--seed=", prefix_length) == 0) {
        return parse_uint64(value, &opts->seed);
    }
    if (strncmp(arg, "--ic=", prefix_length) == 0) {
        if (strcmp(value, "plummer") == 0) {
            opts->ic = IC_PLUMMER;
            return 1;
        }
        if (strcmp(value, "galaxy-collision") == 0) {
            opts->ic = IC_GALAXY_COLLISION;
            return 1;
        }
        return 0;
    }
    if (strncmp(arg, "--mass-ratio=", prefix_length) == 0) {
        return parse_positive(value, &opts->galaxy.mass_ratio);
    }
    if (strncmp(arg, "--separation=", prefix_length) == 0) {
        return parse_positive(value, &opts->galaxy.separation);
    }
    if (strncmp(arg, "--inclination=", prefix_length) == 0) {
        real degrees;
        if (!parse_real(value, &degrees) || degrees < 0 || degrees > 180) {
            return 0;
        }
        opts->galaxy.inclination = (real)(degrees * (acos(-1.0) / 180.0));
        return 1;
    }
    if (strncmp(arg, "--kernel=", prefix_length) == 0) {
        opts->kernel = gs_kernel_find(value);
        return opts->kernel != NULL;
    }
    if (strncmp(arg, "--energy-every=", prefix_length) == 0) {
        return parse_size(value, &opts->energy_every);
    }
    if (strncmp(arg, "--snapshot-every=", prefix_length) == 0) {
        return parse_size(value, &opts->snapshot_every);
    }
    if (strncmp(arg, "--energy-out=", prefix_length) == 0) {
        opts->energy_out = value;
        return 1;
    }
    if (strncmp(arg, "--out=", prefix_length) == 0) {
        opts->snapshot_dir = value;
        return 1;
    }
    return 0;
}

static int make_directory(const char *path) {
#ifdef _WIN32
    int result = _mkdir(path);
#else
    int result = mkdir(path, 0777);
#endif
    return result == 0 || errno == EEXIST;
}

static int write_snapshot(const char *dir, const gs_bodies *b, size_t step, double time) {
    const char *format = "%s/step-%08zu.gsim";
    int length = snprintf(NULL, 0, format, dir, step);
    if (length < 0) {
        return 0;
    }
    size_t bytes = (size_t)length + 1;
    char *path = malloc(bytes);
    if (path == NULL) {
        return 0;
    }
    snprintf(path, bytes, format, dir, step);
    int ok = gs_snapshot_write(path, b, step, time) == 0;
    if (!ok) {
        fprintf(stderr, "Could not write snapshot: %s\n", path);
    }
    free(path);
    return ok;
}

static double relative_drift(double energy, double initial) {
    if (initial == 0.0) {
        return energy == 0.0 ? 0.0 : NAN;
    }
    return (energy - initial) / fabs(initial);
}

static int record_state(const options *opts, const gs_bodies *b, const gs_force_params *params,
                        size_t step, FILE *energy, double *initial, double *drift) {
    int endpoint = step == 0 || step == opts->steps;
    double time = (double)step * opts->dt;
    if (endpoint || (energy != NULL && opts->energy_every && step % opts->energy_every == 0)) {
        gs_diagnostics d;
        gs_diagnostics_compute(b, params->G, params->softening, &d);
        if (!isfinite(d.total)) {
            fprintf(stderr, "Non-finite energy at step %zu\n", step);
            return 0;
        }
        if (step == 0) {
            *initial = d.total;
        }
        *drift = relative_drift(d.total, *initial);
        if (energy != NULL &&
            fprintf(energy,
                    "%zu,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,"
                    "%.17g,%.17g\n",
                    step, time, d.kinetic, d.potential, d.total, *drift, d.momentum[0],
                    d.momentum[1], d.momentum[2], d.angular_momentum[0], d.angular_momentum[1],
                    d.angular_momentum[2], d.virial_ratio) < 0) {
            fprintf(stderr, "Could not write energy CSV: %s\n", opts->energy_out);
            return 0;
        }
    }
    return opts->snapshot_dir == NULL ||
           !(endpoint || (opts->snapshot_every && step % opts->snapshot_every == 0)) ||
           write_snapshot(opts->snapshot_dir, b, step, time);
}

static int simulate(const options *opts) {
    gs_bodies b;
    if (gs_bodies_alloc(&b, opts->n) != 0) {
        fprintf(stderr, "Could not allocate %zu bodies\n", opts->n);
        return 1;
    }
    int init = opts->ic == IC_GALAXY_COLLISION
                   ? gs_init_galaxy_collision(&b, &opts->galaxy, opts->seed)
                   : gs_init_plummer(&b, opts->seed);
    if (init != 0) {
        fprintf(stderr, "Could not generate initial conditions\n");
        gs_bodies_free(&b);
        return 1;
    }
    gs_force_params params = {.G = GS_REAL(1.0), .softening = opts->eps};
    void *workspace = NULL;
    if (opts->kernel->init(&workspace, &b, &params) != 0) {
        fprintf(stderr, "Could not initialize kernel: %s\n", opts->kernel->name);
        gs_bodies_free(&b);
        return 1;
    }

    FILE *energy = NULL;
    int ok = 1;
    if (opts->snapshot_dir != NULL && !make_directory(opts->snapshot_dir)) {
        fprintf(stderr, "Could not create snapshot directory: %s\n", opts->snapshot_dir);
        ok = 0;
    }
    if (ok && opts->energy_out != NULL) {
        energy = fopen(opts->energy_out, "w");
        if (energy == NULL || fputs("step,time,kinetic,potential,total,rel_energy_drift,px,py,pz,"
                                    "lx,ly,lz,virial_ratio\n",
                                    energy) == EOF) {
            fprintf(stderr, "Could not open energy CSV for writing: %s\n", opts->energy_out);
            ok = 0;
        }
    }

    double elapsed = 0.0, initial = 0.0, drift = 0.0;
    if (ok) {
        gs_leapfrog_init(&b, opts->kernel, workspace, &params);
        ok = record_state(opts, &b, &params, 0, energy, &initial, &drift);
    }
    for (size_t i = 0; ok && i < opts->steps; ++i) {
        double begin = gs_wtime();
        gs_leapfrog_step(&b, opts->kernel, workspace, &params, opts->dt);
        elapsed += gs_wtime() - begin;
        ok = record_state(opts, &b, &params, i + 1, energy, &initial, &drift);
    }

    if (energy != NULL && fclose(energy) != 0) {
        fprintf(stderr, "Could not finish energy CSV: %s\n", opts->energy_out);
        ok = 0;
    }
    opts->kernel->cleanup(workspace);
    gs_bodies_free(&b);

    if (!ok) {
        return 1;
    }
    double per_step = opts->steps ? elapsed / (double)opts->steps : 0.0;
    double interactions = 0.0;
    if (per_step > 0.0 && strcmp(opts->kernel->name, "zero") != 0) {
        interactions = (double)opts->n * (opts->n - 1) / per_step;
    }
    printf("bodies=%zu steps=%zu total_s=%.6g time_per_step_s=%.6g interactions_per_s=%.6g "
           "final_relative_energy_drift=%.6g\n",
           opts->n, opts->steps, elapsed, per_step, interactions, drift);
    return 0;
}

int main(int argc, char **argv) {
    options opts = {.n = 1000,
                    .steps = 100,
                    .dt = GS_REAL(0.01),
                    .eps = GS_REAL(0.01),
                    .seed = 42,
                    .ic = IC_PLUMMER,
                    .galaxy = {.mass_ratio = GS_REAL(1.0),
                               .separation = GS_REAL(6.0),
                               .inclination = (real)(35.0 * acos(-1.0) / 180.0)},
                    .kernel = gs_kernel_find("seq")};
    for (int i = 1; i < argc; ++i) {
        if (!parse_option(argv[i], &opts)) {
            fprintf(stderr, "Invalid option or value: %s\n", argv[i]);
            usage(stderr);
            return 2;
        }
    }
    if (opts.help) {
        usage(stdout);
        return 0;
    }
    if (opts.list_kernels) {
        for (size_t i = 0; i < gs_kernel_count(); ++i) {
            const gs_kernel *entry = gs_kernel_at(i);
            printf("%s: %s\n", entry->name, entry->description);
        }
        return 0;
    }
    if (!isfinite((double)opts.steps * opts.dt)) {
        fprintf(stderr, "The requested simulation duration exceeds the supported range\n");
        usage(stderr);
        return 2;
    }
    if (opts.ic == IC_GALAXY_COLLISION && opts.n < 4) {
        fprintf(stderr, "Galaxy collision requires at least four bodies\n");
        return 2;
    }
    opts.galaxy.softening = opts.eps;
    if (opts.snapshot_dir == NULL && opts.snapshot_every != 0) {
        opts.snapshot_dir = "snapshots";
    }
    printf("galaxysim %s\n", galaxysim_version());
    printf("omp_get_max_threads() = %d\n", omp_get_max_threads());
    printf("kernel = %s\n", opts.kernel->name);
    return simulate(&opts);
}
