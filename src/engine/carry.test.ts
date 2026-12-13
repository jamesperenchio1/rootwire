import { describe, expect, it } from 'vitest'
import { SimRunner } from './runner'
import { bedGarden, DAY, fixedWeather, plant, START } from './testkit'

const WX = { hourly: fixedWeather({ tempC: 22, days: 60 }) }

describe('editing a running garden', () => {
  it('keeps the bed dry and the plant stressed when the world is rebuilt with carry', () => {
    const g = bedGarden()
    plant(g, 'p1', 'bed', 'lettuce-butterhead', 0, 0, 5)
    plant(g, 'p2', 'bed', 'spinach', 0.3, 0, 5)
    const r = new SimRunner()
    r.load(g, { seed: 3, startMs: START, weather: WX, options: { gardener: false } })
    r.run(6 * 86_400)
    const w0 = r.world!
    const bed = w0.containers[w0.cIndex.bed as number]!
    const dry = bed.waterL
    const biomass = w0.plants[w0.plantOf.p1 as number]!.biomassG
    expect(dry).toBeLessThan(bed.fcL)

    // the player picks the spinach: the garden changes, the world is built again at the same moment
    const g2 = { ...g, items: g.items.filter((i) => i.id !== 'p2') }
    r.load(g2, { seed: 3, startMs: w0.t, weather: WX, options: { gardener: false }, carry: true })
    const w1 = r.world!
    const bed1 = w1.containers[w1.cIndex.bed as number]!
    expect(bed1.waterL).toBeCloseTo(dry, 6)
    expect(w1.plants[w1.plantOf.p1 as number]!.biomassG).toBeCloseTo(biomass, 6)
    expect(w1.plantOf.p2).toBeUndefined()

    // without carry the bed is refilled
    r.load(g2, { seed: 3, startMs: w0.t, weather: WX, options: { gardener: false } })
    const bed2 = r.world!.containers[r.world!.cIndex.bed as number]!
    expect(bed2.waterL).toBeGreaterThan(dry)
    void DAY
  })
})
