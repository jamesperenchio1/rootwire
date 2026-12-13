import { describe, expect, it } from 'vitest'
import { getPlant } from '@/catalog'
import { newGarden } from '@/model/garden'
import { growthScale } from './grow'
import { plantSurface, sizeOf } from './layout'
import { fullDetail, groupPlants, isTreePlant, orthoHeightPx, plantInstances, screenHeightPx } from './plants'

const NOW = new Date('2026-06-01T00:00:00Z')
const LONG_AGO = '2026-01-01T00:00:00Z'

function garden() {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 1, z: 1, rot: 0 })
  g.items.push({ id: 'p1', thing: 'plant', plantId: 'lettuce-butterhead', parent: 'bed', x: 0.3, z: -0.2, rot: 0.5, plantedAt: LONG_AGO })
  g.items.push({ id: 'loose', thing: 'plant', plantId: 'tomato-indeterminate', x: -2, z: 1.5, rot: 1, plantedAt: LONG_AGO })
  return g
}

describe('plant instances', () => {
  it('puts a plant in a bed where the renderer does, parent rotation included', () => {
    const g = garden()
    const bed = g.items.find((i) => i.id === 'bed')!
    bed.rot = Math.PI / 2
    const [p] = plantInstances(g, { mode: 'grown' }).filter((x) => x.id === 'p1')
    expect(p).toBeDefined()
    if (!p) return
    // a quarter turn takes local (+x) to world (-z) and local (+z) to world (+x)
    expect(p.x).toBeCloseTo(bed.x + -0.2)
    expect(p.z).toBeCloseTo(bed.z - 0.3)
    expect(p.rot).toBeCloseTo(Math.PI / 2 + 0.5)
    expect(p.y).toBeCloseTo(plantSurface(bed))
  })

  it('keeps a plant on bare ground at its own height and scale 1 when grown', () => {
    const g = garden()
    const loose = plantInstances(g, { mode: 'grown' }).find((x) => x.id === 'loose')
    expect(loose).toBeDefined()
    expect(loose?.x).toBeCloseTo(-2)
    expect(loose?.z).toBeCloseTo(1.5)
    expect(loose?.y).toBe(0)
    expect(loose?.scale).toBe(1)
  })

  it('scales by growth in Now mode and reports the size the camera sees', () => {
    const g = garden()
    const plant = getPlant('lettuce-butterhead')
    expect(plant).toBeDefined()
    if (!plant) return
    const seedling = g.items.find((i) => i.id === 'p1')!
    seedling.plantedAt = new Date(NOW.getTime() - 4 * 86_400_000).toISOString()
    const now = plantInstances(g, { mode: 'now', now: NOW }).find((x) => x.id === 'p1')
    expect(now).toBeDefined()
    if (!now) return
    const sz = sizeOf(seedling)
    expect(now.scale).toBeLessThan(1)
    expect(now.scale).toBeGreaterThan(0.18)
    expect(now.h).toBeCloseTo(sz.h * now.scale)
    expect(now.w).toBeCloseTo(sz.w * now.scale)
    // a seed planted today is smaller than one planted at the start of the year
    const fresh = newGarden('backyard', { w: 8, d: 6 })
    fresh.items.push({ id: 'f', thing: 'plant', plantId: 'lettuce-butterhead', x: 0, z: 0, rot: 0, plantedAt: NOW.toISOString() })
    const small = plantInstances(fresh, { mode: 'now', now: NOW })[0]
    expect(small?.scale).toBeCloseTo(growthScale(0))
    expect(small && small.scale < now.scale).toBe(true)
  })

  it('leaves trees to the tree models and skips what is being dragged (with its contents)', () => {
    const g = garden()
    g.items.push({ id: 'tree', thing: 'plant', plantId: 'apple-dwarf', x: 3, z: 0, rot: 0 })
    expect(isTreePlant('apple-dwarf')).toBe(true)
    expect(plantInstances(g, { mode: 'grown' }).some((x) => x.id === 'tree')).toBe(false)
    const hidden = new Set(['bed'])
    const left = plantInstances(g, { mode: 'grown', skip: hidden })
    expect(left.some((x) => x.id === 'p1')).toBe(false)
    expect(left.some((x) => x.id === 'loose')).toBe(true)
  })

  it('ignores items that are not plants', () => {
    const g = garden()
    g.items.push({ id: 'tank', thing: 'tank', x: 0, z: -2, rot: 0 })
    expect(plantInstances(g, { mode: 'grown' }).some((x) => x.id === 'tank')).toBe(false)
    expect(plantInstances(g, { mode: 'grown' }).length).toBe(2)
  })
})

describe('plant groups', () => {
  it('groups by species in a stable order', () => {
    const g = garden()
    g.items.push({ id: 'p2', thing: 'plant', plantId: 'lettuce-butterhead', parent: 'bed', x: -0.3, z: -0.2, rot: 0 })
    const groups = groupPlants(plantInstances(g, { mode: 'grown' }))
    expect(groups.map((x) => x.plantId)).toEqual(['lettuce-butterhead', 'tomato-indeterminate'])
    expect(groups[0]?.plants.length).toBe(2)
    expect(groups[0]?.plant.id).toBe('lettuce-butterhead')
    // the same input in a different order still yields the same group order
    const again = groupPlants(plantInstances(g, { mode: 'grown' }).reverse())
    expect(again.map((x) => x.plantId)).toEqual(groups.map((x) => x.plantId))
  })
})

describe('how big it looks', () => {
  it('projects a height to pixels, perspective and top-down', () => {
    // 1 m tall, 10 m away, 45° fov, 900 px tall: about 1 / (2 * 10 * tan(22.5°)) * 900
    expect(screenHeightPx(1, 10, 45, 900)).toBeCloseTo(108.6, 0)
    expect(screenHeightPx(0, 10, 45, 900)).toBe(0)
    // halve the distance, double the pixels
    expect(screenHeightPx(1, 5, 45, 900)).toBeCloseTo(217.2, 0)
    expect(Number.isFinite(screenHeightPx(1, 0, 45, 900))).toBe(true)
    expect(orthoHeightPx(0.5, 120)).toBe(60)
  })

  it('picks the plants big enough to keep their leaves, nearest first, never more than the cap', () => {
    const plants = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      plantId: 'lettuce-butterhead',
      x: i * 2,
      y: 0,
      z: 0,
      rot: 0,
      scale: 1,
      w: 0.3,
      h: 0.3,
    }))
    const cam = { isPerspectiveCamera: true, fov: 45, position: { x: 0, y: 0, z: 10 } }
    // 0.3 m at 10 m is about 33 px; the far end of the row is about 17 px
    const far = fullDetail(plants, cam, 900, 28, 100)
    expect(far.has(0)).toBe(true)
    expect(far.has(9)).toBe(false)
    expect(far.size).toBe(3)
    // the cap never lets the whole garden through
    expect(fullDetail(plants, cam, 900, 1, 3).size).toBe(3)
    // orthographic: pixels per metre only
    const top = { isOrthographicCamera: true, zoom: 100, position: { x: 0, y: 100, z: 0 } }
    expect(fullDetail(plants, top, 900, 25, 100).size).toBe(plants.length)
    expect(fullDetail(plants, top, 900, 100, 100).size).toBe(0)
  })
})
