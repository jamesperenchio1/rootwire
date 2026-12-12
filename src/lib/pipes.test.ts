import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { type Garden, type Pipe, newGarden } from '@/model/garden'
import { sizeOf } from './layout'
import {
  addDrippers,
  addFitting,
  connectPipe,
  deletePipe,
  flipPipe,
  insertBend,
  moveBend,
  type P3,
  pipeLength,
  pipePoints,
  pointAt,
  portEnd,
  reattachPipes,
  removeBend,
  removeFitting,
  retypePipe,
  routeGround,
  splitAtTee,
  worldPorts,
} from './pipes'

function garden(): Garden {
  const g = newGarden('backyard', { w: 10, d: 8 })
  g.items.push({ id: 'tap', thing: 'tap', x: -4, z: -2, rot: 0 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 1, z: 0, rot: 0 })
  g.items.push({ id: 'wall', thing: 'raised-bed-xl', x: -1.5, z: 0, rot: 0, h: 0.4 })
  g.items.push({ id: 'tank', thing: 'tank', x: -3.5, z: 2, rot: 0 })
  g.items.push({ id: 'pump', thing: 'pump-submersible', x: 0, z: 0, rot: 0, parent: 'tank', y: 0.02 })
  g.items.push({ id: 'pot', thing: 'pot-m', x: 3, z: 2, rot: 0 })
  g.items.push({ id: 'pl', thing: 'plant', plantId: 'basil-sweet', x: 0, z: 0, rot: 0, parent: 'pot' })
  return g
}

/** is any point of the pipe's ground run inside the item footprint? */
function crosses(g: Garden, p: Pipe, id: string) {
  const it = g.items.find((i) => i.id === id)!
  const s = sizeOf(it)
  const pts = pipePoints(p)
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as P3
    const b = pts[i] as P3
    if (a.y > 0.1 && b.y > 0.1) continue
    for (let k = 0; k <= 40; k++) {
      const x = a.x + ((b.x - a.x) * k) / 40
      const z = a.z + ((b.z - a.z) * k) / 40
      if (Math.abs(x - it.x) < s.w / 2 - 0.01 && Math.abs(z - it.z) < s.d / 2 - 0.01) return true
    }
  }
  return false
}

describe('ports', () => {
  it('finds ports in the world, rotated with the item', () => {
    const g = garden()
    const out = worldPorts(g, g.items.find((i) => i.id === 'tap')!).find((p) => p.name === 'out')!
    expect(out.y).toBeCloseTo(0.45)
    expect(out.z).toBeGreaterThan(-2)
    const pump = worldPorts(g, g.items.find((i) => i.id === 'pump')!)[0]!
    // the pump sits in the tank, a little above its floor
    expect(pump.x).toBeCloseTo(-3.5 + 0.035)
    expect(pump.y).toBeGreaterThan(0.05)
    const tank = g.items.find((i) => i.id === 'tank')!
    tank.rot = Math.PI / 2
    const o2 = worldPorts(g, tank).find((p) => p.name === 'out')!
    expect(Math.abs(o2.x - tank.x)).toBeLessThan(0.01)
  })
})

describe('connectPipe', () => {
  it('lays a hose from a tap to a bed that goes around another bed', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    expect(p.kind).toBe('hose-13')
    expect(g.pipes).toHaveLength(1)
    expect(p.auto).toBe(true)
    expect(p.from.item).toBe('tap')
    expect(p.from.y).toBeCloseTo(0.45)
    expect(p.to.item).toBe('bed')
    expect(p.to.y).toBeGreaterThan(0.1) // soil surface
    expect(crosses(g, p, 'wall')).toBe(false)
    expect(pipeLength(p)).toBeGreaterThan(5)
  })

  it('routes around a bed that is in the way', () => {
    const g = newGarden('backyard', { w: 10, d: 8 })
    g.items.push({ id: 'a', thing: 'tap', x: -4, z: 0, rot: 0 })
    g.items.push({ id: 'blk', thing: 'raised-bed-xl', x: -1, z: 0.4, rot: 0 })
    g.items.push({ id: 'b', thing: 'pot-l', x: 3, z: 0.4, rot: 0 })
    const r = routeGround(g, { x: -3, z: 0.4 }, { x: 2, z: 0.4 }, new Set())
    expect(r.clear).toBe(true)
    expect(r.pts.length).toBeGreaterThanOrEqual(4)
    // orthogonal legs
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!
      const b = r.pts[i]!
      expect(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.z - b.z) < 1e-6).toBe(true)
    }
    const p = connectPipe(g, { item: 'a', x: 0, z: 0 }, { item: 'b', x: 0, z: 0 })
    expect(crosses(g, p, 'blk')).toBe(false)
  })

  it('defaults: pump to a bed is a drip line along the bed, tank to tank is PVC', () => {
    const g = garden()
    const d = connectPipe(g, { item: 'pump', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    expect(d.kind).toBe('drip-16')
    expect(d.to.port).toBe('far')
    expect(d.from.y).toBeGreaterThan(0.05)
    // it rises out of the tank before it goes anywhere
    expect(d.bends[0]!.y).toBeGreaterThan(0.4)
    const g2 = garden()
    g2.items.push({ id: 'tank2', thing: 'tank', x: 3.5, z: -3, rot: 0 })
    const t = connectPipe(g2, { item: 'pump', x: 0, z: 0 }, { item: 'tank2', x: 0, z: 0 })
    expect(t.kind).toBe('pvc-16')
    const plant = connectPipe(g2, { item: 'pump', x: 0, z: 0 }, { item: 'pl', x: 0, z: 0 })
    expect(plant.kind).toBe('micro-4')
    expect(plant.to.item).toBe('pl')
  })

  it('an explicit kind wins, and unknown kinds fall back', () => {
    const g = garden()
    expect(connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'pvc-25').kind).toBe('pvc-25')
    expect(connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'nope').kind).toBe('hose-13')
  })

  it('portEnd carries the port height', () => {
    const g = garden()
    const e = portEnd(g, 'bed', 'in')
    expect(e.item).toBe('bed')
    expect(e.y).toBeGreaterThan(0.2)
  })
})

