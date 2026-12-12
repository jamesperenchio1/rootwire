"""
Rootwire garden brain for: Arduino Uno R3 (MicroPython)

Made from your puzzle blocks. Copy it to the board as main.py (Thonny, mpremote, or the web flasher).

What it does:
  1. When soil in Raised bed is below 30%, the submersible pump runs for 15 s (at most every 10 min).
  2. Every chosen day at 07:30, and only if soil in Raised bed is at most 60%, the submersible pump runs for 30 s.
  3. Every 10 minutes, tell me: "Still alive "quoted"".
  4. Between 22:00 and 06:00, and only if not (rain is exactly 1), keep the LED grow light bar on.
  5. When the garden starts, turn the LED grow light bar on, then turn the submersible pump off, then tell me: "Hello".
  6. When air temperature is above 28°C, and only if any of: the time is between 08:00 and 20:00 / air humidity is not 50%, keep the LED grow light bar on.
  7. When float switch is below 0.5, alert me: "Tank low".
  8. When light is below 200 lux, keep the LED grow light bar on.
  9. All the time, keep the submersible pump on.
  10. When rain wetness is at least 50%, turn the submersible pump off.

Wiring (the same as the wiring bench):
  Soil in Raised bed (moisture) -> A0
  Rain sensor (rain) -> A1
  Rain sensor (raining) -> D7
  Air temp & humidity (DHT22) (temperature) -> D2
  Air temp & humidity (DHT22) (humidity) -> D2
  Water float switch (level) -> D4
  Light sensor (BH1750) (lux) -> A5
  Submersible pump relay -> D8
  LED grow light bar relay -> D3

Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day
starts at BOOT_CLOCK when the board powers up and counts from there.
"""
from machine import Pin, ADC
import time
import dht
from machine import I2C

NAN = float("nan")

# ---------- Pins (from your wiring) ----------
SOIL_IN_RAISED_BED = ADC(Pin(A0))  # Soil in Raised bed (analog)
RAIN_SENSOR_RAIN = ADC(Pin(A1))  # Rain sensor (analog)
RAIN_SENSOR_RAINING = Pin(7, Pin.IN)  # Rain sensor
AIR_TEMP_HUMIDITY_DHT22 = dht.DHT22(Pin(2))  # Air temp & humidity (DHT22)
WATER_FLOAT_SWITCH = Pin(4, Pin.IN, Pin.PULL_UP)  # Water float switch: the switch connects the pin to GND
LIGHT_SENSOR_BH1750_I2C = I2C(0, sda=Pin(4), scl=Pin(5))  # Light sensor (BH1750)
PIN_SUBMERSIBLE_PUMP = Pin(8, Pin.OUT, value=0)  # relay for Submersible pump, active high (1 = on); starts switched off
PIN_LED_GROW_LIGHT_BAR = Pin(3, Pin.OUT, value=0)  # relay for LED grow light bar, active high (1 = on); starts switched off

# ---------- Settings you can change ----------
BOOT_CLOCK = 25200  # seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
BOOT_WEEKDAY = 1  # 0 = Sunday ... 6 = Saturday
SENSE_EVERY_MS = 1000  # how often the sensors are read
STATUS_EVERY_MS = 10000  # how often a status line is printed
SAFETY_RUN_MS = 30 * 60 * 1000  # pumps and valves are cut off after 30 minutes of running
WIFI_SSID = ""  # your Wi-Fi name, for the real time (leave empty to skip)
WIFI_PASSWORD = ""
UTC_OFFSET_HOURS = 0  # your time zone, e.g. 2 for summer time in central Europe
SOIL_IN_RAISED_BED_DRY = 57671  # raw reading (0-65535) with the probe in dry air: measure yours and change this
SOIL_IN_RAISED_BED_WET = 26214  # raw reading with the probe in a glass of water
RAIN_SENSOR_DRY = 62258  # raw reading with a dry plate
RAIN_SENSOR_WET = 13107  # raw reading with a wet plate

