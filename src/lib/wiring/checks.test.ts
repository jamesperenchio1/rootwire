import { describe, expect, it } from 'vitest'
import { getBoard, getPart } from '@/catalog'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { addWire, autowireGarden } from './apply'
import { applyFix, type Check, checksFor, type Fix } from './checks'
import { boardPinMeta, partPinMeta, WIRE_COLORS, wireColor } from './pins'

const at = (id: string, thing: string, parent: string | undefined, x: number, z: number): Item => ({ id, thing, parent, x, z, rot: 0, y: parent ? 0.012 : undefined })
function yard(): Garden {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push(at('box', 'enclosure', undefined, 2, 0), at('mcu', 'board-esp32', 'box', -0.1, -0.05), at('tank', 'tank', undefined, -2, 0), at('pump', 'pump-submersible', 'tank', 0, 0), at('bed', 'raised-bed', undefined, 0, 2), at('soil', 'sensor-soil', 'bed', 0.2, 0))
  return g
}
const meta = (board: string, pin: string) => {
  const b = getBoard(board)!
  return boardPinMeta(b, b.pins.find((p) => p.name === pin)!)
}
const pm = (part: string, pin: string) => {
  const p = getPart(part)!
  return partPinMeta(p, p.pins.find((x) => x.name === pin)!)
}
const run = (g: Garden, c: Check) => {
  const f = c.fix!.action as Fix
  return applyFix(g, 'mcu', f)
}

describe('wire colours', () => {
  it('follow the convention: red power, black ground, others by signal type', () => {
    expect(wireColor(meta('esp32-devkitc-32e', '3V3'), pm('dfrobot-sen0193', 'VCC'))).toBe(WIRE_COLORS.red)
    expect(wireColor(meta('esp32-devkitc-32e', '5V'), pm('relay-module-1ch-5v', 'VCC'))).toBe(WIRE_COLORS.red)
    expect(wireColor(meta('esp32-devkitc-32e', 'GND'), pm('dfrobot-sen0193', 'GND'))).toBe(WIRE_COLORS.black)
    expect(wireColor(meta('esp32-devkitc-32e', 'GPIO32'), pm('dfrobot-sen0193', 'AOUT'))).toBe(WIRE_COLORS.yellow)
    expect(wireColor(meta('esp32-devkitc-32e', 'GPIO27'), pm('relay-module-1ch-5v', 'IN'))).toBe(WIRE_COLORS.blue)
    expect(wireColor(meta('esp32-devkitc-32e', 'GPIO21'), pm('rohm-bh1750', 'SDA'))).toBe(WIRE_COLORS.green)
    expect(wireColor(meta('esp32-devkitc-32e', 'GPIO22'), pm('rohm-bh1750', 'SCL'))).toBe(WIRE_COLORS.white)
    expect(wireColor(pm('relay-module-1ch-5v', 'NO'), pm('pump-12v-submersible', '+'))).toBe(WIRE_COLORS.orange)
    expect(wireColor(pm('meanwell-lrs-50-12', 'V+'), pm('relay-module-1ch-5v', 'COM'))).toBe(WIRE_COLORS.red)
  })
  it('hand-drawn wires get the same colour as auto wires', () => {
    const g = yard()
    const w = addWire(g, { item: 'mcu', pin: 'GPIO32' }, { item: 'soil', pin: 'AOUT' })
    expect(w?.color).toBe(WIRE_COLORS.yellow)
    expect(w?.auto).toBe(false)
  })
  it('pin names are friendly', () => {
    expect(meta('esp32-devkitc-32e', 'GND').friendly).toBe('GND – ground')
    expect(meta('esp32-devkitc-32e', 'GPIO32').friendly).toBe('GPIO32 – analog pin')
    expect(meta('arduino-uno-r3', 'D7').friendly).toBe('D7 – digital pin')
    expect(meta('esp32-devkitc-32e', '3V3').friendly).toBe('3V3 – 3.3 V power')
  })
})

