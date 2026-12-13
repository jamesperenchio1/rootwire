import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { Garden, newGarden } from '@/model/garden'
import { QUICKSTARTS } from './quickstart'
import { validateGarden } from './validate'

describe('quick starts', () => {
  for (const q of QUICKSTARTS) {
    it(`${q.name}: builds into an empty garden, saves, and has no hard problems`, () => {
      const g = newGarden('farm', { w: 40, d: 25 })
      const r = q.build(g)
      expect(r.ok, r.say).toBe(true)
      expect(g.items.length).toBeGreaterThan(2)
      expect(Garden.safeParse(JSON.parse(JSON.stringify(g))).success).toBe(true)
      expect(validateGarden(g).filter((f) => f.level === 'problem')).toEqual([])
    })
  }
  it('a second quick start does not land on top of the first', () => {
    const g = newGarden('farm', { w: 40, d: 25 })
    QUICKSTARTS[0]!.build(g)
    QUICKSTARTS[0]!.build(g)
    expect(validateGarden(g).filter((f) => f.id.startsWith('overlap'))).toEqual([])
  })
})
