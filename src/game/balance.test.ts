import { describe, expect, it } from 'vitest'
import { plants } from '@/catalog'
import { crewRate, cropOf, landCost, levelOf, makeContract, priceOf, sellableCrops, UPGRADES, xpForLevel } from './balance'

describe('economy', () => {
  it('prices every crop in the catalogue and keeps seeds cheaper than the crop', () => {
    for (const p of plants.filter((x) => !x.regulated)) {
      const c = cropOf(p.id)
      expect(c, p.id).toBeDefined()
      if (c?.sellable) {
        expect(c.unit, p.id).toBeGreaterThan(0)
        expect(c.seed, p.id).toBeLessThan(c.unit)
        expect(c.level).toBeGreaterThanOrEqual(1)
        expect(c.level).toBeLessThanOrEqual(20)
      }
    }
  })

  it('opens a handful of crops at level 1 and the long, valuable ones last', () => {
    const list = sellableCrops()
    expect(list.filter((c) => c.level === 1).length).toBeGreaterThanOrEqual(4)
    const lettuce = cropOf('lettuce-butterhead')!
    const mango = cropOf('mango')!
    expect(lettuce.level).toBeLessThanOrEqual(3)
    expect(mango.level).toBeGreaterThan(lettuce.level)
    expect(mango.unit).toBeGreaterThan(lettuce.unit * 50)
  })

  it('pays about the same per square metre per day for any crop, scaled by how rewarding it is', () => {
    const rate = (id: string) => {
      const c = cropOf(id)!
      const p = plants.find((x) => x.id === id)!
      return c.unit / c.days / (p.spacingCm / 100) ** 2
    }
    // leafy and root crops sit within a factor of two of each other
    expect(rate('lettuce-butterhead') / rate('spinach')).toBeGreaterThan(0.5)
    expect(rate('lettuce-butterhead') / rate('spinach')).toBeLessThan(2)
  })

  it('starts affordable: a bed of the first crop costs far less than the first 600 coins', () => {
    const bed = priceOf({ thing: 'raised-bed' })
    const seed = cropOf('lettuce-butterhead')!.seed
    expect(bed.cost + seed * 12).toBeLessThan(600)
    expect(priceOf({ thing: 'raised-bed' }).level).toBe(1)
  })

  it('has levels that keep going and costs that keep growing', () => {
    expect(levelOf(0)).toBe(1)
    expect(levelOf(xpForLevel(7))).toBe(7)
    expect(xpForLevel(30)).toBeGreaterThan(xpForLevel(29))
    expect(landCost(10)).toBeGreaterThan(landCost(9) * 1.3)
    for (const u of UPGRADES.filter((x) => x.maxLevel > 1)) expect(u.cost(u.maxLevel - 1)).toBeGreaterThan(u.cost(0))
    expect(crewRate(1)).toBeGreaterThan(0)
    expect(crewRate(5)).toBeGreaterThan(crewRate(4))
  })

  it('makes contracts of crops you can grow, bigger the more you have finished', () => {
    const a = makeContract(1, 3, 0)
    const b = makeContract(1, 3, 40)
    expect(cropOf(a.plantId)!.level).toBeLessThanOrEqual(3)
    expect(b.need).toBeGreaterThan(a.need)
    expect(a.reward).toBeGreaterThan(a.need * cropOf(a.plantId)!.unit)
    expect(makeContract(5, 8, 3)).toEqual(makeContract(5, 8, 3))
  })
})
