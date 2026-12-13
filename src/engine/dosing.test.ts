import { describe, expect, it } from 'vitest'
import { poke } from './control'
import { SimRunner } from './runner'
import { fixedWeather, pumpedGarden, START } from './testkit'

const WX = { hourly: fixedWeather({ tempC: 22, days: 10 }) }

describe('dosing', () => {
  it('a hand dose by poke changes the tank', () => {
    const g = pumpedGarden()
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    const ph = t.ph
    poke(r.world!, 'tank', { dose: { product: 'ph-up-koh', amount: 50 } })
    expect(t.ph).toBeGreaterThan(ph)
  })

  it('a dosing pump with a rule doses the tank beside it', () => {
    const g = pumpedGarden()
    g.items.push({ id: 'dose', thing: 'doser-ph-down', x: -2.5, z: 2, rot: 0 })
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    poke(r.world!, 'tank', { setPh: 7.5 })
    poke(r.world!, 'dose', { on: true })
    r.run(60)
    expect(t.ph).toBeLessThan(7.5)
    expect(r.world!.circuit.actuators.dose?.kind).toBe('doser')
  })
})
