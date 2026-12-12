import { describe, expect, it } from 'vitest'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { applyKit } from '../kits'
import { autowireGarden, pruneWiring } from './apply'
import { circuitOf } from './circuit'
import { buildNetlist } from './netlist'
import { runErc } from './erc'

const at = (id: string, thing: string, parent: string | undefined, x: number, z: number): Item => ({ id, thing, parent, x, z, rot: 0, y: parent ? 0.012 : undefined })

/** a box with a board, a tank with a pump, a bed with a soil sensor */
function yard(board = 'board-esp32'): Garden {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push(
    at('box', 'enclosure', undefined, 2, 0),
    at('mcu', board, 'box', -0.1, -0.05),
    at('tank', 'tank', undefined, -2, 0),
    at('pump', 'pump-submersible', 'tank', 0, 0),
    at('bed', 'raised-bed', undefined, 0, 2),
    at('soil', 'sensor-soil', 'bed', 0.2, 0),
  )
  return g
}
/** wires by what they join (helper ids change every time, so name them by their kind) */
const wiresOf = (g: Garden) => {
  const nm = (id: string) => (id.length > 6 ? (g.items.find((i) => i.id === id)?.thing ?? id) : id)
  return g.wires.map((w) => `${nm(w.from.item)}.${w.from.pin}-${nm(w.to.item)}.${w.to.pin}`).sort()
}
const find = (g: Garden, thing: string) => g.items.filter((i) => i.thing === thing)
const hasWire = (g: Garden, a: string, pa: string, b: string, pb: string) =>
  g.wires.some((w) => (w.from.item === a && w.from.pin === pa && w.to.item === b && w.to.pin === pb) || (w.from.item === b && w.from.pin === pb && w.to.item === a && w.to.pin === pa))

describe('autowire on a garden', () => {
  it('wires a soil sensor to power, ground and an analog pin on the right rail', () => {
    const g = yard()
    const r = autowireGarden(g, 'mcu')
    expect(r.ok).toBe(true)
    expect(r.problems).toEqual([])
    expect(hasWire(g, 'mcu', '3V3', 'soil', 'VCC')).toBe(true)
    expect(hasWire(g, 'mcu', 'GND', 'soil', 'GND')).toBe(true)
    const sig = g.wires.find((w) => w.to.item === 'soil' && w.to.pin === 'AOUT')
    expect(sig?.from.item).toBe('mcu')
    // an ESP32 analog pin on ADC1 (works with Wi-Fi), never a strapping or input-only-to-output pin
    expect(['GPIO32', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36', 'GPIO39']).toContain(sig?.from.pin)
    expect(g.wires.every((w) => w.auto)).toBe(true)
  })

  it('adds a relay, a 12 V supply, a fuse and a flyback diode for a pump, as real items with real wires', () => {
    const g = yard()
    const r = autowireGarden(g, 'mcu')
    expect(find(g, 'relay-1ch')).toHaveLength(1)
    expect(find(g, 'psu-12v')).toHaveLength(1)
    expect(find(g, 'helper-fuse')).toHaveLength(1)
    expect(find(g, 'helper-diode')).toHaveLength(1)
    const relay = find(g, 'relay-1ch')[0] as Item
    const psu = find(g, 'psu-12v')[0] as Item
    expect(r.added.length).toBe(4)
    // helpers sit in the same box as the board when there is room
    for (const id of r.added) expect(g.items.find((i) => i.id === id)?.parent).toBe('box')
    expect(hasWire(g, 'mcu', '5V', relay.id, 'VCC')).toBe(true)
    expect(hasWire(g, relay.id, 'NO', 'pump', '+')).toBe(true)
    expect(hasWire(g, 'pump', '-', psu.id, 'V-')).toBe(true)
    const fuse = find(g, 'helper-fuse')[0] as Item
    expect(hasWire(g, psu.id, 'V+', fuse.id, '1')).toBe(true)
    expect(hasWire(g, fuse.id, '2', relay.id, 'COM')).toBe(true)
    expect(g.items.find((i) => i.id === fuse.id)?.params?.ratingA).toBeGreaterThan(0)
    expect(r.notes.join(' ')).toMatch(/relay/i)
  })

  it('the result passes the electrical check with nothing to complain about', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    const issues = runErc(circuitOf(g, 'mcu')).filter((i) => i.severity !== 'info')
    expect(issues.map((i) => `${i.code}: ${i.message}`)).toEqual([])
  })

  it('is deterministic and idempotent: wiring again gives the same wires and no extra parts', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    const first = wiresOf(g)
    const count = g.items.length
    autowireGarden(g, 'mcu')
    expect(g.items.length).toBe(count)
    expect(wiresOf(g)).toEqual(first)
  })

  it('keeps hand-drawn wires and does not double-wire their pins', () => {
    const g = yard()
    g.wires.push({ id: 'mine', from: { item: 'mcu', pin: 'GPIO35' }, to: { item: 'soil', pin: 'AOUT' }, color: '#FFC21A', auto: false })
    autowireGarden(g, 'mcu')
    expect(g.wires.find((w) => w.id === 'mine')).toBeDefined()
    expect(g.wires.filter((w) => w.to.item === 'soil' && w.to.pin === 'AOUT')).toHaveLength(1)
    expect(g.wires.filter((w) => w.from.item === 'mcu' && w.from.pin === 'GPIO35')).toHaveLength(1)
  })

  it('gives a one-wire sensor a pull-up resistor tied to its supply', () => {
    const g = yard()
    g.items.push(at('wt', 'sensor-watertemp', 'tank', 0.1, 0.1))
    autowireGarden(g, 'mcu')
    const pull = find(g, 'helper-pullup')[0] as Item
    expect(pull).toBeDefined()
    expect(hasWire(g, pull.id, '1', 'wt', 'DQ')).toBe(true)
    expect(g.wires.some((w) => (w.from.item === pull.id || w.to.item === pull.id) && (w.from.pin === '3V3' || w.to.pin === '3V3'))).toBe(true)
  })

  it('moves the second identical I2C sensor to its other address', () => {
    const g = yard()
    g.items.push(at('l1', 'sensor-light', 'bed', -0.2, 0), at('l2', 'sensor-light', 'bed', -0.3, 0.1))
    const r = autowireGarden(g, 'mcu')
    const addrs = ['l1', 'l2'].map((id) => g.items.find((i) => i.id === id)?.params?.i2cAddress)
    expect(new Set(addrs).size === 2 || r.problems.length > 0).toBe(true)
    expect(runErc(circuitOf(g, 'mcu')).filter((i) => i.code === 'i2c-address')).toEqual([])
  })

  it('says so plainly when the board runs out of analog pins', () => {
    const g = yard('board-uno')
    for (let i = 0; i < 6; i++) g.items.push(at(`s${i}`, 'sensor-soil', 'bed', -0.4 + i * 0.1, 0))
    const r = autowireGarden(g, 'mcu')
    expect(r.problems.some((p) => /no free analog pin/.test(p))).toBe(true)
  })

  it('a rewire after removing the pump drops the leftover helpers', () => {
    const g = yard()
    autowireGarden(g, 'mcu')
    g.items = g.items.filter((i) => i.id !== 'pump')
    pruneWiring(g)
    // diode had wires only to the pump: it goes with it
    expect(find(g, 'helper-diode')).toHaveLength(0)
    expect(g.wires.every((w) => g.items.some((i) => i.id === w.from.item) && g.items.some((i) => i.id === w.to.item))).toBe(true)
  })

  it('wires two boards separately, each part to the nearer one', () => {
    const g = yard()
    g.items.push(at('box2', 'enclosure', undefined, -6, 5), at('mcu2', 'board-esp32', 'box2', 0, 0), at('soil2', 'sensor-soil', 'bed', 0.5, 0.2))
    g.items.find((i) => i.id === 'soil2')!.parent = undefined
    Object.assign(g.items.find((i) => i.id === 'soil2')!, { x: -5.8, z: 4 })
    autowireGarden(g, 'mcu')
    autowireGarden(g, 'mcu2')
    expect(g.wires.filter((w) => w.from.item === 'mcu2' || w.to.item === 'mcu2').some((w) => w.from.item === 'soil2' || w.to.item === 'soil2')).toBe(true)
    expect(g.wires.some((w) => (w.from.item === 'mcu' || w.to.item === 'mcu') && (w.from.item === 'soil2' || w.to.item === 'soil2'))).toBe(false)
  })
})

