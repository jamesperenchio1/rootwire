import { describe, expect, it } from 'vitest'
import { doseResult } from '@/lib/dosing'
import { poke } from './control'
import { SimRunner } from './runner'
import { fixedWeather, pumpedGarden, START } from './testkit'

const WX = { hourly: fixedWeather({ tempC: 22, days: 10 }) }

describe('dosing', () => {
  it('moves pH and EC by how much goes into how much water', () => {
    const r = doseResult({ volumeL: 100, ph: 7, ec: 1 }, 'ph-down', 100)
    expect(r.ph).toBeCloseTo(5, 5)
    expect(doseResult({ volumeL: 100, ph: 6, ec: 1 }, 'nutrient', 100).ec).toBeCloseTo(1.7, 5)
    expect(doseResult({ volumeL: 0, ph: 6, ec: 1 }, 'ph-up', 10).ph).toBe(6)
  })

  it('a hand dose by poke changes the tank', () => {
    const g = pumpedGarden()
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    const ph = t.ph
    poke(r.world!, 'tank', { doseMl: { kind: 'ph-up', ml: 50 } })
    expect(t.ph).toBeGreaterThan(ph)
  })

  it('a dosing pump with a rule doses the tank beside it', () => {
    const g = pumpedGarden()
    g.items.push({ id: 'dose', thing: 'doser-ph-down', x: -2.5, z: 2, rot: 0 })
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    t.ph = 7.5
    poke(r.world!, 'dose', { on: true })
    r.run(60)
    expect(t.ph).toBeLessThan(7.5)
    expect(r.world!.circuit.actuators.dose?.kind).toBe('doser')
  })
})
