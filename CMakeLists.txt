cmake_minimum_required(VERSION 3.20)

project(galaxysim
    VERSION 0.1.0
    DESCRIPTION "Parallel N-body gravity simulator in C11 + OpenMP"
    LANGUAGES C)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
    set_property(CACHE CMAKE_BUILD_TYPE PROPERTY STRINGS Debug Release RelWithDebInfo MinSizeRel)
endif()

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

option(GALAXYSIM_WERROR "Treat compiler warnings as errors" OFF)
option(GALAXYSIM_NATIVE "Optimize for the host CPU (-march=native); not portable" OFF)
option(GALAXYSIM_SANITIZE "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)
option(GALAXYSIM_USE_FLOAT "Store body fields in single precision" OFF)
option(GALAXYSIM_NO_AUTOVEC
    "Disable compiler auto-vectorization in the non-SIMD force kernels (scalar reference build)" OFF)
set(GALAXYSIM_TILE_SIZE 256 CACHE STRING "Source bodies in each cache tile")
if(NOT GALAXYSIM_TILE_SIZE MATCHES "^[1-9][0-9]*$" OR GALAXYSIM_TILE_SIZE GREATER 2147483647)
    message(FATAL_ERROR "GALAXYSIM_TILE_SIZE must be a positive multiple of 16 that fits in int")
endif()
math(EXPR tile_remainder "${GALAXYSIM_TILE_SIZE} % 16")
if(NOT tile_remainder EQUAL 0)
    message(FATAL_ERROR "GALAXYSIM_TILE_SIZE must be a multiple of 16")
endif()

find_package(OpenMP 4.5 REQUIRED COMPONENTS C)

# Shared compile/link settings for every project target.
# Never add -ffast-math or -Ofast here: the physics validation depends on IEEE semantics.
add_library(galaxysim_options INTERFACE)
target_compile_options(galaxysim_options INTERFACE -Wall -Wextra -Wpedantic)
if(GALAXYSIM_WERROR)
    target_compile_options(galaxysim_options INTERFACE -Werror)
endif()
if(GALAXYSIM_NATIVE)
    target_compile_options(galaxysim_options INTERFACE -march=native)
endif()
if(GALAXYSIM_SANITIZE)
    target_compile_options(galaxysim_options INTERFACE
        -fsanitize=address,undefined -fno-omit-frame-pointer)
    target_link_options(galaxysim_options INTERFACE -fsanitize=address,undefined)
endif()

# Force kernels, one method per file (plus the registry).
set(GALAXYSIM_KERNEL_SOURCES
    src/kernels/n3_atomic.c
    src/kernels/n3_buffers.c
    src/kernels/n3_reduction.c
    src/kernels/n3_simd.c
    src/kernels/omp_basic.c
    src/kernels/registry.c
    src/kernels/seq.c
    src/kernels/seq_n3.c
    src/kernels/seq_simd.c
    src/kernels/simd.c
    src/kernels/tiled.c
    src/kernels/tiled_simd.c
    src/kernels/zero.c)

# Core library
add_library(galaxysim STATIC
    src/core/bodies.c
    src/core/diagnostics.c
    src/core/memory.c
    src/core/rng.c
    src/core/timer.c
    src/core/version.c
    src/init/galaxy_collision.c
    src/init/plummer.c
    src/integrator/leapfrog.c
    src/io/snapshot.c
    ${GALAXYSIM_KERNEL_SOURCES})
target_include_directories(galaxysim PUBLIC ${PROJECT_SOURCE_DIR}/include)
target_compile_definitions(galaxysim PRIVATE GALAXYSIM_VERSION_STRING="${PROJECT_VERSION}")
set_property(SOURCE src/kernels/tiled.c src/kernels/tiled_simd.c APPEND PROPERTY
    COMPILE_DEFINITIONS GS_TILE_SIZE=${GALAXYSIM_TILE_SIZE})
# Every kernel takes square roots of positive softened distances and never inspects errno, so
# all kernels skip errno updates. Results are unchanged (see DECISIONS.md, entry 26); applying it
# to every kernel keeps the optimization ladder comparing like with like.
set_property(SOURCE ${GALAXYSIM_KERNEL_SOURCES} APPEND PROPERTY COMPILE_OPTIONS -fno-math-errno)
# Scalar reference build: stop GCC from vectorizing the force kernels on its own, so each rung of
# the optimization ladder adds one idea. The explicit `omp simd` kernels keep their vectorization.
if(GALAXYSIM_NO_AUTOVEC)
    set_property(SOURCE
        src/kernels/n3_atomic.c
        src/kernels/n3_buffers.c
        src/kernels/n3_reduction.c
        src/kernels/omp_basic.c
        src/kernels/seq.c
        src/kernels/seq_n3.c
        src/kernels/tiled.c
        src/kernels/zero.c
        APPEND PROPERTY COMPILE_OPTIONS -fno-tree-vectorize)
endif()
if(GALAXYSIM_USE_FLOAT)
    target_compile_definitions(galaxysim PUBLIC GALAXYSIM_REAL_FLOAT)
endif()
if(NOT WIN32)
    target_link_libraries(galaxysim PUBLIC m)
endif()
target_link_libraries(galaxysim
    PUBLIC OpenMP::OpenMP_C
    PRIVATE galaxysim_options)

# Command-line driver
add_executable(galaxysim_cli src/app/main.c)
target_link_libraries(galaxysim_cli PRIVATE galaxysim galaxysim_options)

add_subdirectory(bench)

# Tests
enable_testing()
add_subdirectory(tests)
