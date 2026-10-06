#include "galaxysim/version.h"

#ifndef GALAXYSIM_VERSION_STRING
#error "GALAXYSIM_VERSION_STRING must be defined by the build system"
#endif

const char *galaxysim_version(void) { return GALAXYSIM_VERSION_STRING; }
