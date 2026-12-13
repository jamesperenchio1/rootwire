import { describe, expect, it } from 'vitest'
import { landscapePlants as LANDSCAPE } from '@/catalog/design/landscape'
import { landscapeParts, rng, shade } from './plantForms'

describe('landscape plant forms', () => {
  it('is seeded: the same plant looks the same, a neighbour differs', () => {
    expect(rng('a')()).toBe(rng('a')())
    expect(rng('a')()).not.toBe(rng('b')())
  })

  it('shades colours within range', () => {
    expect(shade('#808080', 1)).toBe('#ffffff')
    expect(shade('#808080', -1)).toBe('#000000')
    expect(shade('#808080', 0)).toBe('#808080')
  })

  it('draws every catalogue plant at a sane size, smaller while young', () => {
    for (const lp of LANDSCAPE) {
      const grown = landscapeParts(lp, lp.id, 1, 1)
      expect(grown.length, lp.id).toBeGreaterThan(0)
      const top = (ps: typeof grown) => Math.max(...ps.map((p) => p.p[1] + p.s[1] / 2))
      for (const p of grown) for (const v of [...p.p, ...p.s]) expect(Number.isFinite(v), lp.id).toBe(true)
      expect(top(grown), lp.id).toBeLessThan(lp.height * 1.6 + 0.5)
      expect(top(landscapeParts(lp, lp.id, 0.3, 1)), lp.id).toBeLessThan(top(grown) + 1e-9)
    }
  })

  it('flowers only in its months', () => {
    const lp = LANDSCAPE.find((l) => l.flowerColor && l.flowers.length)!
    const inSeason = landscapeParts(lp, lp.id, 1, lp.flowers[0]).filter((p) => p.m === lp.flowerColor)
    const off = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find((m) => !lp.flowers.includes(m))!
    expect(inSeason.length).toBeGreaterThan(0)
    expect(landscapeParts(lp, lp.id, 1, off).some((p) => p.m === lp.flowerColor)).toBe(false)
  })
})
