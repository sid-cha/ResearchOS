cmake_minimum_required(VERSION 3.16)
project(quant_core VERSION 0.3.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(quant_core
  src/quant_core.cpp
  src/series.cpp
)
target_include_directories(quant_core PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/include
)
if(MSVC)
  target_compile_options(quant_core PRIVATE /W4)
else()
  target_compile_options(quant_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(quant_core_cli src/quant_core_cli.cpp)
target_link_libraries(quant_core_cli PRIVATE quant_core)
target_compile_definitions(quant_core_cli PRIVATE QUANT_CORE_VERSION="${PROJECT_VERSION}")

enable_testing()
add_executable(quant_core_test tests/quant_core_test.cpp)
target_link_libraries(quant_core_test PRIVATE quant_core)
add_test(NAME quant_core_unit COMMAND quant_core_test)

add_executable(bench_quant_core benchmarks/bench_quant_core.cpp)
target_link_libraries(bench_quant_core PRIVATE quant_core)

add_executable(quant_series_cli src/quant_series_cli.cpp)
target_link_libraries(quant_series_cli PRIVATE quant_core)
target_compile_definitions(quant_series_cli PRIVATE QUANT_CORE_VERSION="${PROJECT_VERSION}")
