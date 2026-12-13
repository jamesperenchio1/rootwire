import { describe, expect, it } from 'vitest'
import { nextStep } from '@/components/garden/Coach'
import { newGarden } from '@/model/garden'
import { templateGarden } from '@/lib/templates'
import { inspectShot, partsOf } from '@/lib/walk'

describe('inspect up close', () => {
  const g = templateGarden('backyard', undefined)
  const bed = g.items.find((i) => i.thing === 'raised-bed-xl')
  it('orbits a point inside the item, close but outside it', () => {
    const shot = inspectShot(g, bed?.id as string, { x: 0, z: 10 })
    expect(shot).toBeDefined()
    const s = shot as NonNullable<typeof shot>
    const d = Math.hypot(s.eye.x - s.look.x, s.eye.y - s.look.y, s.eye.z - s.look.z)
    expect(d).toBeGreaterThan(0.35)
    expect(d).toBeLessThan(12)
    expect(s.eye.y).toBeGreaterThan(s.look.y) // looking down at it
    expect(s.reach).toBeGreaterThan(d)
  })
  it('top view looks straight down, front view comes from the side', () => {
    const top = inspectShot(g, bed?.id as string, { x: 0, z: 10 }, {}, 'top') as NonNullable<ReturnType<typeof inspectShot>>
    expect(Math.hypot(top.eye.x - top.look.x, top.eye.z - top.look.z)).toBeLessThan(0.1)
    const front = inspectShot(g, bed?.id as string, { x: 0, z: 10 }, {}, 'front') as NonNullable<ReturnType<typeof inspectShot>>
    expect(front.eye.y - front.look.y).toBeLessThan(top.eye.y - top.look.y)
  })
  it('lists what is inside', () => {
    expect(partsOf(g, bed?.id as string).length).toBeGreaterThan(0)
  })
})

describe('what now? coach', () => {
  it('walks a beginner from empty to playing', () => {
    const empty = newGarden('backyard', { w: 8, d: 6 })
    expect(nextStep(empty, false).id).toBe('bed')
    expect(nextStep(templateGarden('backyard', undefined), false).id).not.toBe('bed')
  })
})
