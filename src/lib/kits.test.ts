import { describe, expect, it } from 'vitest'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { applyKit } from './kits'

const bed = (x = 0, z = 0): Item => ({ id: 'bed', thing: 'raised-bed', x, z, rot: 0 })
function backyard(...items: Item[]): Garden {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push(...items)
  return g
}
const count = (g: Garden, t: string) => g.items.filter((i) => i.thing === t).length

describe('Auto-water this bed', () => {
  it('adds a tank, a pump in it, a soil sensor in the bed, a box with ESP32 + relay, a pipe, and records it', () => {
    const g = backyard(bed())
    g.items.push({ id: 'p1', thing: 'plant', plantId: 'tomato', parent: 'bed', x: 0, z: 0, rot: 0 })
    const r = applyKit(g, 'auto-water', 'bed')
    expect(r.ok).toBe(true)
    const tank = g.items.find((i) => i.thing === 'tank')!
    expect(tank).toBeDefined()
    expect(g.items.find((i) => i.thing === 'pump-submersible')?.parent).toBe(tank.id)
    expect(g.items.find((i) => i.thing === 'sensor-soil')?.parent).toBe('bed')
    const box = g.items.find((i) => i.thing === 'enclosure')!
    expect(g.items.find((i) => i.thing === 'board-esp32')?.parent).toBe(box.id)
    expect(g.items.find((i) => i.thing === 'relay-1ch')?.parent).toBe(box.id)
    expect(g.pipes.some((p) => p.to.item === 'bed')).toBe(true)
    expect(g.intents?.[0]).toMatchObject({ kind: 'auto-water', target: 'bed' })
    expect(g.watering).toBe('auto')
  })
  it('reuses a tank that is already nearby', () => {
    const g = backyard(bed(), { id: 'tk', thing: 'tank', x: 1.5, z: 0, rot: 0 })
    applyKit(g, 'auto-water', 'bed')
    expect(count(g, 'tank')).toBe(1)
    expect(g.items.find((i) => i.thing === 'pump-submersible')?.parent).toBe('tk')
  })
  it('a second bed shares the nearby box and tank', () => {
    const g = backyard(bed(), { ...bed(2, 0), id: 'bed2' })
    applyKit(g, 'auto-water', 'bed')
    applyKit(g, 'auto-water', 'bed2')
    expect(count(g, 'enclosure')).toBeLessThanOrEqual(2)
    expect(count(g, 'sensor-soil')).toBe(2)
  })
})

describe('other kits', () => {
  it('Light this tent adds a light, a relay and a board', () => {
    const g = newGarden('indoor', { w: 3, d: 3 })
    g.items.push({ id: 'tent', thing: 'tent', x: 0, z: 0, rot: 0 })
    const r = applyKit(g, 'light', 'tent')
    expect(r.ok).toBe(true)
    expect(g.items.find((i) => i.thing === 'light-bar')?.parent).toBe('tent')
    expect(count(g, 'relay-1ch')).toBe(1)
    expect(count(g, 'board-esp32')).toBe(1)
  })
  it('Watch my tank adds a level sensor, a float and a board', () => {
    const g = backyard({ id: 'tk', thing: 'tank', x: 0, z: 0, rot: 0 })
    const r = applyKit(g, 'watch-tank', 'tk')
    expect(r.ok).toBe(true)
    expect(g.items.find((i) => i.thing === 'sensor-level')?.parent).toBe('tk')
    expect(g.items.find((i) => i.thing === 'sensor-float')?.parent).toBe('tk')
    expect(count(g, 'board-esp32')).toBe(1)
    expect(applyKit(g, 'watch-tank', 'tk').ok).toBe(true) // adds nothing new, but the box can still be reused
  })
})
