import { describe, expect, it } from 'vitest'
import { type Garden, newGarden, type Wire } from '@/model/garden'
import { baseY, cablePath, hang, lanesOf, pinPoint } from './route'

function yard(): Garden {
  const g = newGarden('backyard', { w: 12, d: 8 })
  g.items.push(
    { id: 'box', thing: 'enclosure', x: 0, z: 0, rot: 0 },
    { id: 'mcu', thing: 'board-esp32', parent: 'box', x: -0.1, z: 0, y: 0.012, rot: 0 },
    { id: 'relay', thing: 'relay-1ch', parent: 'box', x: 0.08, z: 0, y: 0.012, rot: 0 },
    { id: 'tank', thing: 'tank', x: 5, z: 0, rot: 0 },
    { id: 'pump', thing: 'pump-submersible', parent: 'tank', x: 0, z: 0, y: 0.01, rot: 0 },
  )
  return g
}
const wire = (id: string, a: string, pa: string, b: string, pb: string): Wire => ({ id, from: { item: a, pin: pa }, to: { item: b, pin: pb }, color: '#f00', auto: false })

describe('cable routing', () => {
  it('a short cable in a box sags between its ends and stays above the floor', () => {
    const g = yard()
    const p = cablePath(g, wire('w', 'mcu', 'GPIO27', 'relay', 'IN'))!
    expect(p.length).toBeGreaterThan(5)
    const mid = p[Math.floor(p.length / 2)] as number[]
    const ends = Math.min((p[0] as number[])[1], (p[p.length - 1] as number[])[1])
    expect(mid[1]).toBeLessThan(ends)
    for (const q of p) expect(q[1]).toBeGreaterThan(0)
  })
  it('a long cable drops to the ground and runs along it', () => {
    const g = yard()
    const p = cablePath(g, wire('w', 'relay', 'NO', 'pump', '+'))!
    const low = p.filter((q) => q[1] < 0.02)
    expect(low.length).toBeGreaterThanOrEqual(3)
    // starts at the relay and ends at the pump
    expect(Math.abs((p[0] as number[])[0] - 0.08)).toBeLessThan(0.2)
    expect(Math.abs((p[p.length - 1] as number[])[0] - 5)).toBeLessThan(0.3)
    // it never dips below the ground
    for (const q of p) expect(q[1]).toBeGreaterThan(0)
  })
  it('a hand-routed cable passes through its clips in order', () => {
    const g = yard()
    const w = { ...wire('w', 'relay', 'NO', 'pump', '+'), clips: [{ x: 1, y: 0.01, z: 2 }, { x: 3, y: 0.01, z: 2 }] }
    const p = cablePath(g, w)!
    const i1 = p.findIndex((q) => Math.abs(q[0] - 1) < 1e-6 && Math.abs(q[2] - 2) < 1e-6)
    const i2 = p.findIndex((q) => Math.abs(q[0] - 3) < 1e-6 && Math.abs(q[2] - 2) < 1e-6)
    expect(i1).toBeGreaterThan(0)
    expect(i2).toBeGreaterThan(i1)
  })
  it('parallel wires get their own lanes', () => {
    const ws = [wire('a', 'mcu', 'GND', 'relay', 'GND'), wire('b', 'mcu', '5V', 'relay', 'VCC'), wire('c', 'tank', 'x', 'pump', 'y')]
    const l = lanesOf(ws)
    expect(l.get('a')).toEqual({ lane: 0, lanes: 2 })
    expect(l.get('b')).toEqual({ lane: 1, lanes: 2 })
    expect(l.get('c')).toEqual({ lane: 0, lanes: 1 })
  })
  it('heights add up through parents, and pin points stay on the part', () => {
    const g = yard()
    expect(baseY(g, g.items.find((i) => i.id === 'mcu')!)).toBeCloseTo(0.012)
    const pt = pinPoint(g, g.items.find((i) => i.id === 'mcu')!, 'GPIO27')
    expect(Math.abs(pt[0])).toBeLessThan(0.2)
    expect(Math.abs(pt[2])).toBeLessThan(0.1)
  })
  it('hang is lowest in the middle and never below the floor', () => {
    const pts = hang([0, 0.1, 0], [1, 0.1, 0], 0.5, 8)
    expect(Math.min(...pts.map((p) => p[1]))).toBeCloseTo(0.006)
    expect(pts[4]?.[1]).toBeLessThanOrEqual(pts[0]?.[1] ?? 0)
  })
})