# ---------- State ----------
soil_in_raised_bed_moisture = NAN  # Soil in Raised bed: moisture
rain_sensor_raining = NAN  # Rain sensor: raining
rain_sensor_rain = NAN  # Rain sensor: rain
air_temp_humidity_dht22_humidity = NAN  # Air temp & humidity (DHT22): humidity
air_temp_humidity_dht22_temperature = NAN  # Air temp & humidity (DHT22): temperature
water_float_switch_level = NAN  # Water float switch: level
light_sensor_bh1750_lux = NAN  # Light sensor (BH1750): lux
want = {"SUBMERSIBLE_PUMP": False, "LED_GROW_LIGHT_BAR": False}  # do the rules want each part on right now?
latched = {"SUBMERSIBLE_PUMP": False, "LED_GROW_LIGHT_BAR": False}  # parts held on by a "turn on" block
mono = 0  # milliseconds since the program started (never wraps)
_last_ticks = time.ticks_ms()
uptime_s = 0
seconds_of_day = BOOT_CLOCK
prev_seconds_of_day = BOOT_CLOCK
day_number = 0
weekday = BOOT_WEEKDAY
wlan = None
time_synced = False
r1_ready_at = 0
r1_a0_on = False
r1_a0_until = 0
r2_slot = -1
r2_a0_on = False
r2_a0_until = 0
r3_slot = -1
r4_holding = False
r5_done = False
r6_ready_at = 0
r6_holding = False
r7_ready_at = 0
r8_ready_at = 0
r9_holding = False
r10_ready_at = 0

# ---------- Clock ----------
def update_clock(now):
    global uptime_s, seconds_of_day, prev_seconds_of_day, day_number, weekday
    uptime_s = now // 1000
    prev_seconds_of_day = seconds_of_day
    if time_synced:
        t = time.time() + UTC_OFFSET_HOURS * 3600
        seconds_of_day = t % 86400
        day_number = t // 86400
        weekday = (day_number + 4) % 7  # 1 Jan 1970 was a Thursday
    else:
        since = BOOT_CLOCK + uptime_s  # no real clock: count from power-on
        seconds_of_day = since % 86400
        day_number = since // 86400
        weekday = (BOOT_WEEKDAY + day_number) % 7


def sync_clock():
    """Join Wi-Fi without waiting, then ask the internet for the time once."""
    global wlan, time_synced
    if not WIFI_SSID or time_synced:
        return
    try:
        import network
        if wlan is None:
            wlan = network.WLAN(network.STA_IF)
            wlan.active(True)
            wlan.connect(WIFI_SSID, WIFI_PASSWORD)
        elif wlan.isconnected():
            import ntptime
            ntptime.settime()
            time_synced = True
    except Exception:
        pass


# did the clock pass `at` (seconds after midnight) since the last loop?
def crossed(at):
    if prev_seconds_of_day <= seconds_of_day:
        return prev_seconds_of_day < at <= seconds_of_day
    return at > prev_seconds_of_day or at <= seconds_of_day


# is the time of day between two times (works across midnight)?
def in_window(start, end):
    if start == end:
        return False
    if start < end:
        return start <= seconds_of_day < end
    return seconds_of_day >= start or seconds_of_day < end


# ---------- Tell me ----------
def notify(tone, text):
    print("[" + tone + "] " + text)


# ---------- Sensors ----------
# 0 % = dry, 100 % = wet. Capacitive probes read LOWER when wetter, so dry > wet.
def read_wetness(adc, dry, wet):
    raw = 0
    for _ in range(8):  # average a few reads to smooth out noise
        raw += adc.read_u16()
    raw //= 8
    pct = (dry - raw) * 100.0 / (dry - wet)
    return min(100.0, max(0.0, pct))


# BH1750 light sensor over I2C. Returns lux, or NAN if it does not answer.
def read_bh1750(i2c, address):
    try:
        i2c.writeto(address, b"\x10")  # continuous high-resolution mode
        data = i2c.readfrom(address, 2)
        return ((data[0] << 8) | data[1]) / 1.2
    except OSError:
        return NAN


_last_sense = -SENSE_EVERY_MS
def read_sensors(now):
    global _last_sense, soil_in_raised_bed_moisture, rain_sensor_raining, rain_sensor_rain, water_float_switch_level, light_sensor_bh1750_lux
    if now - _last_sense < SENSE_EVERY_MS:
        return
    _last_sense = now
    soil_in_raised_bed_moisture = read_wetness(SOIL_IN_RAISED_BED, SOIL_IN_RAISED_BED_DRY, SOIL_IN_RAISED_BED_WET)
    rain_sensor_rain = read_wetness(RAIN_SENSOR_RAIN, RAIN_SENSOR_DRY, RAIN_SENSOR_WET)
    rain_sensor_raining = 1.0 if RAIN_SENSOR_RAINING.value() == 0 else 0.0  # the comparator pulls low when wet
    water_float_switch_level = 1.0 if WATER_FLOAT_SWITCH.value() == 0 else 0.0  # float up closes the switch to GND: 1 = water ok, 0 = low
    light_sensor_bh1750_lux = read_bh1750(LIGHT_SENSOR_BH1750_I2C, 0x23)


