import { describe, expect, it } from 'vitest'
import { newGarden, type Garden, type Item } from '@/model/garden'
import { rootsOf, copyItems, duplicateItems, pasteClip, withDescendants } from './clipboard'
import { snapMove } from './snapping'
import { cameraAxes, deleteItems, moveItems, nudgeStep, rotateItems, snapAngle } from './transform'

function base(): Garden {
  const g = newGarden('backyard', { w: 10, d: 8 })
  const bed: Item = { id: 'bedA', thing: 'raised-bed', x: 1, z: 1, rot: 0 }
  const p1: Item = { id: 'plantA', thing: 'plant', plantId: 'tomato-indeterminate', plantedAt: '2026-04-01', parent: 'bedA', x: -0.3, z: 0, rot: 0 }
  const p2: Item = { id: 'plantB', thing: 'plant', plantId: 'tomato-indeterminate', plantedAt: '2026-04-01', parent: 'bedA', x: 0.3, z: 0, rot: 0 }
  const tank: Item = { id: 'tankA', thing: 'tank', x: -2, z: 1, rot: 0 }
  const pot: Item = { id: 'potA', thing: 'pot-m', x: -2, z: -2, rot: 0 }
  g.items.push(bed, p1, p2, tank, pot)
  g.pipes.push({
    id: 'pipeA',
    kind: 'hose-13',
    from: { item: 'tankA', port: 'out', x: -2, z: 1, y: 0.1 },
    to: { item: 'bedA', port: 'in', x: 1, z: 1, y: 0.1 },
    bends: [{ x: 0, z: 1, y: 0 }],
    fittings: [{ id: 'fitA', kind: 'tee', t: 0.5 }],
  })
  g.pipes.push({ id: 'pipeB', kind: 'hose-13', from: { item: 'pipeA', port: 'fitA', x: -0.5, z: 1, y: 0 }, to: { item: 'potA', port: 'in', x: -2, z: -2, y: 0 }, bends: [], fittings: [] })
  g.pipes.push({ id: 'pipeC', kind: 'hose-13', from: { item: 'potA', port: 'out', x: -2, z: -2, y: 0 }, to: { x: 3, z: 3, y: 0 }, bends: [], fittings: [] })
  return g
}

describe('selection helpers', () => {
  it('rootsOf drops items whose parent is selected too', () => {
    const g = base()
    expect(rootsOf(g, ['bedA', 'plantA', 'tankA']).map((i) => i.id).sort()).toEqual(['bedA', 'tankA'])
    expect(rootsOf(g, ['plantA']).map((i) => i.id)).toEqual(['plantA'])
  })
  it('withDescendants adds the plants of a bed', () => {
    expect([...withDescendants(base(), ['bedA'])].sort()).toEqual(['bedA', 'plantA', 'plantB'])
  })
})

