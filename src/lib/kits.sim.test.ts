import { describe, expect, it } from 'vitest'
import { fastForward, poke } from '@/engine/control'
import { moisturePct } from '@/engine/soil'
import { DAY, fixedWeather, START } from '@/engine/testkit'
import { step } from '@/engine/step'
import { createWorld } from '@/engine/world'
import { newGarden } from '@/model/garden'
import { applyKit, dailyNeedL, TANK_SIZES, tankSizeFor } from './kits'
import { tankLitres } from './layout'

/** a garden with one bed full of tomatoes and the auto-water kit */
function kitted(thing: string, plants: number, place: 'search' | 'default' = 'search') {
  const g = newGarden('backyard', { w: 12, d: 8 }, { name: 'T', lat: 45, lon: 0, source: place })
  g.soil = 'loam'
  g.items.push({ id: 'bed', thing, x: 0, z: 0, rot: 0 })
  for (let i = 0; i < plants; i++)
    g.items.push({ id: `p${i}`, thing: 'plant', plantId: 'tomato-indeterminate', parent: 'bed', x: (i % 4) * 0.4 - 0.5, z: i < 4 ? -0.2 : 0.2, rot: 0, plantedAt: new Date(START - 20 * DAY).toISOString() })
  const r = applyKit(g, 'auto-water', 'bed')
  expect(r.ok).toBe(true)
  return g
}

describe('auto-water kit sizing', () => {
  it('picks a real tank size that lasts a week for the bed', () => {
    const small = kitted('raised-bed', 3)
    const big = kitted('raised-bed-xl', 8)
    for (const g of [small, big]) {
      const tank = g.items.find((i) => i.thing === 'tank')!
      const bed = g.items.find((i) => i.id === 'bed')!
      expect(TANK_SIZES).toContain(tankLitres(tank))
      // 70% full at the start, still 7 days of water
      expect(tankLitres(tank) * 0.7).toBeGreaterThanOrEqual(dailyNeedL(g, bed) * 7)
    }
    expect(tankLitres(big.items.find((i) => i.thing === 'tank')!)).toBeGreaterThan(tankLitres(small.items.find((i) => i.thing === 'tank')!) - 1)
    expect(tankLitres(big.items.find((i) => i.thing === 'tank')!)).toBeGreaterThanOrEqual(120)
    expect(tankSizeFor(big, big.items.find((i) => i.id === 'bed')!)).toBe(120)
  })

  it('a drip line covers the bed in rows, with emitters only where it lies in the bed', () => {
    const g = kitted('raised-bed-xl', 8)
    const pipe = g.pipes.find((p) => p.to.item === 'bed')!
    expect(pipe.kind).toBe('drip-16')
    // 2.3 m rows, four of them: bends for the turns
    expect(pipe.bends.length).toBeGreaterThanOrEqual(7)
  })

  for (const [thing, plants] of [['raised-bed-xl', 8], ['raised-bed', 3]] as const)
    it(`${thing}: over 7 sim days the bed stays healthy and the tank lasts`, () => {
      const g = kitted(thing, plants)
      const w = createWorld(g, { seed: 3, startMs: START, weather: { hourly: fixedWeather({ days: 20, tempC: 22 }) }, options: { gardener: false } })
      const ci = w.cIndex.bed as number
      const tank = g.items.find((i) => i.thing === 'tank')!
      const pump = g.items.find((i) => i.thing === 'pump-submersible')!
      let lo = 100
      let hi = 0
      let run = 0
      let longest = 0
      for (let s = 0; s < 7 * 24 * 60; s++) {
        fastForward(w, 60, 20)
        const m = moisturePct(w.containers[ci]!)
        lo = Math.min(lo, m)
        hi = Math.max(hi, m)
        run = (w.duty[pump.id] ?? 0) > 0.5 ? run + 60 : 0
        longest = Math.max(longest, run)
      }
      expect(lo).toBeGreaterThan(33)
      expect(hi).toBeLessThan(68)
      // watered at least once (it was dry enough), never ran continuously for more than 25 min
      expect(w.tanks[tank.id]!.volumeL).toBeLessThan(w.tanks[tank.id]!.capacityL * 0.7 - 1)
      expect(w.tanks[tank.id]!.volumeL).toBeGreaterThan(w.tanks[tank.id]!.capacityL * 0.05)
      expect(longest).toBeLessThanOrEqual(25 * 60 + 60)
      // no plant is wilting
      expect(w.plants.every((p) => !p.dead && p.wilt < 0.2)).toBe(true)
    })

  it('one watering lifts a normal raised bed about 10 points and the rule lets the water soak', () => {
    const g = kitted('raised-bed', 3)
    const w = createWorld(g, { seed: 3, startMs: START, weather: { hourly: fixedWeather({ days: 20 }) }, options: { gardener: false } })
    const rule = w.rules[0]!
    expect(rule.cooldownS).toBeGreaterThanOrEqual(1800)
    poke(w, 'bed', { moisture: 30 })
    const ci = w.cIndex.bed as number
    const before = moisturePct(w.containers[ci]!)
    fastForward(w, 40 * 60, 20)
    const lift = moisturePct(w.containers[ci]!) - before
    expect(lift).toBeGreaterThan(7)
    expect(lift).toBeLessThan(18)
  })
})

