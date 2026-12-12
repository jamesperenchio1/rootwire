/*
 * Rootwire garden brain for: ESP32 DevKitC
 *
 * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.
 *
 * What it does:
 *   1. Between 06:00 and 22:00, keep the LED grow light bar on.
 *
 * Wiring (the same as the wiring bench):
 *   LED grow light bar relay -> GPIO27
 *
 * Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day starts at BOOT_CLOCK when it powers up.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <time.h>

// ---------- Pins (from your wiring) ----------
const uint8_t PIN_LED_GROW_LIGHT_BAR = 27;  // relay for LED grow light bar, active high (HIGH = on)

// ---------- Settings you can change ----------
const uint32_t BOOT_CLOCK = 25200UL;  // seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
const uint8_t BOOT_WEEKDAY = 1;  // 0 = Sunday ... 6 = Saturday
const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read
const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor
const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running
const char* WIFI_SSID = "";       // your Wi-Fi name, for the real time (leave empty to skip)
const char* WIFI_PASSWORD = "";
const char* TIMEZONE = "UTC0";    // e.g. "CET-1CEST,M3.5.0,M10.5.0/3"

// ---------- State ----------
static bool want_LED_GROW_LIGHT_BAR = false;  // do the rules want "LED grow light bar" on right now?
static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;
static uint8_t weekday = BOOT_WEEKDAY;
static bool timeSynced = false;
static bool r1_holding = false;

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
static void readSensors(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < SENSE_EVERY_MS) return;
  last = now;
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
  {"LED grow light bar", PIN_LED_GROW_LIGHT_BAR, false, 86400000UL, &want_LED_GROW_LIGHT_BAR, false, false, 0},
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
// Rule 1: Grow light schedule
// Between 06:00 and 22:00, keep the LED grow light bar on.
static void rule1(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = inWindow(21600UL, 79200UL);
  fire = level && !r1_holding;
  r1_holding = level;
  if (fire && ok) {
  }
  if (level && ok) {
    want_LED_GROW_LIGHT_BAR = true;
  }
}

void setup() {
  Serial.begin(115200);
  digitalWrite(PIN_LED_GROW_LIGHT_BAR, LOW);  // start switched off
  pinMode(PIN_LED_GROW_LIGHT_BAR, OUTPUT);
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
  want_LED_GROW_LIGHT_BAR = false;
  rule1(now);
  driveOutputs(now);

  static uint32_t lastStatus = 0;
  if (now - lastStatus >= STATUS_EVERY_MS) {
    lastStatus = now;
    Serial.print(F("status"));
    Serial.println();
  }
}
