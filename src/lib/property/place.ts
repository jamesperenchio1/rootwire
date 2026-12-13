/**
 * Find a sensible spot for an object in a room or outdoor zone: wall-huggers (sofas, beds, counters, wardrobes)
 * back onto a wall facing in, clear of doors and of other furniture; free-standing pieces (tables, islands, rugs)
 * go near the middle. Returns undefined when nothing fits, never a spot that overlaps.
 */
import { getObject } from '@/catalog/design'
import type { DesignObject } from '@/catalog/design'
import type { Item } from '@/model/garden'
import type { Floor, Vec2 } from '@/model/property'
import { WALL_DEFAULTS } from '@/model/property'
import { add, bbox, centroid, convexOverlap, dist, footprintPoly, len, mul, norm, perp, pointInPolygon, r3, sub } from './geom'
import { bodyPoly, clearancePoly, doorZones, rotFacing } from './objects'

const FREE_STANDING = new Set(['table', 'round-table', 'coffee-table', 'island', 'rug', 'pendant', 'ceiling-light', 'downlight', 'fan', 'umbrella', 'firepit', 'pergola', 'gazebo', 'trampoline', 'lounger', 'water-feature', 'string-lights', 'car', 'heater', 'hammock'])

export interface Spot {
  x: number
  z: number
  rot: number
}

/** does a footprint stay inside the polygon (all corners in) */
const inside = (poly: Vec2[], fp: Vec2[]) => fp.every((p) => pointInPolygon(p, poly))

export function findSpot(opts: {
  object: string
  /** the room or zone outline */
  area: Vec2[]
  /** objects already there (same floor / outdoors) */
  others: Item[]
  /** the floor, when indoors: wall thickness and door swings */
  floor?: Floor
  size?: { w?: number; d?: number }
  /** prefer this point (e.g. where the user tapped) */
  near?: Vec2
}): Spot | undefined {
  const def = getObject(opts.object)
  if (!def || opts.area.length < 3) return undefined
  const w = opts.size?.w ?? def.size.w
  const d = opts.size?.d ?? def.size.d
  const probe = (x: number, z: number, rot: number) => ({ thing: opts.object, x, z, rot, w, d })
  const blockers = opts.others.filter((o) => getObject(o.thing)?.archetype !== 'rug' && getObject(o.thing)?.mount === 'floor').map((o) => bodyPoly(o))
  const doors = opts.floor ? doorZones(opts.floor).map((z) => z.poly) : []
  const isRug = def.archetype === 'rug'
  // shade structures and lights span over the furniture below them
  const overhead = def.mount === 'ceiling' || def.mount === 'wall' || def.mount === 'counter' || ['pergola', 'umbrella', 'string-lights'].includes(def.archetype)
  const fits = (s: Spot) => {
    const it = probe(s.x, s.z, s.rot)
    const body = bodyPoly(it)
    if (!inside(opts.area, body)) return false
    if (overhead || isRug) return true
    if (blockers.some((b) => convexOverlap(b, body))) return false
    if (doors.some((z) => convexOverlap(z, body))) return false
    // its own clearance must not run into furniture or out of the room
    const clr = clearancePoly(it, def)
    if (blockers.some((b) => convexOverlap(b, clr, 0.02))) return false
    return true
  }
  const c = centroid(opts.area)
  const target = opts.near ?? c
  const cands: { s: Spot; score: number }[] = []
  if (!FREE_STANDING.has(def.archetype) || def.mount === 'wall') {
    // along each edge, back to the wall, facing in
    // room outlines run along wall centre lines: stand clear of the thickest (exterior) wall's inner face
    const inset = opts.floor ? WALL_DEFAULTS.exterior.thickness / 2 + 0.01 : 0.02
    for (let i = 0; i < opts.area.length; i++) {
      const a = opts.area[i]
      const b = opts.area[(i + 1) % opts.area.length]
      const L = dist(a, b)
      if (L < w) continue
      const dir = norm(sub(b, a))
      let n = perp(dir)
      const mid = add(a, mul(sub(b, a), 0.5))
      if (!pointInPolygon(add(mid, mul(n, 0.05)), opts.area)) n = mul(n, -1)
      const back = def.mount === 'wall' ? 0.02 + def.size.d / 2 : inset + d / 2
      for (let s = w / 2; s <= L - w / 2 + 1e-6; s += 0.1) {
        const p = add(add(a, mul(dir, s)), mul(n, back))
        const spot = { x: r3(p.x), z: r3(p.z), rot: rotFacing(n) }
        if (!fits(spot)) continue
        // prefer the middle of long walls and spots near the target
        const centred = Math.abs(s - L / 2) / L
        cands.push({ s: spot, score: dist(p, target) * 0.5 + centred * 2 - L * 0.05 })
      }
    }
  }
  if (!cands.length) {
    // free-standing: grid search outward from the target, facing the room centre
    const bb = bbox(opts.area)
    const step = Math.max(0.1, Math.max(bb.w, bb.d) / 80)
    for (let x = bb.minX; x <= bb.maxX; x += step)
      for (let z = bb.minZ; z <= bb.maxZ; z += step) {
        const toC = sub(c, { x, z })
        const rot = len(toC) > 0.3 ? Math.round(rotFacing(toC) / (Math.PI / 2)) * (Math.PI / 2) : bb.w >= bb.d === w >= d ? 0 : Math.PI / 2
        const spot = { x: r3(x), z: r3(z), rot }
        if (!fits(spot)) continue
        cands.push({ s: spot, score: dist({ x, z }, target) })
      }
  }
  cands.sort((p, q) => p.score - q.score)
  return cands[0]?.s
}

