import { describe, expect, it } from 'vitest'
import { poke } from '@/engine/control'
import { step } from '@/engine/step'
import { bedGarden, fixedWeather, START } from '@/engine/testkit'
import { createWorld } from '@/engine/world'
import { applyKit } from '../kits'

/** a kit wired by auto-wire must actually work under the engine's electronics rules */
describe('auto-wired kits run in the simulation', () => {
  it('auto-water kit: the pump runs when the rule says so, with no wiring warnings', () => {
    const g = bedGarden()
    const r = applyKit(g, 'auto-water', 'bed')
    expect(r.ok).toBe(true)
    expect(g.wires.length).toBeGreaterThan(6)
    const w = createWorld(g, {
      seed: 7,
      startMs: START,
      weather: { hourly: fixedWeather() },
      options: { gardener: false },
      rules: [{ id: 'on', when: { type: 'start' }, do: [{ do: 'on', target: { item: g.items.find((i) => i.thing === 'pump-submersible')!.id } }] }],
    })
    const pump = g.items.find((i) => i.thing === 'pump-submersible')!.id
    const soil = g.items.find((i) => i.thing === 'sensor-soil')!.id
    poke(w, 'bed', { moisture: 15 })
    for (let i = 0; i < 30; i++) step(w, 1)
    expect(w.circuit.wired).toBe(true)
    expect(w.duty[pump]).toBeGreaterThan(0.99)
    expect(w.circuit.warnings.join(' ')).not.toMatch(/ground|isn't getting|never click|backwards|overloaded/i)
    expect(w.circuit.warnings).toEqual([])
    expect(soil).toBeTruthy()
  })
})