describe('copy and paste', () => {
  it('copies a bed with its plants under fresh ids', () => {
    const g = base()
    const clip = copyItems(g, ['bedA'])
    expect(clip?.items.map((i) => i.id).sort()).toEqual(['bedA', 'plantA', 'plantB'])
    const r = pasteClip(g, clip as NonNullable<typeof clip>, 3, -1)
    expect(r.error).toBeUndefined()
    expect(g.items.length).toBe(5 + 3)
    const nb = g.items.find((i) => i.id === r.roots[0]) as Item
    expect(nb.thing).toBe('raised-bed')
    expect(nb.id).not.toBe('bedA')
    expect(nb.x).toBeCloseTo(3, 1)
    const kids = g.items.filter((i) => i.parent === nb.id)
    expect(kids.length).toBe(2)
    // children keep their local spot and point at the new parent only
    expect(kids.map((k) => k.x).sort()).toEqual([-0.3, 0.3])
    expect(new Set(g.items.map((i) => i.id)).size).toBe(g.items.length)
  })
  it('copies pipes and tee branches only when both ends are copied', () => {
    const g = base()
    const clip = copyItems(g, ['tankA', 'bedA', 'potA']) as NonNullable<ReturnType<typeof copyItems>>
    expect(clip.pipes.map((p) => p.id).sort()).toEqual(['pipeA', 'pipeB', 'pipeC'].filter((id) => id !== 'pipeC' || false).sort())
  })
  it('remaps pipe ends, tee fittings and shifts bends', () => {
    const g = base()
    const clip = copyItems(g, ['tankA', 'bedA', 'potA']) as NonNullable<ReturnType<typeof copyItems>>
    const before = g.pipes.length
    const r = pasteClip(g, clip, clip.origin.x + 0.5, clip.origin.z + 0.5)
    expect(g.pipes.length).toBe(before + 2)
    const ids = new Set(r.ids)
    const newPipes = g.pipes.slice(before)
    const a = newPipes.find((p) => p.fittings.length) as (typeof newPipes)[number]
    expect(a.id).not.toBe('pipeA')
    expect(ids.has(a.from.item as string)).toBe(true)
    expect(ids.has(a.to.item as string)).toBe(true)
    expect(a.fittings[0].id).not.toBe('fitA')
    expect(a.bends[0].x).toBeCloseTo(0.5, 5)
    const b = newPipes.find((p) => p !== a) as (typeof newPipes)[number]
    expect(b.from.item).toBe(a.id)
    expect(b.from.port).toBe(a.fittings[0].id)
    // the original is untouched
    expect(g.pipes.find((p) => p.id === 'pipeA')?.fittings[0].id).toBe('fitA')
  })
  it('does not copy a pipe that leaves the selection', () => {
    const g = base()
    const clip = copyItems(g, ['tankA']) as NonNullable<ReturnType<typeof copyItems>>
    expect(clip.pipes.length).toBe(0)
  })
  it('copies wires between copied parts with new ids', () => {
    const g = base()
    g.items.push({ id: 'sA', thing: 'soil-moisture', x: 0, z: 0, rot: 0 }, { id: 'sB', thing: 'esp32-devkit', x: 1, z: 0, rot: 0 })
    g.wires.push({ id: 'wA', from: { item: 'sA', pin: 'VCC' }, to: { item: 'sB', pin: '3V3' }, color: '#f00', auto: false })
    g.wires.push({ id: 'wB', from: { item: 'sA', pin: 'GND' }, to: { item: 'tankA', pin: 'x' }, color: '#000', auto: false })
    const clip = copyItems(g, ['sA', 'sB']) as NonNullable<ReturnType<typeof copyItems>>
    expect(clip.wires.length).toBe(1)
    pasteClip(g, clip, 2, 2)
    expect(g.wires.length).toBe(3)
    const w = g.wires[2]
    expect(w.id).not.toBe('wA')
    expect(['sA', 'sB']).not.toContain(w.from.item)
    expect(g.items.some((i) => i.id === w.from.item)).toBe(true)
  })
  it('pastes loose plants into the bed under the pointer', () => {
    const g = base()
    g.items = g.items.filter((i) => i.id !== 'plantB')
    const clip = copyItems(g, ['plantA']) as NonNullable<ReturnType<typeof copyItems>>
    const r = pasteClip(g, clip, 1, 1)
    expect(r.error).toBeUndefined()
    const n = g.items.find((i) => i.id === r.roots[0]) as Item
    expect(n.parent).toBe('bedA')
    expect(n.id).not.toBe('plantA')
  })
  it('refuses loose plants on bare ground', () => {
    const g = base()
    const clip = copyItems(g, ['plantA']) as NonNullable<ReturnType<typeof copyItems>>
    const r = pasteClip(g, clip, 4, -3)
    expect(r.error).toMatch(/bed or pot/)
    expect(g.items.length).toBe(5)
  })
  it('duplicate puts the copy beside the original, not on top', () => {
    const g = base()
    const r = duplicateItems(g, ['tankA']) as NonNullable<ReturnType<typeof duplicateItems>>
    const n = g.items.find((i) => i.id === r.roots[0]) as Item
    expect(n.id).not.toBe('tankA')
    expect(Math.hypot(n.x - -2, n.z - 1)).toBeGreaterThan(0.4)
  })
  it('keeps pasted groups inside the plot', () => {
    const g = base()
    const clip = copyItems(g, ['bedA']) as NonNullable<ReturnType<typeof copyItems>>
    const r = pasteClip(g, clip, 40, 40)
    const n = g.items.find((i) => i.id === r.roots[0]) as Item
    expect(Math.abs(n.x)).toBeLessThanOrEqual(5)
    expect(Math.abs(n.z)).toBeLessThanOrEqual(4)
  })
})

