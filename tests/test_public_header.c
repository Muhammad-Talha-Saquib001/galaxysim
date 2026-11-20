#include "galaxysim/galaxysim.h"

#include "gs_test.h"

int main(void) {
    GS_CHECK_EQ_INT(sizeof(real), GS_REAL_BYTES);
    GS_CHECK(gs_sqrt(GS_REAL(4.0)) == GS_REAL(2.0));
    GS_CHECK_NOT_NULL(galaxysim_version());
    return gs_test_finish();
}
