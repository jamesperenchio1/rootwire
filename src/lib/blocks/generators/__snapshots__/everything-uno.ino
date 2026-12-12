/*
 * Rootwire garden brain for: Arduino Uno R3
 *
 * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.
 *
 * What it does:
 *   1. When soil in Raised bed is below 30%, the submersible pump runs for 15 s (at most every 10 min).
 *   2. Every chosen day at 07:30, and only if soil in Raised bed is at most 60%, the submersible pump runs for 30 s.
 *   3. Every 10 minutes, tell me: "Still alive "quoted"".
 *   4. Between 22:00 and 06:00, and only if not (rain is exactly 1), keep the LED grow light bar on.
 *   5. When the garden starts, turn the LED grow light bar on, then turn the submersible pump off, then tell me: "Hello".
 *   6. When air temperature is above 28°C, and only if any of: the time is between 08:00 and 20:00 / air humidity is not 50%, keep the LED grow light bar on.
 *   7. When float switch is below 0.5, alert me: "Tank low".
 *   8. When light is below 200 lux, keep the LED grow light bar on.
 *   9. All the time, keep the submersible pump on.
 *   10. When rain wetness is at least 50%, turn the submersible pump off.
 *
 * Wiring (the same as the wiring bench):
 *   Soil in Raised bed (moisture) -> A0
 *   Rain sensor (rain) -> A1
 *   Rain sensor (raining) -> D7
 *   Air temp & humidity (DHT22) (temperature) -> D2
 *   Air temp & humidity (DHT22) (humidity) -> D2
 *   Water float switch (level) -> D4
 *   Light sensor (BH1750) (lux) -> A5
 *   Submersible pump relay -> D8
 *   LED grow light bar relay -> D3
 *
 * Clock: this board has no clock chip, so the time of day starts at BOOT_CLOCK when it powers up.
 */
#include <Arduino.h>
#include <Wire.h>

// ---------- Pins (from your wiring) ----------
const uint8_t PIN_SOIL_IN_RAISED_BED = A0;  // Soil in Raised bed (analog)
const uint8_t PIN_RAIN_SENSOR_RAIN = A1;  // Rain sensor (analog)
const uint8_t PIN_RAIN_SENSOR_RAINING = 7;  // Rain sensor
const uint8_t PIN_AIR_TEMP_HUMIDITY_DHT22 = 2;  // Air temp & humidity (DHT22)
const uint8_t PIN_WATER_FLOAT_SWITCH = 4;  // Water float switch
const uint8_t PIN_LIGHT_SENSOR_BH1750 = A5;  // Light sensor (BH1750) (analog)
const uint8_t PIN_SUBMERSIBLE_PUMP = 8;  // relay for Submersible pump, active high (HIGH = on)
const uint8_t PIN_LED_GROW_LIGHT_BAR = 3;  // relay for LED grow light bar, active high (HIGH = on)

// ---------- Settings you can change ----------
const uint32_t BOOT_CLOCK = 25200UL;  // seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
const uint8_t BOOT_WEEKDAY = 1;  // 0 = Sunday ... 6 = Saturday
const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read
const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor
const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running
const int SOIL_IN_RAISED_BED_DRY = 900;   // raw reading with the probe in dry air: measure yours and change this
const int SOIL_IN_RAISED_BED_WET = 409;   // raw reading with the probe in a glass of water
const int RAIN_SENSOR_DRY = 972;  // raw reading with a dry plate
const int RAIN_SENSOR_WET = 205;  // raw reading with a wet plate

