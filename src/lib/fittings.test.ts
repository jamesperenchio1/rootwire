import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { type Garden, newGarden } from '@/model/garden'
import {
  branchesAt,
  dripperLph,
  FITTING_ORDER,
  fittingLph,
  fittingOpen,
  fittingsInOrder,
  flowWords,
  isDry,
  setFittingLph,
  setFittingOpen,
} from './fittings'
import { allOn, solveNetwork } from './hydraulics'
import { addFitting, connectPipe, removeFitting, splitAtTee } from './pipes'

function yard(): Garden {
  const g = newGarden('backyard', { w: 12, d: 8 })
  g.items.push({ id: 'tap', thing: 'tap', x: -5, z: 0, rot: 0 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'pot', thing: 'pot-l', x: 2, z: 2, rot: 0 })
  return g
}

describe('fitting settings', () => {
  it('a valve is open until you shut it, and shutting it stores only that', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const v = addFitting(g, p.id, 'valve', 0.5)!
    expect(fittingOpen(p, v)).toBe(true)
    expect(p.params).toBeUndefined()

    setFittingOpen(p, v.id, false)
    expect(fittingOpen(p, v)).toBe(false)
    expect(p.params).toEqual({ [`fit/${v.id}/open`]: false })

    setFittingOpen(p, v.id, true)
    expect(fittingOpen(p, v)).toBe(true)
    // open is the default again, so nothing is left behind in the saved garden
    expect(p.params).toBeUndefined()
  })

  it('leaves other pipe settings alone when a fitting changes', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    p.params = { pipeMm: 19 }
    const d = addFitting(g, p.id, 'dripper', 0.5)!
    setFittingLph(p, d.id, 6)
    expect(p.params).toEqual({ pipeMm: 19, [`fit/${d.id}/lph`]: 6 })
    expect(fittingLph(p, d)).toBe(6)
    setFittingLph(p, d.id, undefined)
    expect(p.params).toEqual({ pipeMm: 19 })
  })

  it('dripper litres fall back to the pipe rating, and are clamped to something sensible', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'pot', x: 0, z: 0 }, 'micro-4')
    const d = addFitting(g, p.id, 'dripper', 0.5)!
    expect(dripperLph(p, d, 4)).toBe(4)
    setFittingLph(p, d.id, 0.01)
    expect(fittingLph(p, d)).toBeGreaterThanOrEqual(0.25)
    setFittingLph(p, d.id, 500)
    expect(fittingLph(p, d)).toBeLessThanOrEqual(60)
  })

  it('forgets a fitting\u2019s settings when the fitting comes off', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const v = addFitting(g, p.id, 'valve', 0.5)!
    setFittingOpen(p, v.id, false)
    expect(p.params).toBeDefined()
    removeFitting(g, p.id, v.id)
    expect(p.fittings).toHaveLength(0)
    expect(p.params).toBeUndefined()
  })

  it('orders fittings the way the water meets them and lists the five kinds', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const late = addFitting(g, p.id, 'dripper', 0.9)!
    const early = addFitting(g, p.id, 'valve', 0.2)!
    expect(fittingsInOrder(p).map((f) => f.id)).toEqual([early.id, late.id])
    expect(FITTING_ORDER).toContain('end-cap')
    expect(FITTING_ORDER).toHaveLength(5)
  })
})

describe('a fitting changes the water', () => {
  it('a shut valve stops the flow, and opening it brings the water back', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const open = solveNetwork(g, allOn(g))
    expect(open.flows[p.id]!).toBeGreaterThan(5)
    expect(open.deliveries.bed!).toBeGreaterThan(5)

    const v = addFitting(g, p.id, 'valve', 0.5)!
    expect(solveNetwork(g, allOn(g)).flows[p.id]!).toBeGreaterThan(5)

    setFittingOpen(p, v.id, false)
    const shut = solveNetwork(g, allOn(g))
    // the whole run reads dry: nothing can pass the closed valve
    expect(shut.flows[p.id]).toBe(0)
    expect(shut.deliveries.bed ?? 0).toBe(0)

    setFittingOpen(p, v.id, true)
    const again = solveNetwork(g, allOn(g))
    expect(again.flows[p.id]!).toBeGreaterThan(5)
    expect(again.deliveries.bed!).toBeGreaterThan(5)
  })

  it('a callers own valve state still wins, for the play mode', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const v = addFitting(g, p.id, 'valve', 0.5)!
    setFittingOpen(p, v.id, false)
    // the garden says shut, the caller says open
    expect(solveNetwork(g, { ...allOn(g), valves: { [v.id]: true } }).flows[p.id]!).toBeGreaterThan(5)
  })

  it('a bigger dripper puts more water out', () => {
    // a capped run over open ground: the dripper is the only thing using water, so its litres show up alone
    const small = dripperGarden(2)
    const big = dripperGarden(12)
    const a = solveNetwork(small.g, allOn(small.g)).wasted
    const b = solveNetwork(big.g, allOn(big.g)).wasted
    expect(a).toBeGreaterThan(0.01)
    expect(b).toBeGreaterThan(a * 3)
  })

  it('an end cap keeps the water in instead of dumping it on the ground', () => {
    const g = yard()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    // aim the loose end at open ground
    p.to = { x: 5, z: 5, y: 0 }
    p.bends = []
    const open = solveNetwork(g, allOn(g))
    expect(open.wasted).toBeGreaterThan(1)

    addFitting(g, p.id, 'end-cap', 0.98)
    const capped = solveNetwork(g, allOn(g))
    expect(capped.wasted).toBeLessThan(0.05)
  })

  it('a tee branch leaves the main and feeds a second bed', () => {
    const g = yard()
    g.items.push({ id: 'bed2', thing: 'raised-bed', x: 4, z: 3, rot: 0 })
    const main = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'hose-13')
    const split = splitAtTee(g, main.id, 0.4, { item: 'bed2', x: 0, z: 0 })!
    expect(branchesAt(g, main.id, split.fitting.id).map((b) => b.id)).toEqual([split.branch.id])
    const s = solveNetwork(g, allOn(g))
    expect(s.deliveries.bed!).toBeGreaterThan(1)
    expect(s.deliveries.bed2!).toBeGreaterThan(1)
  })

  it('reads a flow in plain words', () => {
    expect(flowWords(undefined)).toMatch(/Not playing/)
    expect(flowWords(0)).toMatch(/No water/)
    expect(flowWords(0.05)).toMatch(/trickle/)
    expect(flowWords(4)).toMatch(/4 litres a minute/)
    expect(isDry(0)).toBe(true)
    expect(isDry(0.2)).toBe(false)
  })
})

// a tap, a fat capped run and one dripper on it: the dripper is the only outlet
function dripperGarden(lph: number): { g: Garden; pipe: string; fitting: string } {
  const g = newGarden('backyard', { w: 12, d: 8 })
  g.items.push({ id: 'tap', thing: 'tap', x: -5, z: 0, rot: 0 })
  const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { x: 4, z: 0 }, 'pvc-20')
  const d = addFitting(g, p.id, 'dripper', 0.5)!
  const cap = addFitting(g, p.id, 'end-cap', 0.98)!
  setFittingLph(p, d.id, lph)
  return { g, pipe: p.id, fitting: cap.id }
}
