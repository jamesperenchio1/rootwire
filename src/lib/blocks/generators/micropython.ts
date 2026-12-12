/**
 * MicroPython generator (Raspberry Pi Pico and ESP32): `main.py` from the Rule IR, same behaviour as the Arduino one.
 * Time uses a monotonic millisecond counter (`ticks_ms` differences added up, so it never wraps), the time of day starts at
 * `BOOT_CLOCK` or, when `WIFI_SSID` is filled in (Pico W / ESP32), comes from NTP.
 */
import { getPart } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { type Action, type Condition, parseHHMM, type Rule } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { partsOf } from '../parts'
import { describeRule } from '../say'
import { toRules } from '../toRules'
import type { Issue, WorkspaceJson } from '../types'
import { type CodeOptions, type Generated, rulesForBoard } from './arduino'
import { resolveHardware, type SensorHw } from './hw'
import type { BlockGenerator } from './types'

const pyStr = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`
const clockSec = (s: string) => {
  const [h = 0, m = 0, sec = 0] = s.split(':').map(Number)
  return h * 3600 + m * 60 + sec
}
const wrapText = (text: string, width: number): string[] => {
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
const SUPPORTED = new Set(['sensor-soil', 'sensor-dht22', 'sensor-float', 'sensor-light', 'sensor-level', 'sensor-rain'])
const defCh = (s: SensorHw, c?: string) => c ?? (s.smartId === 'sensor-soil' ? 'moisture' : s.smartId === 'sensor-float' ? 'level' : s.smartId === 'sensor-level' ? 'percent' : s.smartId === 'sensor-light' ? 'lux' : s.smartId === 'sensor-rain' ? 'raining' : 'temperature')

export function generateMicroPython(g: Garden, boardId: string, opts: CodeOptions = {}): Generated {
  const parts = partsOf(g)
  const rules = opts.rules ?? rulesForBoard(g, boardId)
  const hw = resolveHardware(g, boardId, rules, parts)
  const issues: Issue[] = [...hw.issues]
  const esp = hw.family === 'esp32'
  const sensorOf = (id: string) => hw.sensors.find((s) => s.item === id)
  const actOf = (id: string) => hw.actuators.find((a) => a.item === id)
  const readNeeded = new Set<string>()
  const varOf = (s: SensorHw, c: string) => `${s.ident.toLowerCase()}_${c}`
  const refVar = (ref: { item: string; channel?: string }) => {
    const s = sensorOf(ref.item)
    if (!s) return 'NAN'
    const c = defCh(s, ref.channel)
    readNeeded.add(`${s.item}|${c}`)
    return varOf(s, c)
  }
  const num = (n: number) => String(Number(n.toPrecision(6)))
  const cmp = (v: string, op: string, x: number) => {
    switch (op) {
      case '==':
        return `abs(${v} - ${num(x)}) < 1e-9`
      case '!=':
        return `(${v} == ${v} and abs(${v} - ${num(x)}) >= 1e-9)`
      default:
        return `${v} ${op} ${num(x)}`
    }
  }
  const condExpr = (c: Condition): string => {
    switch (c.kind) {
      case 'sensor':
        return `(${cmp(refVar(c.sensor), c.op, c.value)})`
      case 'time':
        return `in_window(${parseHHMM(c.from)}, ${parseHHMM(c.to)})`
      case 'not':
        return `not ${condExpr(c.cond)}`
      case 'any':
        return `(${c.conds.map(condExpr).join(' or ') || 'False'})`
    }
  }

  const stateInit: string[] = []
  const ruleFns: string[] = []
  const latched = new Set<string>()
  const maxRun = new Map<string, number>()
  const fnNames: string[] = []

  rules.forEach((r, i) => {
    const n = i + 1
    const pfx = `r${n}`
    const t = r.when
    const hasRun = r.do.some((a) => a.do === 'run')
    const hasHold = r.do.some((a) => a.do === 'hold')
    const cooldown = r.cooldownS ?? (hasRun ? 60 : r.do.every((a) => a.do === 'notify') ? 3600 : 0)
    const actions: Action[] = r.do
    const missing = actions.filter((a) => a.do !== 'notify' && !actOf(a.target.item))
    if (missing.length && missing.length === actions.filter((a) => a.do !== 'notify').length) {
      issues.push({ kind: 'blank', text: `"${r.name ?? r.id}" is left out: the part it switches is not wired to this board.` })
      return
    }
    if (t.type === 'sensor' && !sensorOf(t.sensor.item)) issues.push({ kind: 'blank', text: `"${r.name ?? r.id}" uses a sensor that is not wired to this board, so it never fires.` })
    const globals: string[] = []
    const st = (name: string, init: string) => {
      stateInit.push(`${name} = ${init}`)
      globals.push(name)
    }
    const body: string[] = []
    const conds = (r.if ?? []).map(condExpr)
    body.push(`    ok = ${conds.length ? conds.join(' and ') : 'True'}`)
    const usesLevel = t.type === 'sensor' || t.type === 'window' || t.type === 'always'
    if (usesLevel) body.push('    level = False')
    body.push('    fire = False')
    const readyAt = `${pfx}_ready_at`
    switch (t.type) {
      case 'sensor': {
        const v = refVar(t.sensor)
        const hit = cmp(v, t.op, t.value)
        st(readyAt, '0')
        if (hasHold && t.release !== undefined) {
          st(`${pfx}_holding`, 'False')
          const rising = t.op === '<' || t.op === '<='
          body.push(`    if ${hit}:`, `        ${pfx}_holding = True`)
          body.push(`    elif ${pfx}_holding and ${v} == ${v} and ${v} ${rising ? '>=' : '<='} ${num(t.release)}:`, `        ${pfx}_holding = False`)
          body.push(`    if ${v} != ${v}:`, `        ${pfx}_holding = False`)
          body.push(`    level = ${pfx}_holding`)
        } else body.push(`    level = ${hit}`)
        const running = actions.map((a, j) => (a.do === 'run' ? `not ${pfx}_a${j}_on` : '')).filter(Boolean)
        body.push(`    fire = level and now >= ${readyAt}${running.length ? ` and ${running.join(' and ')}` : ''}`)
        break
      }
      case 'time': {
        st(`${pfx}_slot`, '-1')
        const days = t.days ? ` and (${t.days.map((d) => `weekday == ${d}`).join(' or ')})` : ''
        body.push(`    if crossed(${parseHHMM(t.at)})${days} and day_number != ${pfx}_slot:`, `        ${pfx}_slot = day_number`, '        fire = True')
        break
      }
      case 'every':
        st(`${pfx}_slot`, '-1')
        body.push(`    slot = uptime_s // ${Math.max(1, t.everyS)}`, `    if ${pfx}_slot < 0:`, `        ${pfx}_slot = slot`, `    elif slot != ${pfx}_slot:`, `        ${pfx}_slot = slot`, '        fire = True')
        break
      case 'start':
        st(`${pfx}_done`, 'False')
        body.push(`    if not ${pfx}_done:`, `        ${pfx}_done = True`, '        fire = True')
        break
      case 'window':
      case 'always':
        st(`${pfx}_holding`, 'False')
        body.push(`    level = ${t.type === 'always' ? 'True' : `in_window(${parseHHMM(t.from)}, ${parseHHMM(t.to)})`}`, `    fire = level and not ${pfx}_holding`, `    ${pfx}_holding = level`)
        break
    }
    const fireLines: string[] = []
    actions.forEach((a, j) => {
      const target = a.do === 'notify' ? undefined : actOf(a.target.item)
      if (a.do !== 'notify' && !target) return
      if (a.do === 'run' && target) {
        st(`${pfx}_a${j}_on`, 'False')
        st(`${pfx}_a${j}_until`, '0')
        fireLines.push(`        ${pfx}_a${j}_on = True`, `        ${pfx}_a${j}_until = now + ${Math.round(a.forS * 1000)}  # run ${target.name} for ${a.forS} s`)
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
      } else if (a.do === 'on' && target) {
        latched.add(target.item)
        fireLines.push(`        latched["${target.ident}"] = True`)
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
      } else if (a.do === 'off' && target) {
        latched.add(target.item)
        fireLines.push(`        latched["${target.ident}"] = False`)
      } else if (a.do === 'notify') fireLines.push(`        notify("${a.tone ?? 'info'}", ${pyStr(a.text)})`)
    })
    body.push('    if fire and ok:')
    body.push(...(fireLines.length ? fireLines : ['        pass']))
    if (!hasRun && t.type === 'sensor') body.push(`        ${readyAt} = now + ${Math.round(cooldown * 1000)}  # wait before it can fire again`)
    actions.forEach((a, j) => {
      if (a.do !== 'run') return
      const target = actOf(a.target.item)
      if (!target) return
      body.push(`    if ${pfx}_a${j}_on:`, `        if not ok or now >= ${pfx}_a${j}_until:`, `            ${pfx}_a${j}_on = False`)
      if (t.type === 'sensor') body.push(`            ${readyAt} = now + ${Math.round(cooldown * 1000)}  # cool down`)
      body.push('        else:', `            want["${target.ident}"] = True`)
    })
    if (t.type !== 'time' && t.type !== 'every' && t.type !== 'start') {
      const holds = actions.filter((a): a is Extract<Action, { do: 'hold' }> => a.do === 'hold')
      const lines = holds.flatMap((a) => {
        const target = actOf(a.target.item)
        if (!target) return []
        if (a.maxRunS) maxRun.set(target.item, Math.max(maxRun.get(target.item) ?? 0, a.maxRunS))
        return [`        want["${target.ident}"] = True`]
      })
      if (lines.length) body.push('    if level and ok:', ...lines)
    }
    fnNames.push(`rule${n}`)
    ruleFns.push(
      [
        `# Rule ${n}: ${r.name ?? r.id}`,
        ...wrapText(describeRule(g, r, parts), 90).map((l) => `# ${l}`),
        `def rule${n}(now):`,
        ...(globals.length ? [`    global ${globals.join(', ')}`] : []),
        ...body,
      ].join('\n'),
    )
  })

  for (const s of hw.sensors) if (s.smartId === 'sensor-dht22' && [...readNeeded].some((k) => k.startsWith(`${s.item}|`))) for (const c of ['temperature', 'humidity']) readNeeded.add(`${s.item}|${c}`)
  const sensorsUsed = hw.sensors.filter((s) => [...readNeeded].some((k) => k.startsWith(`${s.item}|`)))
  for (const s of sensorsUsed) if (!SUPPORTED.has(s.smartId)) issues.push({ kind: 'unknown', text: `${s.name}: real code for this part is not written yet, so its readings stay empty and rules that need it never fire.` })
  const chansOf = (s: SensorHw) => [...readNeeded].filter((x) => x.startsWith(`${s.item}|`)).map((x) => x.split('|')[1] as string)
  const hasDht = sensorsUsed.some((s) => s.smartId === 'sensor-dht22')
  const hasI2c = sensorsUsed.some((s) => s.smartId === 'sensor-light')
  const hasLevel = sensorsUsed.some((s) => s.smartId === 'sensor-level')
  const adcSupply = 3.3

  const out: string[] = []
  const pr = (...l: string[]) => out.push(...l)
  pr(
    '"""',
    `Rootwire garden brain for: ${hw.boardName} (MicroPython)`,
    '',
    'Made from your puzzle blocks. Copy it to the board as main.py (Thonny, mpremote, or the web flasher).',
    '',
    'What it does:',
    ...rules.map((r, i) => `  ${i + 1}. ${describeRule(g, r, parts)}`),
    ...(rules.length ? [] : ['  (nothing yet: add some blocks)']),
    '',
    'Wiring (the same as the wiring bench):',
    ...(hw.wiring.length ? hw.wiring.map((w) => `  ${w}`) : ['  (no parts wired yet)']),
    ...(hw.autowired ? ['  These pins are what "Auto-wire" would pick. Press Auto-wire on the wiring bench so the garden matches.'] : []),
    '',
    'Clock: with WIFI_SSID filled in the board asks the internet for the time (NTP). Without it the time of day',
    'starts at BOOT_CLOCK when the board powers up and counts from there.',
    '"""',
    'from machine import Pin, ADC',
    'import time',
  )
  if (hasDht) pr('import dht')
  if (hasI2c) pr('from machine import I2C')
  if (hasLevel) pr('from machine import time_pulse_us')
  pr('', 'NAN = float("nan")', '', '# ---------- Pins (from your wiring) ----------')
  const adcLine = (pin: string) => (esp ? `ADC(Pin(${pin}), atten=ADC.ATTN_11DB)` : `ADC(Pin(${pin}))`)
  for (const s of sensorsUsed) {
    for (const [c, p] of Object.entries(s.pins)) {
      if (!chansOf(s).includes(c) && !(s.smartId === 'sensor-dht22' || s.smartId === 'sensor-level')) continue
      const sfx = s.smartId === 'sensor-rain' ? `_${c.toUpperCase()}` : ''
      if (s.smartId === 'sensor-dht22' && c !== 'temperature') continue
      if (s.smartId === 'sensor-level' && c !== 'percent' && c !== 'distance') continue
      if (s.smartId === 'sensor-level' && Object.keys(s.pins).indexOf(c) > 0 && s.pins.percent) continue
      const analog = (s.smartId === 'sensor-soil' || (s.smartId === 'sensor-rain' && c === 'rain')) && p.analog
      if (s.smartId === 'sensor-dht22') pr(`${s.ident} = dht.DHT22(Pin(${p.code}))  # ${s.name}`)
      else if (s.smartId === 'sensor-float') pr(`${s.ident} = Pin(${p.code}, Pin.IN, Pin.PULL_UP)  # ${s.name}: the switch connects the pin to GND`)
      else if (s.smartId === 'sensor-level') pr(`${s.ident}_ECHO = Pin(${p.code}, Pin.IN)  # ${s.name} echo`, `${s.ident}_TRIG = Pin(${s.extra.TRIG?.code ?? 0}, Pin.OUT)  # ${s.name} trigger`)
      else if (s.smartId === 'sensor-light') pr(`${s.ident}_I2C = I2C(${esp ? 0 : 0}, sda=Pin(${esp ? 21 : 4}), scl=Pin(${esp ? 22 : 5}))  # ${s.name}`)
      else if (analog) pr(`${s.ident}${sfx} = ${adcLine(p.code)}  # ${s.name} (analog)`)
      else pr(`${s.ident}${sfx} = Pin(${p.code}, Pin.IN)  # ${s.name}`)
    }
  }
  for (const a of hw.actuators)
    if (a.pin) pr(`PIN_${a.ident} = Pin(${a.pin.code}, Pin.OUT, value=${a.activeLow ? 1 : 0})  # relay for ${a.name}, ${a.activeLow ? 'ACTIVE LOW (0 = on)' : 'active high (1 = on)'}; starts switched off`)

  pr('', '# ---------- Settings you can change ----------')
  const boot = opts.bootClock ?? '07:00:00'
  pr(
    `BOOT_CLOCK = ${clockSec(boot)}  # seconds after midnight when you power the board on (${boot.slice(0, 5)}). Used when there is no Wi-Fi clock.`,
    `BOOT_WEEKDAY = ${opts.bootWeekday ?? 1}  # 0 = Sunday ... 6 = Saturday`,
    'SENSE_EVERY_MS = 1000  # how often the sensors are read',
    'STATUS_EVERY_MS = 10000  # how often a status line is printed',
    'SAFETY_RUN_MS = 30 * 60 * 1000  # pumps and valves are cut off after 30 minutes of running',
    'WIFI_SSID = ""  # your Wi-Fi name, for the real time (leave empty to skip)',
    'WIFI_PASSWORD = ""',
    'UTC_OFFSET_HOURS = 0  # your time zone, e.g. 2 for summer time in central Europe',
  )
  for (const s of sensorsUsed) {
    if (s.smartId === 'sensor-soil') {
      const ph = (getPart(getSmart(s.smartId)?.catalogId ?? '')?.physics ?? {}) as Record<string, number>
      const supply = 3.3
      pr(
        `${s.ident}_DRY = ${Math.round(((ph.airV_per_supplyV ?? 0.88) * supply * 65535) / adcSupply)}  # raw reading (0-65535) with the probe in dry air: measure yours and change this`,
        `${s.ident}_WET = ${Math.round(((ph.waterV_per_supplyV ?? 0.4) * supply * 65535) / adcSupply)}  # raw reading with the probe in a glass of water`,
      )
    }
    if (s.smartId === 'sensor-rain') pr(`${s.ident}_DRY = ${Math.round(65535 * 0.95)}  # raw reading with a dry plate`, `${s.ident}_WET = ${Math.round(65535 * 0.2)}  # raw reading with a wet plate`)
    if (s.smartId === 'sensor-level') pr(`${s.ident}_EMPTY_CM = ${s.emptyCm ?? 120}  # distance to the water when the tank is empty`, `${s.ident}_FULL_CM = 20  # distance when it is full (the sensor cannot read closer)`)
  }

  pr('', '# ---------- State ----------')
  for (const s of sensorsUsed) for (const c of chansOf(s)) pr(`${varOf(s, c)} = NAN  # ${s.name}: ${c}`)
  pr('want = {' + hw.actuators.map((a) => `"${a.ident}": False`).join(', ') + '}  # do the rules want each part on right now?')
  pr('latched = {' + hw.actuators.filter((a) => latched.has(a.item)).map((a) => `"${a.ident}": False`).join(', ') + '}  # parts held on by a "turn on" block')
  pr('mono = 0  # milliseconds since the program started (never wraps)', '_last_ticks = time.ticks_ms()', 'uptime_s = 0', 'seconds_of_day = BOOT_CLOCK', 'prev_seconds_of_day = BOOT_CLOCK', 'day_number = 0', 'weekday = BOOT_WEEKDAY', 'wlan = None', 'time_synced = False', ...stateInit)

  pr(
    '',
    '# ---------- Clock ----------',
    'def update_clock(now):',
    '    global uptime_s, seconds_of_day, prev_seconds_of_day, day_number, weekday',
    '    uptime_s = now // 1000',
    '    prev_seconds_of_day = seconds_of_day',
    '    if time_synced:',
    '        t = time.time() + UTC_OFFSET_HOURS * 3600',
    '        seconds_of_day = t % 86400',
    '        day_number = t // 86400',
    '        weekday = (day_number + 4) % 7  # 1 Jan 1970 was a Thursday',
    '    else:',
    '        since = BOOT_CLOCK + uptime_s  # no real clock: count from power-on',
    '        seconds_of_day = since % 86400',
    '        day_number = since // 86400',
    '        weekday = (BOOT_WEEKDAY + day_number) % 7',
    '',
    '',
    'def sync_clock():',
    '    """Join Wi-Fi without waiting, then ask the internet for the time once."""',
    '    global wlan, time_synced',
    '    if not WIFI_SSID or time_synced:',
    '        return',
    '    try:',
    '        import network',
    '        if wlan is None:',
    '            wlan = network.WLAN(network.STA_IF)',
    '            wlan.active(True)',
    '            wlan.connect(WIFI_SSID, WIFI_PASSWORD)',
    '        elif wlan.isconnected():',
    '            import ntptime',
    '            ntptime.settime()',
    '            time_synced = True',
    '    except Exception:',
    '        pass',
    '',
    '',
    '# did the clock pass `at` (seconds after midnight) since the last loop?',
    'def crossed(at):',
    '    if prev_seconds_of_day <= seconds_of_day:',
    '        return prev_seconds_of_day < at <= seconds_of_day',
    '    return at > prev_seconds_of_day or at <= seconds_of_day',
    '',
    '',
    '# is the time of day between two times (works across midnight)?',
    'def in_window(start, end):',
    '    if start == end:',
    '        return False',
    '    if start < end:',
    '        return start <= seconds_of_day < end',
    '    return seconds_of_day >= start or seconds_of_day < end',
    '',
    '',
    '# ---------- Tell me ----------',
    'def notify(tone, text):',
    '    print("[" + tone + "] " + text)',
  )

  pr('', '', '# ---------- Sensors ----------')
  if (sensorsUsed.some((s) => s.smartId === 'sensor-soil' || s.smartId === 'sensor-rain'))
    pr(
      '# 0 % = dry, 100 % = wet. Capacitive probes read LOWER when wetter, so dry > wet.',
      'def read_wetness(adc, dry, wet):',
      '    raw = 0',
      '    for _ in range(8):  # average a few reads to smooth out noise',
      '        raw += adc.read_u16()',
      '    raw //= 8',
      '    pct = (dry - raw) * 100.0 / (dry - wet)',
      '    return min(100.0, max(0.0, pct))',
      '',
      '',
    )
  if (hasI2c)
    pr(
      '# BH1750 light sensor over I2C. Returns lux, or NAN if it does not answer.',
      'def read_bh1750(i2c, address):',
      '    try:',
      '        i2c.writeto(address, b"\\x10")  # continuous high-resolution mode',
      '        data = i2c.readfrom(address, 2)',
      '        return ((data[0] << 8) | data[1]) / 1.2',
      '    except OSError:',
      '        return NAN',
      '',
      '',
    )
  if (hasLevel)
    pr(
      '# Ultrasonic distance sensor (JSN-SR04T): send a ping, time the echo. Returns centimetres or NAN.',
      'def read_distance_cm(trig, echo):',
      '    trig.value(0)',
      '    time.sleep_us(4)',
      '    trig.value(1)',
      '    time.sleep_us(12)',
      '    trig.value(0)',
      '    us = time_pulse_us(echo, 1, 30000)',
      '    return NAN if us < 0 else us / 58.0',
      '',
      '',
    )
  const reads: string[] = []
  const vars = sensorsUsed.flatMap((s) => chansOf(s).map((c) => varOf(s, c)))
  for (const s of sensorsUsed) {
    const sfx = (c: string) => (s.smartId === 'sensor-rain' ? `_${c.toUpperCase()}` : '')
    switch (s.smartId) {
      case 'sensor-soil':
        reads.push(`    ${varOf(s, 'moisture')} = read_wetness(${s.ident}, ${s.ident}_DRY, ${s.ident}_WET)`)
        break
      case 'sensor-rain':
        if (chansOf(s).includes('rain') && s.pins.rain) reads.push(`    ${varOf(s, 'rain')} = read_wetness(${s.ident}${sfx('rain')}, ${s.ident}_DRY, ${s.ident}_WET)`)
        if (chansOf(s).includes('raining') && s.pins.raining) reads.push(`    ${varOf(s, 'raining')} = 1.0 if ${s.ident}${sfx('raining')}.value() == 0 else 0.0  # the comparator pulls low when wet`)
        break
      case 'sensor-float':
        reads.push(`    ${varOf(s, 'level')} = 1.0 if ${s.ident}.value() == 0 else 0.0  # float up closes the switch to GND: 1 = water ok, 0 = low`)
        break
      case 'sensor-light':
        reads.push(`    ${varOf(s, 'lux')} = read_bh1750(${s.ident}_I2C, 0x${(s.i2cAddress ?? 0x23).toString(16).toUpperCase()})`)
        break
      case 'sensor-level':
        reads.push(`    d = read_distance_cm(${s.ident}_TRIG, ${s.ident}_ECHO)`)
        if (chansOf(s).includes('distance')) reads.push(`    ${varOf(s, 'distance')} = d`)
        if (chansOf(s).includes('percent')) reads.push(`    ${varOf(s, 'percent')} = NAN if d != d else min(100.0, max(0.0, (${s.ident}_EMPTY_CM - d) * 100.0 / (${s.ident}_EMPTY_CM - ${s.ident}_FULL_CM)))`)
        break
    }
  }
  const dhtVars = sensorsUsed.filter((s) => s.smartId === 'sensor-dht22').flatMap((s) => chansOf(s).map((c) => varOf(s, c)))
  const nonDht = vars.filter((v) => !dhtVars.includes(v))
  pr('_last_sense = -SENSE_EVERY_MS', 'def read_sensors(now):', `    global _last_sense${nonDht.length ? `, ${nonDht.join(', ')}` : ''}`, '    if now - _last_sense < SENSE_EVERY_MS:', '        return', '    _last_sense = now', ...(reads.length ? reads : ['    pass']))
  if (hasDht) {
    pr('', '', '# The DHT22 is slow: read it at most every 2.5 seconds.', '_last_dht = -2500', 'def read_dht(now):', `    global _last_dht, ${dhtVars.join(', ')}`, '    if now - _last_dht < 2500:', '        return', '    _last_dht = now')
    for (const s of sensorsUsed.filter((x) => x.smartId === 'sensor-dht22')) {
      pr('    try:', `        ${s.ident}.measure()`, `        ${varOf(s, 'temperature')} = ${s.ident}.temperature()`, `        ${varOf(s, 'humidity')} = ${s.ident}.humidity()`, '    except OSError:', `        ${varOf(s, 'temperature')} = NAN  # a failed read leaves the value empty, so rules wait instead of guessing`, `        ${varOf(s, 'humidity')} = NAN`)
    }
  }

  pr('', '', '# ---------- Outputs ----------')
  if (hw.actuators.length) {
    pr('# name, relay pin, active-low?, longest run (ms), id')
    pr('OUTPUTS = [')
    for (const a of hw.actuators) {
      const mr = maxRun.get(a.item)
      pr(`    [${pyStr(a.name)}, ${a.pin ? `PIN_${a.ident}` : 'None'}, ${a.activeLow ? 'True' : 'False'}, ${mr ? Math.round(mr * 1000) : a.kind === 'pump' || a.kind === 'valve' ? 'SAFETY_RUN_MS' : '24 * 3600 * 1000'}, "${a.ident}"],`)
    }
    pr(
      ']',
      '_state = {o[4]: [False, False, 0] for o in OUTPUTS}  # on, tripped, since',
      '',
      '',
      '# Switch the relays. A part that has run too long is cut off until nothing asks for it.',
      'def drive_outputs(now):',
      '    for name, pin, active_low, max_ms, key in OUTPUTS:',
      '        s = _state[key]',
      '        wanted = want[key]',
      '        nxt = wanted and not s[1]',
      '        if not wanted:',
      '            s[1] = False',
      '        if nxt and not s[0]:',
      '            s[2] = now',
      '        if nxt and now - s[2] > max_ms:',
      '            nxt = False',
      '            s[1] = True',
      '            notify("warn", "Switched off after running too long (safety).")',
      '        if nxt != s[0]:',
      '            s[0] = nxt',
      '            print(name + (" ON" if nxt else " OFF"))',
      '        if pin is not None:',
      '            pin.value(1 if (nxt != active_low) else 0)',
    )
  } else pr('def drive_outputs(now):', '    pass')

  pr('', '', '# ---------- Your rules ----------')
  for (const f of ruleFns) pr(f, '', '')
  pr('# ---------- Main loop ----------', 'def main():', '    global mono, _last_ticks', '    last_status = 0', '    print("Rootwire garden brain started.")', '    while True:', '        t = time.ticks_ms()', '        mono += time.ticks_diff(t, _last_ticks)', '        _last_ticks = t', '        now = mono', '        sync_clock()', '        update_clock(now)', '        read_sensors(now)')
  if (hasDht) pr('        read_dht(now)')
  for (const a of hw.actuators) pr(`        want["${a.ident}"] = ${latched.has(a.item) ? `latched["${a.ident}"]` : 'False'}`)
  for (const f of fnNames) pr(`        ${f}(now)`)
  pr('        drive_outputs(now)', '        if now - last_status >= STATUS_EVERY_MS:', '            last_status = now')
  const status = sensorsUsed.flatMap((s) => chansOf(s).map((c) => ({ s, c }))).slice(0, 6)
  pr(`            print("status"${status.map(({ s, c }) => `, "${s.ident.toLowerCase()}.${c}=" + str(${varOf(s, c)})`).join('')})`, '        time.sleep_ms(20)  # rest a little; nothing here needs to run faster', '', '', 'main()')
  return { code: `${out.join('\n')}\n`, hw, rules, issues }
}

export const micropythonGenerator: BlockGenerator<string> = {
  id: 'micropython',
  label: 'MicroPython',
  ext: 'py',
  generate(ws: WorkspaceJson, garden: Garden, boardId: string) {
    const r = toRules(ws, { boardId })
    const gen = generateMicroPython(garden, boardId, { rules: r.rules })
    return { output: gen.code, issues: [...r.issues, ...gen.issues] }
  },
}
