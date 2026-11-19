#include "galaxysim/timer.h"

#include <omp.h>

double gs_wtime(void) { return omp_get_wtime(); }

void gs_timer_start(gs_timer *timer) { timer->start = gs_wtime(); }

double gs_timer_stop(const gs_timer *timer) { return gs_wtime() - timer->start; }