describe('plain-English checks', () => {
  it('a bare board with unwired parts says what is missing and offers one tap', () => {
    const g = yard()
    const cs = checksFor(g, 'mcu')
    expect(cs.length).toBeGreaterThan(0)
    const pump = cs.find((c) => c.items.includes('pump'))!
    expect(pump.title).toMatch(/not hooked up to power/)
    expect(pump.fix?.action.kind).toBe('autowire')
    // one tap and it is clean
    const gg = g
    applyFix(gg, 'mcu', pump.fix!.action)
    expect(checksFor(gg, 'mcu')).toEqual([])
  })

  it('a clean wiring has no checks at all', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    expect(checksFor(g, 'mcu')).toEqual([])
  })

  it('pump wired straight to a pin: needs a relay, and the fix adds relay + supply and clears it', () => {
    const g = yard()
    addWire(g, { item: 'mcu', pin: 'GPIO23' }, { item: 'pump', pin: '+' })
    addWire(g, { item: 'mcu', pin: 'GND' }, { item: 'pump', pin: '-' })
    const c = checksFor(g, 'mcu').find((x) => /needs more power/.test(x.title))!
    expect(c).toBeDefined()
    expect(c.title).toContain('Add a relay')
    expect(c.unsafe).toBe(true)
    run(g, c)
    expect(g.items.some((i) => i.thing === 'relay-1ch')).toBe(true)
    expect(g.wires.some((w) => (w.from.item === 'pump' || w.to.item === 'pump') && (w.from.item === 'mcu' || w.to.item === 'mcu'))).toBe(false)
    expect(checksFor(g, 'mcu').filter((x) => x.level === 'problem')).toEqual([])
  })

  it('a 5 V sensor into a 3.3 V board is caught and moved to 3.3 V', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    // re-power the soil sensor from 5 V by hand
    g.wires = g.wires.filter((w) => !(w.to.item === 'soil' && w.to.pin === 'VCC'))
    addWire(g, { item: 'mcu', pin: '5V' }, { item: 'soil', pin: 'VCC' })
    const c = checksFor(g, 'mcu').find((x) => /3\.3 V/.test(x.title))!
    expect(c).toBeDefined()
    expect(c.fix?.label).toMatch(/3\.3 V/)
    run(g, c)
    expect(checksFor(g, 'mcu')).toEqual([])
  })

  it('power shorted to ground: the fix removes that wire', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    addWire(g, { item: 'mcu', pin: '5V' }, { item: 'soil', pin: 'GND' })
    const c = checksFor(g, 'mcu').find((x) => /straight to ground|Short/i.test(x.title))!
    expect(c).toBeDefined()
    expect(c.unsafe).toBe(true)
    run(g, c)
    expect(checksFor(g, 'mcu').filter((x) => /ground/.test(x.title) && /straight/.test(x.title))).toEqual([])
  })

  it('a sensor on a boot pin gets moved to a safe pin', () => {
    const g = yard()
    addWire(g, { item: 'mcu', pin: '3V3' }, { item: 'soil', pin: 'VCC' })
    addWire(g, { item: 'mcu', pin: 'GND' }, { item: 'soil', pin: 'GND' })
    addWire(g, { item: 'mcu', pin: 'GPIO4' }, { item: 'soil', pin: 'AOUT' }) // ADC2, dead while Wi-Fi is on
    const c = checksFor(g, 'mcu').find((x) => x.items.includes('soil') && x.fix?.action.kind === 'move-pin')!
    expect(c).toBeDefined()
    run(g, c)
    const w = g.wires.find((x) => x.to.pin === 'AOUT')!
    expect(['GPIO32', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO39']).toContain(w.from.pin)
    expect(checksFor(g, 'mcu').filter((x) => x.items.includes('soil'))).toEqual([])
  })

  it('missing flyback diode and fuse are offered as fixes', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    for (const i of g.items.filter((x) => x.thing === 'helper-diode' || x.thing === 'helper-fuse')) g.items = g.items.filter((x) => x.id !== i.id)
    g.wires = g.wires.filter((w) => g.items.some((i) => i.id === w.from.item) && g.items.some((i) => i.id === w.to.item))
    // the fuse was in the supply line: reconnect supply and relay by hand
    const psu = g.items.find((i) => i.thing === 'psu-12v')!
    const relay = g.items.find((i) => i.thing === 'relay-1ch')!
    addWire(g, { item: psu.id, pin: 'V+' }, { item: relay.id, pin: 'COM' })
    const cs = checksFor(g, 'mcu')
    const fly = cs.find((c) => c.fix?.action.kind === 'add-flyback')!
    expect(fly).toBeDefined()
    run(g, fly)
    const fuse = checksFor(g, 'mcu').find((c) => c.fix?.action.kind === 'add-fuse')!
    expect(fuse).toBeDefined()
    run(g, fuse)
    expect(checksFor(g, 'mcu')).toEqual([])
  })
})
