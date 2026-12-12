/**
 * Arduino C++ generator (Uno and ESP32). Turns the Rule IR (see `src/engine/rules.ts`, the semantics there are the
 * reference) into a readable sketch:
 *
 *  - pin constants come from the garden's wires (`hw.ts`), with friendly names;
 *  - every sensor is read by plain code in this file (Uno: no libraries at all; ESP32: the common DHT library for the DHT22);
 *  - everything is `millis()` based, nothing blocks for more than a couple of milliseconds;
 *  - relays are active-low or active-high as the part says; pumps and valves are cut off after 30 minutes of running.
 *
 * Time of day: with Wi-Fi details filled in the ESP32 asks the internet (NTP); otherwise (and on the Uno) the clock starts
 * at `BOOT_CLOCK` when the board powers up and counts with `millis()`. The header says so.
 */
import { collectRules, defaultRules, parseHHMM, type Action, type Condition, type Rule } from '@/engine/rules'
import { getPart } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import type { Garden } from '@/model/garden'
import type { BlockGenerator } from './types'
import { type ActuatorHw, type BoardHw, type SensorHw, resolveHardware } from './hw'
import { partsOf } from '../parts'
import { describeRule } from '../say'
import { toRules } from '../toRules'
import type { Issue, WorkspaceJson } from '../types'

export interface CodeOptions {
  /** time the board is switched on, "HH:MM:SS" (no Wi-Fi clock), and the weekday 0 = Sunday */
  bootClock?: string
  bootWeekday?: number
  /** rules to use instead of the ones stored in the garden / workspace */
  rules?: Rule[]
}

export interface Generated {
  code: string
  hw: BoardHw
  rules: Rule[]
  issues: Issue[]
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')
const num = (n: number) => (Number.isInteger(n) ? `${n}.0f` : `${Number(n.toPrecision(6))}f`)
const clockSec = (s: string) => {
  const [h = 0, m = 0, sec = 0] = s.split(':').map(Number)
  return h * 3600 + m * 60 + sec
}
const lineComment = (text: string, indent = '') =>
  wrap(text, 92 - indent.length)
    .map((l) => `${indent}// ${l}`)
    .join('\n')
function wrap(text: string, width: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const w of text.split(/\s+/)) {
    if (cur && cur.length + w.length + 1 > width) {
      out.push(cur)
      cur = w
    } else cur = cur ? `${cur} ${w}` : w
  }
  if (cur) out.push(cur)
  return out
}

/** pick the rules a board runs (stored on the board, else all rules of the garden, else the kit defaults) */
export function rulesForBoard(g: Garden, boardId: string): Rule[] {
  const stored = g.program.blocks[boardId] as { rules?: Rule[] } | undefined
  if (stored?.rules) return stored.rules.filter((r) => r.enabled !== false)
  const all = collectRules(g) ?? defaultRules(g)
  const mine = all.filter((r) => !r.board || r.board === boardId)
  return mine.filter((r) => r.enabled !== false)
}

const ch = (s: SensorHw, channel?: string) => channel ?? (s.smartId === 'sensor-soil' ? 'moisture' : s.smartId === 'sensor-float' ? 'level' : s.smartId === 'sensor-level' ? 'percent' : s.smartId === 'sensor-light' ? 'lux' : s.smartId === 'sensor-rain' ? 'raining' : 'temperature')

/** sensor kinds this generator can read */
const SUPPORTED = new Set(['sensor-soil', 'sensor-dht22', 'sensor-float', 'sensor-light', 'sensor-level', 'sensor-rain'])

