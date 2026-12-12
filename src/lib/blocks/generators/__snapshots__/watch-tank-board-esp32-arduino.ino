/*
 * Rootwire garden brain for: ESP32 DevKitC
 *
 * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.
 *
 * What it does:
 *   1. When tank level is below 20%, warn me: "The tank is getting low. Time to refill it." (at most every 6 h).
 *   2. When float switch is below 0.5, alert me: "The float switch says the tank is nearly empty." (at most every 6 h).
 *
 * Wiring (the same as the wiring bench):
 *   Tank level sensor (ultrasonic) (distance) -> GPIO27
 *   Tank level sensor (ultrasonic) (percent) -> GPIO27
 *   Water float switch (level) -> GPIO13
 *
 * Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day starts at BOOT_CLOCK when it powers up.
 */
#include <Arduino.h>
#include <WiFi.h>
#include <time.h>

// ---------- Pins (from your wiring) ----------
const uint8_t PIN_TANK_LEVEL_SENSOR_ULTRASONIC = 27;  // Tank level sensor (ultrasonic) (analog)
const uint8_t PIN_TANK_LEVEL_SENSOR_ULTRASONIC_TRIG = 14;  // Tank level sensor (ultrasonic) TRIG
const uint8_t PIN_WATER_FLOAT_SWITCH = 13;  // Water float switch (analog)

// ---------- Settings you can change ----------
const uint32_t BOOT_CLOCK = 25200UL;  // seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
const uint8_t BOOT_WEEKDAY = 1;  // 0 = Sunday ... 6 = Saturday
const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read
const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor
const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running
const char* WIFI_SSID = "";       // your Wi-Fi name, for the real time (leave empty to skip)
const char* WIFI_PASSWORD = "";
const char* TIMEZONE = "UTC0";    // e.g. "CET-1CEST,M3.5.0,M10.5.0/3"
const float TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM = 60.0f;  // distance to the water when the tank is empty
const float TANK_LEVEL_SENSOR_ULTRASONIC_FULL_CM = 20.0f;   // distance when it is full (the sensor cannot read closer)

// ---------- State ----------
static float tank_level_sensor_ultrasonic_percent = NAN;  // Tank level sensor (ultrasonic): percent
static float water_float_switch_level = NAN;  // Water float switch: level
static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;
static uint8_t weekday = BOOT_WEEKDAY;
static bool timeSynced = false;
static uint32_t r1_readyAt = 0;
static uint32_t r2_readyAt = 0;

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
// Ultrasonic distance sensor (JSN-SR04T): send a ping, time the echo. Returns centimetres or NAN.
static float readDistanceCm(uint8_t trigPin, uint8_t echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(4);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(12);
  digitalWrite(trigPin, LOW);
  unsigned long us = pulseIn(echoPin, HIGH, 30000UL);
  return us == 0 ? NAN : us / 58.0f;
}

static void readSensors(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < SENSE_EVERY_MS) return;
  last = now;
  {
    float d = readDistanceCm(PIN_TANK_LEVEL_SENSOR_ULTRASONIC_TRIG, PIN_TANK_LEVEL_SENSOR_ULTRASONIC);
    tank_level_sensor_ultrasonic_percent = isnan(d) ? NAN : constrain((TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM - d) * 100.0f / (TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM - TANK_LEVEL_SENSOR_ULTRASONIC_FULL_CM), 0.0f, 100.0f);
  }
  water_float_switch_level = digitalRead(PIN_WATER_FLOAT_SWITCH) == LOW ? 1.0f : 0.0f;  // float up closes the switch to GND: 1 = water ok, 0 = low
}

// ---------- Outputs ----------
static void driveOutputs(uint32_t) {}

// ---------- Your rules ----------
// Rule 1: Tank getting low
// When tank level is below 20%, warn me: "The tank is getting low. Time to refill it." (at
// most every 6 h).
static void rule1(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (tank_level_sensor_ultrasonic_percent < 20.0f);
  fire = level && (int32_t)(now - r1_readyAt) >= 0;
  if (fire && ok) {
    notify("warn", F("The tank is getting low. Time to refill it."));
    r1_readyAt = now + 21600000UL;  // wait before it can fire again
  }
}

// Rule 2: Float switch says low
// When float switch is below 0.5, alert me: "The float switch says the tank is nearly empty."
// (at most every 6 h).
static void rule2(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (water_float_switch_level < 0.5f);
  fire = level && (int32_t)(now - r2_readyAt) >= 0;
  if (fire && ok) {
    notify("bad", F("The float switch says the tank is nearly empty."));
    r2_readyAt = now + 21600000UL;  // wait before it can fire again
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TANK_LEVEL_SENSOR_ULTRASONIC_TRIG, OUTPUT);
  pinMode(PIN_TANK_LEVEL_SENSOR_ULTRASONIC, INPUT);
  pinMode(PIN_WATER_FLOAT_SWITCH, INPUT_PULLUP);  // the switch connects the pin to GND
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
  rule1(now);
  rule2(now);
  driveOutputs(now);

  static uint32_t lastStatus = 0;
  if (now - lastStatus >= STATUS_EVERY_MS) {
    lastStatus = now;
    Serial.print(F("status"));
    Serial.print(F(" tank_level_sensor_ultrasonic.percent="));
    Serial.print(tank_level_sensor_ultrasonic_percent);
    Serial.print(F(" water_float_switch.level="));
    Serial.print(water_float_switch_level);
    Serial.println();
  }
}
