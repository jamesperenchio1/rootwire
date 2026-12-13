import { describe, expect, it } from 'vitest'
import { Garden, newGarden } from '@/model/garden'
import { convexOverlap } from './geom'
import { bodyPoly, objectsOn } from './objects'
import { applyOps, describeOp, Op, OpList } from './ops'
import { starterOps, starterProperty } from './starter'

describe('starter property built from ops', () => {
  const { garden: g, results } = starterProperty()

  it('applies every op', () => {
    const failed = results.map((r, i) => ({ r, op: starterOps()[i] })).filter((x) => !x.r.ok)
    expect(failed.map((f) => `${f.op.op}: ${f.r.error} ${JSON.stringify(f.op).slice(0, 120)}`)).toEqual([])
  })

  it('is a valid garden document', () => {
    const parsed = Garden.safeParse(JSON.parse(JSON.stringify(g)))
    if (!parsed.success) throw new Error(parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'))
    expect(parsed.success).toBe(true)
  })

  it('has a house with eleven rooms, doors and windows, and furniture that does not overlap', () => {
    const b = g.property!.buildings[0]
    const f = b.floors[0]
    expect(f.rooms).toHaveLength(11)
    expect(f.openings.filter((o) => o.kind === 'window').length).toBeGreaterThanOrEqual(9)
    expect(f.openings.filter((o) => o.kind !== 'window').length).toBeGreaterThanOrEqual(13)
    const inside = objectsOn(g, f.id).filter((i) => !['rug', 'pendant', 'ceiling-light', 'tv', 'mirror'].some((k) => i.thing.includes(k)))
    expect(inside.length).toBeGreaterThan(25)
    for (let i = 0; i < inside.length; i++)
      for (let j = i + 1; j < inside.length; j++) {
        const a = inside[i]
        const c = inside[j]
        if (a.thing.includes('chair') || c.thing.includes('chair')) continue
        expect(convexOverlap(bodyPoly(a), bodyPoly(c), 0.01), `${a.thing} overlaps ${c.thing}`).toBe(false)
      }
  })

  it('has outdoor rooms, a pool, a fence and planting', () => {
    const p = g.property!
    expect(p.zones.length).toBe(8)
    expect(p.features.some((x) => x.kind === 'pool')).toBe(true)
    expect(g.items.filter((i) => i.thing.startsWith('lp-')).length).toBeGreaterThan(8)
    expect(g.items.filter((i) => i.thing === 'plant').length).toBe(12)
  })
})

describe('ops', () => {
  it('rejects bad ops with a reason and keeps going', () => {
    const g = newGarden('property', { w: 20, d: 20 })
    const res = applyOps(g, [
      { op: 'ADD_OBJECT', object: 'no-such-thing', x: 0, z: 0 },
      { op: 'CREATE_ROOM', type: 'living', rect: { x: 0, z: 0, w: 5, d: 4 }, ref: 'L' },
      { op: 'ADD_OBJECT', object: 'sofa-3', room: 'L', ref: 'S' },
      { op: 'SET_MATERIAL', target: 'S', slot: 'fabric', material: 'velvet-green' },
      { op: 'SET_MATERIAL', target: 'L', slot: 'floor', material: 'walnut' },
      { op: 'SET_COLOR', target: 'L', color: '#C27755' },
      { op: 'bogus' } as unknown as Op,
    ])
    expect(res.map((r) => r.ok)).toEqual([false, true, true, true, true, true, false])
    expect(res[0].error).toMatch(/no-such-thing/)
    const sofa = g.items.find((i) => i.thing === 'sofa-3')!
    expect(sofa.mats?.fabric).toBe('velvet-green')
    expect(g.property!.buildings[0].floors[0].rooms[0].floor).toBe('walnut')
  })

  it('opens two rooms into one and resizes a room', () => {
    const g = newGarden('property', { w: 30, d: 30 })
    const res = applyOps(g, [
      { op: 'CREATE_ROOM', type: 'kitchen', rect: { x: 0, z: 0, w: 4, d: 4 }, ref: 'K' },
      { op: 'CREATE_ROOM', type: 'dining', rect: { x: 4, z: 0, w: 4, d: 4 }, ref: 'D' },
      { op: 'ADD_OPENING', kind: 'door', rooms: ['K', 'D'] },
      { op: 'MERGE_ROOMS', a: 'K', b: 'D' },
      { op: 'RESIZE_ROOM', room: 'K', w: 9, d: 5 },
    ])
    expect(res.every((r) => r.ok)).toBe(true)
    const f = g.property!.buildings[0].floors[0]
    expect(f.rooms).toHaveLength(1)
    expect(f.openings).toHaveLength(0)
  })

  it('every op kind has a JSON schema and a description', () => {
    const json = JSON.stringify(OpList.def)
    expect(json.length).toBeGreaterThan(100)
    const { garden } = starterProperty()
    for (const op of starterOps()) expect(describeOp(garden, op).length).toBeGreaterThan(3)
  })
})

describe('styles', () => {
  it('restyles the shell, dry rooms, terraces and furniture but keeps wet rooms tiled', () => {
    const { garden: g } = starterProperty()
    const before = structuredClone(g)
    const res = applyOps(g, [{ op: 'SET_STYLE', style: 'mediterranean' }])
    expect(res[0].ok).toBe(true)
    const b = g.property!.buildings[0]
    expect(g.property!.style).toBe('mediterranean')
    expect(b.roof.mat).toBe('roof-clay')
    expect(b.roof.kind).toBe('gable')
    expect(['render-white', 'render-warm', 'travertine']).toContain(b.facade)
    const rooms = b.floors[0].rooms
    const living = rooms.find((r) => r.type === 'living')!
    const bath = rooms.find((r) => r.type === 'bathroom')!
    expect(['tile-terracotta', 'travertine', 'terrazzo']).toContain(living.floor)
    expect(bath.floor).toBe(before.property!.buildings[0].floors[0].rooms.find((r) => r.id === bath.id)!.floor)
    expect(g.property!.zones.find((z) => z.type === 'pool-area')!.surface).not.toBe('lawn')
    const sofa = g.items.find((i) => i.thing.startsWith('sofa'))
    if (sofa) expect(sofa.mats?.fabric).toBe('linen-natural')
  })

  it('a starter in another style is restyled after it is built', () => {
    const { garden: g } = starterProperty({ style: 'japandi' })
    expect(g.property!.style).toBe('japandi')
    expect(g.property!.buildings[0].roof.mat).toBe('roof-metal-dark')
    expect(g.property!.buildings[0].facade).toBe('charred-timber')
  })
})
