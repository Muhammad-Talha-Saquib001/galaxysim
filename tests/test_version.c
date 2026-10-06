#include "galaxysim/version.h"
#include "gs_test.h"

int main(void) {
    const char *version = galaxysim_version();
    GS_REQUIRE(version != NULL);
    GS_CHECK(version[0] != '\0');
    return gs_test_finish();
}
