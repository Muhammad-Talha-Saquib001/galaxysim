#ifndef GALAXYSIM_TIMER_H
#define GALAXYSIM_TIMER_H

typedef struct gs_timer {
    double start;
} gs_timer;

double gs_wtime(void);
void gs_timer_start(gs_timer *timer);
double gs_timer_stop(const gs_timer *timer);

#endif