# The DHT22 is slow: read it at most every 2.5 seconds.
_last_dht = -2500
def read_dht(now):
    global _last_dht, air_temp_humidity_dht22_humidity, air_temp_humidity_dht22_temperature
    if now - _last_dht < 2500:
        return
    _last_dht = now
    try:
        AIR_TEMP_HUMIDITY_DHT22.measure()
        air_temp_humidity_dht22_temperature = AIR_TEMP_HUMIDITY_DHT22.temperature()
        air_temp_humidity_dht22_humidity = AIR_TEMP_HUMIDITY_DHT22.humidity()
    except OSError:
        air_temp_humidity_dht22_temperature = NAN  # a failed read leaves the value empty, so rules wait instead of guessing
        air_temp_humidity_dht22_humidity = NAN


# ---------- Outputs ----------
# name, relay pin, active-low?, longest run (ms), id
OUTPUTS = [
    ["Submersible pump", PIN_SUBMERSIBLE_PUMP, False, 120000, "SUBMERSIBLE_PUMP"],
    ["LED grow light bar", PIN_LED_GROW_LIGHT_BAR, False, 600000, "LED_GROW_LIGHT_BAR"],
]
_state = {o[4]: [False, False, 0] for o in OUTPUTS}  # on, tripped, since


# Switch the relays. A part that has run too long is cut off until nothing asks for it.
def drive_outputs(now):
    for name, pin, active_low, max_ms, key in OUTPUTS:
        s = _state[key]
        wanted = want[key]
        nxt = wanted and not s[1]
        if not wanted:
            s[1] = False
        if nxt and not s[0]:
            s[2] = now
        if nxt and now - s[2] > max_ms:
            nxt = False
            s[1] = True
            notify("warn", "Switched off after running too long (safety).")
        if nxt != s[0]:
            s[0] = nxt
            print(name + (" ON" if nxt else " OFF"))
        if pin is not None:
            pin.value(1 if (nxt != active_low) else 0)


# ---------- Your rules ----------
# Rule 1: Soil dry
# When soil in Raised bed is below 30%, the submersible pump runs for 15 s (at most every 10
# min).
def rule1(now):
    global r1_ready_at, r1_a0_on, r1_a0_until
    ok = True
    level = False
    fire = False
    level = soil_in_raised_bed_moisture < 30
    fire = level and now >= r1_ready_at and not r1_a0_on
    if fire and ok:
        r1_a0_on = True
        r1_a0_until = now + 15000  # run Submersible pump for 15 s
    if r1_a0_on:
        if not ok or now >= r1_a0_until:
            r1_a0_on = False
            r1_ready_at = now + 600000  # cool down
        else:
            want["SUBMERSIBLE_PUMP"] = True


# Rule 2: Morning water
# Every chosen day at 07:30, and only if soil in Raised bed is at most 60%, the submersible
# pump runs for 30 s.
def rule2(now):
    global r2_slot, r2_a0_on, r2_a0_until
    ok = (soil_in_raised_bed_moisture <= 60)
    fire = False
    if crossed(27000) and (weekday == 1 or weekday == 3 or weekday == 5) and day_number != r2_slot:
        r2_slot = day_number
        fire = True
    if fire and ok:
        r2_a0_on = True
        r2_a0_until = now + 30000  # run Submersible pump for 30 s
    if r2_a0_on:
        if not ok or now >= r2_a0_until:
            r2_a0_on = False
        else:
            want["SUBMERSIBLE_PUMP"] = True


# Rule 3: Every ten minutes
# Every 10 minutes, tell me: "Still alive "quoted"".
def rule3(now):
    global r3_slot
    ok = True
    fire = False
    slot = uptime_s // 600
    if r3_slot < 0:
        r3_slot = slot
    elif slot != r3_slot:
        r3_slot = slot
        fire = True
    if fire and ok:
        notify("good", "Still alive \"quoted\"")


# Rule 4: Light window
# Between 22:00 and 06:00, and only if not (rain is exactly 1), keep the LED grow light bar
# on.
def rule4(now):
    global r4_holding
    ok = not (abs(rain_sensor_raining - 1) < 1e-9)
    level = False
    fire = False
    level = in_window(79200, 21600)
    fire = level and not r4_holding
    r4_holding = level
    if fire and ok:
        pass
    if level and ok:
        want["LED_GROW_LIGHT_BAR"] = True


