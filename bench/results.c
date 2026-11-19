#define _POSIX_C_SOURCE 200809L

#include "results.h"

#include <errno.h>
#include <inttypes.h>
#include <omp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef __linux__
#include <sys/file.h>
#include <unistd.h>
#endif

#include "build_info.h"
#include "galaxysim/real.h"

#define BENCH_COLUMNS                                                                              \
    "timestamp,git_commit,git_dirty,host,cpu_model,logical_cpus,compiler,build_type,flags,"        \
    "real_bytes,kernel,n,steps,warmup,repeats,threads,omp_proc_bind,omp_places,omp_schedule,seed," \
    "time_median_s,time_min_s,time_max_s,time_per_step_s,interactions_per_s,gflops"

static const char header[] = BENCH_COLUMNS ",initial_condition\n";
static const char legacy_header[] = BENCH_COLUMNS "\n";

static void get_cpu_model(char *model, size_t capacity) {
    snprintf(model, capacity, "unknown");
    FILE *file = fopen("/proc/cpuinfo", "r");
    if (file == NULL) {
        return;
    }
    char line[512];
    while (fgets(line, sizeof(line), file) != NULL) {
        if (strncmp(line, "model name", 10) == 0) {
            char *value = strchr(line, ':');
            if (value != NULL) {
                value += 1 + strspn(value + 1, " \t");
                value[strcspn(value, "\r\n")] = '\0';
                snprintf(model, capacity, "%s", value);
                break;
            }
        }
    }
    fclose(file);
}

static long logical_cpus(void) {
#ifdef __linux__
    long count = sysconf(_SC_NPROCESSORS_ONLN);
    if (count > 0) {
        return count;
    }
#endif
    return omp_get_num_procs();
}

/* Emit a CSV string field followed by its delimiter. */
static void csv_string(FILE *file, const char *value) {
    fputc('"', file);
    if (value != NULL) {
        for (const char *p = value; *p != '\0'; ++p) {
            if (*p == '"') {
                fputc('"', file);
            }
            fputc(*p, file);
        }
    }
    fputs("\",", file);
}

static void write_row(FILE *file, const bench_result *r, int legacy) {
    char timestamp[32] = "unknown";
    char cpu[512];
    char host[256] = "unknown";
    time_t now = time(NULL);
    struct tm *utc = gmtime(&now);
    if (utc != NULL) {
        strftime(timestamp, sizeof(timestamp), "%Y-%m-%dT%H:%M:%SZ", utc);
    }
#ifdef __linux__
    if (gethostname(host, sizeof(host)) != 0) {
        snprintf(host, sizeof(host), "unknown");
    }
    host[sizeof(host) - 1] = '\0';
#else
    const char *computer = getenv("COMPUTERNAME");
    if (computer != NULL) {
        snprintf(host, sizeof(host), "%s", computer);
    }
#endif
    get_cpu_model(cpu, sizeof(cpu));

    csv_string(file, timestamp);
    csv_string(file, BENCH_GIT_COMMIT);
    csv_string(file, BENCH_GIT_DIRTY);
    csv_string(file, host);
    csv_string(file, cpu);
    fprintf(file, "%ld,", logical_cpus());
    csv_string(file, BENCH_COMPILER);
    csv_string(file, BENCH_BUILD_TYPE);
    csv_string(file, BENCH_FLAGS);
    fprintf(file, "%d,", GS_REAL_BYTES);
    csv_string(file, r->kernel);
    fprintf(file, "%zu,%zu,%zu,%zu,%d,", r->n, r->steps, r->warmup, r->repeats, r->threads);
    csv_string(file, getenv("OMP_PROC_BIND"));
    csv_string(file, getenv("OMP_PLACES"));
    csv_string(file, getenv("OMP_SCHEDULE"));

    double per_step = r->median / (double)r->steps;
    double ips = (double)r->n * (double)(r->n - 1) / per_step;
    fprintf(file, "%" PRIu64 ",%.17g,%.17g,%.17g,%.17g,%.17g,%.17g", r->seed, r->median, r->min,
            r->max, per_step, ips, ips * 20.0 / 1e9);
    if (!legacy) {
        fprintf(file, ",%s", r->initial_condition);
    }
    fputc('\n', file);
}

static int prepare_append(FILE *file, int *legacy) {
#ifdef __linux__
    int status;
    do {
        status = flock(fileno(file), LOCK_EX);
    } while (status < 0 && errno == EINTR);
    if (status != 0) {
        return 0;
    }
#endif
    if (fseek(file, 0, SEEK_END) != 0) {
        return 0;
    }
    long size = ftell(file);
    if (size == 0) {
        return fputs(header, file) != EOF;
    }
    if (size < (long)(sizeof(legacy_header) - 1) || fseek(file, 0, SEEK_SET) != 0) {
        return 0;
    }
    char existing[sizeof(header)];
    if (fgets(existing, sizeof(existing), file) == NULL || fseek(file, -1, SEEK_END) != 0 ||
        fgetc(file) != '\n') {
        return 0;
    }
    *legacy = strcmp(existing, legacy_header) == 0;
    return (*legacy || strcmp(existing, header) == 0) && fseek(file, 0, SEEK_END) == 0;
}

int bench_write_result(const char *path, const bench_result *result) {
    if (strcmp(path, "-") == 0) {
        fputs(header, stdout);
        write_row(stdout, result, 0);
        return !ferror(stdout) && fflush(stdout) == 0;
    }

    FILE *file = fopen(path, "a+b");
    if (file == NULL) {
        return 0;
    }
    int legacy = 0;
    int ok = prepare_append(file, &legacy) &&
             (!legacy || strcmp(result->initial_condition, "plummer") == 0);
    if (ok) {
        write_row(file, result, legacy);
        ok = !ferror(file);
    }
    return fclose(file) == 0 && ok;
}
