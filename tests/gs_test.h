#ifndef GALAXYSIM_TESTS_GS_TEST_H
#define GALAXYSIM_TESTS_GS_TEST_H

/*
 * Minimal check macros for galaxysim tests. Header-only, test-only (not public API).
 *
 * Checks never depend on NDEBUG, so they stay active in Release builds. Every macro evaluates
 * each argument exactly once. A failing GS_CHECK* prints file, line, expression and values to
 * stderr, counts the failure and continues; GS_REQUIRE exits the program immediately.
 *
 * Each test program ends main() with: return gs_test_finish();
 */

#include <math.h>
#include <stdio.h>
#include <stdlib.h>

/* One test program per translation unit, so a file-static counter is enough. */
static int gs_test_failures_ = 0;

#define GS_CHECK(cond)                                                                             \
    do {                                                                                           \
        int gs_ok_ = !!(cond);                                                                     \
        if (!gs_ok_) {                                                                             \
            fprintf(stderr, "%s:%d: GS_CHECK(%s) failed\n", __FILE__, __LINE__, #cond);            \
            gs_test_failures_++;                                                                   \
        }                                                                                          \
    } while (0)

#define GS_CHECK_EQ_INT(actual, expected)                                                          \
    do {                                                                                           \
        long long gs_a_ = (long long)(actual);                                                     \
        long long gs_e_ = (long long)(expected);                                                   \
        if (gs_a_ != gs_e_) {                                                                      \
            fprintf(stderr, "%s:%d: GS_CHECK_EQ_INT(%s, %s) failed: actual=%lld expected=%lld\n",  \
                    __FILE__, __LINE__, #actual, #expected, gs_a_, gs_e_);                         \
            gs_test_failures_++;                                                                   \
        }                                                                                          \
    } while (0)

#define GS_CHECK_NEAR(actual, expected, abs_tol)                                                   \
    do {                                                                                           \
        double gs_a_ = (double)(actual);                                                           \
        double gs_e_ = (double)(expected);                                                         \
        double gs_t_ = (double)(abs_tol);                                                          \
        if (!(fabs(gs_a_ - gs_e_) <= gs_t_)) {                                                     \
            fprintf(stderr,                                                                        \
                    "%s:%d: GS_CHECK_NEAR(%s, %s, %s) failed: actual=%.17g expected=%.17g "        \
                    "abs_diff=%.3g abs_tol=%.3g\n",                                                \
                    __FILE__, __LINE__, #actual, #expected, #abs_tol, gs_a_, gs_e_,                \
                    fabs(gs_a_ - gs_e_), gs_t_);                                                   \
            gs_test_failures_++;                                                                   \
        }                                                                                          \
    } while (0)

/* Passes on exact equality too, so expected == 0 works when actual is exactly 0. */
#define GS_CHECK_REL_NEAR(actual, expected, rel_tol)                                               \
    do {                                                                                           \
        double gs_a_ = (double)(actual);                                                           \
        double gs_e_ = (double)(expected);                                                         \
        double gs_t_ = (double)(rel_tol);                                                          \
        if (!(gs_a_ == gs_e_ || fabs(gs_a_ - gs_e_) <= gs_t_ * fmax(fabs(gs_a_), fabs(gs_e_)))) {  \
            fprintf(stderr,                                                                        \
                    "%s:%d: GS_CHECK_REL_NEAR(%s, %s, %s) failed: actual=%.17g expected=%.17g "    \
                    "abs_diff=%.3g rel_tol=%.3g\n",                                                \
                    __FILE__, __LINE__, #actual, #expected, #rel_tol, gs_a_, gs_e_,                \
                    fabs(gs_a_ - gs_e_), gs_t_);                                                   \
            gs_test_failures_++;                                                                   \
        }                                                                                          \
    } while (0)

#define GS_CHECK_NOT_NULL(ptr)                                                                     \
    do {                                                                                           \
        const void *gs_p_ = (ptr);                                                                 \
        if (gs_p_ == NULL) {                                                                       \
            fprintf(stderr, "%s:%d: GS_CHECK_NOT_NULL(%s) failed: pointer is NULL\n", __FILE__,    \
                    __LINE__, #ptr);                                                               \
            gs_test_failures_++;                                                                   \
        }                                                                                          \
    } while (0)

/* Like GS_CHECK, but exits the test program at once; use when continuing would crash. */
#define GS_REQUIRE(cond)                                                                           \
    do {                                                                                           \
        int gs_ok_ = !!(cond);                                                                     \
        if (!gs_ok_) {                                                                             \
            fprintf(stderr, "%s:%d: GS_REQUIRE(%s) failed, aborting test\n", __FILE__, __LINE__,   \
                    #cond);                                                                        \
            gs_test_failures_++;                                                                   \
            exit(EXIT_FAILURE);                                                                    \
        }                                                                                          \
    } while (0)

/* Prints a one-line summary; returns 0 if every check passed, 1 otherwise. */
static inline int gs_test_finish(void) {
    if (gs_test_failures_ == 0) {
        printf("all checks passed\n");
        return 0;
    }
    fprintf(stderr, "%d check(s) failed\n", gs_test_failures_);
    return 1;
}

#endif /* GALAXYSIM_TESTS_GS_TEST_H */
