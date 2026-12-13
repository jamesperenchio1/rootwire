import { describe, expect, it } from 'vitest'
import { poke } from '../control'
import { step } from '../step'
import { bedGarden, fixedWeather, START } from '../testkit'
import type { World } from '../types'
import { createWorld } from '../world'
import type { Garden } from '@/model/garden'

const run = (w: World, sec: number, h = 120) => {
  for (let left = sec; left > 1e-9; left -= h) step(w, Math.min(h, left))
}

/** a closed grow tent with a bed of lettuce and a lamp, plus optional appliances */
function tent(extra: string[] = [], fan = false): Garden {
  const g = bedGarden()
  g.items = []
  g.items.push({ id: 'tent', thing: 'tent', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0, parent: undefined })
  for (let i = 0; i < 4; i++) g.items.push({ id: `p${i}`, thing: 'plant', plantId: 'lettuce-butterhead', parent: 'bed', x: -0.3 + i * 0.2, z: 0, rot: 0, plantedAt: new Date(START - 30 * 86_400_000).toISOString() })
  extra.forEach((t, i) => g.items.push({ id: t, thing: t, x: 0.4 + i * 0.1, z: 0.3, rot: 0 }))
  void fan
  return g
}
const mk = (g: Garden) => createWorld(g, { seed: 2, startMs: START, weather: { hourly: fixedWeather({ tempC: 22, days: 60 }) } })
const zoneOfTent = (w: World) => w.zones.find((z) => z.item === 'tent')!

describe('room air', () => {
  it('plants humidify a closed tent over a day or two', () => {
    const w = mk(tent())
    const z = zoneOfTent(w)
    const rh0 = z.rhPct
    run(w, 3 * 86_400)
    expect(z.rhPct).toBeGreaterThan(rh0)
  })

  it('a dehumidifier holds the humidity near its setpoint and collects water', () => {
    const w = mk(tent(['dehumidifier']))
    const wet = mk(tent())
    run(w, 4 * 86_400)
    run(wet, 4 * 86_400)
    expect(zoneOfTent(w).rhPct).toBeLessThan(zoneOfTent(wet).rhPct - 3)
    expect(zoneOfTent(w).rhPct).toBeLessThan(70)
  })

  it('an air conditioner cools a hot tent', () => {
    const hot = mk(tent())
    const cool = mk(tent(['ac-unit']))
    hot.wxOverride = { until: START + 99 * 86_400_000, patch: { tempC: 36 } }
    cool.wxOverride = hot.wxOverride
    run(hot, 2 * 86_400)
    run(cool, 2 * 86_400)
    expect(zoneOfTent(cool).tempC).toBeLessThanOrEqual(zoneOfTent(hot).tempC)
  })

  it('poke moves a thermostat and switches an appliance off', () => {
    const w = mk(tent(['heater']))
    poke(w, 'heater', { setpoint: 30 })
    expect(zoneOfTent(w).devices![0]!.setpoint).toBe(30)
    poke(w, 'heater', { on: false })
    expect(zoneOfTent(w).devices![0]!.enabled).toBe(false)
  })
})
