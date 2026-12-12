/*
 * Rootwire garden brain for: Arduino Uno R3
 *
 * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.
 *
 * What it does:
 *   1. When float switch is below 0.5, alert me: "The float switch says the tank is nearly empty." (at most every 6 h).
 *
 * Wiring (the same as the wiring bench):
 *   Water float switch (level) -> D4
 *
 * Clock: this board has no clock chip, so the time of day starts at BOOT_CLOCK when it powers up.
 */
#include <Arduino.h>

// ---------- Pins (from your wiring) ----------
const uint8_t PIN_WATER_FLOAT_SWITCH = 4;  // Water float switch

// ---------- Settings you can change ----------
const uint32_t BOOT_CLOCK = 25200UL;  // seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
const uint8_t BOOT_WEEKDAY = 1;  // 0 = Sunday ... 6 = Saturday
const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read
const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor
const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running

// ---------- State ----------
static float water_float_switch_level = NAN;  // Water float switch: level
static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;
static uint8_t weekday = BOOT_WEEKDAY;
static uint32_t r1_readyAt = 0;

// ---------- Clock ----------
static void updateClock(uint32_t now) {
  uptimeSeconds = now / 1000UL;
  prevSecondsOfDay = secondsOfDay;
  uint32_t since = BOOT_CLOCK + uptimeSeconds;  // no real clock: count from power-on
  secondsOfDay = since % 86400UL;
  dayNumber = since / 86400UL;
  weekday = (BOOT_WEEKDAY + dayNumber) % 7;
}

// did the clock pass `at` (seconds after midnight) since the last loop?
static bool crossed(uint32_t at) {
  return prevSecondsOfDay <= secondsOfDay ? (at > prevSecondsOfDay && at <= secondsOfDay) : (at > prevSecondsOfDay || at <= secondsOfDay);
}

// is the time of day between two times (works across midnight)?
static bool inWindow(uint32_t from, uint32_t to) {
  if (from == to) return false;
  return from < to ? (secondsOfDay >= from && secondsOfDay < to) : (secondsOfDay >= from || secondsOfDay < to);
}

// ---------- Tell me ----------
static void notify(const char* tone, const __FlashStringHelper* text) {
  Serial.print(F("["));
  Serial.print(tone);
  Serial.print(F("] "));
  Serial.println(text);
}

// ---------- Sensors ----------
static void readSensors(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < SENSE_EVERY_MS) return;
  last = now;
  water_float_switch_level = digitalRead(PIN_WATER_FLOAT_SWITCH) == LOW ? 1.0f : 0.0f;  // float up closes the switch to GND: 1 = water ok, 0 = low
}

// ---------- Outputs ----------
static void driveOutputs(uint32_t) {}

// ---------- Your rules ----------
// Rule 1: Float switch says low
// When float switch is below 0.5, alert me: "The float switch says the tank is nearly empty."
// (at most every 6 h).
static void rule1(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (water_float_switch_level < 0.5f);
  fire = level && (int32_t)(now - r1_readyAt) >= 0;
  if (fire && ok) {
    notify("bad", F("The float switch says the tank is nearly empty."));
    r1_readyAt = now + 21600000UL;  // wait before it can fire again
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(PIN_WATER_FLOAT_SWITCH, INPUT_PULLUP);  // the switch connects the pin to GND
  Serial.println(F("Rootwire garden brain started."));
}

void loop() {
  uint32_t now = millis();
  updateClock(now);
  readSensors(now);
  rule1(now);
  driveOutputs(now);

  static uint32_t lastStatus = 0;
  if (now - lastStatus >= STATUS_EVERY_MS) {
    lastStatus = now;
    Serial.print(F("status"));
    Serial.print(F(" water_float_switch.level="));
    Serial.print(water_float_switch_level);
    Serial.println();
  }
}