describe('kits wire themselves', () => {
  it('Auto-water this bed leaves a wired, checked circuit', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const r = applyKit(g, 'auto-water', 'bed')
    expect(r.ok).toBe(true)
    expect(g.wires.length).toBeGreaterThan(8)
    expect(r.say).toMatch(/wired/)
    const board = find(g, 'board-esp32')[0] as Item
    const pump = find(g, 'pump-submersible')[0] as Item
    const relay = find(g, 'relay-1ch')[0] as Item
    expect(g.wires.some((w) => (w.from.item === relay.id || w.to.item === relay.id) && (w.from.item === pump.id || w.to.item === pump.id))).toBe(true)
    expect(g.wires.some((w) => (w.from.item === board.id || w.to.item === board.id) && (w.from.item === find(g, 'sensor-soil')[0]?.id || w.to.item === find(g, 'sensor-soil')[0]?.id))).toBe(true)
    expect(runErc(circuitOf(g, board.id)).filter((i) => i.severity !== 'info')).toEqual([])
  })
  it('Light this tent wires the relay to the light', () => {
    const g = newGarden('indoor', { w: 3, d: 3 })
    g.items.push({ id: 'tent', thing: 'tent', x: 0, z: 0, rot: 0 })
    applyKit(g, 'light', 'tent')
    const light = find(g, 'light-bar')[0] as Item
    const relay = find(g, 'relay-1ch')[0] as Item
    expect(hasWire(g, relay.id, 'NO', light.id, '+')).toBe(true)
    // the light does not need a flyback diode
    expect(find(g, 'helper-diode')).toHaveLength(0)
  })
  it('Watch my tank wires the level sensor and the float switch', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'tk', thing: 'tank', x: 0, z: 0, rot: 0 })
    applyKit(g, 'watch-tank', 'tk')
    const level = find(g, 'sensor-level')[0] as Item
    const board = find(g, 'board-esp32')[0] as Item
    expect(g.wires.filter((w) => w.to.item === level.id || w.from.item === level.id).length).toBeGreaterThanOrEqual(4)
    expect(runErc(circuitOf(g, board.id)).filter((i) => i.severity === 'error')).toEqual([])
  })
  it('the netlist has no broken wires', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    applyKit(g, 'auto-water', 'bed')
    const board = find(g, 'board-esp32')[0] as Item
    expect(buildNetlist(circuitOf(g, board.id)).dangling).toEqual([])
  })
})
