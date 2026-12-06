cmake_minimum_required(VERSION 3.16)
project(market_core VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(market_core src/order_book.cpp)
target_include_directories(market_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/include)

add_executable(market_core_cli src/market_core_cli.cpp)
target_link_libraries(market_core_cli PRIVATE market_core)

include(CTest)
if(BUILD_TESTING)
  add_executable(market_core_test tests/order_book_test.cpp)
  target_link_libraries(market_core_test PRIVATE market_core)
  add_test(NAME market_core_unit COMMAND market_core_test)
endif()
