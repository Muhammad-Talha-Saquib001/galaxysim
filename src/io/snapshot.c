#include "galaxysim/snapshot.h"

#include <stdio.h>
#include <string.h>

static const char magic[4] = {'G', 'S', 'I', 'M'};
static const uint32_t version = 1;
static const size_t header_bytes =
    sizeof(magic) + 2 * sizeof(uint32_t) + 2 * sizeof(uint64_t) + sizeof(double);
static const size_t bytes_per_body = 7 * sizeof(real);

static int is_little_endian(void) {
    const uint16_t one = 1;
    return *(const unsigned char *)&one == 1;
}

int gs_snapshot_write(const char *path, const gs_bodies *b, uint64_t step, double time) {
    if (!is_little_endian() || b->n == 0 || !isfinite(time)) {
        return 1;
    }
    FILE *file = fopen(path, "wb");
    if (file == NULL) {
        return 1;
    }

    const uint32_t real_bytes = GS_REAL_BYTES;
    const uint64_t count = b->n;
    int ok = fwrite(magic, sizeof(magic), 1, file) == 1 &&
             fwrite(&version, sizeof(version), 1, file) == 1 &&
             fwrite(&real_bytes, sizeof(real_bytes), 1, file) == 1 &&
             fwrite(&count, sizeof(count), 1, file) == 1 &&
             fwrite(&step, sizeof(step), 1, file) == 1 && fwrite(&time, sizeof(time), 1, file) == 1;
    const real *arrays[] = {b->x, b->y, b->z, b->vx, b->vy, b->vz, b->mass};
    for (size_t i = 0; ok && i < sizeof(arrays) / sizeof(arrays[0]); ++i) {
        ok = fwrite(arrays[i], sizeof(real), b->n, file) == b->n;
    }
    return fclose(file) == 0 && ok ? 0 : 1;
}

static int read_header(FILE *file, size_t *count, uint64_t *step, double *time) {
    char file_magic[sizeof(magic)];
    uint32_t file_version, real_bytes;
    uint64_t bodies;
    if (fread(file_magic, sizeof(file_magic), 1, file) != 1 ||
        memcmp(file_magic, magic, sizeof(magic)) != 0 ||
        fread(&file_version, sizeof(file_version), 1, file) != 1 || file_version != version ||
        fread(&real_bytes, sizeof(real_bytes), 1, file) != 1 || real_bytes != GS_REAL_BYTES ||
        fread(&bodies, sizeof(bodies), 1, file) != 1 || bodies == 0 ||
        bodies > (SIZE_MAX - header_bytes) / bytes_per_body ||
        fread(step, sizeof(*step), 1, file) != 1 || fread(time, sizeof(*time), 1, file) != 1 ||
        !isfinite(*time)) {
        return 1;
    }

    /* Check the payload size before allocating memory for the declared body count. */
    if (fseek(file, 0, SEEK_END) != 0) {
        return 1;
    }
    long size = ftell(file);
    if (size < 0 || (uintmax_t)size != header_bytes + (size_t)bodies * bytes_per_body ||
        fseek(file, (long)header_bytes, SEEK_SET) != 0) {
        return 1;
    }
    *count = (size_t)bodies;
    return 0;
}

int gs_snapshot_read(const char *path, gs_bodies *b, uint64_t *step, double *time) {
    if (!is_little_endian()) {
        return 1;
    }
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        return 1;
    }

    gs_bodies loaded = {0};
    size_t count;
    uint64_t file_step;
    double file_time;
    int ok = read_header(file, &count, &file_step, &file_time) == 0 &&
             gs_bodies_alloc(&loaded, count) == 0;
    real *arrays[] = {loaded.x, loaded.y, loaded.z, loaded.vx, loaded.vy, loaded.vz, loaded.mass};
    for (size_t i = 0; ok && i < sizeof(arrays) / sizeof(arrays[0]); ++i) {
        ok = fread(arrays[i], sizeof(real), count, file) == count;
    }

    if (fclose(file) != 0 || !ok) {
        gs_bodies_free(&loaded);
        return 1;
    }
    *b = loaded;
    *step = file_step;
    *time = file_time;
    return 0;
}
