import { getPlant } from '@/catalog'
import { getLandscapePlant, landscapeOf, landscapePlants } from './landscape'
import { describe, expect, it } from 'vitest'
import { designObjects, getMaterial, getObject, getRoomType, getStyle, getZoneType, materials, rankMaterials, rankObjects, roomTypes, styles, zoneTypes } from './index'

const spaceIds = new Set([...roomTypes.map((r) => r.id), ...zoneTypes.map((z) => z.id)])

describe('design catalog integrity', () => {
  it('has a real catalogue', () => {
    expect(designObjects.length).toBeGreaterThan(120)
    expect(materials.length).toBeGreaterThan(60)
    expect(roomTypes.length).toBeGreaterThan(25)
    expect(zoneTypes.length).toBeGreaterThan(15)
    expect(styles.length).toBeGreaterThanOrEqual(15)
  })

  it('every object references real materials, spaces and styles', () => {
    for (const o of designObjects) {
      for (const [slot, mat] of Object.entries(o.slots)) expect(getMaterial(mat), `${o.id}.${slot} → ${mat}`).toBeDefined()
      for (const r of o.rooms) expect(spaceIds.has(r), `${o.id} room ${r}`).toBe(true)
      for (const s of o.styles) expect(getStyle(s), `${o.id} style ${s}`).toBeDefined()
      expect(o.size.w * o.size.d * o.size.h).toBeGreaterThan(0)
    }
  })

  it('every room and zone type resolves its finishes, suggestions and neighbours', () => {
    for (const r of roomTypes) {
      for (const m of [r.floor, r.wall, r.ceiling]) expect(getMaterial(m), `${r.id} finish ${m}`).toBeDefined()
      for (const id of r.suggested) expect(getObject(id), `${r.id} suggests ${id}`).toBeDefined()
      for (const a of r.adjacent) expect(spaceIds.has(a), `${r.id} adjacent ${a}`).toBe(true)
    }
    for (const z of zoneTypes) {
      expect(getMaterial(z.surface), `${z.id} surface`).toBeDefined()
      for (const id of z.suggested) expect(getObject(id), `${z.id} suggests ${id}`).toBeDefined()
      for (const a of z.adjacent) expect(spaceIds.has(a), `${z.id} adjacent ${a}`).toBe(true)
    }
  })

  it('every style names real materials, and material style tags are real styles', () => {
    for (const s of styles) for (const [use, ids] of Object.entries(s.materials)) for (const id of ids) expect(getMaterial(id), `${s.id}.${use} → ${id}`).toBeDefined()
    for (const m of materials) for (const s of m.styles) expect(getStyle(s), `${m.id} style ${s}`).toBeDefined()
  })

  it('room needs can be met by something in the catalogue', () => {
    const funcs = new Set(designObjects.flatMap((o) => o.func))
    for (const r of [...roomTypes, ...zoneTypes]) for (const n of r.needs) expect(funcs.has(n as never), `${r.id} needs ${n}`).toBe(true)
  })
})

describe('recommendations', () => {
  it('puts a room’s suggestions first and outdoor furniture last indoors', () => {
    const ranked = rankObjects(designObjects, { room: 'kitchen', outdoor: false })
    expect(ranked[0].id).toBe('base-run-240')
    const lastTen = ranked.slice(-10).map((o) => o.place)
    expect(lastTen.every((p) => p === 'outdoor')).toBe(true)
  })

  it('prefers the style’s materials', () => {
    expect(rankMaterials('facade', 'japandi')[0].id).toBe('charred-timber')
    expect(rankMaterials('roof', 'mediterranean')[0].id).toBe('roof-clay')
  })

  it('looks things up', () => {
    expect(getRoomType('master')?.name).toBe('Main bedroom')
    expect(getZoneType('pool-area')?.wantsShade).toBe(true)
  })
})


describe('landscape plants', () => {
  it('links crops that exist and has unique ids', () => {
    const ids = new Set<string>()
    for (const p of landscapePlants) {
      expect(ids.has(p.id), p.id).toBe(false)
      ids.add(p.id)
      if (p.cropId) expect(getPlant(p.cropId), `${p.id} → ${p.cropId}`).toBeDefined()
    }
    expect(landscapePlants.length).toBeGreaterThan(40)
  })

  it('derives design facts for any crop, and prefers a linked entry', () => {
    expect(landscapeOf({ thing: 'plant', plantId: 'olive' })?.id).toBe('lp-olive')
    const tomato = landscapeOf({ thing: 'plant', plantId: 'tomato-cherry' })
    expect(tomato?.form).toBe('annual')
    expect(tomato?.height).toBeGreaterThan(0.3)
    expect(landscapeOf({ thing: 'lp-frangipani' })?.common).toBe('Frangipani')
    expect(getLandscapePlant('lp-rain-tree')?.spread).toBe(30)
  })
})
