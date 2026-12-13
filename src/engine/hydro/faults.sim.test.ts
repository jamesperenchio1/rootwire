import { describe, expect, it } from 'vitest'
import { poke } from '../control'
import { step } from '../step'
import { pumpedGarden, fixedWeather, START } from '../testkit'
import type { World } from '../types'
import { createWorld } from '../world'

const run = (w: World, sec: number, h = 600) => {
  for (let left = sec; left > 1e-9; left -= h) step(w, Math.min(h, left))
}
const mk = (faultRate: number, seed = 1) => createWorld(pumpedGarden(), { seed, startMs: START, weather: { hourly: fixedWeather({ tempC: 22, days: 400 }) }, options: { faultRate, gardener: false } })

describe('faults', () => {
  it('nothing breaks when the rate is zero', () => {
    const w = mk(0)
    run(w, 200 * 86_400, 3600)
    expect(w.faultState.active.length).toBe(0)
  })

  it('a bad year breaks things, and the same seed breaks the same things', () => {
    const a = mk(40)
    const b = mk(40)
    run(a, 120 * 86_400, 3600)
    run(b, 120 * 86_400, 3600)
    expect(a.faultState.active.length + a.events.filter((e) => /stopped|power|heat wave|leak|losing/i.test(e.text)).length).toBeGreaterThan(0)
    expect(a.events.map((e) => e.text)).toEqual(b.events.map((e) => e.text))
  })

  it('a power cut turns everything off then ends by itself', () => {
    const ok = mk(0)
    poke(ok, 'pump', { on: true })
    run(ok, 600, 60)
    expect(ok.duty.pump ?? 0).toBeGreaterThan(0.5)
    const w = mk(1)
    w.faultState.outageUntil = START + 5 * 3600_000
    w.faultState.active.push({ id: 'o', kind: 'outage', startT: START, endT: START + 5 * 3600_000, cause: 'grid', fix: 'none' })
    poke(w, 'pump', { on: true })
    run(w, 3600, 60)
    expect(w.duty.pump ?? 0).toBe(0)
    run(w, 6 * 3600, 600)
    expect(w.faultState.active.some((f) => f.kind === 'outage')).toBe(false)
  })

  it('a seized pump stays dead until you clean or replace it', () => {
    const ok = mk(0)
    poke(ok, 'pump', { on: true })
    run(ok, 600, 60)
    expect(ok.duty.pump ?? 0).toBeGreaterThan(0.5)
    const w = mk(1)
    w.faultState.down.pump = 'jammed'
    w.faultState.active.push({ id: 'p', kind: 'pump-seized', item: 'pump', startT: START, cause: 'debris', fix: 'clean' })
    poke(w, 'pump', { on: true })
    run(w, 600, 60)
    expect(w.duty.pump ?? 0).toBe(0)
    poke(w, 'pump', { clean: true })
    run(w, 600, 60)
    expect(w.faultState.down.pump).toBeUndefined()
  })

  it('a leaking tank loses water until sealed', () => {
    const w = mk(1)
    const v0 = w.tanks.tank!.volumeL
    w.faultState.leak.tank = 1
    w.faultState.active.push({ id: 'l', kind: 'leak', item: 'tank', startT: START, cause: 'crack', fix: 'seal' })
    run(w, 5 * 3600, 600)
    expect(w.tanks.tank!.volumeL).toBeLessThan(v0 - 3)
    poke(w, 'tank', { seal: true })
    const v1 = w.tanks.tank!.volumeL
    run(w, 5 * 3600, 600)
    expect(w.tanks.tank!.volumeL).toBeGreaterThan(v1 - 1)
  })

  it('a heat wave pushes the outside temperature up and then ends', () => {
    const w = mk(1)
    const before = w.now.tempC
    w.faultState.shift = { until: START + 2 * 86_400_000, dT: 9, kind: 'heat-wave' }
    w.faultState.active.push({ id: 'h', kind: 'heat-wave', startT: START, endT: START + 2 * 86_400_000, cause: 'weather', fix: 'none' })
    w.nowUntil = 0
    run(w, 600, 600)
    expect(w.now.tempC).toBeGreaterThan(before + 5)
    run(w, 3 * 86_400, 3600)
    expect(w.faultState.shift).toBeUndefined()
  })
})