export function generateArduino(g: Garden, boardId: string, opts: CodeOptions = {}): Generated {
  const parts = partsOf(g)
  const rules = opts.rules ?? rulesForBoard(g, boardId)
  const hw = resolveHardware(g, boardId, rules, parts)
  const issues = [...hw.issues]
  const esp = hw.family === 'esp32'
  const sensorOf = (id: string) => hw.sensors.find((s) => s.item === id)
  const actOf = (id: string) => hw.actuators.find((a) => a.item === id)
  const adcMax = esp ? 4095 : 1023
  const vref = esp ? 3.3 : 5

  /* ---- which sensor reads are used, so we only emit what is needed */
  const readNeeded = new Set<string>()
  const varOf = (s: SensorHw, channel: string) => `${s.ident.toLowerCase()}_${channel}`
  const refVar = (ref: { item: string; channel?: string }): string => {
    const s = sensorOf(ref.item)
    if (!s) return 'NAN'
    const c = ch(s, ref.channel)
    readNeeded.add(`${s.item}|${c}`)
    return varOf(s, c)
  }
  const cmp = (v: string, op: string, x: number) => {
    const n = num(x)
    switch (op) {
      case '==':
        return `(fabs(${v} - ${n}) < 1e-9f)`
      case '!=':
        return `(!isnan(${v}) && fabs(${v} - ${n}) >= 1e-9f)`
      default:
        return `(${v} ${op} ${n})`
    }
  }
  const condExpr = (c: Condition): string => {
    switch (c.kind) {
      case 'sensor':
        return cmp(refVar(c.sensor), c.op, c.value)
      case 'time':
        return `inWindow(${parseHHMM(c.from)}UL, ${parseHHMM(c.to)}UL)`
      case 'not':
        return `!(${condExpr(c.cond)})`
      case 'any':
        return `(${c.conds.map(condExpr).join(' || ') || 'false'})`
    }
  }

  /* ---- rules -> functions */
  const ruleFns: string[] = []
  const ruleStates: string[] = []
  const latchNames = new Map<string, string>()
  const maxRun = new Map<string, number>()
  rules.forEach((r, i) => {
    const n = i + 1
    const sentence = describeRule(g, r, parts)
    const cooldown = r.cooldownS ?? (r.do.some((a) => a.do === 'run') ? 60 : r.do.every((a) => a.do === 'notify') ? 3600 : 0)
    const hasRun = r.do.some((a) => a.do === 'run')
    const hasHold = r.do.some((a) => a.do === 'hold')
    const t = r.when
    const body: string[] = []
    const pfx = `r${n}`
    const st: string[] = []
    const actions: Action[] = r.do
    const missing = actions.filter((a) => a.do !== 'notify' && !actOf(a.target.item))
    if (missing.length === actions.filter((a) => a.do !== 'notify').length && missing.length) {
      issues.push({ kind: 'blank', text: `"${r.name ?? r.id}" is left out: the part it switches is not wired to this board.` })
      return
    }
    // sensors this rule needs
    const sensorRefs = [t.type === 'sensor' ? t.sensor : undefined].filter(Boolean)
    for (const ref of sensorRefs) if (ref && !sensorOf(ref.item)) issues.push({ kind: 'blank', text: `"${r.name ?? r.id}" uses a sensor that is not wired to this board, so it never fires.` })
    const conds = (r.if ?? []).map(condExpr)
    body.push(`  const bool ok = ${conds.length ? conds.join(' && ') : 'true'};`)
    const usesLevel = t.type === 'sensor' || t.type === 'window' || t.type === 'always'
    body.push(usesLevel ? '  bool level = false, fire = false;' : '  bool fire = false;')
    switch (t.type) {
      case 'sensor': {
        const v = refVar(t.sensor)
        const hit = cmp(v, t.op, t.value)
        if (hasHold && t.release !== undefined) {
          st.push(`static bool ${pfx}_holding = false;`)
          const rising = t.op === '<' || t.op === '<='
          body.push(`  if (${hit}) ${pfx}_holding = true;`)
          body.push(`  else if (${pfx}_holding && !isnan(${v}) && ${v} ${rising ? '>=' : '<='} ${num(t.release)}) ${pfx}_holding = false;`)
          body.push(`  if (isnan(${v})) ${pfx}_holding = false;`)
          body.push(`  level = ${pfx}_holding;`)
        } else body.push(`  level = ${hit};`)
        st.push(`static uint32_t ${pfx}_readyAt = 0;`)
        const running = actions.map((a, j) => (a.do === 'run' ? `!${pfx}_a${j}_on` : '')).filter(Boolean)
        body.push(`  fire = level && (int32_t)(now - ${pfx}_readyAt) >= 0${running.length ? ` && ${running.join(' && ')}` : ''};`)
        break
      }
      case 'time': {
        st.push(`static int32_t ${pfx}_slot = -1;`)
        const days = t.days ? ` && (${t.days.map((d) => `weekday == ${d}`).join(' || ')})` : ''
        body.push(`  if (crossed(${parseHHMM(t.at)}UL)${days} && (int32_t)dayNumber != ${pfx}_slot) {`)
        body.push(`    ${pfx}_slot = (int32_t)dayNumber;`)
        body.push('    fire = true;')
        body.push('  }')
        break
      }
      case 'every': {
        st.push(`static int32_t ${pfx}_slot = -1;`)
        body.push(`  const int32_t slot = (int32_t)(uptimeSeconds / ${Math.max(1, t.everyS)}UL);`)
        body.push(`  if (${pfx}_slot < 0) ${pfx}_slot = slot;`)
        body.push(`  else if (slot != ${pfx}_slot) { ${pfx}_slot = slot; fire = true; }`)
        break
      }
      case 'start':
        st.push(`static bool ${pfx}_done = false;`)
        body.push(`  if (!${pfx}_done) { ${pfx}_done = true; fire = true; }`)
        break
      case 'window':
      case 'always':
        st.push(`static bool ${pfx}_holding = false;`)
        body.push(`  level = ${t.type === 'always' ? 'true' : `inWindow(${parseHHMM(t.from)}UL, ${parseHHMM(t.to)}UL)`};`)
        body.push(`  fire = level && !${pfx}_holding;`)
        body.push(`  ${pfx}_holding = level;`)
        break
    }
    // fire
    const fireLines: string[] = []
    actions.forEach((a, j) => {
      const target = a.do === 'notify' ? undefined : actOf(a.target.item)
      if (a.do !== 'notify' && !target) return
      if (a.do === 'run' && target) {
        st.push(`static bool ${pfx}_a${j}_on = false;`)
        st.push(`static uint32_t ${pfx}_a${j}_until = 0;`)
        fireLines.push(`    ${pfx}_a${j}_on = true;`)
        fireLines.push(`    ${pfx}_a${j}_until = now + ${Math.round(a.forS * 1000)}UL;  // run ${target.name} for ${a.forS} s`)
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
      } else if (a.do === 'on' && target) {
        latchNames.set(target.item, `latched_${target.ident}`)
        fireLines.push(`    latched_${target.ident} = true;`)
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
      } else if (a.do === 'off' && target) {
        latchNames.set(target.item, `latched_${target.ident}`)
        fireLines.push(`    latched_${target.ident} = false;`)
      } else if (a.do === 'notify') fireLines.push(`    notify("${a.tone ?? 'info'}", F("${esc(a.text)}"));`)
    })
    body.push('  if (fire && ok) {')
    body.push(...fireLines)
    if (!hasRun && t.type === 'sensor') body.push(`    ${pfx}_readyAt = now + ${Math.round(cooldown * 1000)}UL;  // wait before it can fire again`)
    body.push('  }')
    // timers
    actions.forEach((a, j) => {
      if (a.do !== 'run') return
      const target = actOf(a.target.item)
      if (!target) return
      body.push(`  if (${pfx}_a${j}_on) {`)
      body.push(`    if (!ok || (int32_t)(now - ${pfx}_a${j}_until) >= 0) {`)
      body.push(`      ${pfx}_a${j}_on = false;`)
      if (t.type === 'sensor') body.push(`      ${pfx}_readyAt = now + ${Math.round(cooldown * 1000)}UL;  // cool down`)
      body.push('    } else {')
      body.push(`      want_${target.ident} = true;`)
      body.push('    }')
      body.push('  }')
    })
    // hold
    if (t.type !== 'time' && t.type !== 'every' && t.type !== 'start') {
      const holds = actions.filter((a): a is Extract<Action, { do: 'hold' }> => a.do === 'hold')
      const lines = holds.flatMap((a) => {
        const target = actOf(a.target.item)
        if (!target) return []
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
        return [`    want_${target.ident} = true;`]
      })
      if (lines.length) {
        body.push('  if (level && ok) {')
        body.push(...lines)
        body.push('  }')
      }
    }
    ruleStates.push(...st)
    ruleFns.push(
      [
        `// Rule ${n}: ${r.name ?? r.id}`,
        lineComment(sentence),
        `static void rule${n}(uint32_t now) {`,
        ...body,
        '}',
      ].join('\n'),
    )
  })

  /* ---- sensors used (a DHT22 always gives both readings) */
  for (const s of hw.sensors) if (s.smartId === 'sensor-dht22' && [...readNeeded].some((k) => k.startsWith(`${s.item}|`))) for (const c of ['temperature', 'humidity']) readNeeded.add(`${s.item}|${c}`)
  const sensorsUsed = hw.sensors.filter((s) => [...readNeeded].some((k) => k.startsWith(`${s.item}|`)))
  for (const s of sensorsUsed) if (!SUPPORTED.has(s.smartId)) issues.push({ kind: 'unknown', text: `${s.name}: real code for this part is not written yet, so its readings stay empty (NAN) and rules that need it never fire.` })

  /* ---- assemble */
  const out: string[] = []
  const pr = (...l: string[]) => out.push(...l)
  const wiring = hw.wiring.map((w) => ` *   ${w}`)
  pr(
    '/*',
    ` * Rootwire garden brain for: ${hw.boardName}`,
    ' *',
    ' * Made from your puzzle blocks. You can read it, change it and upload it with the Arduino IDE.',
    ' *',
    ' * What it does:',
    ...rules.map((r, i) => ` *   ${i + 1}. ${describeRule(g, r, parts)}`),
    ...(rules.length ? [] : [' *   (nothing yet: add some blocks)']),
    ' *',
    ' * Wiring (the same as the wiring bench):',
    ...(wiring.length ? wiring : [' *   (no parts wired yet)']),
    ...(hw.autowired ? [' *   These pins are what "Auto-wire" would pick. Press Auto-wire on the wiring bench so the garden matches.'] : []),
    ' *',
    ` * Clock: ${esp ? 'with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it' : 'this board has no clock chip, so'} the time of day starts at BOOT_CLOCK when it powers up.`,
    ' */',
    '#include <Arduino.h>',
  )
  const needsWire = sensorsUsed.some((s) => s.smartId === 'sensor-light')
  const hasDht = sensorsUsed.some((s) => s.smartId === 'sensor-dht22')
  if (needsWire) pr('#include <Wire.h>')
  if (esp) {
    pr('#include <WiFi.h>', '#include <time.h>')
    if (hasDht) pr('#include <DHT.h>  // Library Manager: "DHT sensor library" by Adafruit')
  }
  pr('', '// ---------- Pins (from your wiring) ----------')
  for (const s of hw.sensors) {
    if (![...readNeeded].some((k) => k.startsWith(`${s.item}|`))) continue
    const keys = Object.entries(s.pins)
    const pinNames = new Set<string>()
    for (const [c, p] of keys) {
      if (pinNames.has(p.name)) continue
      pinNames.add(p.name)
      pr(`const uint8_t PIN_${s.ident}${keys.length > 1 && s.smartId === 'sensor-rain' ? `_${c.toUpperCase()}` : ''} = ${p.code};  // ${s.name}${p.analog ? ' (analog)' : ''}`)
    }
    for (const [k, p] of Object.entries(s.extra)) pr(`const uint8_t PIN_${s.ident}_${k} = ${p.code};  // ${s.name} ${k}`)
  }
  for (const a of hw.actuators) if (a.pin) pr(`const uint8_t PIN_${a.ident} = ${a.pin.code};  // relay for ${a.name}, ${a.activeLow ? 'ACTIVE LOW (LOW = on)' : 'active high (HIGH = on)'}`)

  pr('', '// ---------- Settings you can change ----------')
  const boot = opts.bootClock ?? '07:00:00'
  pr(
    `const uint32_t BOOT_CLOCK = ${clockSec(boot)}UL;  // seconds after midnight when you power the board on (${boot.slice(0, 5)}). Used when there is no Wi-Fi clock.`,
    `const uint8_t BOOT_WEEKDAY = ${opts.bootWeekday ?? 1};  // 0 = Sunday ... 6 = Saturday`,
    'const uint32_t SENSE_EVERY_MS = 1000;      // how often the sensors are read',
    'const uint32_t STATUS_EVERY_MS = 10000;    // how often a status line is printed to the serial monitor',
    'const uint32_t SAFETY_RUN_MS = 1800000UL;  // pumps and valves are cut off after 30 minutes of running',
  )
  if (esp) pr('const char* WIFI_SSID = "";       // your Wi-Fi name, for the real time (leave empty to skip)', 'const char* WIFI_PASSWORD = "";', 'const char* TIMEZONE = "UTC0";    // e.g. "CET-1CEST,M3.5.0,M10.5.0/3"')
  for (const s of sensorsUsed) {
    if (s.smartId === 'sensor-soil') {
      const part = getPart(getSmart(s.smartId)?.catalogId ?? '')
      const ph = (part?.physics ?? {}) as Record<string, number>
      const supply = esp ? 3.3 : 5
      const dry = Math.round(((ph.airV_per_supplyV ?? 0.88) * supply * adcMax) / vref)
      const wet = Math.round(((ph.waterV_per_supplyV ?? 0.4) * supply * adcMax) / vref)
      pr(`const int ${s.ident}_DRY = ${dry};   // raw reading with the probe in dry air: measure yours and change this`, `const int ${s.ident}_WET = ${wet};   // raw reading with the probe in a glass of water`)
    }
    if (s.smartId === 'sensor-rain') pr(`const int ${s.ident}_DRY = ${Math.round(adcMax * 0.95)};  // raw reading with a dry plate`, `const int ${s.ident}_WET = ${Math.round(adcMax * 0.2)};  // raw reading with a wet plate`)
    if (s.smartId === 'sensor-level') pr(`const float ${s.ident}_EMPTY_CM = ${s.emptyCm ?? 120}.0f;  // distance to the water when the tank is empty`, `const float ${s.ident}_FULL_CM = 20.0f;   // distance when it is full (the sensor cannot read closer)`)
  }

  pr('', '// ---------- State ----------')
  for (const s of sensorsUsed) for (const k of [...readNeeded].filter((x) => x.startsWith(`${s.item}|`))) pr(`static float ${varOf(s, k.split('|')[1] as string)} = NAN;  // ${s.name}: ${k.split('|')[1]}`)
  for (const a of hw.actuators) {
    pr(`static bool want_${a.ident} = false;  // do the rules want "${a.name}" on right now?`)
    if (latchNames.has(a.item)) pr(`static bool latched_${a.ident} = false;`)
  }
  pr('static uint32_t secondsOfDay = BOOT_CLOCK, prevSecondsOfDay = BOOT_CLOCK, dayNumber = 0, uptimeSeconds = 0;', 'static uint8_t weekday = BOOT_WEEKDAY;')
  if (esp) pr('static bool timeSynced = false;')
  pr(...ruleStates)

  if (hasDht && esp) for (const s of sensorsUsed.filter((x) => x.smartId === 'sensor-dht22')) pr(`DHT dht_${s.ident}(PIN_${s.ident}, DHT22);`)

  pr(
    '',
    '// ---------- Clock ----------',
    'static void updateClock(uint32_t now) {',
    '  uptimeSeconds = now / 1000UL;',
    '  prevSecondsOfDay = secondsOfDay;',
  )
  if (esp)
    pr(
      '  struct tm t;',
      '  if (timeSynced && getLocalTime(&t, 0)) {',
      '    secondsOfDay = t.tm_hour * 3600UL + t.tm_min * 60UL + t.tm_sec;',
      '    dayNumber = t.tm_year * 366UL + t.tm_yday;',
      '    weekday = t.tm_wday;',
      '    return;',
      '  }',
    )
  pr(
    '  uint32_t since = BOOT_CLOCK + uptimeSeconds;  // no real clock: count from power-on',
    '  secondsOfDay = since % 86400UL;',
    '  dayNumber = since / 86400UL;',
    '  weekday = (BOOT_WEEKDAY + dayNumber) % 7;',
    '}',
    '',
    '// did the clock pass `at` (seconds after midnight) since the last loop?',
    'static bool crossed(uint32_t at) {',
    '  return prevSecondsOfDay <= secondsOfDay ? (at > prevSecondsOfDay && at <= secondsOfDay) : (at > prevSecondsOfDay || at <= secondsOfDay);',
    '}',
    '',
    '// is the time of day between two times (works across midnight)?',
    'static bool inWindow(uint32_t from, uint32_t to) {',
    '  if (from == to) return false;',
    '  return from < to ? (secondsOfDay >= from && secondsOfDay < to) : (secondsOfDay >= from || secondsOfDay < to);',
    '}',
    '',
    '// ---------- Tell me ----------',
    'static void notify(const char* tone, const __FlashStringHelper* text) {',
    '  Serial.print(F("["));',
    '  Serial.print(tone);',
    '  Serial.print(F("] "));',
    '  Serial.println(text);',
    '}',
  )

  /* ---- sensor readers */
  pr('', '// ---------- Sensors ----------')
  if (sensorsUsed.some((s) => s.smartId === 'sensor-soil' || s.smartId === 'sensor-rain')) {
    pr(
      '// 0 % = dry, 100 % = wet. Capacitive probes read LOWER when wetter, so dry > wet.',
      'static float readWetness(uint8_t pin, int dry, int wet) {',
      '  long raw = 0;',
      '  for (uint8_t i = 0; i < 8; i++) raw += analogRead(pin);  // average a few reads to smooth out noise',
      '  raw /= 8;',
      '  float pct = (float)(dry - raw) * 100.0f / (float)(dry - wet);',
      '  return constrain(pct, 0.0f, 100.0f);',
      '}',
      '',
    )
  }
  if (hasDht && !esp) {
    pr(
      '// DHT22 / AM2302: read the 40-bit answer straight from the data pin (no library needed).',
      'static bool readDht22(uint8_t pin, float* tempC, float* humidity) {',
      '  uint8_t data[5] = {0, 0, 0, 0, 0};',
      '  pinMode(pin, OUTPUT);',
      '  digitalWrite(pin, LOW);',
      '  delay(2);                       // pull the line low for a moment to wake the sensor',
      '  digitalWrite(pin, HIGH);',
      '  delayMicroseconds(30);',
      '  pinMode(pin, INPUT_PULLUP);',
      '  if (pulseIn(pin, LOW, 400) == 0) return false;   // the sensor answers with a low pulse (pulseIn then skips its high one)',
      '  for (uint8_t i = 0; i < 40; i++) {',
      '    unsigned long width = pulseIn(pin, HIGH, 400);  // a long pulse is a 1, a short pulse is a 0',
      '    if (width == 0) return false;',
      '    data[i / 8] <<= 1;',
      '    if (width > 48) data[i / 8] |= 1;',
      '  }',
      '  if ((uint8_t)(data[0] + data[1] + data[2] + data[3]) != data[4]) return false;  // checksum',
      '  *humidity = ((data[0] << 8) | data[1]) * 0.1f;',
      '  int16_t t = ((data[2] & 0x7F) << 8) | data[3];',
      '  *tempC = (data[2] & 0x80) ? -t * 0.1f : t * 0.1f;',
      '  return true;',
      '}',
      '',
    )
  }
  if (needsWire) {
    pr(
      '// BH1750 light sensor over I2C (no library needed). Returns lux, or NAN if it does not answer.',
      'static float readBh1750(uint8_t address) {',
      '  Wire.beginTransmission(address);',
      '  Wire.write(0x10);  // continuous high-resolution mode',
      '  if (Wire.endTransmission() != 0) return NAN;',
      '  if (Wire.requestFrom(address, (uint8_t)2) != 2) return NAN;',
      '  uint16_t raw = (Wire.read() << 8) | Wire.read();',
      '  return raw / 1.2f;',
      '}',
      '',
    )
  }
  if (sensorsUsed.some((s) => s.smartId === 'sensor-level'))
    pr(
      '// Ultrasonic distance sensor (JSN-SR04T): send a ping, time the echo. Returns centimetres or NAN.',
      'static float readDistanceCm(uint8_t trigPin, uint8_t echoPin) {',
      '  digitalWrite(trigPin, LOW);',
      '  delayMicroseconds(4);',
      '  digitalWrite(trigPin, HIGH);',
      '  delayMicroseconds(12);',
      '  digitalWrite(trigPin, LOW);',
      '  unsigned long us = pulseIn(echoPin, HIGH, 30000UL);',
      '  return us == 0 ? NAN : us / 58.0f;',
      '}',
      '',
    )

  const readLines: string[] = []
  let dhtDone = false
  for (const s of sensorsUsed) {
    const chans = [...readNeeded].filter((x) => x.startsWith(`${s.item}|`)).map((x) => x.split('|')[1] as string)
    const pin = (c: string) => `PIN_${s.ident}${s.smartId === 'sensor-rain' && Object.keys(s.pins).length > 1 ? `_${c.toUpperCase()}` : ''}`
    switch (s.smartId) {
      case 'sensor-soil':
        readLines.push(`  ${varOf(s, 'moisture')} = readWetness(PIN_${s.ident}, ${s.ident}_DRY, ${s.ident}_WET);`)
        break
      case 'sensor-rain':
        if (chans.includes('rain') && s.pins.rain) readLines.push(`  ${varOf(s, 'rain')} = readWetness(${pin('rain')}, ${s.ident}_DRY, ${s.ident}_WET);`)
        if (chans.includes('raining') && s.pins.raining) readLines.push(`  ${varOf(s, 'raining')} = digitalRead(${pin('raining')}) == LOW ? 1.0f : 0.0f;  // the comparator pulls low when wet`)
        break
      case 'sensor-float':
        readLines.push(`  ${varOf(s, 'level')} = digitalRead(PIN_${s.ident}) == LOW ? 1.0f : 0.0f;  // float up closes the switch to GND: 1 = water ok, 0 = low`)
        break
      case 'sensor-light':
        readLines.push(`  ${varOf(s, 'lux')} = readBh1750(0x${(s.i2cAddress ?? 0x23).toString(16).toUpperCase()});`)
        break
      case 'sensor-level':
        readLines.push('  {', `    float d = readDistanceCm(PIN_${s.ident}_TRIG, PIN_${s.ident});`)
        if (chans.includes('distance')) readLines.push(`    ${varOf(s, 'distance')} = d;`)
        if (chans.includes('percent')) readLines.push(`    ${varOf(s, 'percent')} = isnan(d) ? NAN : constrain((${s.ident}_EMPTY_CM - d) * 100.0f / (${s.ident}_EMPTY_CM - ${s.ident}_FULL_CM), 0.0f, 100.0f);`)
        readLines.push('  }')
        break
      case 'sensor-dht22':
        dhtDone = true
        break
    }
  }
  pr('static void readSensors(uint32_t now) {', '  static uint32_t last = 0;', '  if (last != 0 && now - last < SENSE_EVERY_MS) return;', '  last = now;', ...readLines, '}')
  if (dhtDone) {
    pr('', '// The DHT22 is slow: read it at most every 2.5 seconds.', 'static void readDht(uint32_t now) {', '  static uint32_t last = 0;', '  if (last != 0 && now - last < 2500UL) return;', '  last = now;')
    for (const s of sensorsUsed.filter((x) => x.smartId === 'sensor-dht22')) {
      const t = varOf(s, 'temperature')
      const h = varOf(s, 'humidity')
      if (esp) pr(`  ${t} = dht_${s.ident}.readTemperature();  // NAN when it fails`, `  ${h} = dht_${s.ident}.readHumidity();`)
      else pr(`  if (!readDht22(PIN_${s.ident}, &${t}, &${h})) {`, `    ${t} = NAN;  // a failed read leaves the value empty, so rules wait instead of guessing`, `    ${h} = NAN;`, '  }')
    }
    pr('}')
  }

  /* ---- outputs */
  pr('', '// ---------- Outputs ----------')
  if (hw.actuators.length) {
    pr('struct Output {', '  const char* name;', '  uint8_t pin;', '  bool activeLow;', '  uint32_t maxMs;', '  bool* want;', '  bool on;', '  bool tripped;', '  uint32_t onSince;', '};')
    pr('static Output outputs[] = {')
    for (const a of hw.actuators) {
      const limit = a.kind === 'pump' || a.kind === 'valve' ? 'SAFETY_RUN_MS' : '86400000UL'
      const mr = maxRun.get(a.item)
      pr(`  {"${esc(a.name)}", ${a.pin ? `PIN_${a.ident}` : '255'}, ${a.activeLow}, ${mr ? `${Math.round(mr * 1000)}UL` : limit}, &want_${a.ident}, false, false, 0},`)
    }
    pr(
      '};',
      `static const uint8_t OUTPUT_COUNT = ${hw.actuators.length};`,
      '',
      '// Switch the relays. A part that has run too long is cut off until nothing asks for it.',
      'static void driveOutputs(uint32_t now) {',
      '  for (uint8_t i = 0; i < OUTPUT_COUNT; i++) {',
      '    Output& o = outputs[i];',
      '    bool wanted = *o.want;',
      '    bool next = wanted && !o.tripped;',
      '    if (!wanted) o.tripped = false;',
      '    if (next && !o.on) o.onSince = now;',
      '    if (next && (uint32_t)(now - o.onSince) > o.maxMs) {',
      '      next = false;',
      '      o.tripped = true;',
      '      notify("warn", F("Switched off after running too long (safety)."));',
      '    }',
      '    if (next != o.on) {',
      '      o.on = next;',
      '      Serial.print(o.name);',
      '      Serial.println(o.on ? F(" ON") : F(" OFF"));',
      '    }',
      '    if (o.pin != 255) digitalWrite(o.pin, (o.on != o.activeLow) ? HIGH : LOW);',
      '  }',
      '}',
    )
  } else pr('static void driveOutputs(uint32_t) {}')

  /* ---- rules */
  pr('', '// ---------- Your rules ----------')
  for (const f of ruleFns) pr(f, '')

  /* ---- setup/loop */
  pr('void setup() {', `  Serial.begin(${esp ? 115200 : 9600});`)
  for (const a of hw.actuators) if (a.pin) pr(`  digitalWrite(PIN_${a.ident}, ${a.activeLow ? 'HIGH' : 'LOW'});  // start switched off`, `  pinMode(PIN_${a.ident}, OUTPUT);`)
  for (const s of sensorsUsed) {
    if (s.smartId === 'sensor-float') pr(`  pinMode(PIN_${s.ident}, INPUT_PULLUP);  // the switch connects the pin to GND`)
    if (s.smartId === 'sensor-rain' && s.pins.raining) pr(`  pinMode(PIN_${s.ident}${Object.keys(s.pins).length > 1 ? '_RAINING' : ''}, INPUT);`)
    if (s.smartId === 'sensor-level') pr(`  pinMode(PIN_${s.ident}_TRIG, OUTPUT);`, `  pinMode(PIN_${s.ident}, INPUT);`)
    if (s.smartId === 'sensor-dht22' && esp) pr(`  dht_${s.ident}.begin();`)
  }
  if (needsWire) pr('  Wire.begin();')
  if (esp) pr('  if (WIFI_SSID[0]) {', '    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);', '    configTzTime(TIMEZONE, "pool.ntp.org");  // time arrives in the background', '  }')
  pr('  Serial.println(F("Rootwire garden brain started."));', '}', '')
  pr('void loop() {', '  uint32_t now = millis();')
  if (esp) pr('  if (!timeSynced && WiFi.status() == WL_CONNECTED) {', '    struct tm t;', '    timeSynced = getLocalTime(&t, 0);', '  }')
  pr('  updateClock(now);', '  readSensors(now);')
  if (dhtDone) pr('  readDht(now);')
  if (hw.actuators.length) pr('', '  // each loop the rules say which parts they want on; latched "turn on" blocks stay on', ...hw.actuators.map((a) => `  want_${a.ident} = ${latchNames.has(a.item) ? `latched_${a.ident}` : 'false'};`))
  rules.forEach((_, i) => {
    if (ruleFns.some((f) => f.includes(`static void rule${i + 1}(`))) pr(`  rule${i + 1}(now);`)
  })
  pr('  driveOutputs(now);')
  // status
  const status = hw.sensors.filter((s) => sensorsUsed.includes(s)).flatMap((s) => [...readNeeded].filter((x) => x.startsWith(`${s.item}|`)).map((x) => ({ s, c: x.split('|')[1] as string })))
  pr('', '  static uint32_t lastStatus = 0;', '  if (now - lastStatus >= STATUS_EVERY_MS) {', '    lastStatus = now;', '    Serial.print(F("status"));')
  for (const { s, c } of status.slice(0, 6)) pr(`    Serial.print(F(" ${esc(s.ident.toLowerCase())}.${c}="));`, `    Serial.print(${varOf(s, c)});`)
  pr('    Serial.println();', '  }', '}')
  return { code: `${out.join('\n')}\n`, hw, rules, issues }
}

export const arduinoGenerator: BlockGenerator<string> = {
  id: 'arduino',
  label: 'Arduino C++',
  ext: 'ino',
  generate(ws: WorkspaceJson, garden: Garden, boardId: string) {
    const r = toRules(ws, { boardId })
    const gen = generateArduino(garden, boardId, { rules: r.rules })
    return { output: gen.code, issues: [...r.issues, ...gen.issues] }
  },
}
