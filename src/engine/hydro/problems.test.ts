import { describe, expect, it } from 'vitest'
import { getPlant } from '@/catalog'
import { type AilmentEnv, applyTreatment, growthFactor, qualityDamage, stepAilments } from './problems'

const env = (o: Partial<AilmentEnv> = {}): AilmentEnv => ({ tempC: 22, rhPct: 55, airflow: 0.5, outdoors: false, algae: 0, wet: 0.9, caTissue: 1, ec: 1.2, ecHi: 1.4, photoperiodH: 16, dli: 14, stage: 'vegetative', vigour: 1, ...o })
const T0 = Date.UTC(2026, 5, 1)
const lettuce = getPlant('lettuce-butterhead')!
const tomato = getPlant('tomato-indeterminate')!

function run(plant: typeof lettuce, e: AilmentEnv, days: number, start: Record<string, number> = {}, key = 'a') {
  const ail = { ...start }
  const shield: Record<string, number> = {}
  for (let i = 0; i < days * 144; i++) stepAilments({ ail, shield, plant, env: e, t: T0 + i * 600_000, dtDays: 1 / 144, seed: 1, key, arrivalPerDay: 0.05, trapped: false })
  return ail
}

describe('ailments', () => {
  it('stagnant humid air grows grey mould; moving air stops it', () => {
    const still = run(tomato, env({ tempC: 18, rhPct: 92, airflow: 0.05 }), 14, { botrytis: 0.05 })
    const moving = run(tomato, env({ tempC: 18, rhPct: 92, airflow: 0.9 }), 14, { botrytis: 0.05 })
    expect(still.botrytis).toBeGreaterThan(0.4)
    expect(moving.botrytis ?? 0).toBeLessThan(0.1)
  })

  it('spider mites love hot dry air and fade in humid cool air', () => {
    const dry = run(tomato, env({ tempC: 30, rhPct: 30 }), 14, { 'spider-mites': 0.05 })
    const damp = run(tomato, env({ tempC: 20, rhPct: 80 }), 14, { 'spider-mites': 0.05 })
    expect(dry['spider-mites']).toBeGreaterThan(0.4)
    expect(damp['spider-mites'] ?? 0).toBeLessThan(0.05)
  })

  it('lettuce gets tipburn when calcium is short, not when it is fine', () => {
    const short = run(lettuce, env({ caTissue: 0.3, rhPct: 85, airflow: 0.1 }), 20)
    const fine = run(lettuce, env({ caTissue: 1, rhPct: 55, airflow: 0.7 }), 20)
    expect(short.tipburn).toBeGreaterThan(0.3)
    expect(fine.tipburn ?? 0).toBeLessThan(0.05)
  })

  it('blossom end rot only strikes fruiting tomatoes short of calcium', () => {
    const veg = run(tomato, env({ caTissue: 0.3 }), 20)
    const fruit = run(tomato, env({ caTissue: 0.3, stage: 'fruiting' }), 20)
    expect(veg['blossom-end-rot'] ?? 0).toBe(0)
    expect(fruit['blossom-end-rot']).toBeGreaterThan(0.3)
  })

  it('lettuce bolts in the heat under long days, not when it is cool', () => {
    const hot = run(lettuce, env({ tempC: 32, photoperiodH: 18 }), 20)
    const cool = run(lettuce, env({ tempC: 18, photoperiodH: 14 }), 20)
    expect(hot.bolting).toBeGreaterThan(0.3)
    expect(cool.bolting ?? 0).toBeLessThan(0.02)
  })

  it('treatments knock a pest back and keep it away for a while', () => {
    const ail = { aphids: 0.6 }
    const shield: Record<string, number> = {}
    expect(applyTreatment(ail, shield, 'neem', T0)).toContain('aphids')
    expect(ail.aphids).toBeCloseTo(0.27, 2)
    expect(shield.aphids).toBeGreaterThan(T0)
  })

  it('what is wrong with a plant lowers its growth and the quality of what is picked', () => {
    expect(growthFactor({})).toBe(1)
    expect(growthFactor({ aphids: 1 })).toBeLessThan(0.5)
    expect(qualityDamage({ botrytis: 1 })).toBeGreaterThan(0.8)
    expect(qualityDamage({})).toBe(0)
  })

  it('a pest takes a while to arrive indoors (the dice decide when, not whether it can live)', () => {
    let first = -1
    const ail: Record<string, number> = {}
    for (let i = 0; i < 90 * 144 && first < 0; i++) {
      stepAilments({ ail, shield: {}, plant: tomato, env: env({ tempC: 24, rhPct: 50 }), t: T0 + i * 600_000, dtDays: 1 / 144, seed: 7, key: 'x', arrivalPerDay: 0.004, trapped: false })
      if ((ail.aphids ?? 0) > 0 || (ail['whitefly'] ?? 0) > 0 || (ail['spider-mites'] ?? 0) > 0) first = i / 144
    }
    expect(first).toBeGreaterThan(1)
  })
})