describe('move, turn, delete', () => {
  it('nudges a group together and keeps it in the plot', () => {
    const g = base()
    const r = moveItems(g, ['tankA', 'potA'], 0.5, 0)
    expect(r.moved).toBe(2)
    expect(g.items.find((i) => i.id === 'tankA')?.x).toBeCloseTo(-1.5)
    expect(g.items.find((i) => i.id === 'potA')?.x).toBeCloseTo(-1.5)
    const edge = moveItems(g, ['tankA'], -100, 0)
    expect(edge.moved).toBe(1)
    expect(g.items.find((i) => i.id === 'tankA')?.x).toBeCloseTo(-4.75, 1)
    expect(moveItems(g, ['tankA'], -1, 0).error).toMatch(/edge/)
  })
  it('refuses to nudge onto something else', () => {
    const g = base()
    const r = moveItems(g, ['potA'], 0, 3.2) // tank is at z 1, pot at -2
    expect(r.moved).toBe(0)
    expect(r.error).toMatch(/overlap/)
  })
  it('plants alone do not nudge', () => {
    const g = base()
    expect(moveItems(g, ['plantA'], 0.5, 0).error).toBeTruthy()
  })
  it('turns one item in place and a group around its middle', () => {
    const g = base()
    rotateItems(g, ['tankA'], Math.PI / 2)
    expect(g.items.find((i) => i.id === 'tankA')?.rot).toBeCloseTo(Math.PI / 2, 3)
    expect(g.items.find((i) => i.id === 'tankA')?.x).toBe(-2)
    const g2 = base()
    rotateItems(g2, ['tankA', 'potA'], Math.PI)
    const t = g2.items.find((i) => i.id === 'tankA') as Item
    const p = g2.items.find((i) => i.id === 'potA') as Item
    // a half turn swaps the two around their middle (z -0.5)
    expect(t.x).toBeCloseTo(-2, 2)
    expect(t.z).toBeCloseTo(-2, 2)
    expect(p.z).toBeCloseTo(1, 2)
    expect(t.rot).toBeCloseTo(Math.PI, 3)
  })
  it('wraps angles and snaps to 15 degrees', () => {
    expect(snapAngle(0.27)).toBeCloseTo((15 * Math.PI) / 180, 3)
    expect(snapAngle(-0.01)).toBeCloseTo(0, 3)
    const g = base()
    rotateItems(g, ['tankA'], -Math.PI / 2)
    expect(g.items.find((i) => i.id === 'tankA')?.rot).toBeCloseTo((3 * Math.PI) / 2, 3)
  })
  it('deletes families', () => {
    const g = base()
    expect(deleteItems(g, ['bedA', 'plantA'])).toBe(1)
    expect(g.items.map((i) => i.id).sort()).toEqual(['potA', 'tankA'])
  })
  it('nudge steps and camera axes', () => {
    expect(nudgeStep({})).toBe(0.05)
    expect(nudgeStep({ shiftKey: true })).toBeCloseTo(0.5)
    expect(nudgeStep({ altKey: true })).toBe(0.01)
    // camera looking toward -z (the default): up is -z, right is +x
    expect(cameraAxes(0, -1)).toEqual({ up: [0, -1], right: [1, 0] })
    // looking toward +x: up is +x, right is +z
    expect(cameraAxes(1, 0.2)).toEqual({ up: [1, 0], right: [0, 1] })
  })
})

describe('smart snapping', () => {
  it('lines up the edge with a neighbour and reports a guide', () => {
    const g = base()
    // tank is 0.5 wide at x -2 (right edge -1.75); mover 1 wide whose left edge is 0.07 off
    const r = snapMove(g, { x: -1.68 + 0.5, z: 3, rot: 0, w: 1, d: 0.6 }, new Set(['potA']))
    expect(r.hitX).toBe(true)
    expect(r.x - 0.5).toBeCloseTo(-1.75, 3)
    expect(r.guides.some((q) => q.axis === 'x' && Math.abs(q.at - -1.75) < 0.01)).toBe(true)
  })
  it('snaps centres', () => {
    const g = base()
    const r = snapMove(g, { x: 1.05, z: 3.4, rot: 0, w: 0.4, d: 0.4 }, new Set())
    expect(r.hitX).toBe(true)
    expect(r.x).toBeCloseTo(1, 3)
  })
  it('falls back to the grid when nothing is near', () => {
    const g = base()
    const r = snapMove(g, { x: 3.512, z: -3.07, rot: 0, w: 0.3, d: 0.3 }, new Set())
    expect(r.hitX || r.hitZ).toBe(false)
    expect(r.x).toBeCloseTo(3.5, 3)
    expect(r.z).toBeCloseTo(-3.05, 3)
  })
  it('ignores the items being moved and can be turned off', () => {
    const g = base()
    const r = snapMove(g, { x: -2.03, z: 1, rot: 0, w: 0.5, d: 0.35 }, new Set(['tankA', 'potA']))
    expect(r.hitX).toBe(false)
    const off = snapMove(g, { x: 1.04, z: 3.4, rot: 0, w: 0.4, d: 0.4 }, new Set(), { off: true })
    expect(off.x).toBe(1.04)
  })
  it('flushes against the plot edge', () => {
    const g = base()
    const r = snapMove(g, { x: 4.8, z: -3, rot: 0, w: 0.5, d: 0.5 }, new Set())
    expect(r.x).toBeCloseTo(4.75, 3)
    expect(r.guides.some((q) => q.plot)).toBe(true)
  })
})
