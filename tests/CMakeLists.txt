# galaxysim_add_test(NAME <name> SOURCES <src>... [THREADS <n>...])
#
# Builds <name> from SOURCES, linked to the galaxysim library, and registers it with CTest under
# the label "unit". With THREADS, registers one entry per value, named <name>_t<n>, each run with
# OMP_NUM_THREADS=<n>; otherwise registers a single entry named <name>.
function(galaxysim_add_test)
    cmake_parse_arguments(ARG "" "NAME" "SOURCES;THREADS" ${ARGN})
    if(NOT ARG_NAME OR NOT ARG_SOURCES)
        message(FATAL_ERROR "galaxysim_add_test: NAME and SOURCES are required")
    endif()

    add_executable(${ARG_NAME} ${ARG_SOURCES})
    target_include_directories(${ARG_NAME} PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
    target_link_libraries(${ARG_NAME} PRIVATE galaxysim galaxysim_options)
    if(NOT WIN32)
        target_link_libraries(${ARG_NAME} PRIVATE m)
    endif()

    if(ARG_THREADS)
        foreach(n IN LISTS ARG_THREADS)
            add_test(NAME ${ARG_NAME}_t${n} COMMAND ${ARG_NAME})
            set_tests_properties(${ARG_NAME}_t${n} PROPERTIES
                LABELS unit
                ENVIRONMENT OMP_NUM_THREADS=${n})
        endforeach()
    else()
        add_test(NAME ${ARG_NAME} COMMAND ${ARG_NAME})
        set_tests_properties(${ARG_NAME} PROPERTIES LABELS unit)
    endif()
endfunction()

# The CLI starts and exits cleanly.
add_test(NAME cli_smoke COMMAND galaxysim_cli --n=8 --steps=0)

galaxysim_add_test(NAME test_version SOURCES test_version.c)

# Fails on purpose: proves checks stay active in Release builds.
galaxysim_add_test(NAME test_harness_selftest SOURCES test_harness_selftest.c)
set_tests_properties(test_harness_selftest PROPERTIES WILL_FAIL TRUE)

galaxysim_add_test(NAME test_openmp_threads SOURCES test_openmp_threads.c THREADS 1 2 4)

galaxysim_add_test(NAME test_bodies SOURCES test_bodies.c)
galaxysim_add_test(NAME test_bodies_failure SOURCES test_bodies_failure.c)
galaxysim_add_test(NAME test_diagnostics SOURCES test_diagnostics.c THREADS 1 2 4)
galaxysim_add_test(NAME test_force_seq SOURCES test_force_seq.c)
galaxysim_add_test(NAME test_galaxy_collision SOURCES test_galaxy_collision.c THREADS 1 2 4)
galaxysim_add_test(NAME test_kernel_registry SOURCES test_kernel_registry.c)
galaxysim_add_test(NAME test_kernels_match SOURCES test_kernels_match.c THREADS 1 2 4)
galaxysim_add_test(NAME test_leapfrog SOURCES test_leapfrog.c THREADS 1 2 4)
galaxysim_add_test(NAME test_memory SOURCES test_memory.c)
galaxysim_add_test(NAME test_plummer SOURCES test_plummer.c)
galaxysim_add_test(NAME test_plummer_stability SOURCES test_plummer_stability.c)
galaxysim_add_test(NAME test_public_header SOURCES test_public_header.c)
galaxysim_add_test(NAME test_rng SOURCES test_rng.c)
galaxysim_add_test(NAME test_snapshot SOURCES test_snapshot.c)
galaxysim_add_test(NAME test_timer SOURCES test_timer.c)
galaxysim_add_test(NAME test_two_body_orbit SOURCES test_two_body_orbit.c)

add_test(NAME cli_list_kernels COMMAND galaxysim_cli --list-kernels)
set_tests_properties(cli_list_kernels PROPERTIES PASS_REGULAR_EXPRESSION "zero")
add_test(NAME cli_zero_kernel COMMAND galaxysim_cli --kernel=zero --n=8 --steps=1)
set_tests_properties(cli_zero_kernel PROPERTIES PASS_REGULAR_EXPRESSION "kernel = zero")
add_test(NAME cli_help COMMAND galaxysim_cli --help)
set_tests_properties(cli_help PROPERTIES PASS_REGULAR_EXPRESSION "Usage:")
add_test(NAME cli_bad_kernel COMMAND galaxysim_cli --kernel=nope)
set_tests_properties(cli_bad_kernel PROPERTIES WILL_FAIL TRUE)
add_test(NAME cli_empty_kernel COMMAND galaxysim_cli --kernel=)
set_tests_properties(cli_empty_kernel PROPERTIES WILL_FAIL TRUE)
add_test(NAME cli_bad_option COMMAND galaxysim_cli --unknown)
set_tests_properties(cli_bad_option PROPERTIES WILL_FAIL TRUE)

add_test(NAME cli_run_seq COMMAND galaxysim_cli --n=200 --steps=10 --kernel=seq)
set_tests_properties(cli_run_seq PROPERTIES
    ENVIRONMENT OMP_NUM_THREADS=1
    PASS_REGULAR_EXPRESSION "final_relative_energy_drift=")
add_test(NAME cli_run_galaxy_collision
    COMMAND galaxysim_cli --ic=galaxy-collision --n=64 --steps=4 --kernel=omp_basic
        --mass-ratio=0.5 --separation=6 --inclination=45)
set_tests_properties(cli_run_galaxy_collision PROPERTIES
    ENVIRONMENT OMP_NUM_THREADS=2
    PASS_REGULAR_EXPRESSION "bodies=64 steps=4")
add_test(NAME cli_outputs
    COMMAND ${CMAKE_COMMAND} -Dcli=$<TARGET_FILE:galaxysim_cli>
        -Doutput_dir=${CMAKE_CURRENT_BINARY_DIR}/cli_outputs
        -P ${CMAKE_CURRENT_SOURCE_DIR}/test_cli_outputs.cmake)
set_tests_properties(cli_outputs PROPERTIES ENVIRONMENT OMP_NUM_THREADS=2)