# Rule 5: Start
# When the garden starts, turn the LED grow light bar on, then turn the submersible pump
# off, then tell me: "Hello".
def rule5(now):
    global r5_done
    ok = True
    fire = False
    if not r5_done:
        r5_done = True
        fire = True
    if fire and ok:
        latched["LED_GROW_LIGHT_BAR"] = True
        latched["SUBMERSIBLE_PUMP"] = False
        notify("info", "Hello")


# Rule 6: Hot band
# When air temperature is above 28°C, and only if any of: the time is between 08:00 and
# 20:00 / air humidity is not 50%, keep the LED grow light bar on.
def rule6(now):
    global r6_ready_at, r6_holding
    ok = (in_window(28800, 72000) or ((air_temp_humidity_dht22_humidity == air_temp_humidity_dht22_humidity and abs(air_temp_humidity_dht22_humidity - 50) >= 1e-9)))
    level = False
    fire = False
    if air_temp_humidity_dht22_temperature > 28:
        r6_holding = True
    elif r6_holding and air_temp_humidity_dht22_temperature == air_temp_humidity_dht22_temperature and air_temp_humidity_dht22_temperature <= 25:
        r6_holding = False
    if air_temp_humidity_dht22_temperature != air_temp_humidity_dht22_temperature:
        r6_holding = False
    level = r6_holding
    fire = level and now >= r6_ready_at
    if fire and ok:
        pass
        r6_ready_at = now + 0  # wait before it can fire again
    if level and ok:
        want["LED_GROW_LIGHT_BAR"] = True


# Rule 7: Low float
# When float switch is below 0.5, alert me: "Tank low".
def rule7(now):
    global r7_ready_at
    ok = True
    level = False
    fire = False
    level = water_float_switch_level < 0.5
    fire = level and now >= r7_ready_at
    if fire and ok:
        notify("bad", "Tank low")
        r7_ready_at = now + 3600000  # wait before it can fire again


# Rule 8: Dark
# When light is below 200 lux, keep the LED grow light bar on.
def rule8(now):
    global r8_ready_at
    ok = True
    level = False
    fire = False
    level = light_sensor_bh1750_lux < 200
    fire = level and now >= r8_ready_at
    if fire and ok:
        pass
        r8_ready_at = now + 0  # wait before it can fire again
    if level and ok:
        want["LED_GROW_LIGHT_BAR"] = True


# Rule 9: Always on
# All the time, keep the submersible pump on.
def rule9(now):
    global r9_holding
    ok = True
    level = False
    fire = False
    level = True
    fire = level and not r9_holding
    r9_holding = level
    if fire and ok:
        pass
    if level and ok:
        want["SUBMERSIBLE_PUMP"] = True


# Rule 10: Wet rain
# When rain wetness is at least 50%, turn the submersible pump off.
def rule10(now):
    global r10_ready_at
    ok = True
    level = False
    fire = False
    level = rain_sensor_rain >= 50
    fire = level and now >= r10_ready_at
    if fire and ok:
        latched["SUBMERSIBLE_PUMP"] = False
        r10_ready_at = now + 0  # wait before it can fire again


# ---------- Main loop ----------
def main():
    global mono, _last_ticks
    last_status = 0
    print("Rootwire garden brain started.")
    while True:
        t = time.ticks_ms()
        mono += time.ticks_diff(t, _last_ticks)
        _last_ticks = t
        now = mono
        sync_clock()
        update_clock(now)
        read_sensors(now)
        read_dht(now)
        want["SUBMERSIBLE_PUMP"] = latched["SUBMERSIBLE_PUMP"]
        want["LED_GROW_LIGHT_BAR"] = latched["LED_GROW_LIGHT_BAR"]
        rule1(now)
        rule2(now)
        rule3(now)
        rule4(now)
        rule5(now)
        rule6(now)
        rule7(now)
        rule8(now)
        rule9(now)
        rule10(now)
        drive_outputs(now)
        if now - last_status >= STATUS_EVERY_MS:
            last_status = now
            print("status", "soil_in_raised_bed.moisture=" + str(soil_in_raised_bed_moisture), "rain_sensor.raining=" + str(rain_sensor_raining), "rain_sensor.rain=" + str(rain_sensor_rain), "air_temp_humidity_dht22.humidity=" + str(air_temp_humidity_dht22_humidity), "air_temp_humidity_dht22.temperature=" + str(air_temp_humidity_dht22_temperature), "water_float_switch.level=" + str(water_float_switch_level))
        time.sleep_ms(20)  # rest a little; nothing here needs to run faster


main()
