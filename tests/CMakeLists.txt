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
add_test(NAME cli_smoke COMMAND galaxysim_cli)

galaxysim_add_test(NAME test_version SOURCES test_version.c)

# Fails on purpose: proves checks stay active in Release builds.
galaxysim_add_test(NAME test_harness_selftest SOURCES test_harness_selftest.c)
set_tests_properties(test_harness_selftest PROPERTIES WILL_FAIL TRUE)

galaxysim_add_test(NAME test_openmp_threads SOURCES test_openmp_threads.c THREADS 1 2 4)