describe('editing', () => {
  it('flips direction, ends and bends and fittings', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    addFitting(g, p.id, 'valve', 0.25)
    const before = pipePoints(p)
    flipPipe(p)
    expect(p.from.item).toBe('bed')
    expect(p.to.item).toBe('tap')
    const after = pipePoints(p)
    expect(after[0]).toMatchObject({ x: before[before.length - 1]!.x })
    expect(p.fittings[0]!.t).toBeCloseTo(0.75)
    flipPipe(p)
    expect(pipePoints(p)).toEqual(before)
  })

  it('retypes only to known types', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    expect(retypePipe(p, 'soaker')).toBe(true)
    expect(p.kind).toBe('soaker')
    expect(retypePipe(p, 'banana')).toBe(false)
    expect(p.kind).toBe('soaker')
  })

  it('adds fittings and drippers, and removes them', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const f = addFitting(g, p.id, 'valve', 0.5)!
    expect(p.fittings).toHaveLength(1)
    expect(addDrippers(g, p.id, 3)).toBe(3)
    expect(p.fittings.filter((x) => x.kind === 'dripper')).toHaveLength(3)
    removeFitting(g, p.id, f.id)
    expect(p.fittings.some((x) => x.id === f.id)).toBe(false)
    expect(addFitting(g, 'nope', 'tee', 0.5)).toBeUndefined()
  })

  it('a tee makes a branch that can be moved to a new target', () => {
    const g = garden()
    const main = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const r = splitAtTee(g, main.id, 0.5)!
    expect(r.fitting.kind).toBe('tee')
    expect(r.branch.from.item).toBe(main.id)
    expect(r.branch.from.port).toBe(r.fitting.id)
    const at = pointAt(main, 0.5)
    expect(r.branch.from.x).toBeCloseTo(at.x, 2)
    expect(g.pipes).toHaveLength(2)
    // drag the branch end to the pot
    const r2 = splitAtTee(g, main.id, 0.3, { item: 'pot', x: 0, z: 0 })!
    expect(r2.branch.to.item).toBe('pot')
    expect(r2.branch.kind).toBe(main.kind)
  })

  it('moves, inserts and removes bends', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const n = p.bends.length
    const i = insertBend(p, -2.2, -1.1)
    expect(p.bends).toHaveLength(n + 1)
    expect(p.bends[i]).toMatchObject({ x: -2.2, z: -1.1 })
    expect(p.auto).toBe(false)
    moveBend(p, i, 0.5, 0.5)
    expect(p.bends[i]).toMatchObject({ x: 0.5, z: 0.5 })
    removeBend(p, i)
    expect(p.bends).toHaveLength(n)
  })

  it('deleting a pipe leaves its branches loose', () => {
    const g = garden()
    const main = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const { branch } = splitAtTee(g, main.id, 0.5)!
    deletePipe(g, main.id)
    expect(g.pipes).toHaveLength(1)
    expect(branch.from.item).toBeUndefined()
  })
})

describe('staying attached', () => {
  it('follows an item that moves, and re-routes auto pipes', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'pot', x: 0, z: 0 })
    const tap = g.items.find((i) => i.id === 'tap')!
    tap.x = -4.5
    tap.z = 1
    reattachPipes(g)
    const wp = worldPorts(g, tap).find((x) => x.name === 'out')!
    expect(p.from.x).toBeCloseTo(wp.x)
    expect(p.from.z).toBeCloseTo(wp.z)
    // the pot's plant follows too
    const pot = g.items.find((i) => i.id === 'pot')!
    const pl = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'pl', x: 0, z: 0 })
    pot.x = 2
    reattachPipes(g)
    expect(pl.to.x).toBeCloseTo(2)
  })

  it('leaves hand-placed bends alone', () => {
    const g = garden()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'pot', x: 0, z: 0 })
    insertBend(p, 0, -3)
    const before = JSON.stringify(p.bends)
    g.items.find((i) => i.id === 'pot')!.x = 3.5
    reattachPipes(g)
    expect(JSON.stringify(p.bends)).toBe(before)
  })

  it('tee branches follow their main pipe', () => {
    const g = garden()
    const main = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    const { branch } = splitAtTee(g, main.id, 0.5)!
    g.items.find((i) => i.id === 'bed')!.z = 2.5
    reattachPipes(g)
    const at = pointAt(main, main.fittings[0]!.t)
    expect(branch.from.x).toBeCloseTo(at.x, 2)
    expect(branch.from.z).toBeCloseTo(at.z, 2)
  })

  it('detaches when an item is removed, and drops pipes with nothing left', () => {
    const g = garden()
    const a = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 })
    g.items = g.items.filter((i) => i.id !== 'bed')
    reattachPipes(g)
    expect(a.to.item).toBeUndefined()
    expect(g.pipes).toContain(a)
    g.items = g.items.filter((i) => i.id !== 'tap')
    reattachPipes(g)
    expect(g.pipes).toHaveLength(0)
  })
})
