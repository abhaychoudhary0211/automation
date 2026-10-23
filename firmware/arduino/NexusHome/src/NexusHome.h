/**
 * Nexus Home — cloud endpoint API for Zero Code sketches.
 *
 * Install this library once (Sketch → Include Library → Add .ZIP Library).
 * Host / port / CA live in NexusCloud.cpp inside the library — not as a sketch tab.
 */
#pragma once

#include <Arduino.h>

extern const bool NEXUS_USE_TLS;
extern const char* NEXUS_HOST;
extern const uint16_t NEXUS_PORT;
extern const char NEXUS_ROOT_CA[] PROGMEM;
