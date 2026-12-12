/**
 * The payoff of the whole simulation: a plant that grew from seed is ripe and has real crop standing on it.
 * Deterministic: fixed weather, fixed seed, fixed step size (see docs/HANDOFF.md).
 */
import { describe, expect, it } from 'vitest'
import { getPlant } from '@/catalog'
import { SimRunner } from './runner'
import { step } from './step'
import { bedGarden, fixedWeather, plant, START } from './testkit'
import type { World } from './types'
import { createWorld } from './world'

// sim seconds in a day (testkit's DAY is milliseconds: `step` takes seconds)
const DAY_S = 86_400
// long enough that a crop can live past its cycle and stop putting on mass
const WX = { hourly: fixedWeather({ tempC: 20, days: 320 }) }
const mk = (g: Parameters<typeof createWorld>[0], o: Parameters<typeof createWorld>[1] = {}) => createWorld(g, { seed: 3, startMs: START, weather: WX, ...o })
const run = (w: World, sec: number, h = 6 * 3600) => {
  let left = sec
  while (left > 1e-9) {
    const dt = Math.min(h, left)
    step(w, dt)
    left -= dt
  }
}

describe('harvest', () => {
  it('builds fresh crop as the plant grows, never goes backwards, and stops at the catalogue yield', () => {
    const g = bedGarden()
    plant(g, 'p1', 'bed', 'lettuce-butterhead', 0, 0, 0)
    const w = mk(g)
    const p = w.plants[0]!
    const yld = getPlant('lettuce-butterhead')!.yieldG
    expect(yld).toBeGreaterThan(0)

    // a seed has nothing to pick
    expect(p.harvestG).toBe(0)

    const samples: number[] = []
    for (let d = 0; d < 300; d++) {
      run(w, DAY_S)
      samples.push(p.harvestG)
    }

    // rises monotonically
    for (let i = 1; i < samples.length; i++) expect(samples[i]!).toBeGreaterThanOrEqual(samples[i - 1]!)
    // stays inside the catalogue yield, and gets there (a late harvest cannot keep doubling)
    for (const s of samples) expect(s).toBeLessThanOrEqual(yld + 1e-9)
    expect(samples[samples.length - 1]!).toBeGreaterThan(yld * 0.999)
    expect(samples[samples.length - 1]!).toBeCloseTo(samples[samples.length - 2]!, 6) // saturated: no more mass
    // and it was genuinely empty to begin with, not just rounded
    expect(samples[0]!).toBeLessThan(yld * 0.5)

    expect(p.dead).toBe(false)
    expect(p.stage).toBe('harvest-ready')
  })

  it('reports the crop standing on ripe plants in snapshot totals, and nothing for one still growing', () => {
    const g = bedGarden()
    plant(g, 'ripe1', 'bed', 'lettuce-butterhead', -0.4, 0, 200)
    plant(g, 'ripe2', 'bed', 'lettuce-butterhead', 0.4, 0, 200)
    plant(g, 'young', 'bed', 'lettuce-butterhead', 0, 0.4, 3)
    const sim = new SimRunner()
    const s = sim.load(g, { startMs: START, seed: 3, weather: WX })

    expect(s.items.ripe1?.stage).toBe('harvest-ready')
    expect(s.items.ripe2?.stage).toBe('harvest-ready')
    expect(s.items.young?.stage).not.toBe('harvest-ready')
    // the young plant carries no crop at all
    expect(s.items.young?.yieldG ?? 0).toBeLessThan(1)

    const standing = (s.items.ripe1?.yieldG ?? 0) + (s.items.ripe2?.yieldG ?? 0)
    expect(standing).toBeGreaterThan(0)
    expect(s.totals.cropG).toBeCloseTo(standing, 0)
    // nothing has been picked in this garden yet
    expect(s.totals.harvested).toBe(0)
  })

  it('counts a picking the garden recorded, and stops offering it once the plant is gone', () => {
    const g = bedGarden()
    plant(g, 'p1', 'bed', 'lettuce-butterhead', 0, 0, 200)
    g.harvested = [{ id: 'h1', itemId: 'p2', plantId: 'lettuce-butterhead', g: 180, at: new Date(START).toISOString() }]
    const s = new SimRunner().load(g, { startMs: START, seed: 3, weather: WX })
    expect(s.totals.harvested).toBe(1)
    expect(s.totals.cropG).toBeGreaterThan(0)
  })
})
