import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { clampToPlot, containerAt, fillContainer, plantSpot, removeItem, toLocal, worldPos } from './layout'

const garden = () => {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 1, z: 1, rot: 0 })
  g.items.push({ id: 'pot', thing: 'pot-s', x: -2, z: 0, rot: 0 })
  return g
}

describe('layout', () => {
  it('finds the bed under a point and maps world to local and back', () => {
    const g = garden()
    expect(containerAt(g, 1.2, 1.1)?.id).toBe('bed')
    expect(containerAt(g, -2.05, 0.05)?.id).toBe('pot')
    expect(containerAt(g, 3, 3)).toBeUndefined()
    const bed = g.items[0]!
    bed.rot = Math.PI / 2
    const l = toLocal(g, bed, 1.3, 0.8)
    const child = { id: 'c', thing: 'plant', x: l.x, z: l.z, rot: 0, parent: 'bed' }
    const w = worldPos({ ...g, items: [...g.items, child] }, child)
    expect(w.x).toBeCloseTo(1.3)
    expect(w.z).toBeCloseTo(0.8)
  })

  it('snaps plants to their spacing, refuses crowding, fills a bed', () => {
    const g = garden()
    const bed = g.items[0]!
    const a = plantSpot(g, bed, 'lettuce-butterhead', 0.01, 0.02)
    expect('error' in a).toBe(false)
    if ('error' in a) return
    g.items.push({ id: 'p1', thing: 'plant', plantId: 'lettuce-butterhead', parent: 'bed', x: a.x, z: a.z, rot: 0 })
    expect('error' in plantSpot(g, bed, 'lettuce-butterhead', a.x, a.z)).toBe(true)
    const added = fillContainer(g, bed, 'lettuce-butterhead', '2026-04-01')
    expect(added).toBeGreaterThan(2)
    const kids = g.items.filter((i) => i.parent === 'bed')
    for (const k of kids) {
      expect(Math.abs(k.x)).toBeLessThanOrEqual(0.6)
      expect(Math.abs(k.z)).toBeLessThanOrEqual(0.3)
    }
  })

  it('a small pot takes one plant', () => {
    const g = garden()
    const pot = g.items[1]!
    expect(fillContainer(g, pot, 'basil-sweet', '2026-04-01')).toBe(1)
    expect('error' in plantSpot(g, pot, 'basil-sweet', 0, 0)).toBe(true)
  })

  it('clamps into the plot and deletes children with their bed', () => {
    const g = garden()
    const bed = g.items[0]!
    bed.x = 20
    clampToPlot(g, bed)
    expect(bed.x).toBeCloseTo(4 - 0.6)
    fillContainer(g, bed, 'lettuce-butterhead', '2026-04-01')
    removeItem(g, 'bed')
    expect(g.items.some((i) => i.parent === 'bed' || i.id === 'bed')).toBe(false)
  })
})
