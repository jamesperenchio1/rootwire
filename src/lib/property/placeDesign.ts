/**
 * Placing a catalogue object or a landscape plant by hand: where it would land (which floor and room), whether it
 * fits (inside the lot, inside a room when it is indoor-only, not overlapping other furniture on that floor), and
 * the item to add. Pure, so the ghost under the pointer and the click agree.
 */
import { getObject } from '@/catalog/design'
import { getLandscapePlant } from '@/catalog/design/landscape'
import { type Garden, type Item, uid } from '@/model/garden'
import { roomAt } from './build'
import { convexOverlap, pointInPolygon, r3 } from './geom'
import { bodyPoly, objectsOn } from './objects'

export interface DesignPreview {
  ok: boolean
  say?: string
  item?: Item
  /** the room it lands in, by name */
  room?: string
}

const snap5 = (v: number) => r3(Math.round(v / 0.05) * 0.05)

/** the floor at `level` of the building whose room contains the point, and that room */
export function floorAtPoint(g: Garden, x: number, z: number, level = 0) {
  for (const b of g.property?.buildings ?? []) {
    const floors = [...b.floors].sort((a, c) => a.level - c.level)
    const f = floors.filter((q) => q.level <= level).pop() ?? floors[0]
    if (!f) continue
    const room = roomAt(f, { x, z })
    if (room) return { floor: f, room }
  }
  return undefined
}

export function designPreview(g: Garden, id: string, x: number, z: number, rot = 0, level = 0): DesignPreview {
  if (Math.abs(x) > g.size.w / 2 || Math.abs(z) > g.size.d / 2) return { ok: false, say: 'That’s outside the lot.' }
  const px = snap5(x)
  const pz = snap5(z)
  const lp = getLandscapePlant(id)
  if (lp) {
    const inside = floorAtPoint(g, px, pz, 0)
    if (inside) return { ok: false, say: `${lp.common} goes outside, not in the ${inside.room.name.toLowerCase()}.` }
    const pool = g.property?.features.find((f) => (f.kind === 'pool' || f.kind === 'spa' || f.kind === 'pond') && f.points.length > 2 && pointInPolygon({ x: px, z: pz }, f.points))
    if (pool && !(lp.form === 'aquatic' && pool.kind === 'pond')) return { ok: false, say: 'Not in the water.' }
    return { ok: true, item: { id: uid('p'), thing: lp.id, x: px, z: pz, rot } }
  }
  const def = getObject(id)
  if (!def) return { ok: false }
  const at = floorAtPoint(g, px, pz, level)
  if (def.place === 'indoor' && !at) return { ok: false, say: `The ${def.name.toLowerCase()} goes inside a room.` }
  const it: Item = { id: uid('o'), thing: def.id, x: px, z: pz, rot }
  if (at && def.place !== 'outdoor') it.floor = at.floor.id
  const body = bodyPoly(it)
  const hit = objectsOn(g, it.floor).find((o) => {
    const od = getObject(o.thing)
    // rugs lie under things; lamps and art hang on walls or ceilings
    if (od?.archetype === 'rug' || def.archetype === 'rug') return false
    if (od?.mount !== def.mount) return false
    return convexOverlap(body, bodyPoly(o))
  })
  if (hit) return { ok: false, say: `It would overlap the ${getObject(hit.thing)?.name.toLowerCase() ?? 'furniture'}.`, item: it, room: at?.room.name }
  return { ok: true, item: it, room: at?.room.name }
}
