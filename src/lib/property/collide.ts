/**
 * What stops you walking through the house and grounds: the ground floor's walls (except where a door, a garage
 * or a plain opening cuts them down to the floor), fences, garden walls and hedges (except at their gates), and
 * water you would fall into. Pure, so walk mode and its tests share one answer.
 */
import { closestOnSegment, dist, nodeMap, pointInPolygon } from './geom'
import { type Floor, type Property, wallThickness } from '@/model/property'

/** anything lower than this you step over */
export const STEP = 0.35

const PASSABLE = new Set(['door', 'double-door', 'sliding', 'opening', 'garage'])

/** the floor you walk on outdoors and at the front door: the lowest of each building */
export function groundFloors(p: Property): Floor[] {
  const out: Floor[] = []
  for (const b of p.buildings) {
    const f = [...b.floors].sort((x, y) => x.level - y.level)[0]
    if (f) out.push(f)
  }
  return out
}

function wallBlocks(f: Floor, x: number, z: number, pad: number): boolean {
  const nodes = nodeMap(f)
  const at = { x, z }
  for (const w of f.walls) {
    const a = nodes.get(w.a)
    const b = nodes.get(w.b)
    if (!a || !b) continue
    if (w.height !== undefined && w.height <= STEP) continue
    const c = closestOnSegment(at, a, b)
    if (c.d > wallThickness(w) / 2 + pad) continue
    const L = dist(a, b)
    const s = c.t * L
    // inside a doorway, with room for your shoulders either side
    const through = f.openings.some((o) => o.wall === w.id && PASSABLE.has(o.kind) && o.sill <= STEP && Math.abs(s - o.t * L) <= o.w / 2 - pad)
    if (!through) return true
  }
  return false
}

function lineBlocks(pts: { x: number; z: number }[], closed: boolean, half: number, gates: { t: number; w: number }[], x: number, z: number, pad: number): boolean {
  const segs: [number, number][] = []
  const n = closed ? pts.length : pts.length - 1
  let total = 0
  for (let i = 0; i < n; i++) {
    const L = dist(pts[i], pts[(i + 1) % pts.length])
    segs.push([total, L])
    total += L
  }
  for (let i = 0; i < n; i++) {
    const c = closestOnSegment({ x, z }, pts[i], pts[(i + 1) % pts.length])
    if (c.d > half + pad) continue
    const s = segs[i][0] + c.t * segs[i][1]
    if (!gates.some((g) => Math.abs(s - g.t * total) <= g.w / 2 - pad)) return true
  }
  return false
}

/** would a body of radius `pad` standing at (x, z) be inside a wall, a fence, a hedge or a pool */
export function structureAt(p: Property | undefined, x: number, z: number, pad = 0.16): boolean {
  if (!p) return false
  for (const f of groundFloors(p)) if (wallBlocks(f, x, z, pad)) return true
  for (const ft of p.features) {
    if (ft.kind === 'pool' || ft.kind === 'spa' || ft.kind === 'pond') {
      if (ft.points.length >= 3 && pointInPolygon({ x, z }, ft.points)) return true
      continue
    }
    if (ft.kind !== 'fence' && ft.kind !== 'wall' && ft.kind !== 'hedge') continue
    if (ft.height <= STEP && ft.kind !== 'hedge') continue
    const half = ft.kind === 'hedge' ? ft.width / 2 : ft.kind === 'wall' ? 0.12 : 0.05
    if (lineBlocks(ft.points, ft.closed, half, ft.gates, x, z, pad)) return true
  }
  return false
}
