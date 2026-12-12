/*
 * Rootwire garden brain for: ESP32 DevKitC
 *
 * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.
 *
 * What it does:
 *   1. When soil in Raised bed is below 35%, the submersible pump runs for 23 min (at most every 30 min).
 *
 * Wiring (the same as the wiring bench):
 *   Soil in Raised bed (moisture) -> GPIO36
 *   Submersible pump relay -> GPIO27
 *
 * Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day starts at BOOT_CLOCK when it powers up.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <time.h>

// ---------- Pins (from your wiring) ----------
const uint8_t PIN_SOIL_IN_RAISED_BED = 36;  // Soil in Raised bed (analog)
const uint8_t PIN_SUBMERSIBLE_PUMP = 27;  // relay for Submersible pump, active high (HIGH = on)

// ---------- Settings you can change ----------
const uint32_t BOOT_CLOCK = 25200UL;  // seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
const uint8_t BOOT_WEEKDAY = 1;  // 0 = Sunday ... 6 = Saturday
const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read
const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor
const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running
const char* WIFI_SSID = "";       // your Wi-Fi name, for the real time (leave empty to skip)
const char* WIFI_PASSWORD = "";
const char* TIMEZONE = "UTC0";    // e.g. "CET-1CEST,M3.5.0,M10.5.0/3"
const int SOIL_IN_RAISED_BED_DRY = 3604;   // raw reading with the probe in dry air: measure yours and change this
const int SOIL_IN_RAISED_BED_WET = 1638;   // raw reading with the probe in a glass of water

// ---------- State ----------
static float soil_in_raised_bed_moisture = NAN;  // Soil in Raised bed: moisture
static bool want_SUBMERSIBLE_PUMP = false;  // do the rules want "Submersible pump" on right now?
static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;
static uint8_t weekday = BOOT_WEEKDAY;
static bool timeSynced = false;
static uint32_t r1_readyAt = 0;
static bool r1_a0_on = false;
static uint32_t r1_a0_until = 0;

// ---------- Clock ----------
static void updateClock(uint32_t now) {
  uptimeSeconds = now / 1000UL;
  prevSecondsOfDay = secondsOfDay;
  struct tm t;
  if (timeSynced && getLocalTime(&t, 0)) {
    secondsOfDay = t.tm_hour * 3600UL + t.tm_min * 60UL + t.tm_sec;
    dayNumber = t.tm_year * 366UL + t.tm_yday;
    weekday = t.tm_wday;
    return;
  }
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
// 0 % = dry, 100 % = wet. Capacitive probes read LOWER when wetter, so dry > wet.
static float readWetness(uint8_t pin, int dry, int wet) {
  long raw = 0;
  for (uint8_t i = 0; i < 8; i++) raw += analogRead(pin);  // average a few reads to smooth out noise
  raw /= 8;
  float pct = (float)(dry - raw) * 100.0f / (float)(dry - wet);
  return constrain(pct, 0.0f, 100.0f);
}

static void readSensors(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < SENSE_EVERY_MS) return;
  last = now;
  soil_in_raised_bed_moisture = readWetness(PIN_SOIL_IN_RAISED_BED, SOIL_IN_RAISED_BED_DRY, SOIL_IN_RAISED_BED_WET);
}

// ---------- Outputs ----------
struct Output {
  const char* name;
  uint8_t pin;
  bool activeLow;
  uint32_t maxMs;
  bool* want;
  bool on;
  bool tripped;
  uint32_t onSince;
};
static Output outputs[] = {
  {"Submersible pump", PIN_SUBMERSIBLE_PUMP, false, SAFETY_RUN_MS, &want_SUBMERSIBLE_PUMP, false, false, 0},
};
static const uint8_t OUTPUT_COUNT = 1;

// Switch the relays. A part that has run too long is cut off until nothing asks for it.
static void driveOutputs(uint32_t now) {
  for (uint8_t i = 0; i < OUTPUT_COUNT; i++) {
    Output& o = outputs[i];
    bool wanted = *o.want;
    bool next = wanted && !o.tripped;
    if (!wanted) o.tripped = false;
    if (next && !o.on) o.onSince = now;
    if (next && (uint32_t)(now - o.onSince) > o.maxMs) {
      next = false;
      o.tripped = true;
      notify("warn", F("Switched off after running too long (safety)."));
    }
    if (next != o.on) {
      o.on = next;
      Serial.print(o.name);
      Serial.println(o.on ? F(" ON") : F(" OFF"));
    }
    if (o.pin != 255) digitalWrite(o.pin, (o.on != o.activeLow) ? HIGH : LOW);
  }
}

// ---------- Your rules ----------
// Rule 1: Water when dry
// When soil in Raised bed is below 35%, the submersible pump runs for 23 min (at most every 30
// min).
static void rule1(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (soil_in_raised_bed_moisture < 35.0f);
  fire = level && (int32_t)(now - r1_readyAt) >= 0 && !r1_a0_on;
  if (fire && ok) {
    r1_a0_on = true;
    r1_a0_until = now + 1380000UL;  // run Submersible pump for 1380 s
  }
  if (r1_a0_on) {
    if (!ok || (int32_t)(now - r1_a0_until) >= 0) {
      r1_a0_on = false;
      r1_readyAt = now + 1800000UL;  // cool down
    } else {
      want_SUBMERSIBLE_PUMP = true;
    }
  }
}

void setup() {
  Serial.begin(115200);
  digitalWrite(PIN_SUBMERSIBLE_PUMP, LOW);  // start switched off
  pinMode(PIN_SUBMERSIBLE_PUMP, OUTPUT);
  if (WIFI_SSID[0]) {
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    configTzTime(TIMEZONE, "pool.ntp.org");  // time arrives in the background
  }
  Serial.println(F("Rootwire garden brain started."));
}

void loop() {
  uint32_t now = millis();
  if (!timeSynced && WiFi.status() == WL_CONNECTED) {
    struct tm t;
    timeSynced = getLocalTime(&t, 0);
  }
  updateClock(now);
  readSensors(now);

  // each loop the rules say which parts they want on; latched "turn on" blocks stay on
  want_SUBMERSIBLE_PUMP = false;
  rule1(now);
  driveOutputs(now);

  static uint32_t lastStatus = 0;
  if (now - lastStatus >= STATUS_EVERY_MS) {
    lastStatus = now;
    Serial.print(F("status"));
    Serial.print(F(" soil_in_raised_bed.moisture="));
    Serial.print(soil_in_raised_bed_moisture);
    Serial.println();
  }
}
