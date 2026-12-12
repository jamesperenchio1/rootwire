import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getPart } from '@/catalog'
import { compileUnoNode } from '@/engine/emu/compile.testkit'
import type { Rule } from '@/engine/rules'
import { applyKit } from '@/lib/kits'
import { fromRules } from '../fromRules'
import { RECIPES } from '../recipes'
import { toRules } from '../toRules'
import { arduinoGenerator, codeFor, generateArduino, generateMicroPython, GENERATORS, micropythonGenerator } from './index'
import { kitGarden, richGarden } from './testkit'

const hasPython = (() => {
  try {
    execFileSync('python3', ['--version'])
    return true
  } catch {
    return false
  }
})()
function pyCheck(code: string) {
  const d = mkdtempSync(join(tmpdir(), 'rw-py-'))
  const f = join(d, 'main.py')
  writeFileSync(f, code)
  execFileSync('python3', ['-I', '-m', 'py_compile', f])
}
const hasGpp = (() => {
  try {
    execFileSync('g++', ['--version'])
    return true
  } catch {
    return false
  }
})()
/** type-check a sketch against tiny stand-ins for the Arduino/ESP32 headers (the real ESP32 toolchain is not in the sandbox) */
function gppCheck(code: string) {
  const d = mkdtempSync(join(tmpdir(), 'rw-cpp-'))
  const w = (n: string, t: string) => writeFileSync(join(d, n), t)
  w(
    'Arduino.h',
    `#pragma once
#include <stdint.h>
#include <math.h>
#include <string.h>
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define A0 14
#define A1 15
#define A2 16
#define A3 17
#define A4 18
#define A5 19
#define F(x) ((const __FlashStringHelper*)(x))
#define constrain(a,l,h) ((a)<(l)?(l):((a)>(h)?(h):(a)))
class __FlashStringHelper;
struct SerialClass { void begin(long); void print(const char*); void print(const __FlashStringHelper*); void print(float); void println(); void println(const char*); void println(const __FlashStringHelper*); } extern Serial;
uint32_t millis(); void delay(uint32_t); void delayMicroseconds(uint32_t); void pinMode(uint8_t, uint8_t); void digitalWrite(uint8_t, uint8_t); int digitalRead(uint8_t); int analogRead(uint8_t); unsigned long pulseIn(uint8_t, uint8_t, unsigned long);
`,
  )
  w('WiFi.h', '#pragma once\n#define WL_CONNECTED 3\nstruct WiFiClass { void begin(const char*, const char*); int status(); } extern WiFi;\n')
  w('Wire.h', '#pragma once\n#include <stdint.h>\nstruct TwoWire { void begin(); void beginTransmission(uint8_t); int write(uint8_t); int endTransmission(); uint8_t requestFrom(uint8_t, uint8_t); int read(); } extern Wire;\n')
  w('DHT.h', '#pragma once\n#define DHT22 22\nstruct DHT { DHT(uint8_t, uint8_t); void begin(); float readTemperature(); float readHumidity(); };\n')
  w('time.h', '#pragma once\n#include <stdint.h>\nstruct tm { int tm_sec, tm_min, tm_hour, tm_mday, tm_mon, tm_year, tm_wday, tm_yday; };\nbool getLocalTime(struct tm*, uint32_t); void configTzTime(const char*, const char*);\n')
  w('sketch.cpp', code)
  // clang (`g++` on macOS) warns about file-scope constants the sketch declares for the wiring map but a
  // given rule set never reads; gcc does not, so keep the check strict but ignore that one difference.
  execFileSync('g++', ['-fsyntax-only', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-const-variable', '-I', d, join(d, 'sketch.cpp')])
}
const dir = '__snapshots__'

describe('kit gardens: snapshots', () => {
  for (const kit of ['auto-water', 'light', 'watch-tank'] as const)
    for (const [board, lang] of [['board-uno', 'arduino'], ['board-esp32', 'arduino'], ['board-esp32', 'micropython'], ['board-pico', 'micropython']] as const)
      it(`${kit} on ${board} as ${lang}`, async () => {
        const { g, board: id } = kitGarden(board, kit)
        const c = codeFor(g, id, { lang })
        expect(c.issues.filter((i) => i.kind === 'unknown' || i.kind === 'blank')).toEqual([])
        await expect(c.code).toMatchFileSnapshot(`${dir}/${kit}-${board}-${lang}.${c.ext}`)
        if (lang === 'micropython' && hasPython) pyCheck(c.code)
      })
})

describe('the Uno sketch really compiles (avr-gcc in WebAssembly)', () => {
  it('auto-water kit', async () => {
    const { g, board } = kitGarden('board-uno')
    const b = await compileUnoNode(codeFor(g, board).code)
    expect(b.fitsTarget).toBe(true)
    expect(b.flashBytes).toBeGreaterThan(1500)
    expect(b.hex.startsWith(':')).toBe(true)
  }, 60000)
})

const S = (item: string, channel: string, op: Rule['when'] extends infer W ? (W extends { op: infer O } ? O : never) : never, value: number, release?: number) => ({ type: 'sensor', sensor: { item, channel }, op, value, release }) as Rule['when']

function everything(r: ReturnType<typeof richGarden>): Rule[] {
  const P = { item: r.pump }
  const L = { item: r.light }
  return [
    { id: 'r1', name: 'Soil dry', when: S(r.soil, 'moisture', '<', 30), do: [{ do: 'run', target: P, forS: 15 }], cooldownS: 600 },
    { id: 'r2', name: 'Morning water', when: { type: 'time', at: '07:30', days: [1, 3, 5] }, if: [{ kind: 'sensor', sensor: { item: r.soil, channel: 'moisture' }, op: '<=', value: 60 }], do: [{ do: 'run', target: P, forS: 30, level: 0.5, maxRunS: 120 }] },
    { id: 'r3', name: 'Every ten minutes', when: { type: 'every', everyS: 600 }, do: [{ do: 'notify', text: 'Still alive "quoted"', tone: 'good' }] },
    { id: 'r4', name: 'Light window', when: { type: 'window', from: '22:00', to: '06:00' }, do: [{ do: 'hold', target: L }], if: [{ kind: 'not', cond: { kind: 'sensor', sensor: { item: r.rain, channel: 'raining' }, op: '==', value: 1 } }] },
    { id: 'r5', name: 'Start', when: { type: 'start' }, do: [{ do: 'on', target: L }, { do: 'off', target: P }, { do: 'notify', text: 'Hello', tone: 'info' }] },
    { id: 'r6', name: 'Hot band', when: S(r.dht, 'temperature', '>', 28, 25), do: [{ do: 'hold', target: L, maxRunS: 600 }], if: [{ kind: 'any', conds: [{ kind: 'time', from: '08:00', to: '20:00' }, { kind: 'sensor', sensor: { item: r.dht, channel: 'humidity' }, op: '!=', value: 50 }] }] },
    { id: 'r7', name: 'Low float', when: S(r.float, 'level', '<', 0.5), do: [{ do: 'notify', text: 'Tank low', tone: 'bad' }] },
    { id: 'r8', name: 'Dark', when: S(r.lux, 'lux', '<', 200), do: [{ do: 'hold', target: L }] },
    { id: 'r9', name: 'Always on', when: { type: 'always' }, do: [{ do: 'hold', target: P, level: 0.7 }] },
    { id: 'r10', name: 'Wet rain', when: S(r.rain, 'rain', '>=', 50), do: [{ do: 'off', target: P }] },
  ]
}

describe('every trigger, condition and action becomes code', () => {
  const r = richGarden('board-uno')
  const rules = everything(r)
  const uno = generateArduino(r.g, r.board, { rules })
  const py = generateMicroPython(r.g, r.board, { rules })

  it('Arduino: has no blank issues and mentions every part', () => {
    expect(uno.issues).toEqual([])
    if (hasGpp) gppCheck(uno.code)
    for (const w of ['rule1', 'rule10', 'crossed(27000UL)', 'inWindow(79200UL, 21600UL)', 'slot', 'readDht22', 'readBh1750', 'INPUT_PULLUP', 'weekday == 1 || weekday == 3 || weekday == 5']) expect(uno.code).toContain(w)
    expect(uno.code).toContain('Still alive \\"quoted\\"')
    expect(uno.code).toContain('delay(2)')
    expect(uno.code).not.toMatch(/delay\((\d{3,}|[3-9])\)/)
  })
  it('Arduino: compiles for the Uno and fits', async () => {
    const b = await compileUnoNode(uno.code)
    expect(b.fitsTarget).toBe(true)
    expect(b.flashBytes).toBeLessThan(32256)
  }, 60000)
  it('MicroPython: is valid Python and mentions every part', () => {
    expect(py.issues).toEqual([])
    for (const w of ['def rule1(now)', 'def rule10(now)', 'crossed(27000)', 'in_window(79200, 21600)', 'dht.DHT22', 'read_bh1750', 'Pin.PULL_UP']) expect(py.code).toContain(w)
    if (hasPython) pyCheck(py.code)
  })
  it('snapshots', async () => {
    await expect(uno.code).toMatchFileSnapshot(`${dir}/everything-uno.ino`)
    await expect(py.code).toMatchFileSnapshot(`${dir}/everything-pico.py`)
  })
  it('the same rules on an ESP32 use the DHT library and Wi-Fi time', async () => {
    const e = richGarden('board-esp32')
    const code = generateArduino(e.g, e.board, { rules: everything(e) }).code
    expect(code).toContain('#include <DHT.h>')
    expect(code).toContain('configTzTime')
    expect(code).toContain('const char* WIFI_SSID')
    await expect(code).toMatchFileSnapshot(`${dir}/everything-esp32.ino`)
    if (hasGpp) gppCheck(code)
  })
})

describe('relays', () => {
  it('active-low relays are driven LOW to switch on, and rest HIGH', () => {
    const part = getPart('relay-module-1ch-5v')
    const sw = part?.switching as { activeLow?: boolean } | undefined
    expect(sw).toBeTruthy()
    const was = sw?.activeLow
    ;(sw as { activeLow?: boolean }).activeLow = true
    try {
      const { g, board } = kitGarden('board-uno')
      const code = codeFor(g, board).code
      expect(code).toContain('ACTIVE LOW')
      expect(code).toContain('digitalWrite(PIN_SUBMERSIBLE_PUMP, HIGH);  // start switched off')
      expect(code).toMatch(/\{"Submersible pump", PIN_SUBMERSIBLE_PUMP, true,/)
      const py = codeFor(g, board, { lang: 'arduino' })
      void py
    } finally {
      ;(sw as { activeLow?: boolean }).activeLow = was
    }
  })
})

describe('recipes and the registry', () => {
  it('every recipe that fits the garden produces code that compiles', async () => {
    const r = richGarden('board-uno')
    let n = 0
    for (const recipe of RECIPES) {
      const res = recipe.build(r.g, r.board)
      if (!res.ok) continue
      n++
      const ws = fromRules(res.rules, { garden: r.g })
      const rules = toRules(ws).rules
      const code = generateArduino(r.g, r.board, { rules }).code
      expect(code.length, recipe.id).toBeGreaterThan(500)
      await expect(code).toMatchFileSnapshot(`${dir}/recipe-${recipe.id}.ino`)
      const b = await compileUnoNode(code)
      expect(b.fitsTarget, recipe.id).toBe(true)
    }
    expect(n).toBeGreaterThan(1)
  }, 120000)

  it('is registered next to the rule generator and works from a workspace', () => {
    expect(GENERATORS.map((g) => g.id)).toEqual(['rules', 'arduino', 'micropython'])
    const { g, board } = kitGarden('board-uno')
    const rules = toRules(fromRules(everythingSimple(g), { garden: g })).rules
    const ws = fromRules(rules, { garden: g })
    expect(arduinoGenerator.generate(ws, g, board).output).toContain('rule1')
    expect(micropythonGenerator.generate(ws, g, board).output).toContain('def rule1')
  })

  it('says plainly when a part is not wired to the board', () => {
    const { g, board } = kitGarden('board-uno')
    g.wires = []
    g.intents = []
    const out = generateArduino(g, board, { rules: [{ id: 'x', when: { type: 'sensor', sensor: { item: 'nope', channel: 'moisture' }, op: '<', value: 3 }, do: [{ do: 'run', target: { item: 'ghost' }, forS: 3 }] }] })
    expect(out.issues.length).toBeGreaterThan(0)
  })

  it('hand-edited source wins, and going back to blocks is one delete', () => {
    const { g, board } = kitGarden('board-uno')
    g.program.source[board] = '// my code\nvoid setup(){}\nvoid loop(){}\n'
    const c = codeFor(g, board)
    expect(c.custom).toBe(true)
    expect(c.code).toContain('my code')
    expect(c.generated).toContain('Rootwire garden brain')
    delete g.program.source[board]
    expect(codeFor(g, board).custom).toBe(false)
  })

  it('applyKit helper keeps working with all three kits', () => {
    const { g } = kitGarden('board-uno')
    expect(applyKit(g, 'light', 'bed').ok).toBe(true)
  })
})

function everythingSimple(g: ReturnType<typeof kitGarden>['g']): Rule[] {
  const soil = g.items.find((i) => i.thing === 'sensor-soil')?.id as string
  const pump = g.items.find((i) => i.thing === 'pump-submersible')?.id as string
  return [{ id: 'a', name: 'Water', when: { type: 'sensor', sensor: { item: soil, channel: 'moisture' }, op: '<', value: 30 }, do: [{ do: 'run', target: { item: pump }, forS: 10 }], cooldownS: 600 }]
}
