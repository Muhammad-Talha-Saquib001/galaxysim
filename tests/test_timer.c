#include "galaxysim/timer.h"
#include "gs_test.h"

int main(void) {
    gs_timer timer;
    gs_timer_start(&timer);
    double initial = gs_timer_stop(&timer);
    GS_CHECK(initial >= 0.0);
    double before = gs_wtime();
    while (gs_wtime() - before < 0.002) {
        /* Keep the loop short while exceeding the wall-clock resolution. */
    }
    double elapsed = gs_timer_stop(&timer);
    GS_CHECK(elapsed > initial);
    GS_CHECK(gs_wtime() >= before);
    gs_timer_start(&timer);
    GS_CHECK(gs_timer_stop(&timer) >= 0.0);
    return gs_test_finish();
}
