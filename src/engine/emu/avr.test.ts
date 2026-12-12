import { describe, expect, it } from 'vitest'
import { generateArduino } from '@/lib/blocks/generators/arduino'
import { kitGarden, richGarden } from '@/lib/blocks/generators/testkit'
import type { Rule } from '@/engine/rules'
import { AvrBoard } from './avr'
import { compileUnoNode } from './compile.testkit'

const soilVolts = (m: number) => 5 * (0.88 - (0.88 - 0.4) * (m / 100))

describe('an Uno running the generated sketch in avr8js', () => {
  it('reads the soil sensor on A0 and switches the relay pin; prints to serial', async () => {
    const { g, board, bed } = kitGarden('board-uno')
    void bed
    const soil = g.items.find((i) => i.thing === 'sensor-soil')?.id as string
    const pump = g.items.find((i) => i.thing === 'pump-submersible')?.id as string
    const rules: Rule[] = [{ id: 'a', name: 'w', when: { type: 'sensor', sensor: { item: soil, channel: 'moisture' }, op: '<', value: 35 }, do: [{ do: 'run', target: { item: pump }, forS: 6 }], cooldownS: 600 }]
    const gen = generateArduino(g, board, { rules })
    const build = await compileUnoNode(gen.code)
    const pin = gen.hw.actuators[0]?.pin
    const sp = gen.hw.sensors[0]?.pins.moisture
    expect(pin?.gpio).toBeTypeOf('number')
    expect(sp?.gpio).toBe(14)
    const avr = new AvrBoard(build.hex, { relayPins: [pin?.gpio as number] })
    const duty: number[] = []
    // wet soil: nothing happens
    for (let i = 0; i < 4; i++) {
      avr.run(0.5, { 14: { kind: 'analog', volts: soilVolts(60) } })
      duty.push(avr.duty(pin?.gpio as number))
    }
    expect(Math.max(...duty)).toBe(0)
    // dry soil: relay on
    duty.length = 0
    for (let i = 0; i < 6; i++) {
      avr.run(0.5, { 14: { kind: 'analog', volts: soilVolts(20) } })
      duty.push(avr.duty(pin?.gpio as number))
    }
    expect(duty.some((d) => d > 0.9)).toBe(true)
    // after 6 s the run ends even though it is still dry (cooldown)
    for (let i = 0; i < 16; i++) avr.run(0.5, { 14: { kind: 'analog', volts: soilVolts(20) } })
    expect(avr.duty(pin?.gpio as number)).toBe(0)
    const text = avr.takeSerial()
    expect(text).toContain('Rootwire garden brain started.')
    expect(text).toContain('Submersible pump ON')
    expect(text).toContain('Submersible pump OFF')
  }, 60000)

  it('talks to a DHT22 on a pin (the inline reader, no library)', async () => {
    const r = richGarden('board-uno')
    const rules: Rule[] = [
      { id: 'a', name: 'hot', when: { type: 'sensor', sensor: { item: r.dht, channel: 'temperature' }, op: '>', value: 28 }, do: [{ do: 'notify', text: 'Hot in here', tone: 'warn' }], cooldownS: 3600 },
    ]
    const gen = generateArduino(r.g, r.board, { rules })
    const build = await compileUnoNode(gen.code)
    const dp = gen.hw.sensors.find((s) => s.smartId === 'sensor-dht22')?.pins.temperature
    const avr = new AvrBoard(build.hex, { dhtPins: [dp?.gpio as number] })
    for (let i = 0; i < 24; i++) avr.run(0.5, { [dp?.gpio as number]: { kind: 'dht', tempC: 31.4, humidity: 55 } })
    expect(avr.dhtAnswers(dp?.gpio as number)).toBeGreaterThan(1)
    const text = avr.takeSerial()
    expect(text).toContain('[warn] Hot in here')
    expect(text).toMatch(/air_temp_humidity_dht22\.temperature=31\.4/)
  }, 60000)
})