describe('first impression weather', () => {
  it('with no place chosen the typical weather is a mild spring day and tomatoes survive', () => {
    const g = kitted('raised-bed-xl', 4, 'default')
    const winter = Date.UTC(2026, 11, 12)
    const w = createWorld(g, { seed: 1, startMs: winter, options: { gardener: false } })
    let min = 99
    let max = -99
    for (let i = 0; i < 14 * 24; i++) {
      fastForward(w, 3600, 60)
      min = Math.min(min, w.now.tempC)
      max = Math.max(max, w.now.tempC)
    }
    expect(min).toBeGreaterThan(2)
    expect(max).toBeLessThan(32)
    expect(w.plants.some((p) => p.dead)).toBe(false)
  })

  it('a real place keeps its real (cold) season', () => {
    const g = kitted('raised-bed-xl', 4, 'search')
    const w = createWorld(g, { seed: 1, startMs: Date.UTC(2026, 11, 12), options: { gardener: false } })
    expect(w.wx.at(w.t, 0).tempC).toBeLessThan(8)
  })
})

describe('frost warning and fleece', () => {
  /** a cold snap coming: warm afternoon, frost overnight */
  function cold(coverIt: boolean) {
    const g = kitted('raised-bed', 3)
    const hw = fixedWeather({ days: 10 })
    // about 2.5 C on average, swinging 4 degrees: nights reach -1.5 C, afternoons 6.5 C
    hw.tempC = hw.tempC.map((_, i) => 2.5 + 4 * Math.cos((((i % 24) - 15) / 24) * 2 * Math.PI))
    const w = createWorld(g, { seed: 1, startMs: START + 12 * 3600_000, weather: { hourly: hw }, options: { gardener: false } })
    if (coverIt) poke(w, '@cover', { cover: true, hours: 24 })
    return w
  }
  it('warns before any frost damage', () => {
    const w = cold(false)
    let warnedAt = -1
    let diedAt = -1
    for (let i = 0; i < 48 * 60; i++) {
      step(w, 60)
      if (warnedAt < 0 && w.events.some((e) => /Frost tonight/.test(e.text))) warnedAt = w.t
      if (diedAt < 0 && w.plants.some((p) => p.dead)) diedAt = w.t
    }
    expect(warnedAt).toBeGreaterThan(0)
    const msg = w.events.find((e) => /Frost tonight/.test(e.text))!
    expect(msg.text).toMatch(/tomato/i)
    expect(msg.text).toMatch(/Cover them or bring pots inside/)
    expect(msg.tone).toBe('warn')
    if (diedAt > 0) expect(warnedAt).toBeLessThan(diedAt)
  })
  it('fleece keeps tender plants alive through a frost that kills them uncovered', () => {
    const open = cold(false)
    const fleece = cold(true)
    for (let i = 0; i < 20 * 60; i++) {
      step(open, 60)
      step(fleece, 60)
    }
    expect(open.plants.some((p) => p.dead)).toBe(true)
    expect(fleece.plants.some((p) => p.dead)).toBe(false)
  })
})
