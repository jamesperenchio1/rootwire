import { describe, expect, it } from 'vitest'
import { poke } from '@/engine/control'
import { SimRunner } from '@/engine/runner'
import { fixedWeather, pumpedGarden, START } from '@/engine/testkit'
import { setRules } from '@/engine/rules'
import { RECIPES } from './recipes'

const WX = { hourly: fixedWeather({ tempC: 22, days: 10 }) }

function rig() {
  const g = pumpedGarden()
  g.items.push({ id: 'esp', thing: 'board-esp32', x: -3, z: 3.6, rot: 0 })
  g.items.push({ id: 'probe', thing: 'sensor-ph', x: 0.1, z: 0.1, rot: 0, parent: 'tank', y: 0.1 })
  g.items.push({ id: 'ecp', thing: 'sensor-ec', x: -0.1, z: 0.1, rot: 0, parent: 'tank', y: 0.1 })
  g.items.push({ id: 'down', thing: 'doser-ph-down', x: -2.4, z: 2.2, rot: 0 })
  g.items.push({ id: 'up', thing: 'doser-ph-up', x: -2.4, z: 2.5, rot: 0 })
  g.items.push({ id: 'feed', thing: 'doser-nutrient', x: -2.4, z: 2.8, rot: 0 })
  return g
}

describe('dosing recipes', () => {
  it('keep-ph dosing pulls a high pH back, and does not overdose', () => {
    const g = rig()
    const res = RECIPES.find((r) => r.id === 'keep-ph')!.build(g, 'esp')
    expect(res.ok).toBe(true)
    setRules(g, res.rules)
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    poke(r.world!, 'tank', { setPh: 7.4 })
    poke(r.world!, 'tank', { fill: 1 })
    r.run(12 * 3600)
    expect(t.ph).toBeLessThan(6.4)
    expect(t.ph).toBeGreaterThan(4.5)
  })
  it('feed-ec raises a weak feed', () => {
    const g = rig()
    const res = RECIPES.find((r) => r.id === 'feed-ec')!.build(g, 'esp')
    expect(res.ok).toBe(true)
    setRules(g, res.rules)
    const r = new SimRunner()
    r.load(g, { seed: 1, startMs: START, weather: WX, options: { gardener: false } })
    const t = r.world!.tanks.tank!
    const ec0 = t.ec
    r.run(4 * 3600)
    expect(t.ec).toBeGreaterThan(ec0 + 0.2)
  })
  it('says what is missing when there is no doser', () => {
    const g = rig()
    g.items = g.items.filter((i) => i.id !== 'down')
    expect(RECIPES.find((r) => r.id === 'keep-ph')!.build(g, 'esp').ok).toBe(false)
  })
})
