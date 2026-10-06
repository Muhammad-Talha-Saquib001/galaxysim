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

find_package(OpenMP REQUIRED)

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

# Core library
add_library(galaxysim STATIC
    src/core/version.c)
target_include_directories(galaxysim PUBLIC ${PROJECT_SOURCE_DIR}/include)
target_compile_definitions(galaxysim PRIVATE GALAXYSIM_VERSION_STRING="${PROJECT_VERSION}")
target_link_libraries(galaxysim
    PUBLIC OpenMP::OpenMP_C
    PRIVATE galaxysim_options)

# Command-line driver
add_executable(galaxysim_cli src/app/main.c)
target_link_libraries(galaxysim_cli PRIVATE galaxysim galaxysim_options)

# Tests
enable_testing()
add_test(NAME cli_smoke COMMAND galaxysim_cli)
