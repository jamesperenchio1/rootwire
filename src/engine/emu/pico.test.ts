import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Rule } from '@/engine/rules'
import { generateMicroPython } from '@/lib/blocks/generators/micropython'
import { kitGarden, richGarden } from '@/lib/blocks/generators/testkit'
import { PicoBoard } from './rp2040'

const UF2 = join(process.cwd(), 'public/emu/rp2-pico.uf2')
const have = existsSync(UF2)
const soilCounts = (m: number) => 3.3 * (0.88 - (0.88 - 0.4) * (m / 100))

describe.skipIf(!have)('a Pico running the generated main.py in rp2040js + MicroPython', () => {
  it('reads the soil sensor and switches the relay pin; prints to serial', () => {
    const { g, board } = kitGarden('board-pico')
    const soil = g.items.find((i) => i.thing === 'sensor-soil')?.id as string
    const pump = g.items.find((i) => i.thing === 'pump-submersible')?.id as string
    const rules: Rule[] = [{ id: 'a', name: 'w', when: { type: 'sensor', sensor: { item: soil, channel: 'moisture' }, op: '<', value: 35 }, do: [{ do: 'run', target: { item: pump }, forS: 6 }], cooldownS: 600 }]
    const gen = generateMicroPython(g, board, { rules })
    const pin = gen.hw.actuators[0]?.pin?.gpio as number
    const sp = gen.hw.sensors[0]?.pins.moisture?.gpio as number
    const pico = new PicoBoard(readFileSync(UF2), gen.code, { relayPins: [pin] })
    const sensor = (m: number) => ({ [sp]: { kind: 'analog' as const, volts: soilCounts(m) } })
    const duty: number[] = []
    for (let i = 0; i < 6; i++) {
      pico.run(0.5, sensor(60))
      duty.push(pico.duty(pin))
    }
    expect(Math.max(...duty)).toBe(0)
    duty.length = 0
    for (let i = 0; i < 8; i++) {
      pico.run(0.5, sensor(20))
      duty.push(pico.duty(pin))
    }
    expect(duty.some((d) => d > 0.9)).toBe(true)
    for (let i = 0; i < 20; i++) pico.run(0.5, sensor(20))
    expect(pico.duty(pin)).toBe(0)
    const text = pico.takeSerial()
    expect(text).toContain('Rootwire garden brain started.')
    expect(text.startsWith('Rootwire garden brain started.')).toBe(true) // no paste-mode echo before it
    expect(text).not.toContain('===')
    expect(text).toContain('Submersible pump ON')
    expect(text).toContain('Submersible pump OFF')
  }, 120000)

  it('reads a DHT22 with the MicroPython dht module', () => {
    const r = richGarden('board-pico')
    const rules: Rule[] = [{ id: 'a', name: 'hot', when: { type: 'sensor', sensor: { item: r.dht, channel: 'temperature' }, op: '>', value: 28 }, do: [{ do: 'notify', text: 'Hot in here', tone: 'warn' }], cooldownS: 3600 }]
    const gen = generateMicroPython(r.g, r.board, { rules })
    const dp = gen.hw.sensors.find((s) => s.smartId === 'sensor-dht22')?.pins.temperature?.gpio as number
    const pico = new PicoBoard(readFileSync(UF2), gen.code, { dhtPins: [dp] })
    for (let i = 0; i < 12; i++) pico.run(0.5, { [dp]: { kind: 'dht', tempC: 31.4, humidity: 55 } })
    const text = pico.takeSerial()
    expect(pico.dhtAnswers(dp)).toBeGreaterThan(0)
    expect(text).toContain('[warn] Hot in here')
  }, 120000)
})
