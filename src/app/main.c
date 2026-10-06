#include <omp.h>
#include <stdio.h>

#include "galaxysim/version.h"

int main(void) {
    printf("galaxysim %s\n", galaxysim_version());
    printf("omp_get_max_threads() = %d\n", omp_get_max_threads());
    return 0;
}