/** the footprint of a candidate (for previews) */
export const spotPoly = (def: DesignObject, s: Spot) => footprintPoly(s.x, s.z, def.size.w, def.size.d, s.rot)

/**
 * Chairs evenly around a table, tucked in a little and facing it: along the long sides, plus one at each end from
 * six seats up; round tables share the circle.
 */
export function chairsAround(table: Pick<Item, 'thing' | 'x' | 'z' | 'rot' | 'w' | 'd'>, seats: number, chairDepth = 0.52): Spot[] {
  const def = getObject(table.thing)
  const w = table.w ?? def?.size.w ?? 1.4
  const d = table.d ?? def?.size.d ?? 0.9
  const out: Spot[] = []
  const toWorld = (lx: number, lz: number) => {
    const c = Math.cos(table.rot)
    const s = Math.sin(table.rot)
    return { x: r3(table.x + lx * c + lz * s), z: r3(table.z - lx * s + lz * c) }
  }
  const facingTable = (p: Vec2) => rotFacingTo(p, { x: table.x, z: table.z })
  const off = chairDepth / 2 - 0.12
  if (def?.archetype === 'round-table') {
    const r = Math.max(w, d) / 2 + off
    for (let i = 0; i < seats; i++) {
      const a = (i / seats) * Math.PI * 2
      const p = toWorld(Math.cos(a) * r, Math.sin(a) * r)
      out.push({ ...p, rot: facingTable(p) })
    }
    return out
  }
  const ends = seats >= 6 ? 2 : 0
  const perSide = Math.ceil((seats - ends) / 2)
  for (const side of [-1, 1]) {
    const n = side === -1 ? perSide : seats - ends - perSide
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + (w * (i + 0.5)) / n
      const p = toWorld(lx, side * (d / 2 + off))
      out.push({ ...p, rot: facingTable(p) })
    }
  }
  for (let i = 0; i < ends; i++) {
    const p = toWorld((i ? 1 : -1) * (w / 2 + off), 0)
    out.push({ ...p, rot: facingTable(p) })
  }
  return out
}

const rotFacingTo = (from: Vec2, to: Vec2) => rotFacing(sub(to, from))
