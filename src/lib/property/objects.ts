/**
 * Design objects on the property as geometry: their footprint, the clearance they need to be used, the door
 * swings on a floor, and which room/zone an object stands in. Shared by placement, review and the assistant.
 */
import { getObject } from '@/catalog/design'
import type { DesignObject } from '@/catalog/design'
import type { Garden, Item } from '@/model/garden'
import type { Floor, Property, Vec2 } from '@/model/property'
import { findFloor, roomAt } from './build'
import { add, footprintPoly, mul, nodeMap, openingFrame, pointInPolygon, roomPolygon, sub } from './geom'

export function objectSize(it: Pick<Item, 'thing' | 'w' | 'd' | 'h'>, def = getObject(it.thing)) {
  return { w: it.w ?? def?.size.w ?? 0.5, d: it.d ?? def?.size.d ?? 0.5, h: it.h ?? def?.size.h ?? 0.5 }
}

/** the object's footprint on the plan */
export function bodyPoly(it: Pick<Item, 'thing' | 'x' | 'z' | 'rot' | 'w' | 'd' | 'h'>): Vec2[] {
  const s = objectSize(it)
  return footprintPoly(it.x, it.z, s.w, s.d, it.rot)
}

/** the footprint grown by the space needed to use it (its own frame: front = +z) */
export function clearancePoly(it: Pick<Item, 'thing' | 'x' | 'z' | 'rot' | 'w' | 'd' | 'h'>, def: DesignObject | undefined = getObject(it.thing)): Vec2[] {
  const s = objectSize(it, def)
  const c = def?.clearance ?? { front: 0, back: 0, left: 0, right: 0 }
  const w = s.w + c.left + c.right
  const d = s.d + c.front + c.back
  // shift the centre toward the side that needs more room; `left` is local −x and `right` local +x
  const lx = (c.right - c.left) / 2
  const lz = (c.front - c.back) / 2
  const cos = Math.cos(it.rot)
  const sin = Math.sin(it.rot)
  const cx = it.x + lx * cos + lz * sin
  const cz = it.z - lx * sin + lz * cos
  return footprintPoly(cx, cz, w, d, it.rot)
}

/** the direction an object faces, as a unit vector on the plan */
export const facing = (rot: number): Vec2 => ({ x: Math.sin(rot), z: Math.cos(rot) })
/** rotation that makes an object face direction n */
export const rotFacing = (n: Vec2) => Math.atan2(n.x, n.z)

/**
 * Space a door needs to swing, plus a landing on the other side: a square as deep as the leaf on the swing side,
 * and a 0.6 m strip on the other. Sliding doors and openings need only the landings.
 */
export function doorZones(f: Floor): { opening: string; poly: Vec2[] }[] {
  const nodes = nodeMap(f)
  const out: { opening: string; poly: Vec2[] }[] = []
  for (const o of f.openings) {
    if (o.kind === 'window') continue
    const fr = openingFrame(f, o, nodes)
    if (!fr) continue
    const n = o.side === 'left' ? fr.normal : mul(fr.normal, -1)
    const swingDepth = o.kind === 'door' ? o.w : o.kind === 'double-door' ? o.w / 2 : 0.6
    const back = 0.6
    const quad = (depth: number, dir: Vec2) => [fr.j0, fr.j1, add(fr.j1, mul(dir, depth)), add(fr.j0, mul(dir, depth))]
    out.push({ opening: o.id, poly: quad(swingDepth, n) })
    out.push({ opening: o.id, poly: quad(back, mul(n, -1)) })
  }
  return out
}

/** objects standing on a floor (or outdoors when floorId is undefined) */
export const objectsOn = (g: Pick<Garden, 'items'>, floorId: string | undefined) => g.items.filter((i) => !i.parent && (i.floor ?? undefined) === floorId && !!getObject(i.thing))

/** the room an item stands in, if it is on a floor */
export function roomOfItem(p: Property | undefined, it: Pick<Item, 'x' | 'z' | 'floor'>) {
  const ff = findFloor(p, it.floor)
  return ff ? roomAt(ff.floor, { x: it.x, z: it.z }) : undefined
}

/** the outdoor zone a point is in (smallest first) */
export function zoneAt(p: Property | undefined, pt: Vec2) {
  if (!p) return undefined
  let best: Property['zones'][number] | undefined
  let bestA = Infinity
  for (const z of p.zones) {
    if (!pointInPolygon(pt, z.polygon)) continue
    const a = Math.abs(z.polygon.reduce((s, q, i) => s + (q.x * z.polygon[(i + 1) % z.polygon.length].z - z.polygon[(i + 1) % z.polygon.length].x * q.z), 0))
    if (a < bestA) {
      bestA = a
      best = z
    }
  }
  return best
}

/** a room's polygon by id on a floor */
export function roomPoly(f: Floor, roomId: string): Vec2[] {
  const r = f.rooms.find((x) => x.id === roomId)
  return r ? roomPolygon(f, r.loop, nodeMap(f)) : []
}

export const centre = (poly: Vec2[]) => mul(poly.reduce((s, p) => add(s, p), { x: 0, z: 0 }), 1 / Math.max(1, poly.length))
export const minus = sub
