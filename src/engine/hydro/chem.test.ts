import { describe, expect, it } from 'vitest'
import { alkForPh, ecOf, phOf } from './chem'
import { addProduct, waterChem } from './products'

describe('water chemistry', () => {
  it('reads like real water: tap is hard and basic, RO is blank', () => {
    const tap = waterChem('tap')
    expect(ecOf(tap)).toBeGreaterThan(0.3)
    expect(ecOf(tap)).toBeLessThan(0.6)
    expect(phOf(tap)).toBeGreaterThan(8)
    expect(ecOf(waterChem('ro'))).toBeLessThan(0.05)
  })

  it('a two-part mix in RO water lands in a lettuce-ish EC and an acidic pH', () => {
    const c = waterChem('ro')
    addProduct(c, 'part-a', 2, 1)
    addProduct(c, 'part-b-grow', 2, 1)
    expect(ecOf(c)).toBeGreaterThan(1.2)
    expect(ecOf(c)).toBeLessThan(1.9)
    expect(phOf(c)).toBeLessThan(6.5)
  })

  it('acid in hard water is eaten by the alkalinity, and pH Down is stronger in soft water', () => {
    const hard = waterChem('hard-tap')
    const soft = waterChem('soft-tap')
    for (const c of [hard, soft]) addProduct(c, 'part-a', 1.5, 1)
    const before = [phOf(hard), phOf(soft)]
    addProduct(hard, 'ph-down-phos', 0.5, 1)
    addProduct(soft, 'ph-down-phos', 0.5, 1)
    expect(before[0] - phOf(hard)).toBeLessThan(before[1] - phOf(soft))
  })

  it('alkForPh is the inverse of phOf', () => {
    for (const ph of [5.4, 6, 6.8, 7.6]) {
      const c = waterChem('ro')
      c.ions.P = 30
      c.alk = alkForPh(ph, 30)
      expect(phOf(c)).toBeCloseTo(ph, 2)
    }
  })

  it('nitrate-fed plants push pH up, ammonium pushes it down', async () => {
    const { uptakeAlk } = await import('./chem')
    expect(uptakeAlk({ NO3: 30 }, 10)).toBeGreaterThan(0)
    expect(uptakeAlk({ NH4: 30 }, 10)).toBeLessThan(0)
  })
})
