"""
Rootwire garden brain for: Raspberry Pi Pico 2 W (MicroPython)

Made from your puzzle blocks. Copy it to the board as main.py (Thonny, mpremote, or the web flasher).

What it does:
  1. Between 06:00 and 22:00, keep the LED grow light bar on.

Wiring (the same as the wiring bench):
  LED grow light bar relay -> GP14

Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day
starts at BOOT_CLOCK when the board powers up and counts from there.
"""
from machine import Pin, ADC
import time

NAN = float("nan")

# ---------- Pins (from your wiring) ----------
PIN_LED_GROW_LIGHT_BAR = Pin(14, Pin.OUT, value=0)  # relay for LED grow light bar, active high (1 = on); starts switched off

# ---------- Settings you can change ----------
BOOT_CLOCK = 25200  # seconds after midnight when you power the board on (07:00). Used when there is no Wi-Fi clock.
BOOT_WEEKDAY = 1  # 0 = Sunday ... 6 = Saturday
SENSE_EVERY_MS = 1000  # how often the sensors are read
STATUS_EVERY_MS = 10000  # how often a status line is printed
SAFETY_RUN_MS = 30 * 60 * 1000  # pumps and valves are cut off after 30 minutes of running
WIFI_SSID = ""  # your Wi-Fi name, for the real time (leave empty to skip)
WIFI_PASSWORD = ""
UTC_OFFSET_HOURS = 0  # your time zone, e.g. 2 for summer time in central Europe

# ---------- State ----------
want = {"LED_GROW_LIGHT_BAR": False}  # do the rules want each part on right now?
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
r1_holding = False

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
_last_sense = -SENSE_EVERY_MS
def read_sensors(now):
    global _last_sense
    if now - _last_sense < SENSE_EVERY_MS:
        return
    _last_sense = now
    pass


# ---------- Outputs ----------
# name, relay pin, active-low?, longest run (ms), id
OUTPUTS = [
    ["LED grow light bar", PIN_LED_GROW_LIGHT_BAR, False, 24 * 3600 * 1000, "LED_GROW_LIGHT_BAR"],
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
# Rule 1: Grow light schedule
# Between 06:00 and 22:00, keep the LED grow light bar on.
def rule1(now):
    global r1_holding
    ok = True
    level = False
    fire = False
    level = in_window(21600, 79200)
    fire = level and not r1_holding
    r1_holding = level
    if fire and ok:
        pass
    if level and ok:
        want["LED_GROW_LIGHT_BAR"] = True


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
        want["LED_GROW_LIGHT_BAR"] = False
        rule1(now)
        drive_outputs(now)
        if now - last_status >= STATUS_EVERY_MS:
            last_status = now
            print("status")
        time.sleep_ms(20)  # rest a little; nothing here needs to run faster


main()
