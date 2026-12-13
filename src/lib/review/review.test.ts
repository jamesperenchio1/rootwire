import { describe, expect, it } from 'vitest'
import { type Garden, newGarden } from '@/model/garden'
import { applyOps, type Op } from '@/lib/property/ops'
import { starterProperty } from '@/lib/property/starter'
import { review } from '.'

function build(ops: Op[], w = 30, d = 30): Garden {
  const g = newGarden('property', { w, d })
  const res = applyOps(g, ops)
  const bad = res.filter((r) => !r.ok)
  if (bad.length) throw new Error(bad.map((r) => r.error).join('; '))
  return g
}
const rules = (g: Garden) => review(g).findings.map((f) => f.rule)

describe('review of the starter property', () => {
  const { garden } = starterProperty()
  const r = review(garden)

  it('scores every judged category and stays in range', () => {
    expect(r.overall).toBeGreaterThan(50)
    expect(r.overall).toBeLessThanOrEqual(100)
    for (const v of Object.values(r.scores)) expect(v).toBeGreaterThanOrEqual(0)
    expect(r.scores.circulation).toBeDefined()
    expect(r.scores.outdoor).toBeDefined()
  })

  it('has no serious problems in a house designed to be sound', () => {
    const bad = r.findings.filter((f) => f.severity === 'bad')
    expect(bad.map((f) => `${f.rule}: ${f.message}`)).toEqual([])
  })

  it('counts rooms, area, objects, plants and budget', () => {
    expect(r.stats.rooms).toBe(11)
    expect(r.stats.floorArea).toBeGreaterThan(150)
    expect(r.stats.zones).toBe(8)
    expect(r.stats.objects).toBeGreaterThan(25)
    expect(r.stats.plants).toBeGreaterThan(8)
    expect(r.stats.budget).toBeGreaterThan(0)
  })

  it('every fix is a list of valid ops that applies', () => {
    for (const f of r.findings.filter((x) => x.fix)) {
      const g = structuredClone(garden)
      const res = applyOps(g, f.fix!.ops)
      expect(res.every((x) => x.ok), `${f.rule}: ${res.map((x) => x.error).join(';')}`).toBe(true)
    }
  })

  it('is empty-safe for a garden with no property', () => {
    const e = review(newGarden('backyard', { w: 10, d: 10 }))
    expect(e.findings).toEqual([])
    expect(e.overall).toBe(100)
  })
})

describe('review rules', () => {
  it('flags a door blocked by furniture', () => {
    const g = build([
      { op: 'CREATE_ROOM', type: 'bedroom', rect: { x: 0, z: 0, w: 4, d: 4 }, ref: 'B' },
      { op: 'CREATE_ROOM', type: 'hall', rect: { x: 0, z: 3, w: 4, d: 2 }, ref: 'H' },
      { op: 'ADD_OPENING', kind: 'door', rooms: ['B', 'H'], ref: 'D' },
      // a wardrobe right in front of the door, inside the bedroom
      { op: 'ADD_OBJECT', object: 'wardrobe-2', x: 0, z: 1.6 },
    ])
    expect(rules(g)).toContain('door-blocked')
  })

  it('flags a room missing what its type needs, with an add fix', () => {
    const g = build([{ op: 'CREATE_ROOM', type: 'bedroom', rect: { x: 0, z: 0, w: 4, d: 4 } }])
    const f = review(g).findings.find((x) => x.rule === 'room-needs')
    expect(f).toBeDefined()
    expect(f!.fix!.ops[0].op).toBe('ADD_OBJECT')
  })

  it('flags a tree planted too close to the house', () => {
    const g = build([
      { op: 'CREATE_ROOM', type: 'living', rect: { x: 0, z: 0, w: 6, d: 5 } },
      { op: 'ADD_PLANT', plant: 'lp-oak', x: 4.5, z: 0 },
    ])
    const f = review(g).findings.find((x) => x.rule === 'tree-house')
    expect(f?.severity).toBe('bad')
    expect(f?.message).toMatch(/oak/i)
  })

  it('flags outdoor seating without shade, and an umbrella fixes it', () => {
    const ops: Op[] = [
      { op: 'CREATE_ZONE', type: 'outdoor-dining', rect: { x: 0, z: 8, w: 5, d: 4 }, ref: 'Z' },
      { op: 'ADD_OBJECT', object: 'outdoor-dining-table', zone: 'Z' },
    ]
    const g = build(ops)
    const f = review(g).findings.find((x) => x.rule === 'no-shade')
    expect(f).toBeDefined()
    applyOps(g, f!.fix!.ops)
    expect(rules(g)).not.toContain('no-shade')
  })

  it('flags a pool with no barrier', () => {
    const g = build([{ op: 'ADD_FEATURE', kind: 'pool', points: [{ x: -3, z: -2 }, { x: 3, z: -2 }, { x: 3, z: 2 }, { x: -3, z: 2 }], closed: true }])
    expect(rules(g)).toContain('pool-barrier')
  })

  it('flags thirsty and dry plants sharing a bed', () => {
    const g = build([
      { op: 'CREATE_ZONE', type: 'garden-bed', rect: { x: 0, z: 0, w: 4, d: 2 }, ref: 'Z' },
      { op: 'ADD_PLANT', plant: 'lp-lavender', x: -1, z: 0 },
      { op: 'ADD_PLANT', plant: 'lp-hydrangea', x: 1, z: 0 },
    ])
    expect(rules(g)).toContain('irrigation-mix')
  })
})
