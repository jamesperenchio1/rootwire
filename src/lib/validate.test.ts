import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { growingMethods } from '@/catalog'
import { Garden, newGarden } from '@/model/garden'
import { hydroDefaults, hydroGardenItems, hydroSpot } from './hydro'
import { removeItem } from './layout'
import { validateGarden } from './validate'

const base = () => newGarden('farm', { w: 40, d: 25 })

describe('validateGarden', () => {
  it('is quiet about an empty garden', () => {
    expect(validateGarden(base())).toEqual([])
  })

  it('flags a pump that was put inside a weatherproof box', () => {
    const g = base()
    g.items.push({ id: 'b', thing: 'enclosure', x: 0, z: 0, rot: 0 }, { id: 'p', thing: 'pump-submersible', parent: 'b', x: 0, z: 0, y: 0.01, rot: 0 })
    const f = validateGarden(g).find((x) => x.id === 'housed:p')
    expect(f?.level).toBe('problem')
    expect(f?.title).toMatch(/moves water/)
  })

  it('flags an item outside the plot and two items on top of each other', () => {
    const g = base()
    g.items.push({ id: 'a', thing: 'raised-bed', x: 19.9, z: 0, rot: 0 }, { id: 'b', thing: 'raised-bed', x: 0, z: 0, rot: 0 }, { id: 'c', thing: 'raised-bed', x: 0.2, z: 0.1, rot: 0 })
    const ids = validateGarden(g).map((f) => f.id)
    expect(ids).toContain('bounds:a')
    expect(ids.some((i) => i.startsWith('overlap:b:c'))).toBe(true)
  })

  it('says a pump has nowhere to send water, and no power', () => {
    const g = base()
    g.items.push({ id: 't', thing: 'tank', x: 0, z: 0, rot: 0 }, { id: 'p', thing: 'pump-submersible', parent: 't', x: 0, z: 0, y: 0.01, rot: 0 })
    const f = validateGarden(g)
    expect(f.some((x) => x.id === 'water:unpiped:p')).toBe(true)
    expect(f.some((x) => x.id === 'power:no-source')).toBe(true)
  })

  it('flags a plant in something that cannot hold plants', () => {
    const g = base()
    g.items.push({ id: 't', thing: 'tank', x: 0, z: 0, rot: 0 }, { id: 'pl', thing: 'plant', plantId: 'basil', parent: 't', x: 0, z: 0, rot: 0 })
    expect(validateGarden(g).find((x) => x.id === 'plant:host:pl')?.level).toBe('problem')
  })
})

describe('every growing method, as a built system', () => {
  for (const m of growingMethods) {
    it(`${m.id}: places, survives a save, validates, and goes away cleanly`, () => {
      const g = base()
      const cfg = hydroDefaults(m.id)
      const at = hydroSpot(g, cfg)
      expect(at, 'a free spot').toBeDefined()
      const placed = hydroGardenItems(g, cfg, at as { x: number; z: number })
      expect(placed.ok, placed.reason).toBe(true)
      g.items.push(...placed.items)
      g.pipes.push(...placed.pipes)
      // persistence round trip
      const back = Garden.safeParse(JSON.parse(JSON.stringify(g)))
      expect(back.success).toBe(true)
      // nothing the builder makes is a hard problem
      const problems = validateGarden(g).filter((f) => f.level === 'problem')
      expect(problems.map((p) => p.title)).toEqual([])
      // no orphans: every parent and every pipe end resolves
      const ids = new Set(g.items.map((i) => i.id))
      for (const i of g.items) if (i.parent) expect(ids.has(i.parent), `${i.thing} parent`).toBe(true)
      for (const p of g.pipes) for (const e of [p.from, p.to]) if (e.item) expect(ids.has(e.item) || g.pipes.some((q) => q.id === e.item), 'pipe end').toBe(true)
      // removing the top-level things leaves a clean garden
      for (const i of g.items.filter((x) => !x.parent)) removeItem(g, i.id)
      expect(g.items).toEqual([])
    })
  }
})

describe('property projects', () => {
  it('leaves furniture and landscape plants to the design review', async () => {
    const { starterProperty } = await import('./property/starter')
    const g = starterProperty().garden
    const layoutFindings = validateGarden(g).filter((f) => f.area === 'layout')
    expect(layoutFindings.map((f) => f.title)).toEqual([])
  })

  it('counts a plant inside a planted zone as in the ground, and one on the patio as loose', async () => {
    const { applyOps } = await import('./property/ops')
    const g = newGarden('property', { w: 20, d: 20 })
    applyOps(g, [
      { op: 'CREATE_ZONE', type: 'veg-garden', rect: { x: 0, z: 0, w: 4, d: 2 } },
      { op: 'CREATE_ZONE', type: 'patio', rect: { x: 0, z: 5, w: 4, d: 3 } },
      { op: 'ADD_PLANT', plant: 'basil-sweet', x: 0, z: 0 },
      { op: 'ADD_PLANT', plant: 'basil-sweet', x: 0, z: 5 },
    ])
    expect(validateGarden(g).filter((f) => f.id.startsWith('plant:loose'))).toHaveLength(1)
  })
})
