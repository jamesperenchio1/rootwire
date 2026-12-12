import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { type Garden, newGarden } from '@/model/garden'
import { allOn, hazenWilliamsHead, solveNetwork } from './hydraulics'
import { addFitting, connectPipe, flipPipe, pipeLength, retypePipe, splitAtTee } from './pipes'

function base(): Garden {
  const g = newGarden('backyard', { w: 12, d: 8 })
  g.items.push({ id: 'tap', thing: 'tap', x: -5, z: 0, rot: 0 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'tank', thing: 'tank', x: -5, z: 3, rot: 0 })
  g.items.push({ id: 'pump', thing: 'pump-submersible', x: 0, z: 0, rot: 0, parent: 'tank', y: 0.02 })
  g.items.push({ id: 'bed2', thing: 'raised-bed', x: 3.5, z: 3, rot: 0 })
  return g
}
const mk = (g: Garden, kind: string, from = 'tap', to = 'bed') => connectPipe(g, { item: from, x: 0, z: 0 }, { item: to, x: 0, z: 0 }, kind)

describe('Hazen-Williams', () => {
  it('matches the hand calculation', () => {
    // 30 L/min through 50 m of 16 mm pipe, C = 140
    const Q = 30 / 60000
    const d = 0.016
    const hand = (10.67 * 50 * Q ** 1.852) / (140 ** 1.852 * d ** 4.87)
    expect(hazenWilliamsHead(30, 50, 140, 16)).toBeCloseTo(hand, 6)
    expect(hand).toBeGreaterThan(20)
    expect(hand).toBeLessThan(40)
  })
})

