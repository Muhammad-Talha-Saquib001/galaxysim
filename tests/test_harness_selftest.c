/* Registered with WILL_FAIL: this program must exit non-zero, even in Release builds. */
#include "gs_test.h"

int main(void) {
    GS_CHECK(1 + 1 == 2);
    GS_CHECK(1 + 1 == 3); /* deliberate failure */
    return gs_test_finish();
}
