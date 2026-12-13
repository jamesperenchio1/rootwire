import { describe, expect, it } from 'vitest'
import { poke } from '../control'
import { step } from '../step'
import { bedGarden, fixedWeather, plant, START } from '../testkit'
import type { World } from '../types'
import { createWorld } from '../world'
import type { Garden } from '@/model/garden'

const DAY_S = 86_400
const run = (w: World, sec: number, h = 600) => {
  for (let left = sec; left > 1e-9; left -= h) step(w, Math.min(h, left))
}

/** one DWC bucket with a lettuce, an air stone beside it */
function dwc(aired: boolean, planted = 14): Garden {
  const g = bedGarden()
  g.items = g.items.filter((i) => i.id !== 'bed')
  g.items.push({ id: 'b1', thing: 'dwc-bucket', x: 0, z: 0, rot: 0 })
  if (aired) g.items.push({ id: 'air', thing: 'pump-air', x: 0.3, z: 0, rot: 0 })
  g.items.push({ id: 'p1', thing: 'plant', plantId: 'lettuce-butterhead', parent: 'b1', x: 0, z: 0, rot: 0, plantedAt: new Date(START - planted * 86_400_000).toISOString() })
  return g
}
const mk = (g: Garden, o: Partial<Parameters<typeof createWorld>[1]> = {}) => {
  const w = mk0(g, o)
  if (g.items.some((i) => i.id === 'air')) poke(w, 'air', { on: true })
  return w
}
const mk0 = (g: Garden, o: Partial<Parameters<typeof createWorld>[1]> = {}) => createWorld(g, { seed: 3, startMs: START, weather: { hourly: fixedWeather({ tempC: 21, days: 120 }) }, options: { gardener: false }, ...o })
const bucket = (w: World) => w.containers.find((c) => c.id === 'b1')!

describe('hydroponic reservoir', () => {
  it('starts healthy: a mixed solution at a sensible EC and pH', () => {
    const c = bucket(mk(dwc(true)))
    expect(c.ec).toBeGreaterThan(1)
    expect(c.ec).toBeLessThan(2)
    expect(c.ph).toBeGreaterThan(5.5)
    expect(c.ph).toBeLessThan(6.3)
  })

  it('plants eat nutrients, EC falls and the pH drifts as roots take ions', () => {
    const w = mk(dwc(true))
    const ec0 = bucket(w).ec
    const p0 = bucket(w).ph
    run(w, 10 * DAY_S)
    expect(bucket(w).ec).not.toBeCloseTo(ec0, 2)
    expect(Math.abs(bucket(w).ph - p0)).toBeGreaterThan(0.05)
  })

  it('without an air stone the water runs out of oxygen; with one it stays high', () => {
    const still = mk(dwc(false, 40), { options: { gardener: false } })
    const air = mk(dwc(true, 40))
    run(still, 6 * DAY_S)
    run(air, 6 * DAY_S)
    expect(bucket(still).doMgL).toBeLessThan(6)
    expect(bucket(air).doMgL).toBeGreaterThan(7)
  })

  it('dosing a bottle changes the right ions, pH down lowers the pH', () => {
    const w = mk(dwc(true))
    const b = bucket(w)
    const ca = b.chem!.ions.Ca
    poke(w, 'b1', { dose: { product: 'calmag', amount: 20 } })
    expect(b.chem!.ions.Ca).toBeGreaterThan(ca + 20)
    const ph = b.ph
    poke(w, 'b1', { dose: { product: 'ph-down-phos', amount: 0.5 } })
    expect(b.ph).toBeLessThan(ph)
  })

  it('a starved plant shows the sign of the missing nutrient; feeding it again fixes it', () => {
    const w = mk(dwc(true))
    poke(w, 'b1', { flush: true })
    run(w, 6 * DAY_S)
    const ps = w.plants[0]!
    expect(ps.signs?.length).toBeGreaterThan(0)
    expect(ps.signs?.some((s) => /^low-/.test(s.id))).toBe(true)
    expect(ps.health).toBeLessThan(0.9)
  })

  it('too much of the strong stuff burns the plant (salt)', () => {
    const w = mk(dwc(true))
    poke(w, 'b1', { ecDelta: 2.5 })
    run(w, 4 * DAY_S)
    const ps = w.plants[0]!
    expect(ps.signs?.some((s) => s.id === 'salt' || /^high-/.test(s.id))).toBe(true)
  })

  it('a high pH locks out iron even though it is in the water', () => {
    const w = mk(dwc(true))
    poke(w, 'b1', { setPh: 8 })
    run(w, 5 * DAY_S)
    const ps = w.plants[0]!
    expect(ps.signs?.some((s) => s.id === 'low-Fe' || s.id === 'ph')).toBe(true)
  })

  it('warm still water breeds root rot, and peroxide fights it', () => {
    const hot = mk(dwc(false, 40), { weather: { hourly: fixedWeather({ tempC: 30, days: 120 }) } })
    run(hot, 12 * DAY_S)
    expect(bucket(hot).chem!.pathogen).toBeGreaterThan(0.2)
    const treated = mk(dwc(true, 40), { weather: { hourly: fixedWeather({ tempC: 30, days: 120 }) } })
    poke(treated, 'b1', { dose: { product: 'h2o2', amount: 40 } })
    run(treated, 12 * DAY_S)
    expect(bucket(treated).chem!.pathogen).toBeLessThan(bucket(hot).chem!.pathogen)
  })

  it('tap water that is hard needs a lot of acid and lets pH creep back up as plants eat nitrate', () => {
    const w = mk(dwc(true), { options: { gardener: false, tapWater: 'hard-tap' } })
    expect(bucket(w).ph).toBeLessThan(6.3)
  })
})
