"""
Rootwire garden brain for: Raspberry Pi Pico 2 W (MicroPython)

Made from your puzzle blocks. Copy it to the board as main.py (Thonny, mpremote, or the web flasher).

What it does:
  1. When tank level is below 20%, warn me: "The tank is getting low. Time to refill it." (at most every 6 h).
  2. When float switch is below 0.5, alert me: "The float switch says the tank is nearly empty." (at most every 6 h).

Wiring (the same as the wiring bench):
  Tank level sensor (ultrasonic) (distance) -> GP14
  Tank level sensor (ultrasonic) (percent) -> GP14
  Water float switch (level) -> GP22

Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day
starts at BOOT_CLOCK when the board powers up and counts from there.
"""
from machine import Pin, ADC
import time
from machine import time_pulse_us

NAN = float("nan")

# ---------- Pins (from your wiring) ----------
TANK_LEVEL_SENSOR_ULTRASONIC_ECHO = Pin(14, Pin.IN)  # Tank level sensor (ultrasonic) echo
TANK_LEVEL_SENSOR_ULTRASONIC_TRIG = Pin(15, Pin.OUT)  # Tank level sensor (ultrasonic) trigger
WATER_FLOAT_SWITCH = Pin(22, Pin.IN, Pin.PULL_UP)  # Water float switch: the switch connects the pin to GND

# ---------- Settings you can change ----------
BOOT_CLOCK = 25200  # seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
BOOT_WEEKDAY = 1  # 0 = Sunday ... 6 = Saturday
SENSE_EVERY_MS = 1000  # how often the sensors are read
STATUS_EVERY_MS = 10000  # how often a status line is printed
SAFETY_RUN_MS = 30 * 60 * 1000  # pumps and valves are cut off after 30 minutes of running
WIFI_SSID = ""  # your Wi-Fi name, for the real time (leave empty to skip)
WIFI_PASSWORD = ""
UTC_OFFSET_HOURS = 0  # your time zone, e.g. 2 for summer time in central Europe
TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM = 60  # distance to the water when the tank is empty
TANK_LEVEL_SENSOR_ULTRASONIC_FULL_CM = 20  # distance when it is full (the sensor cannot read closer)

# ---------- State ----------
tank_level_sensor_ultrasonic_percent = NAN  # Tank level sensor (ultrasonic): percent
water_float_switch_level = NAN  # Water float switch: level
want = {}  # do the rules want each part on right now?
latched = {}  # parts held on by a "turn on" block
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
r2_ready_at = 0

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
# Ultrasonic distance sensor (JSN-SR04T): send a ping, time the echo. Returns centimetres or NAN.
def read_distance_cm(trig, echo):
    trig.value(0)
    time.sleep_us(4)
    trig.value(1)
    time.sleep_us(12)
    trig.value(0)
    us = time_pulse_us(echo, 1, 30000)
    return NAN if us < 0 else us / 58.0


_last_sense = -SENSE_EVERY_MS
def read_sensors(now):
    global _last_sense, tank_level_sensor_ultrasonic_percent, water_float_switch_level
    if now - _last_sense < SENSE_EVERY_MS:
        return
    _last_sense = now
    d = read_distance_cm(TANK_LEVEL_SENSOR_ULTRASONIC_TRIG, TANK_LEVEL_SENSOR_ULTRASONIC_ECHO)
    tank_level_sensor_ultrasonic_percent = NAN if d != d else min(100.0, max(0.0, (TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM - d) * 100.0 / (TANK_LEVEL_SENSOR_ULTRASONIC_EMPTY_CM - TANK_LEVEL_SENSOR_ULTRASONIC_FULL_CM)))
    water_float_switch_level = 1.0 if WATER_FLOAT_SWITCH.value() == 0 else 0.0  # float up closes the switch to GND: 1 = water ok, 0 = low


# ---------- Outputs ----------
def drive_outputs(now):
    pass


# ---------- Your rules ----------
# Rule 1: Tank getting low
# When tank level is below 20%, warn me: "The tank is getting low. Time to refill it." (at
# most every 6 h).
def rule1(now):
    global r1_ready_at
    ok = True
    level = False
    fire = False
    level = tank_level_sensor_ultrasonic_percent < 20
    fire = level and now >= r1_ready_at
    if fire and ok:
        notify("warn", "The tank is getting low. Time to refill it.")
        r1_ready_at = now + 21600000  # wait before it can fire again


# Rule 2: Float switch says low
# When float switch is below 0.5, alert me: "The float switch says the tank is nearly
# empty." (at most every 6 h).
def rule2(now):
    global r2_ready_at
    ok = True
    level = False
    fire = False
    level = water_float_switch_level < 0.5
    fire = level and now >= r2_ready_at
    if fire and ok:
        notify("bad", "The float switch says the tank is nearly empty.")
        r2_ready_at = now + 21600000  # wait before it can fire again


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
        rule1(now)
        rule2(now)
        drive_outputs(now)
        if now - last_status >= STATUS_EVERY_MS:
            last_status = now
            print("status", "tank_level_sensor_ultrasonic.percent=" + str(tank_level_sensor_ultrasonic_percent), "water_float_switch.level=" + str(water_float_switch_level))
        time.sleep_ms(20)  # rest a little; nothing here needs to run faster


main()
