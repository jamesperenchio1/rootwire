import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { careFactor, digUp, plantOut, prune, takeCutting, train } from './care'

const NOW = new Date('2026-07-01T12:00:00Z')
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()

function bed() {
  const g = newGarden('backyard', { w: 12, d: 8 }, { name: 'T', lat: 45, lon: 0, source: 'default' })
  g.items.push({ id: 'bed', thing: 'raised-bed-xl', x: 0, z: 0, rot: 0 })
  g.items.push({ id: 'bed2', thing: 'raised-bed-xl', x: 3, z: 0, rot: 0 })
  g.items.push({ id: 'p1', thing: 'plant', plantId: 'basil-sweet', parent: 'bed', x: 0, z: 0, rot: 0, plantedAt: ago(30) })
  return g
}

describe('care', () => {
  it('prunes a grown plant for more crop, and punishes pruning again too soon', () => {
    const g = bed()
    expect(prune(g, 'p1', NOW).ok).toBe(true)
    expect(careFactor(g.items.find((i) => i.id === 'p1')?.care)).toBeCloseTo(1.06)
    const again = prune(g, 'p1', new Date(NOW.getTime() + 86_400_000))
    expect(again.ok).toBe(false)
    expect(prune(g, 'p1', new Date(NOW.getTime() + 9 * 86_400_000)).ok).toBe(true)
  })
  it('refuses to prune or train a seedling', () => {
    const g = bed()
    g.items[2]!.plantedAt = ago(3)
    expect(prune(g, 'p1', NOW).ok).toBe(false)
    expect(train(g, 'p1', NOW).ok).toBe(false)
  })
  it('training stops after two ties', () => {
    const g = bed()
    expect(train(g, 'p1', NOW).ok).toBe(true)
    expect(train(g, 'p1', NOW).ok).toBe(true)
    expect(train(g, 'p1', NOW).ok).toBe(false)
  })
  it('moves a plant between beds and sets it back', () => {
    const g = bed()
    const { held } = digUp(g, 'p1', NOW)
    expect(g.items.some((i) => i.id === 'p1')).toBe(false)
    expect(plantOut(g, held!, 'bed2').ok).toBe(true)
    const moved = g.items.find((i) => i.thing === 'plant')!
    expect(moved.parent).toBe('bed2')
    expect(Date.parse(moved.plantedAt!)).toBeGreaterThan(Date.parse(ago(30)))
  })
  it('takes a cutting without hurting the mother', () => {
    const g = bed()
    const { held } = takeCutting(g, 'p1', NOW)
    expect(g.items.filter((i) => i.thing === 'plant')).toHaveLength(1)
    expect(plantOut(g, held!, 'bed2').ok).toBe(true)
    expect(g.items.filter((i) => i.thing === 'plant')).toHaveLength(2)
    g.items[2]!.plantedAt = ago(5)
    expect(takeCutting(g, 'p1', NOW).held).toBeUndefined()
  })
})
