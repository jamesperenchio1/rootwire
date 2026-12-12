import { describe, expect, it } from 'vitest'
import { getMethod, growingMethods } from '@/catalog'
import { getHydroSystem, hydroMethodIds, hydroSystems } from './hydroSystems'

describe('hydroSystems', () => {
  it('covers every growing method in the catalog: nothing is described but unbuildable', () => {
    const shapes = new Map(hydroSystems.map((s) => [s.method, s]))
    for (const m of growingMethods) expect(shapes.get(m.id), `${m.id} has no build shape`).toBeDefined()
  })

  it('does not invent methods or duplicates', () => {
    expect(new Set(hydroMethodIds).size).toBe(hydroMethodIds.length)
    for (const s of hydroSystems) expect(getMethod(s.method), s.method).toBeDefined()
    expect(hydroSystems.length).toBe(growingMethods.length)
  })

  it('every entry names a real build, site, tank and config fields', () => {
    for (const s of hydroSystems) {
      expect(s.name.length, s.method).toBeGreaterThan(2)
      expect(s.build.length, s.method).toBeGreaterThan(10)
      expect(s.site.length, s.method).toBeGreaterThan(1)
      expect(['reservoir', 'fish-tank', 'none'], s.method).toContain(s.tank)
      expect(s.fields.length, s.method).toBeGreaterThan(0)
      expect(s.fields, s.method).toContain('sites')
      if (s.tank !== 'none') expect(s.fields, s.method).toContain('reservoirL')
    }
  })

  it('passive methods do not ask for a pump flow', () => {
    for (const s of hydroSystems) {
      const m = getMethod(s.method)
      if (m && !m.needsPump && s.kind !== 'dwc' && s.kind !== 'rdwc') expect(s.fields, s.method).not.toContain('flowLph')
    }
  })

  it('looks a system up by method id', () => {
    expect(getHydroSystem('nft')?.kind).toBe('nft')
    expect(getHydroSystem('nope')).toBeUndefined()
  })
})