// ---------- State ----------
static float soil_in_raised_bed_moisture = NAN;  // Soil in Raised bed: moisture
static float rain_sensor_raining = NAN;  // Rain sensor: raining
static float rain_sensor_rain = NAN;  // Rain sensor: rain
static float air_temp_humidity_dht22_humidity = NAN;  // Air temp & humidity (DHT22): humidity
static float air_temp_humidity_dht22_temperature = NAN;  // Air temp & humidity (DHT22): temperature
static float water_float_switch_level = NAN;  // Water float switch: level
static float light_sensor_bh1750_lux = NAN;  // Light sensor (BH1750): lux
static bool want_SUBMERSIBLE_PUMP = false;  // do the rules want "Submersible pump" on right now?
static bool latched_SUBMERSIBLE_PUMP = false;
static bool want_LED_GROW_LIGHT_BAR = false;  // do the rules want "LED grow light bar" on right now?
static bool latched_LED_GROW_LIGHT_BAR = false;
static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;
static uint8_t weekday = BOOT_WEEKDAY;
static uint32_t r1_readyAt = 0;
static bool r1_a0_on = false;
static uint32_t r1_a0_until = 0;
static int32_t r2_slot = -1;
static bool r2_a0_on = false;
static uint32_t r2_a0_until = 0;
static int32_t r3_slot = -1;
static bool r4_holding = false;
static bool r5_done = false;
static bool r6_holding = false;
static uint32_t r6_readyAt = 0;
static uint32_t r7_readyAt = 0;
static uint32_t r8_readyAt = 0;
static bool r9_holding = false;
static uint32_t r10_readyAt = 0;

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
// 0 % = dry, 100 % = wet. Capacitive probes read LOWER when wetter, so dry > wet.
static float readWetness(uint8_t pin, int dry, int wet) {
  long raw = 0;
  for (uint8_t i = 0; i < 8; i++) raw += analogRead(pin);  // average a few reads to smooth out noise
  raw /= 8;
  float pct = (float)(dry - raw) * 100.0f / (float)(dry - wet);
  return constrain(pct, 0.0f, 100.0f);
}

// DHT22 / AM2302: read the 40-bit answer straight from the data pin (no library needed).
static bool readDht22(uint8_t pin, float* tempC, float* humidity) {
  uint8_t data[5] = {0, 0, 0, 0, 0};
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delay(2);                       // pull the line low for a moment to wake the sensor
  digitalWrite(pin, HIGH);
  delayMicroseconds(30);
  pinMode(pin, INPUT_PULLUP);
  if (pulseIn(pin, LOW, 400) == 0) return false;   // the sensor answers with a low pulse (pulseIn then skips its high one)
  for (uint8_t i = 0; i < 40; i++) {
    unsigned long width = pulseIn(pin, HIGH, 400);  // a long pulse is a 1, a short pulse is a 0
    if (width == 0) return false;
    data[i / 8] <<= 1;
    if (width > 48) data[i / 8] |= 1;
  }
  if ((uint8_t)(data[0] + data[1] + data[2] + data[3]) != data[4]) return false;  // checksum
  *humidity = ((data[0] << 8) | data[1]) * 0.1f;
  int16_t t = ((data[2] & 0x7F) << 8) | data[3];
  *tempC = (data[2] & 0x80) ? -t * 0.1f : t * 0.1f;
  return true;
}

// BH1750 light sensor over I2C (no library needed). Returns lux, or NAN if it does not answer.
static float readBh1750(uint8_t address) {
  Wire.beginTransmission(address);
  Wire.write(0x10);  // continuous high-resolution mode
  if (Wire.endTransmission() != 0) return NAN;
  if (Wire.requestFrom(address, (uint8_t)2) != 2) return NAN;
  uint16_t raw = (Wire.read() << 8) | Wire.read();
  return raw / 1.2f;
}

static void readSensors(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < SENSE_EVERY_MS) return;
  last = now;
  soil_in_raised_bed_moisture = readWetness(PIN_SOIL_IN_RAISED_BED, SOIL_IN_RAISED_BED_DRY, SOIL_IN_RAISED_BED_WET);
  rain_sensor_rain = readWetness(PIN_RAIN_SENSOR_RAIN, RAIN_SENSOR_DRY, RAIN_SENSOR_WET);
  rain_sensor_raining = digitalRead(PIN_RAIN_SENSOR_RAINING) == LOW ? 1.0f : 0.0f;  // the comparator pulls low when wet
  water_float_switch_level = digitalRead(PIN_WATER_FLOAT_SWITCH) == LOW ? 1.0f : 0.0f;  // float up closes the switch to GND: 1 = water ok, 0 = low
  light_sensor_bh1750_lux = readBh1750(0x23);
}

