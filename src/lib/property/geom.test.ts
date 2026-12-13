import { describe, expect, it } from 'vitest'
import { newFloor, drawRoom } from './build'
import {
  area,
  centroid,
  convexOverlap,
  footprintPoly,
  isAxisRect,
  pointInPolygon,
  polyDistance,
  rectPoly,
  segmentIntersection,
  snapAngle,
  snapPoint,
  solidSpans,
  v,
  wallQuad,
} from './geom'

describe('polygons', () => {
  const sq = rectPoly(v(0, 0), v(2, 2))
  it('area, centroid, containment', () => {
    expect(area(sq)).toBeCloseTo(4)
    expect(centroid(sq)).toEqual({ x: 1, z: 1 })
    expect(pointInPolygon(v(1, 1), sq)).toBe(true)
    expect(pointInPolygon(v(2, 1), sq)).toBe(true)
    expect(pointInPolygon(v(3, 1), sq)).toBe(false)
    expect(isAxisRect(sq)).toBe(true)
    expect(isAxisRect([v(0, 0), v(2, 0), v(1, 2)])).toBe(false)
  })
  it('L shape centroid and area', () => {
    const L = [v(0, 0), v(4, 0), v(4, 2), v(2, 2), v(2, 4), v(0, 4)]
    expect(area(L)).toBeCloseTo(12)
  })
  it('rotated footprints overlap and measure distance', () => {
    const a = footprintPoly(0, 0, 2, 1, 0)
    const b = footprintPoly(2.5, 0, 2, 1, 0)
    expect(convexOverlap(a, b)).toBe(false)
    expect(polyDistance(a, b)).toBeCloseTo(0.5)
    const c = footprintPoly(1.2, 0, 2, 1, Math.PI / 2)
    expect(convexOverlap(a, c)).toBe(true)
  })
})

describe('segments and snapping', () => {
  it('intersects segments', () => {
    const hit = segmentIntersection(v(0, 0), v(2, 0), v(1, -1), v(1, 1))
    expect(hit?.point).toEqual({ x: 1, z: 0 })
    expect(segmentIntersection(v(0, 0), v(2, 0), v(0, 1), v(2, 1))).toBeUndefined()
  })
  it('snaps angles', () => {
    const p = snapAngle(v(0, 0), v(1, 0.1), Math.PI / 4)
    expect(p.z).toBeCloseTo(0)
    expect(p.x).toBeCloseTo(Math.hypot(1, 0.1))
  })
  it('snaps to nodes, then walls, then grid', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rectPoly(v(0, 0), v(4, 3)))
    expect(snapPoint(v(0.1, 0.05), f, { grid: 0.5 }).kind).toBe('node')
    const w = snapPoint(v(2.1, 0.1), f, { grid: 0.5 })
    expect(w.kind).toBe('wall')
    expect(w.point).toEqual({ x: 2, z: 0 })
    expect(snapPoint(v(2.1, 1.4), f, { grid: 0.5 })).toEqual({ kind: 'grid', point: { x: 2, z: 1.5 } })
  })
})

describe('walls', () => {
  it('extends wall ends at joints so corners close', () => {
    const f = newFloor(0, 0)
    drawRoom(f, rectPoly(v(0, 0), v(4, 3)))
    const q = wallQuad(f, f.walls[0])!
    // exterior walls are 0.2 thick: 0.1 overlap at each joined end
    const xs = q.map((p) => p.x)
    expect(Math.min(...xs)).toBeCloseTo(-0.1)
    expect(Math.max(...xs)).toBeCloseTo(4.1)
  })
  it('cuts solid spans around openings', () => {
    expect(solidSpans(5, [{ s: 2.5, w: 1 }])).toEqual([
      [0, 2],
      [3, 5],
    ])
    expect(solidSpans(5, [])).toEqual([[0, 5]])
  })
})
