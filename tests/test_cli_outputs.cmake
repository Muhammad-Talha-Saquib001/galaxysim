file(MAKE_DIRECTORY "${output_dir}")
set(energy "${output_dir}/energy.csv")
set(snapshots "${output_dir}/snapshots")
file(REMOVE "${snapshots}/step-00000000.gsim" "${snapshots}/step-00000003.gsim"
    "${snapshots}/step-00000005.gsim")
execute_process(
    COMMAND "${cli}" --n=31 --steps=5 --seed=0 --dt=0.005 --eps=0.02 --ic=plummer
        --kernel=seq --energy-every=2 "--energy-out=${energy}"
        --snapshot-every=3 "--out=${snapshots}"
    RESULT_VARIABLE status
    OUTPUT_VARIABLE output
    ERROR_VARIABLE error)
if(NOT status STREQUAL "0" OR NOT output MATCHES "final_relative_energy_drift=")
    message(FATAL_ERROR "Simulation failed (${status}): ${output}${error}")
endif()

file(STRINGS "${energy}" rows)
list(LENGTH rows row_count)
if(NOT row_count EQUAL 5)
    message(FATAL_ERROR "Expected a CSV header and four data rows: ${rows}")
endif()
list(GET rows 0 header)
if(NOT header STREQUAL "step,time,kinetic,potential,total,rel_energy_drift,px,py,pz,lx,ly,lz,virial_ratio")
    message(FATAL_ERROR "Unexpected CSV header: ${header}")
endif()
set(expected_steps 0 2 4 5)
foreach(index RANGE 1 4)
    math(EXPR step_index "${index} - 1")
    list(GET expected_steps "${step_index}" step)
    list(GET rows "${index}" row)
    if(NOT row MATCHES "^${step},")
        message(FATAL_ERROR "Expected CSV row for step ${step}: ${row}")
    endif()
    string(REPLACE "," ";" columns "${row}")
    list(LENGTH columns column_count)
    if(NOT column_count EQUAL 13)
        message(FATAL_ERROR "Unexpected column count: ${row}")
    endif()
endforeach()

file(GLOB files RELATIVE "${snapshots}" "${snapshots}/*.gsim")
if(NOT files STREQUAL "step-00000000.gsim;step-00000003.gsim;step-00000005.gsim")
    message(FATAL_ERROR "Unexpected snapshot steps: ${files}")
endif()

foreach(option IN ITEMS --n=0 --steps=-1 --dt=nan --eps=0 --seed=18446744073709551616 --ic=nope)
    execute_process(COMMAND "${cli}" "${option}" RESULT_VARIABLE status
        OUTPUT_QUIET ERROR_QUIET)
    if(NOT status STREQUAL "2")
        message(FATAL_ERROR "Expected exit status 2 for ${option}; got ${status}")
    endif()
endforeach()