// The DHT22 is slow: read it at most every 2.5 seconds.
static void readDht(uint32_t now) {
  static uint32_t last = 0;
  if (last != 0 && now - last < 2500UL) return;
  last = now;
  if (!readDht22(PIN_AIR_TEMP_HUMIDITY_DHT22, &air_temp_humidity_dht22_temperature, &air_temp_humidity_dht22_humidity)) {
    air_temp_humidity_dht22_temperature = NAN;  // a failed read leaves the value empty, so rules wait instead of guessing
    air_temp_humidity_dht22_humidity = NAN;
  }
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
  {"Submersible pump", PIN_SUBMERSIBLE_PUMP, false, 120000UL, &want_SUBMERSIBLE_PUMP, false, false, 0},
  {"LED grow light bar", PIN_LED_GROW_LIGHT_BAR, false, 600000UL, &want_LED_GROW_LIGHT_BAR, false, false, 0},
};
static const uint8_t OUTPUT_COUNT = 2;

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
// Rule 1: Soil dry
// When soil in Raised bed is below 30%, the submersible pump runs for 15 s (at most every 10
// min).
static void rule1(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (soil_in_raised_bed_moisture < 30.0f);
  fire = level && (int32_t)(now - r1_readyAt) >= 0 && !r1_a0_on;
  if (fire && ok) {
    r1_a0_on = true;
    r1_a0_until = now + 15000UL;  // run Submersible pump for 15 s
  }
  if (r1_a0_on) {
    if (!ok || (int32_t)(now - r1_a0_until) >= 0) {
      r1_a0_on = false;
      r1_readyAt = now + 600000UL;  // cool down
    } else {
      want_SUBMERSIBLE_PUMP = true;
    }
  }
}

// Rule 2: Morning water
// Every chosen day at 07:30, and only if soil in Raised bed is at most 60%, the submersible
// pump runs for 30 s.
static void rule2(uint32_t now) {
  const bool ok = (soil_in_raised_bed_moisture <= 60.0f);
  bool fire = false;
  if (crossed(27000UL) && (weekday == 1 || weekday == 3 || weekday == 5) && (int32_t)dayNumber != r2_slot) {
    r2_slot = (int32_t)dayNumber;
    fire = true;
  }
  if (fire && ok) {
    r2_a0_on = true;
    r2_a0_until = now + 30000UL;  // run Submersible pump for 30 s
  }
  if (r2_a0_on) {
    if (!ok || (int32_t)(now - r2_a0_until) >= 0) {
      r2_a0_on = false;
    } else {
      want_SUBMERSIBLE_PUMP = true;
    }
  }
}

// Rule 3: Every ten minutes
// Every 10 minutes, tell me: "Still alive "quoted"".
static void rule3(uint32_t now) {
  const bool ok = true;
  bool fire = false;
  const int32_t slot = (int32_t)(uptimeSeconds / 600UL);
  if (r3_slot < 0) r3_slot = slot;
  else if (slot != r3_slot) { r3_slot = slot; fire = true; }
  if (fire && ok) {
    notify("good", F("Still alive \"quoted\""));
  }
}

// Rule 4: Light window
// Between 22:00 and 06:00, and only if not (rain is exactly 1), keep the LED grow light bar
// on.
static void rule4(uint32_t now) {
  const bool ok = !((fabs(rain_sensor_raining - 1.0f) < 1e-9f));
  bool level = false, fire = false;
  level = inWindow(79200UL, 21600UL);
  fire = level && !r4_holding;
  r4_holding = level;
  if (fire && ok) {
  }
  if (level && ok) {
    want_LED_GROW_LIGHT_BAR = true;
  }
}

// Rule 5: Start
// When the garden starts, turn the LED grow light bar on, then turn the submersible pump off,
// then tell me: "Hello".
static void rule5(uint32_t now) {
  const bool ok = true;
  bool fire = false;
  if (!r5_done) { r5_done = true; fire = true; }
  if (fire && ok) {
    latched_LED_GROW_LIGHT_BAR = true;
    latched_SUBMERSIBLE_PUMP = false;
    notify("info", F("Hello"));
  }
}

// Rule 6: Hot band
// When air temperature is above 28°C, and only if any of: the time is between 08:00 and 20:00
// / air humidity is not 50%, keep the LED grow light bar on.
static void rule6(uint32_t now) {
  const bool ok = (inWindow(28800UL, 72000UL) || (!isnan(air_temp_humidity_dht22_humidity) && fabs(air_temp_humidity_dht22_humidity - 50.0f) >= 1e-9f));
  bool level = false, fire = false;
  if ((air_temp_humidity_dht22_temperature > 28.0f)) r6_holding = true;
  else if (r6_holding && !isnan(air_temp_humidity_dht22_temperature) && air_temp_humidity_dht22_temperature <= 25.0f) r6_holding = false;
  if (isnan(air_temp_humidity_dht22_temperature)) r6_holding = false;
  level = r6_holding;
  fire = level && (int32_t)(now - r6_readyAt) >= 0;
  if (fire && ok) {
    r6_readyAt = now + 0UL;  // wait before it can fire again
  }
  if (level && ok) {
    want_LED_GROW_LIGHT_BAR = true;
  }
}

