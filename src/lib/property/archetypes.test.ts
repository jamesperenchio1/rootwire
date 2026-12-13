import { describe, expect, it } from 'vitest'
import { designObjects, getMaterial } from '@/catalog/design'
import { Archetype } from '@/catalog/design'
import { archetypeParts } from './archetypes'

const SLOTS = new Set(['fabric', 'frame', 'metal', 'counter'])

describe('furniture archetypes', () => {
  it('every catalogue object builds into finite parts that stay near its footprint', () => {
    for (const o of designObjects) {
      const { w, d, h } = o.size
      const parts = archetypeParts(o.archetype, w, d, h)
      expect(parts.length, o.id).toBeGreaterThan(0)
      for (const p of parts) {
        for (const x of [...p.p, ...p.s]) expect(Number.isFinite(x), `${o.id} ${JSON.stringify(p)}`).toBe(true)
        expect(p.s.every((x) => x > 0), `${o.id} size`).toBe(true)
        // nothing should float far outside the object's box (pergola rafters and pendants overhang a little)
        expect(Math.abs(p.p[0]), `${o.id} x`).toBeLessThanOrEqual(w / 2 + 0.6)
        expect(Math.abs(p.p[2]), `${o.id} z`).toBeLessThanOrEqual(d / 2 + 0.6)
        expect(p.p[1], `${o.id} y`).toBeLessThanOrEqual(h + 0.6)
        expect(p.p[1], `${o.id} y`).toBeGreaterThanOrEqual(-0.01)
      }
    }
  })

  it('names only slots, catalogue materials or colours', () => {
    for (const a of Archetype.options)
      for (const p of archetypeParts(a, 1, 1, 1)) expect(SLOTS.has(p.m) || !!getMaterial(p.m) || /^#[0-9a-f]{3,6}$/i.test(p.m), `${a}: ${p.m}`).toBe(true)
  })

  it('a sofa grows a seat cushion per seat', () => {
    const two = archetypeParts('sofa', 1.6, 0.9, 0.8).length
    const four = archetypeParts('sofa', 2.9, 0.9, 0.8).length
    expect(four).toBeGreaterThan(two)
  })
})
