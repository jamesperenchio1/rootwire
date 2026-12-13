import { describe, expect, it } from 'vitest'
import { stepPose } from '@/lib/walk'
import { centroid, nodeMap, openingFrame, roomPolygon, solidSpans, wallEnds } from './geom'
import { structureAt } from './collide'
import { starterProperty } from './starter'

const g = () => starterProperty().garden
const ground = () => g().property!.buildings[0].floors[0]

describe('walking into the house', () => {
  it('lets you through a door but not through the wall beside it', () => {
    const p = g().property!
    const f = ground()
    const door = f.openings.find((o) => o.kind === 'door')!
    const fr = openingFrame(f, door)!
    expect(structureAt(p, fr.center.x, fr.center.z)).toBe(false)
    // a solid stretch of the same wall
    const L = fr.length
    const holes = f.openings.filter((o) => o.wall === door.wall).map((o) => ({ s: o.t * L, w: o.w }))
    const [s0, s1] = solidSpans(L, holes).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0]
    const [a, b] = wallEnds(f, fr.wall)!
    const t = (s0 + s1) / 2 / L
    expect(structureAt(p, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)).toBe(true)
  })

  it('leaves the middle of every room free and blocks the pool', () => {
    const p = g().property!
    const f = ground()
    const nodes = nodeMap(f)
    for (const r of f.rooms) {
      const c = centroid(roomPolygon(f, r.loop, nodes))
      expect(structureAt(p, c.x, c.z), r.name).toBe(false)
    }
    const pool = p.features.find((ft) => ft.kind === 'pool')!
    const c = centroid(pool.points)
    expect(structureAt(p, c.x, c.z)).toBe(true)
  })

  it('stops a walker at a wall', () => {
    const garden = g()
    const f = ground()
    const r = f.rooms[0]
    const c = centroid(roomPolygon(f, r.loop))
    let pose = { x: c.x, y: 1.62, z: c.z, yaw: 0, pitch: 0 }
    // walk forward (-z) for 20 s: a room is far smaller than 28 m, so a wall must stop you
    for (let i = 0; i < 200; i++) pose = stepPose(pose, { fwd: 1 }, 0.1, garden)
    expect(pose.z).toBeGreaterThan(c.z - 15)
    expect(structureAt(garden.property, pose.x, pose.z)).toBe(false)
  })
})