describe('solveNetwork', () => {
  it('a tap and a short hose: flow is set by the hose, the numbers balance', () => {
    const g = base()
    const p = mk(g, 'hose-13')
    const s = solveNetwork(g, allOn(g))
    expect(s.converged).toBe(true)
    const q = s.flows[p.id]!
    expect(q).toBeGreaterThan(8)
    expect(q).toBeLessThan(55)
    // what goes in comes out at the open end, into the bed
    expect(s.deliveries.bed).toBeCloseTo(q, 1)
    // pressure at the tap end is below mains, and near zero at the open end
    expect(s.pressures[`${p.id}:from`]).toBeLessThanOrEqual(3)
    expect(s.pressures[`${p.id}:to`]).toBeLessThan(0.3)
    // the head lost between the ends is at least the Hazen-Williams friction for that length
    const lost = 3 * 10.197 + p.from.y - (p.to.y + s.pressures[`${p.id}:to`]! * 10.197)
    expect(lost).toBeGreaterThan(hazenWilliamsHead(q, pipeLength(p), 120, 12.7) * 0.97)
    expect(lost).toBeLessThan(hazenWilliamsHead(q, pipeLength(p), 120, 12.7) * 2)
  })

  it('a hose gives a different result from a pipe on the same layout', () => {
    const g = base()
    const p = mk(g, 'pvc-20')
    const pvc = solveNetwork(g, allOn(g)).deliveries.bed!
    retypePipe(p, 'hose-13')
    const hose = solveNetwork(g, allOn(g)).deliveries.bed!
    retypePipe(p, 'hose-19')
    const fat = solveNetwork(g, allOn(g)).deliveries.bed!
    expect(pvc).toBeGreaterThan(hose * 1.2)
    expect(fat).toBeGreaterThan(hose * 1.2)
    expect(pvc).toBeGreaterThan(0)
  })

  it('a soaker gives much less than a hose, and a dripline gives a drip', () => {
    const g = base()
    const p = mk(g, 'hose-13')
    const hose = solveNetwork(g, allOn(g)).deliveries.bed!
    retypePipe(p, 'soaker')
    const soak = solveNetwork(g, allOn(g))
    expect(soak.deliveries.bed!).toBeLessThan(hose / 3)
    expect(soak.deliveries.bed!).toBeGreaterThan(0)
    retypePipe(p, 'drip-16')
    const drip = solveNetwork(g, allOn(g))
    expect(drip.deliveries.bed!).toBeLessThan(soak.deliveries.bed! * 3 + 1)
  })

  it('drip emitters: count x rate matches the bed delivery', () => {
    const g = base()
    const p = connectPipe(g, { item: 'tap', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'drip-16')
    // the line runs along the bed and back (two rows, 1.1 m each) at one emitter per 0.3 m
    const s = solveNetwork(g, allOn(g))
    expect(s.converged).toBe(true)
    const inBed = s.deliveries.bed!
    expect(inBed).toBeGreaterThan(0.05)
    const per = 2 / 60 // L/min per emitter
    const emitters = inBed / per
    expect(emitters).toBeGreaterThan(5)
    expect(emitters).toBeLessThan(12)
    // the rest (the run to the bed) is a plain stretch with emitters that drip onto the ground
    expect(s.pipes[p.id]!.emittedLpm).toBeCloseTo(inBed + s.wasted, 2)
  })

  it('a pump runs on its curve: head + flow sit on the curve and it is below free flow', () => {
    const g = base()
    const p = mk(g, 'pvc-20', 'pump', 'bed2')
    const off = solveNetwork(g, { on: {} })
    expect(off.flows[p.id]).toBe(0)
    const s = solveNetwork(g, allOn(g))
    expect(s.converged).toBe(true)
    const pump = s.pumps.pump!
    const free = 500 / 60
    expect(pump.lpm).toBeGreaterThan(free * 0.4)
    expect(pump.lpm).toBeLessThanOrEqual(free * 1.001)
    const curve = 3 * (1 - (pump.lpm / free) ** 2)
    expect(pump.headM).toBeCloseTo(curve, 1)
    expect(s.deliveries.bed2).toBeCloseTo(pump.lpm, 1)
  })

  it('a thinner, longer, hose run slows the pump more (curve meets a steeper system curve)', () => {
    const g = base()
    const p = mk(g, 'pvc-25', 'pump', 'bed2')
    const wide = solveNetwork(g, allOn(g)).pumps.pump!.lpm
    retypePipe(p, 'micro-4')
    const thin = solveNetwork(g, allOn(g)).pumps.pump!.lpm
    expect(thin).toBeLessThan(wide * 0.6)
  })

  it('warns when the pump cannot lift water that high', () => {
    const g = base()
    const p = mk(g, 'pvc-20', 'pump', 'bed2')
    // a free end 6 m up
    p.bends.push({ x: 2, z: 3, y: 6 })
    p.to = { x: 2, z: 3.2, y: 6.5 }
    const s = solveNetwork(g, allOn(g))
    expect(s.pumps.pump!.lpm).toBeLessThan(0.2)
    expect(s.warnings.join(' ')).toMatch(/can't lift water that high/)
  })

  it('warns when too many drippers starve the far end', () => {
    const g = base()
    const p = mk(g, 'drip-16', 'pump', 'bed2')
    // stretch the line to about 70 m along the ground
    p.bends = [
      { x: -5, z: 3, y: 0 },
      { x: -5, z: -3.5, y: 0 },
      { x: 5, z: -3.5, y: 0 },
      { x: 5, z: 3.7, y: 0 },
      { x: -5.5, z: 3.9, y: 0 },
      { x: -5.5, z: -3.9, y: 0 },
      { x: 5.5, z: -3.9, y: 0 },
      { x: 5.5, z: 3.9, y: 0 },
    ]
    p.auto = false
    // loose end on the ground, so every emitter along the run counts
    p.to = { x: 5.5, z: 3.9, y: 0 }
    const s = solveNetwork(g, allOn(g))
    expect(s.converged).toBe(true)
    expect(s.pipes[p.id]!.evenness).toBeLessThan(0.8)
    expect(s.warnings.join(' ')).toMatch(/Too many drippers/)
  })

  it('splits flow at a tee', () => {
    const g = base()
    const main = mk(g, 'pvc-20')
    const { branch } = splitAtTee(g, main.id, 0.5, { item: 'bed2', x: 0, z: 0 })!
    const s = solveNetwork(g, allOn(g))
    expect(s.flows[branch.id]).toBeGreaterThan(1)
    expect(s.deliveries.bed).toBeGreaterThan(1)
    expect(s.deliveries.bed2).toBeGreaterThan(1)
    // the pipe before the tee carries both
    expect(s.flows[main.id]).toBeCloseTo(s.deliveries.bed! + s.deliveries.bed2!, 1)
  })

  it('a closed tap and a closed valve stop the water; a backwards pipe is called out', () => {
    const g = base()
    const p = mk(g, 'hose-13')
    expect(solveNetwork(g, { on: { tap: false } }).flows[p.id]).toBe(0)
    const v = addFitting(g, p.id, 'valve', 0.5)!
    expect(solveNetwork(g, allOn(g)).flows[p.id]).toBeGreaterThan(5)
    expect(solveNetwork(g, { ...allOn(g), valves: { [v.id]: false } }).deliveries.bed ?? 0).toBe(0)
    flipPipe(p)
    const s = solveNetwork(g, allOn(g))
    expect(s.deliveries.bed ?? 0).toBe(0)
    expect(s.warnings.join(' ')).toMatch(/wrong way/)
  })

  it('warns about mains pressure on a soaker, and about water on the ground', () => {
    const g = base()
    const p = mk(g, 'soaker')
    expect(solveNetwork(g, allOn(g)).warnings.join(' ')).toMatch(/Too much pressure/)
    retypePipe(p, 'hose-13')
    p.to = { x: 4, z: -3, y: 0 }
    p.bends = []
    const s = solveNetwork(g, allOn(g))
    expect(s.wasted).toBeGreaterThan(5)
    expect(s.warnings.join(' ')).toMatch(/onto the ground/)
  })
})
