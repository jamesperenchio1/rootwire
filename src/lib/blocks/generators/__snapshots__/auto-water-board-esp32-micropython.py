"""
Rootwire garden brain for: ESP32 DevKitC (MicroPython)

Made from your puzzle blocks. Copy it to the board as main.py (Thonny, mpremote, or the web flasher).

What it does:
  1. When soil in Raised bed is below 35%, the submersible pump runs for 23 min (at most every 30 min).

Wiring (the same as the wiring bench):
  Soil in Raised bed (moisture) -> GPIO36
  Submersible pump relay -> GPIO27

Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day
starts at BOOT_CLOCK when the board powers up and counts from there.
"""
from machine import Pin, ADC
import time

NAN = float("nan")

# ---------- Pins (from your wiring) ----------
SOIL_IN_RAISED_BED = ADC(Pin(36), atten=ADC.ATTN_11DB)  # Soil in Raised bed (analog)
PIN_SUBMERSIBLE_PUMP = Pin(27, Pin.OUT, value=0)  # relay for Submersible pump, active high (1 = on); starts switched off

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

# ---------- State ----------
soil_in_raised_bed_moisture = NAN  # Soil in Raised bed: moisture
want = {"SUBMERSIBLE_PUMP": False}  # do the rules want each part on right now?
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
r1_a0_on = False
r1_a0_until = 0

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


_last_sense = -SENSE_EVERY_MS
def read_sensors(now):
    global _last_sense, soil_in_raised_bed_moisture
    if now - _last_sense < SENSE_EVERY_MS:
        return
    _last_sense = now
    soil_in_raised_bed_moisture = read_wetness(SOIL_IN_RAISED_BED, SOIL_IN_RAISED_BED_DRY, SOIL_IN_RAISED_BED_WET)


# ---------- Outputs ----------
# name, relay pin, active-low?, longest run (ms), id
OUTPUTS = [
    ["Submersible pump", PIN_SUBMERSIBLE_PUMP, False, SAFETY_RUN_MS, "SUBMERSIBLE_PUMP"],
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
# Rule 1: Water when dry
# When soil in Raised bed is below 35%, the submersible pump runs for 23 min (at most every
# 30 min).
def rule1(now):
    global r1_ready_at, r1_a0_on, r1_a0_until
    ok = True
    level = False
    fire = False
    level = soil_in_raised_bed_moisture < 35
    fire = level and now >= r1_ready_at and not r1_a0_on
    if fire and ok:
        r1_a0_on = True
        r1_a0_until = now + 1380000  # run Submersible pump for 1380 s
    if r1_a0_on:
        if not ok or now >= r1_a0_until:
            r1_a0_on = False
            r1_ready_at = now + 1800000  # cool down
        else:
            want["SUBMERSIBLE_PUMP"] = True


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
        want["SUBMERSIBLE_PUMP"] = False
        rule1(now)
        drive_outputs(now)
        if now - last_status >= STATUS_EVERY_MS:
            last_status = now
            print("status", "soil_in_raised_bed.moisture=" + str(soil_in_raised_bed_moisture))
        time.sleep_ms(20)  # rest a little; nothing here needs to run faster


main()