// Rule 7: Low float
// When float switch is below 0.5, alert me: "Tank low".
static void rule7(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (water_float_switch_level < 0.5f);
  fire = level && (int32_t)(now - r7_readyAt) >= 0;
  if (fire && ok) {
    notify("bad", F("Tank low"));
    r7_readyAt = now + 3600000UL;  // wait before it can fire again
  }
}

// Rule 8: Dark
// When light is below 200 lux, keep the LED grow light bar on.
static void rule8(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (light_sensor_bh1750_lux < 200.0f);
  fire = level && (int32_t)(now - r8_readyAt) >= 0;
  if (fire && ok) {
    r8_readyAt = now + 0UL;  // wait before it can fire again
  }
  if (level && ok) {
    want_LED_GROW_LIGHT_BAR = true;
  }
}

// Rule 9: Always on
// All the time, keep the submersible pump on.
static void rule9(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = true;
  fire = level && !r9_holding;
  r9_holding = level;
  if (fire && ok) {
  }
  if (level && ok) {
    want_SUBMERSIBLE_PUMP = true;
  }
}

// Rule 10: Wet rain
// When rain wetness is at least 50%, turn the submersible pump off.
static void rule10(uint32_t now) {
  const bool ok = true;
  bool level = false, fire = false;
  level = (rain_sensor_rain >= 50.0f);
  fire = level && (int32_t)(now - r10_readyAt) >= 0;
  if (fire && ok) {
    latched_SUBMERSIBLE_PUMP = false;
    r10_readyAt = now + 0UL;  // wait before it can fire again
  }
}

void setup() {
  Serial.begin(9600);
  digitalWrite(PIN_SUBMERSIBLE_PUMP, LOW);  // start switched off
  pinMode(PIN_SUBMERSIBLE_PUMP, OUTPUT);
  digitalWrite(PIN_LED_GROW_LIGHT_BAR, LOW);  // start switched off
  pinMode(PIN_LED_GROW_LIGHT_BAR, OUTPUT);
  pinMode(PIN_RAIN_SENSOR_RAINING, INPUT);
  pinMode(PIN_WATER_FLOAT_SWITCH, INPUT_PULLUP);  // the switch connects the pin to GND
  Wire.begin();
  Serial.println(F("Rootwire garden brain started."));
}

void loop() {
  uint32_t now = millis();
  updateClock(now);
  readSensors(now);
  readDht(now);

  // each loop the rules say which parts they want on; latched "turn on" blocks stay on
  want_SUBMERSIBLE_PUMP = latched_SUBMERSIBLE_PUMP;
  want_LED_GROW_LIGHT_BAR = latched_LED_GROW_LIGHT_BAR;
  rule1(now);
  rule2(now);
  rule3(now);
  rule4(now);
  rule5(now);
  rule6(now);
  rule7(now);
  rule8(now);
  rule9(now);
  rule10(now);
  driveOutputs(now);

  static uint32_t lastStatus = 0;
  if (now - lastStatus >= STATUS_EVERY_MS) {
    lastStatus = now;
    Serial.print(F("status"));
    Serial.print(F(" soil_in_raised_bed.moisture="));
    Serial.print(soil_in_raised_bed_moisture);
    Serial.print(F(" rain_sensor.raining="));
    Serial.print(rain_sensor_raining);
    Serial.print(F(" rain_sensor.rain="));
    Serial.print(rain_sensor_rain);
    Serial.print(F(" air_temp_humidity_dht22.humidity="));
    Serial.print(air_temp_humidity_dht22_humidity);
    Serial.print(F(" air_temp_humidity_dht22.temperature="));
    Serial.print(air_temp_humidity_dht22_temperature);
    Serial.print(F(" water_float_switch.level="));
    Serial.print(water_float_switch_level);
    Serial.println();
  }
}
