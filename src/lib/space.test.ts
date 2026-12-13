import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { Space } from '@/model/garden'
import { makeSpace, nearestWall, placeOpening, rectWalls, snapWallPoint, spaceOf, spacePreset, wallLength, wallPieces } from './space'

const area = (ps: { x0: number; x1: number; y0: number; y1: number }[]) => ps.reduce((s, p) => s + (p.x1 - p.x0) * (p.y1 - p.y0), 0)

describe('wallPieces', () => {
  it('a bare wall is one piece', () => {
    expect(wallPieces(4, 2.6, [])).toEqual([{ x0: 0, x1: 4, y0: 0, y1: 2.6 }])
  })
  it('cuts a door out: the wall loses exactly the door area', () => {
    const ps = wallPieces(4, 2.6, [{ at: 1, w: 0.9, h: 2.05, sill: 0 }])
    expect(area(ps)).toBeCloseTo(4 * 2.6 - 0.9 * 2.05, 6)
  })
  it('a window leaves wall above and below it', () => {
    const ps = wallPieces(4, 2.6, [{ at: 2, w: 1.2, h: 1.1, sill: 0.95 }])
    expect(ps).toContainEqual({ x0: 1.4, x1: 2.6, y0: 0, y1: 0.95 })
    expect(ps).toContainEqual({ x0: 1.4, x1: 2.6, y0: 2.05, y1: 2.6 })
    expect(area(ps)).toBeCloseTo(4 * 2.6 - 1.2 * 1.1, 6)
  })
  it('clamps an opening that runs off the wall', () => {
    const ps = wallPieces(2, 2.6, [{ at: 1.8, w: 1, h: 2, sill: 0 }])
    expect(area(ps)).toBeCloseTo(2 * 2.6 - 0.7 * 2, 6)
  })
})

describe('openings', () => {
  const wall = rectWalls(4, 3)[0]!
  it('nudges an opening inside the wall', () => {
    const o = placeOpening(wall, 'door', 0, 2.6)
    expect(o).toBeDefined()
    expect(o!.at - o!.w / 2).toBeGreaterThan(0)
  })
  it('refuses one that does not fit beside another', () => {
    const w = { ...wall, openings: [] as typeof wall.openings }
    w.openings.push(placeOpening(w, 'window', 2, 2.6)!)
    expect(placeOpening(w, 'window', 2.2, 2.6)).toBeUndefined()
    expect(placeOpening(w, 'window', 0.7, 2.6)).toBeDefined()
  })
  it('a roller door does not fit a 1 m wall', () => {
    expect(placeOpening({ ...wall, b: { x: wall.a.x + 1, z: wall.a.z } }, 'roller', 0.5, 4)).toBeUndefined()
  })
})

describe('spaces', () => {
  it('every style parses and keeps its openings inside its walls', () => {
    for (const style of ['room', 'warehouse', 'greenhouse', 'outdoor'] as const) {
      const s = spacePreset(style)
      expect(() => Space.parse(s.space)).not.toThrow()
      for (const w of s.space.walls)
        for (const o of w.openings) {
          expect(o.at - o.w / 2).toBeGreaterThanOrEqual(0)
          expect(o.at + o.w / 2).toBeLessThanOrEqual(wallLength(w) + 1e-9)
          expect(o.sill + o.h).toBeLessThanOrEqual(s.space.height + 1e-9)
        }
    }
  })
  it('a warehouse has a roller door and room to drive a pallet through', () => {
    const s = makeSpace('warehouse', { w: 20, d: 12 })
    const kinds = s.walls.flatMap((w) => w.openings.map((o) => o.kind))
    expect(kinds).toContain('roller')
    expect(s.height).toBeGreaterThanOrEqual(5)
  })
  it('old gardens get a room from their kind', () => {
    expect(spaceOf(newGarden('indoor', { w: 3, d: 3 }))?.style).toBe('room')
    expect(spaceOf(newGarden('greenhouse', { w: 4, d: 3 }))?.style).toBe('greenhouse')
    expect(spaceOf(newGarden('backyard', { w: 8, d: 6 }))).toBeUndefined()
  })
  it('finds the wall nearest a point', () => {
    const s = makeSpace('room', { w: 4, d: 4 })
    expect(nearestWall(s, 0, -2.0, 0.3)?.wall.id).toBe(s.walls[0]!.id)
    expect(nearestWall(s, 0, 0, 0.3)).toBeUndefined()
  })
  it('snaps to straight lines from the last point', () => {
    expect(snapWallPoint(3.04, 0.07, { x: 0, z: 0 })).toEqual({ x: 3, z: 0 })
    expect(snapWallPoint(3.04, 1.5, { x: 0, z: 0 })).toEqual({ x: 3, z: 1.5 })
  })
})
