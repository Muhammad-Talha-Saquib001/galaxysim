#include <stdio.h>
#include <string.h>

#include "galaxysim/galaxysim.h"
#include "gs_test.h"

static void change_byte(const char *path, long offset, int value) {
    FILE *file = fopen(path, "r+b");
    GS_REQUIRE(file != NULL);
    GS_REQUIRE(fseek(file, offset, SEEK_SET) == 0);
    GS_REQUIRE(fputc(value, file) != EOF);
    GS_REQUIRE(fclose(file) == 0);
}

int main(void) {
    const char *path = "test_snapshot.gsim";
    gs_bodies original, loaded;
    GS_REQUIRE(gs_bodies_alloc(&original, 13) == 0);
    GS_REQUIRE(gs_init_plummer(&original, 42) == 0);
    original.ax[0] = GS_REAL(12.0);
    uint64_t step = 0;
    double time = 0.0;
    GS_REQUIRE(gs_snapshot_write(path, &original, UINT64_C(0x102030405060708), 1.25) == 0);
    GS_REQUIRE(gs_snapshot_read(path, &loaded, &step, &time) == 0);
    GS_CHECK(step == UINT64_C(0x102030405060708));
    GS_CHECK(time == 1.25);
    GS_REQUIRE(loaded.n == original.n && loaded.n_padded == original.n_padded);
    const real *expected[] = {original.x,  original.y,  original.z,   original.vx,
                              original.vy, original.vz, original.mass};
    const real *actual[] = {loaded.x,  loaded.y,  loaded.z,   loaded.vx,
                            loaded.vy, loaded.vz, loaded.mass};
    for (size_t i = 0; i < sizeof(expected) / sizeof(expected[0]); ++i) {
        GS_CHECK(memcmp(expected[i], actual[i], loaded.n_padded * sizeof(real)) == 0);
    }
    GS_CHECK(loaded.ax[0] == GS_REAL(0.0));
    gs_bodies_free(&loaded);

    change_byte(path, 0, 'X');
    GS_CHECK(gs_snapshot_read(path, &loaded, &step, &time) != 0);
    change_byte(path, 0, 'G');
    change_byte(path, 4, 2);
    GS_CHECK(gs_snapshot_read(path, &loaded, &step, &time) != 0);
    change_byte(path, 4, 1);
    change_byte(path, 8, GS_REAL_BYTES == 4 ? 8 : 4);
    GS_CHECK(gs_snapshot_read(path, &loaded, &step, &time) != 0);
    change_byte(path, 8, GS_REAL_BYTES);
    change_byte(path, 12, 14);
    GS_CHECK(gs_snapshot_read(path, &loaded, &step, &time) != 0);
    GS_CHECK(loaded.n == 0);
    GS_CHECK(step == UINT64_C(0x102030405060708));
    GS_CHECK(time == 1.25);

    GS_CHECK(remove(path) == 0);
    gs_bodies_free(&original);
    return gs_test_finish();
}
