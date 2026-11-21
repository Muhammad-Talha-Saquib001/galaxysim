find_package(Git QUIET)
set(bench_git_commit "unknown")
set(bench_git_dirty "unknown")
if(GIT_FOUND)
    execute_process(COMMAND "${GIT_EXECUTABLE}" rev-parse HEAD
        WORKING_DIRECTORY "${PROJECT_SOURCE_DIR}"
        RESULT_VARIABLE git_result OUTPUT_VARIABLE git_commit OUTPUT_STRIP_TRAILING_WHITESPACE
        ERROR_QUIET)
    if(git_result EQUAL 0)
        set(bench_git_commit "${git_commit}")
        execute_process(COMMAND "${GIT_EXECUTABLE}" --no-optional-locks status --porcelain
            --untracked-files=normal
            WORKING_DIRECTORY "${PROJECT_SOURCE_DIR}"
            RESULT_VARIABLE git_result OUTPUT_VARIABLE git_status OUTPUT_STRIP_TRAILING_WHITESPACE
            ERROR_QUIET)
        if(git_result EQUAL 0)
            if(git_status STREQUAL "")
                set(bench_git_dirty "0")
            else()
                set(bench_git_dirty "1")
            endif()
        endif()
    endif()
endif()

string(TOUPPER "${CMAKE_BUILD_TYPE}" build_type_upper)
set(bench_flags "${CMAKE_C_FLAGS} ${CMAKE_C_FLAGS_${build_type_upper}} ${OpenMP_C_FLAGS} -Wall -Wextra -Wpedantic")
string(APPEND bench_flags " -DGS_TILE_SIZE=${GALAXYSIM_TILE_SIZE} (tiled sources) -fno-math-errno (kernel sources)")
if(GALAXYSIM_WERROR)
    string(APPEND bench_flags " -Werror")
endif()
if(GALAXYSIM_NATIVE)
    string(APPEND bench_flags " -march=native")
endif()
if(GALAXYSIM_SANITIZE)
    string(APPEND bench_flags " -fsanitize=address,undefined -fno-omit-frame-pointer")
endif()
if(GALAXYSIM_USE_FLOAT)
    string(APPEND bench_flags " -DGALAXYSIM_REAL_FLOAT")
endif()
if(GALAXYSIM_NO_AUTOVEC)
    string(APPEND bench_flags " -fno-tree-vectorize (non-SIMD kernel sources)")
endif()
string(STRIP "${bench_flags}" bench_flags)
string(REPLACE "\\" "\\\\" bench_flags "${bench_flags}")
string(REPLACE "\"" "\\\"" bench_flags "${bench_flags}")
string(REPLACE "\n" "\\n" bench_flags "${bench_flags}")
configure_file(build_info.h.in build_info.h @ONLY)

add_executable(galaxysim_bench bench.c results.c)
target_include_directories(galaxysim_bench PRIVATE "${CMAKE_CURRENT_BINARY_DIR}"
    "${PROJECT_SOURCE_DIR}/src/app")
target_link_libraries(galaxysim_bench PRIVATE galaxysim galaxysim_options)

add_executable(galaxysim_layout layout.c)
target_include_directories(galaxysim_layout PRIVATE "${PROJECT_SOURCE_DIR}/src/app")
target_link_libraries(galaxysim_layout PRIVATE galaxysim galaxysim_options)
