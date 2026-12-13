/**
 * Structured design operations. Every change the assistant makes — and the templates, and anything scripted —
 * is a list of these: plain JSON, validated by zod, applied in order to a garden draft inside one `edit()` so the
 * whole batch is one undo step. Later ops can refer to things earlier ops created through `ref` names.
 *
 * Coordinates are metres in lot space (x east-ish, z south-ish, origin at the lot centre); angles are degrees.
 * An op that cannot apply reports a plain-English reason and the rest still run.
 */
import { z } from 'zod'
import { getMaterial, getObject, getRoomType, getStyle, getZoneType } from '@/catalog/design'
import { getLandscapePlant } from '@/catalog/design/landscape'
import { getPlant } from '@/catalog'
import { type Garden, type Item, uid } from '@/model/garden'
import { type Building, emptyProperty, FeatureKind, type Floor, OpeningKind, type Property, RoofKind, type Vec2, WallKind } from '@/model/property'
import { removeItem } from '@/lib/layout'
import {
  addFloorAbove,
  addOpening,
  addWall,
  deleteRoom,
  deleteWall,
  drawRoom,
  findFloor,
  floorOf,
  mergeRooms,
  moveWall,
  newBuilding,
  OPENING_DEFAULTS,
  roomAt,
  setRoomSize,
  splitRoom,
} from './build'
import { add, area, bbox, dist, dot, mul, nodeMap, norm, perp, pointInPolygon, r3, rectPoly, roomPolygon, sub, wallEnds } from './geom'
import { objectsOn, roomPoly } from './objects'
import { chairsAround, findSpot } from './place'
import { restyle } from './style'

const Pt = z.object({ x: z.number(), z: z.number() })
/** a rectangle by its centre and size */
const Rect = z.object({ x: z.number().describe('centre x'), z: z.number().describe('centre z'), w: z.number().positive(), d: z.number().positive() })
const Side = z.enum(['north', 'south', 'east', 'west'])
const Id = z.string().min(1)

export const Op = z.discriminatedUnion('op', [
  z.object({ op: z.literal('ADD_OBJECT'), object: Id.describe('design object id from the catalogue'), room: Id.optional().describe('room id: place inside it automatically'), zone: Id.optional().describe('outdoor zone id: place inside it automatically'), x: z.number().optional(), z: z.number().optional(), floor: Id.optional(), rotDeg: z.number().optional(), w: z.number().positive().optional(), d: z.number().positive().optional(), h: z.number().positive().optional(), materials: z.record(z.string(), z.string()).optional(), color: z.string().optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('ADD_CHAIRS'), table: Id.describe('a dining table object id'), object: Id.optional().describe('chair object id; default dining-chair or outdoor-chair'), count: z.number().int().min(1).max(14).optional() }),
  z.object({ op: z.literal('MOVE_OBJECT'), id: Id, x: z.number(), z: z.number(), floor: Id.optional() }),
  z.object({ op: z.literal('ROTATE_OBJECT'), id: Id, rotDeg: z.number() }),
  z.object({ op: z.literal('RESIZE_OBJECT'), id: Id, w: z.number().positive().optional(), d: z.number().positive().optional(), h: z.number().positive().optional() }),
  z.object({ op: z.literal('DELETE'), id: Id }),
  z.object({ op: z.literal('SET_MATERIAL'), target: Id, slot: z.string().optional().describe('room: floor|wall|ceiling; building: facade|roof|trim; wall: inner|outer; object: one of its material slots'), material: Id }),
  z.object({ op: z.literal('SET_COLOR'), target: Id, color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
  z.object({ op: z.literal('CREATE_ROOM'), type: Id, name: z.string().optional(), floor: Id.optional(), rect: Rect.optional(), polygon: z.array(Pt).min(3).optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('RESIZE_ROOM'), room: Id, w: z.number().positive(), d: z.number().positive() }),
  z.object({ op: z.literal('SET_ROOM_TYPE'), room: Id, type: Id }),
  z.object({ op: z.literal('RENAME'), id: Id, name: z.string().min(1) }),
  z.object({ op: z.literal('MOVE_WALL'), wall: Id, offset: z.number().describe('metres along the wall normal (left of a→b)') }),
  z.object({ op: z.literal('ADD_WALL'), from: Pt, to: Pt, floor: Id.optional(), kind: WallKind.optional() }),
  z.object({ op: z.literal('SPLIT_ROOM'), room: Id, from: Pt, to: Pt }),
  z.object({ op: z.literal('MERGE_ROOMS'), a: Id, b: Id }),
  z.object({ op: z.literal('ADD_OPENING'), kind: OpeningKind, wall: Id.optional(), t: z.number().min(0).max(1).optional(), rooms: z.array(Id).length(2).optional().describe('put it in the wall these two rooms share'), room: Id.optional(), side: Side.optional().describe('with room: the room’s outside wall facing this way'), w: z.number().positive().optional(), h: z.number().positive().optional(), sill: z.number().min(0).optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('ADD_FLOOR'), building: Id.optional() }),
  z.object({ op: z.literal('ADD_BUILDING'), name: z.string().optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('CREATE_ZONE'), type: Id, name: z.string().optional(), rect: Rect.optional(), polygon: z.array(Pt).min(3).optional(), surface: Id.optional(), elevation: z.number().optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('SET_SHAPE'), id: Id, rect: Rect.optional(), polygon: z.array(Pt).min(3).optional() }),
  z.object({ op: z.literal('ADD_FEATURE'), kind: FeatureKind, points: z.array(Pt).min(2), closed: z.boolean().optional(), width: z.number().positive().optional(), height: z.number().min(0).optional(), depth: z.number().min(0).optional(), material: Id.optional(), name: z.string().optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('ADD_PLANT'), plant: Id.describe('landscape plant id (lp-…) or crop id'), x: z.number().optional(), z: z.number().optional(), zone: Id.optional(), count: z.number().int().min(1).max(60).optional(), ref: z.string().optional() }),
  z.object({ op: z.literal('SET_STYLE'), style: Id, apply: z.boolean().optional().describe('also re-finish rooms, facade, roof, terraces and furniture in the style (default true)') }),
  z.object({ op: z.literal('SET_ROOF'), building: Id.optional(), kind: RoofKind.optional(), pitch: z.number().min(0).max(60).optional(), overhang: z.number().min(0).max(2).optional(), material: Id.optional() }),
  z.object({ op: z.literal('SET_BRIEF'), brief: z.string() }),
])
export type Op = z.infer<typeof Op>
export const OpList = z.array(Op)

export interface OpResult {
  op: Op['op']
  ok: boolean
  /** the id created or changed */
  id?: string
  error?: string
}

/* ------------------------------------------------------------------ lookups */

export type Entity =
  | { kind: 'item'; item: Item }
  | { kind: 'room' | 'wall' | 'opening' | 'stair' | 'node'; building: Building; floor: Floor }
  | { kind: 'floor'; building: Building; floor: Floor }
  | { kind: 'building'; building: Building }
  | { kind: 'zone'; zone: Property['zones'][number] }
  | { kind: 'feature'; feature: Property['features'][number] }

export function findEntity(g: Pick<Garden, 'items' | 'property'>, id: string): Entity | undefined {
  const item = g.items.find((i) => i.id === id)
  if (item) return { kind: 'item', item }
  const p = g.property
  if (!p) return undefined
  const b = p.buildings.find((x) => x.id === id)
  if (b) return { kind: 'building', building: b }
  for (const building of p.buildings) {
    const floor = building.floors.find((f) => f.id === id)
    if (floor) return { kind: 'floor', building, floor }
  }
  const fl = floorOf(p, id)
  if (fl) {
    const f = fl.floor
    const kind = f.rooms.some((r) => r.id === id) ? 'room' : f.walls.some((w) => w.id === id) ? 'wall' : f.openings.some((o) => o.id === id) ? 'opening' : f.stairs.some((s) => s.id === id) ? 'stair' : 'node'
    return { kind, ...fl }
  }
  const zone = p.zones.find((x) => x.id === id)
  if (zone) return { kind: 'zone', zone }
  const feature = p.features.find((x) => x.id === id)
  if (feature) return { kind: 'feature', feature }
  return undefined
}

/** human name of an entity for previews and the review */
export function entityName(g: Pick<Garden, 'items' | 'property'>, id: string): string {
  const e = findEntity(g, id)
  if (!e) return id
  switch (e.kind) {
    case 'item':
      return e.item.label ?? getObject(e.item.thing)?.name ?? getLandscapePlant(e.item.thing)?.common ?? (e.item.plantId ? getPlant(e.item.plantId)?.common : undefined) ?? e.item.thing
    case 'room':
      return e.floor.rooms.find((r) => r.id === id)?.name ?? 'Room'
    case 'wall':
      return 'Wall'
    case 'opening':
      return e.floor.openings.find((o) => o.id === id)?.kind === 'window' ? 'Window' : 'Door'
    case 'stair':
      return 'Stairs'
    case 'node':
      return 'Corner'
    case 'floor':
      return e.floor.name
    case 'building':
      return e.building.name
    case 'zone':
      return e.zone.name
    case 'feature':
      return e.feature.name ?? e.feature.kind
  }
}

/** compass direction as a plan vector (lot.north = radians from −z to true north) */
export function compass(p: Property, side: z.infer<typeof Side>): Vec2 {
  const a = p.lot.north + { north: 0, east: Math.PI / 2, south: Math.PI, west: -Math.PI / 2 }[side]
  return { x: Math.sin(a), z: -Math.cos(a) }
}

/** the wall two rooms share (longest), with its middle */
export function sharedWall(f: Floor, a: string, b: string) {
  const ra = f.rooms.find((r) => r.id === a)
  const rb = f.rooms.find((r) => r.id === b)
  if (!ra || !rb) return undefined
  const edges = (loop: string[]) => new Set(loop.map((x, i) => [x, loop[(i + 1) % loop.length]].sort().join('|')))
  const eb = edges(rb.loop)
  const shared = [...edges(ra.loop)].filter((k) => eb.has(k))
  let best: { wall: string; len: number } | undefined
  for (const k of shared) {
    const w = f.walls.find((x) => [x.a, x.b].sort().join('|') === k)
    if (!w) continue
    const e = wallEnds(f, w)
    const L = e ? dist(e[0], e[1]) : 0
    if (!best || L > best.len) best = { wall: w.id, len: L }
  }
  return best
}

/** the room's outside wall that faces most nearly `dir` */
export function outsideWall(f: Floor, roomId: string, dir: Vec2) {
  const r = f.rooms.find((x) => x.id === roomId)
  if (!r) return undefined
  const nodes = nodeMap(f)
  const poly = roomPolygon(f, r.loop, nodes)
  let best: { wall: string; score: number } | undefined
  for (let i = 0; i < r.loop.length; i++) {
    const a = r.loop[i]
    const b = r.loop[(i + 1) % r.loop.length]
    const w = f.walls.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))
    if (!w || w.kind !== 'exterior') continue
    const pa = nodes.get(a) as Vec2
    const pb = nodes.get(b) as Vec2
    const L = dist(pa, pb)
    if (L < 1) continue
    let n = perp(norm(sub(pb, pa)))
    const mid = mul(add(pa, pb), 0.5)
    if (pointInPolygon(add(mid, mul(n, 0.05)), poly)) n = mul(n, -1)
    const score = dot(n, dir) + L * 0.01
    if (!best || score > best.score) best = { wall: w.id, score }
  }
  return best && best.score > 0.3 ? best.wall : undefined
}

const deg = (r: number) => (r * Math.PI) / 180
const rectOrPoly = (o: { rect?: z.infer<typeof Rect>; polygon?: Vec2[] }) => (o.polygon ? o.polygon.map((p) => ({ x: r3(p.x), z: r3(p.z) })) : o.rect ? rectPoly({ x: o.rect.x - o.rect.w / 2, z: o.rect.z - o.rect.d / 2 }, { x: o.rect.x + o.rect.w / 2, z: o.rect.z + o.rect.d / 2 }) : undefined)

/** the property, created from the plot size when a plain garden gets its first building or zone */
export function ensureProperty(g: Garden): Property {
  if (!g.property) g.property = emptyProperty(g.size.w, g.size.d)
  return g.property
}

/** the ground floor of the first building, making a house when there is none */
function defaultFloor(p: Property): { building: Building; floor: Floor } {
  if (!p.buildings.length) p.buildings.push(newBuilding())
  const building = p.buildings[0]
  const floor = [...building.floors].sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0]
  return { building, floor }
}

/* ------------------------------------------------------------------ apply */

/**
 * Apply ops to a garden draft (call inside `useGarden.edit`). Ids and refs: any id field may name a `ref` given to
 * an earlier op in the same batch.
 */
export function applyOps(g: Garden, ops: Op[]): OpResult[] {
  const refs = new Map<string, string>()
  const R = (id: string | undefined) => (id ? refs.get(id) ?? id : undefined)
  const results: OpResult[] = []
  for (const raw of ops) {
    const parsed = Op.safeParse(raw)
    if (!parsed.success) {
      results.push({ op: (raw as { op?: Op['op'] })?.op ?? ('?' as Op['op']), ok: false, error: `Not a valid operation: ${parsed.error.issues[0]?.message ?? 'bad shape'}` })
      continue
    }
    const op = parsed.data
    try {
      const r = applyOne(g, op, R)
      if (r.ok && r.id && 'ref' in op && op.ref) refs.set(op.ref, r.id)
      results.push(r)
    } catch (e) {
      results.push({ op: op.op, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return results
}

function applyOne(g: Garden, op: Op, R: (id: string | undefined) => string | undefined): OpResult {
  const ok = (id?: string): OpResult => ({ op: op.op, ok: true, id })
  const fail = (error: string): OpResult => ({ op: op.op, ok: false, error })
  const p = ensureProperty(g)
  switch (op.op) {
    case 'ADD_OBJECT': {
      const def = getObject(op.object)
      if (!def) return fail(`No catalogue object “${op.object}”.`)
      for (const m of Object.values(op.materials ?? {})) if (!getMaterial(m)) return fail(`No material “${m}”.`)
      let floorId = R(op.floor)
      let x = op.x
      let zz = op.z
      let rot = op.rotDeg !== undefined ? deg(op.rotDeg) : 0
      const roomId = R(op.room)
      const zoneId = R(op.zone)
      if (roomId) {
        const fl = floorOf(p, roomId)
        if (!fl) return fail(`No room “${op.room}”.`)
        floorId = fl.floor.id
        if (x === undefined || zz === undefined) {
          const spot = findSpot({ object: def.id, area: roomPoly(fl.floor, roomId), others: objectsOn(g, floorId), floor: fl.floor, size: { w: op.w, d: op.d } })
          if (!spot) return fail(`No free spot for the ${def.name} in ${fl.floor.rooms.find((r) => r.id === roomId)?.name ?? 'that room'}.`)
          x = spot.x
          zz = spot.z
          if (op.rotDeg === undefined) rot = spot.rot
        }
      } else if (zoneId) {
        const zone = p.zones.find((q) => q.id === zoneId)
        if (!zone) return fail(`No zone “${op.zone}”.`)
        if (x === undefined || zz === undefined) {
          const spot = findSpot({ object: def.id, area: zone.polygon, others: objectsOn(g, undefined), size: { w: op.w, d: op.d } })
          if (!spot) return fail(`No free spot for the ${def.name} in ${zone.name}.`)
          x = spot.x
          zz = spot.z
          if (op.rotDeg === undefined) rot = spot.rot
        }
      }
      if (x === undefined || zz === undefined) return fail('Give a position (x, z) or a room/zone to place it in.')
      if (floorId && !findFloor(p, floorId)) return fail(`No floor “${op.floor}”.`)
      // a bare position inside a house lands on its ground floor
      if (!floorId && !zoneId && def.place !== 'outdoor')
        for (const b of p.buildings) {
          const ground = b.floors.find((f) => f.level === 0)
          if (ground && roomAt(ground, { x, z: zz })) {
            floorId = ground.id
            break
          }
        }
      const it: Item = { id: uid('o'), thing: def.id, x: r3(x), z: r3(zz), rot }
      if (floorId) it.floor = floorId
      if (op.w) it.w = op.w
      if (op.d) it.d = op.d
      if (op.h) it.h = op.h
      if (op.materials) it.mats = { ...op.materials }
      if (op.color) it.color = op.color
      g.items.push(it)
      return ok(it.id)
    }
    case 'ADD_CHAIRS': {
      const table = g.items.find((i) => i.id === R(op.table))
      const tdef = table ? getObject(table.thing) : undefined
      if (!table || !tdef || !tdef.func.includes('dining-table')) return fail(`No dining table “${op.table}”.`)
      const chairId = op.object ?? (tdef.place === 'outdoor' ? 'outdoor-chair' : 'dining-chair')
      const cdef = getObject(chairId)
      if (!cdef) return fail(`No chair “${chairId}”.`)
      const spots = chairsAround(table, op.count ?? tdef.seats ?? 4, cdef.size.d)
      let first: string | undefined
      for (const s of spots) {
        const it: Item = { id: uid('o'), thing: cdef.id, x: s.x, z: s.z, rot: s.rot, ...(table.floor ? { floor: table.floor } : {}) }
        g.items.push(it)
        first ??= it.id
      }
      return ok(first)
    }
    case 'MOVE_OBJECT': {
      const it = g.items.find((i) => i.id === R(op.id))
      if (!it) return fail(`No object “${op.id}”.`)
      it.x = r3(op.x)
      it.z = r3(op.z)
      if (op.floor) {
        const f = R(op.floor)
        if (!findFloor(p, f)) return fail(`No floor “${op.floor}”.`)
        it.floor = f
      }
      return ok(it.id)
    }
    case 'ROTATE_OBJECT': {
      const it = g.items.find((i) => i.id === R(op.id))
      if (!it) return fail(`No object “${op.id}”.`)
      it.rot = deg(op.rotDeg)
      return ok(it.id)
    }
    case 'RESIZE_OBJECT': {
      const it = g.items.find((i) => i.id === R(op.id))
      if (!it) return fail(`No object “${op.id}”.`)
      if (op.w) it.w = op.w
      if (op.d) it.d = op.d
      if (op.h) it.h = op.h
      return ok(it.id)
    }
    case 'DELETE': {
      const id = R(op.id) as string
      const e = findEntity(g, id)
      if (!e) return fail(`Nothing called “${op.id}”.`)
      if (e.kind === 'item') removeItem(g, id)
      else if (e.kind === 'room') deleteRoom(e.floor, id)
      else if (e.kind === 'wall') deleteWall(e.floor, id)
      else if (e.kind === 'opening') e.floor.openings = e.floor.openings.filter((o) => o.id !== id)
      else if (e.kind === 'stair') e.floor.stairs = e.floor.stairs.filter((s) => s.id !== id)
      else if (e.kind === 'zone') p.zones = p.zones.filter((q) => q.id !== id)
      else if (e.kind === 'feature') p.features = p.features.filter((q) => q.id !== id)
      else if (e.kind === 'floor') {
        if (e.building.floors.length < 2) return fail('A building needs at least one floor; delete the building instead.')
        e.building.floors = e.building.floors.filter((f) => f.id !== id)
        g.items = g.items.filter((i) => i.floor !== id)
      } else if (e.kind === 'building') {
        const floors = new Set(e.building.floors.map((f) => f.id))
        p.buildings = p.buildings.filter((b) => b.id !== id)
        g.items = g.items.filter((i) => !i.floor || !floors.has(i.floor))
      } else return fail('That can’t be deleted on its own.')
      return ok(id)
    }
    case 'SET_MATERIAL': {
      const mat = getMaterial(op.material)
      if (!mat) return fail(`No material “${op.material}”.`)
      const id = R(op.target) as string
      const e = findEntity(g, id)
      if (!e) return fail(`Nothing called “${op.target}”.`)
      switch (e.kind) {
        case 'room': {
          const r = e.floor.rooms.find((x) => x.id === id)
          if (!r) return fail('No such room.')
          const slot = op.slot ?? 'floor'
          if (slot !== 'floor' && slot !== 'wall' && slot !== 'ceiling') return fail('A room’s slots are floor, wall and ceiling.')
          r[slot] = mat.id
          if (slot === 'wall') r.paint = undefined
          return ok(id)
        }
        case 'wall': {
          const w = e.floor.walls.find((x) => x.id === id)
          if (!w) return fail('No such wall.')
          if (op.slot !== 'outer') w.inner = mat.id
          if (op.slot !== 'inner') w.outer = mat.id
          return ok(id)
        }
        case 'building': {
          const slot = op.slot ?? 'facade'
          if (slot === 'roof') e.building.roof.mat = mat.id
          else if (slot === 'trim') e.building.trim = mat.id
          else e.building.facade = mat.id
          return ok(id)
        }
        case 'zone':
          e.zone.surface = mat.id
          return ok(id)
        case 'feature':
          e.feature.mat = mat.id
          return ok(id)
        case 'opening': {
          const o = e.floor.openings.find((x) => x.id === id)
          if (o) o.mat = mat.id
          return ok(id)
        }
        case 'stair': {
          const s = e.floor.stairs.find((x) => x.id === id)
          if (s) s.mat = mat.id
          return ok(id)
        }
        case 'item': {
          const def = getObject(e.item.thing)
          if (!def) return fail('Only design objects have material slots.')
          const slot = op.slot ?? Object.keys(def.slots)[0]
          if (!slot || !(slot in def.slots)) return fail(`The ${def.name} has slots: ${Object.keys(def.slots).join(', ') || 'none'}.`)
          e.item.mats = { ...(e.item.mats ?? {}), [slot]: mat.id }
          return ok(id)
        }
        default:
          return fail('That has no material.')
      }
    }
    case 'SET_COLOR': {
      const id = R(op.target) as string
      const e = findEntity(g, id)
      if (!e) return fail(`Nothing called “${op.target}”.`)
      if (e.kind === 'room') {
        const r = e.floor.rooms.find((x) => x.id === id)
        if (r) r.paint = op.color
        return ok(id)
      }
      if (e.kind === 'item') {
        e.item.color = op.color
        return ok(id)
      }
      return fail('Only rooms (wall paint) and objects take a colour.')
    }
    case 'CREATE_ROOM': {
      if (!getRoomType(op.type)) return fail(`No room type “${op.type}”.`)
      const poly = rectOrPoly(op)
      if (!poly) return fail('Give the room a rect or a polygon.')
      const fl = op.floor ? findFloor(p, R(op.floor)) : defaultFloor(p)
      if (!fl) return fail(`No floor “${op.floor}”.`)
      const id = drawRoom(fl.floor, poly, { type: op.type, name: op.name ?? getRoomType(op.type)?.name })
      if (!id) return fail('That room is too small to draw.')
      return ok(id)
    }
    case 'RESIZE_ROOM': {
      const id = R(op.room) as string
      const fl = floorOf(p, id)
      if (!fl || !fl.floor.rooms.some((r) => r.id === id)) return fail(`No room “${op.room}”.`)
      setRoomSize(fl.floor, id, op.w, op.d)
      return ok(id)
    }
    case 'SET_ROOM_TYPE': {
      const id = R(op.room) as string
      const fl = floorOf(p, id)
      const r = fl?.floor.rooms.find((x) => x.id === id)
      if (!r) return fail(`No room “${op.room}”.`)
      if (!getRoomType(op.type)) return fail(`No room type “${op.type}”.`)
      r.type = op.type
      return ok(id)
    }
    case 'RENAME': {
      const id = R(op.id) as string
      const e = findEntity(g, id)
      if (!e) return fail(`Nothing called “${op.id}”.`)
      if (e.kind === 'item') e.item.label = op.name
      else if (e.kind === 'room') {
        const r = e.floor.rooms.find((x) => x.id === id)
        if (r) r.name = op.name
      } else if (e.kind === 'floor') e.floor.name = op.name
      else if (e.kind === 'building') e.building.name = op.name
      else if (e.kind === 'zone') e.zone.name = op.name
      else if (e.kind === 'feature') e.feature.name = op.name
      else return fail('That has no name.')
      return ok(id)
    }
    case 'MOVE_WALL': {
      const id = R(op.wall) as string
      const fl = floorOf(p, id)
      if (!fl || !fl.floor.walls.some((w) => w.id === id)) return fail(`No wall “${op.wall}”.`)
      moveWall(fl.floor, id, op.offset)
      return ok(id)
    }
    case 'ADD_WALL': {
      const fl = op.floor ? findFloor(p, R(op.floor)) : defaultFloor(p)
      if (!fl) return fail(`No floor “${op.floor}”.`)
      const ids = addWall(fl.floor, op.from, op.to, { kind: op.kind })
      if (ids.length < 2) return fail('That wall is too short.')
      return ok()
    }
    case 'SPLIT_ROOM': {
      const id = R(op.room) as string
      const fl = floorOf(p, id)
      if (!fl) return fail(`No room “${op.room}”.`)
      const r = splitRoom(fl.floor, id, op.from, op.to)
      return 'error' in r ? fail(r.error) : ok(r.id)
    }
    case 'MERGE_ROOMS': {
      const a = R(op.a) as string
      const fl = floorOf(p, a)
      if (!fl) return fail(`No room “${op.a}”.`)
      const err = mergeRooms(fl.floor, a, R(op.b) as string)
      return err ? fail(err) : ok(a)
    }
    case 'ADD_OPENING': {
      let wallId = R(op.wall)
      let fl = wallId ? floorOf(p, wallId) : undefined
      if (!wallId && op.rooms) {
        const [a, b] = op.rooms.map((x) => R(x) as string)
        fl = floorOf(p, a)
        if (!fl) return fail(`No room “${op.rooms[0]}”.`)
        wallId = sharedWall(fl.floor, a, b)?.wall
        if (!wallId) return fail('Those rooms don’t share a wall.')
      }
      if (!wallId && op.room) {
        const rid = R(op.room) as string
        fl = floorOf(p, rid)
        if (!fl) return fail(`No room “${op.room}”.`)
        wallId = outsideWall(fl.floor, rid, compass(p, op.side ?? 'south'))
        if (!wallId) return fail(`That room has no outside wall facing ${op.side ?? 'south'}.`)
      }
      if (!wallId || !fl) return fail('Say which wall: a wall id, two rooms, or a room and a side.')
      const d = OPENING_DEFAULTS[op.kind]
      const r = addOpening(fl.floor, wallId, op.t ?? 0.5, op.kind, { w: op.w ?? d.w, h: op.h, sill: op.sill })
      return 'error' in r ? fail(r.error) : ok(r.id)
    }
    case 'ADD_FLOOR': {
      const b = op.building ? p.buildings.find((x) => x.id === R(op.building)) : p.buildings[0]
      if (!b) return fail('There is no building to add a floor to.')
      return ok(addFloorAbove(b).id)
    }
    case 'ADD_BUILDING': {
      const b = newBuilding(op.name ?? (p.buildings.length ? `Building ${p.buildings.length + 1}` : 'House'))
      p.buildings.push(b)
      return ok(b.id)
    }
    case 'CREATE_ZONE': {
      const zt = getZoneType(op.type)
      if (!zt) return fail(`No zone type “${op.type}”.`)
      const poly = rectOrPoly(op)
      if (!poly || area(poly) < 0.25) return fail('Give the zone a rect or polygon (at least 0.5 × 0.5 m).')
      if (op.surface && !getMaterial(op.surface)) return fail(`No material “${op.surface}”.`)
      const id = uid('z')
      p.zones.push({ id, name: op.name ?? zt.name, type: zt.id, polygon: poly, surface: op.surface ?? zt.surface, elevation: op.elevation ?? (zt.id === 'deck' ? 0.15 : 0) })
      return ok(id)
    }
    case 'SET_SHAPE': {
      const id = R(op.id) as string
      const poly = rectOrPoly(op)
      if (!poly) return fail('Give a rect or polygon.')
      const zone = p.zones.find((q) => q.id === id)
      if (zone) {
        zone.polygon = poly
        return ok(id)
      }
      const f = p.features.find((q) => q.id === id)
      if (f) {
        f.points = poly
        f.closed = true
        return ok(id)
      }
      return fail(`No zone or feature “${op.id}”.`)
    }
    case 'ADD_FEATURE': {
      if (op.material && !getMaterial(op.material)) return fail(`No material “${op.material}”.`)
      const closedKinds = ['pool', 'spa', 'pond', 'driveway', 'deck']
      const id = uid('x')
      const water = op.kind === 'pool' || op.kind === 'spa' || op.kind === 'pond'
      p.features.push({
        id,
        kind: op.kind,
        name: op.name,
        points: op.points.map((q) => ({ x: r3(q.x), z: r3(q.z) })),
        closed: op.closed ?? closedKinds.includes(op.kind),
        width: op.width ?? (op.kind === 'driveway' ? 3 : op.kind === 'hedge' ? 0.8 : op.kind === 'fence' || op.kind === 'wall' ? 0.08 : 1.2),
        height: op.height ?? (op.kind === 'fence' ? 1.8 : op.kind === 'wall' ? 1.5 : op.kind === 'hedge' ? 1.5 : 0),
        depth: op.depth ?? (water ? (op.kind === 'spa' ? 0.9 : op.kind === 'pond' ? 0.6 : 1.5) : undefined),
        mat: op.material,
        gates: [],
      })
      return ok(id)
    }
    case 'ADD_PLANT': {
      const lp = getLandscapePlant(op.plant)
      const crop = lp ? undefined : getPlant(op.plant)
      if (!lp && !crop) return fail(`No plant “${op.plant}”.`)
      const n = op.count ?? 1
      const pts: Vec2[] = []
      if (op.x !== undefined && op.z !== undefined && n === 1) pts.push({ x: op.x, z: op.z })
      else {
        const zone = op.zone ? p.zones.find((q) => q.id === R(op.zone)) : undefined
        const poly = zone?.polygon ?? (op.x !== undefined && op.z !== undefined ? rectPoly({ x: op.x - 1, z: op.z - 1 }, { x: op.x + 1, z: op.z + 1 }) : undefined)
        if (!poly) return fail('Give a position or a zone for the plants.')
        const spacing = lp ? Math.max(0.25, Math.min(lp.spread, 8)) : Math.max(0.2, (crop?.spacingCm ?? 30) / 100)
        const bb = bbox(poly)
        const taken = g.items.filter((i) => !i.parent && !i.floor).map((i) => ({ x: i.x, z: i.z }))
        for (let zz = bb.minZ + spacing / 2; zz <= bb.maxZ && pts.length < n; zz += spacing)
          for (let x = bb.minX + spacing / 2; x <= bb.maxX && pts.length < n; x += spacing) {
            const q = { x: r3(x), z: r3(zz) }
            if (pointInPolygon(q, poly) && !taken.some((t) => dist(t, q) < spacing * 0.6)) pts.push(q)
          }
        if (!pts.length) return fail('No room for those plants there.')
      }
      const planted = new Date().toISOString()
      let first: string | undefined
      for (const q of pts) {
        const it: Item = lp ? { id: uid('p'), thing: lp.id, x: q.x, z: q.z, rot: Math.random() * 6.28 } : { id: uid('p'), thing: 'plant', plantId: crop?.id, plantedAt: planted, x: q.x, z: q.z, rot: Math.random() * 6.28 }
        g.items.push(it)
        first ??= it.id
      }
      return ok(first)
    }
    case 'SET_STYLE': {
      if (!getStyle(op.style)) return fail(`No style “${op.style}”.`)
      p.style = op.style
      if (op.apply !== false) restyle(g, op.style)
      return ok()
    }
    case 'SET_ROOF': {
      const b = op.building ? p.buildings.find((x) => x.id === R(op.building)) : p.buildings[0]
      if (!b) return fail('There is no building.')
      if (op.material && !getMaterial(op.material)) return fail(`No material “${op.material}”.`)
      if (op.kind) b.roof.kind = op.kind
      if (op.pitch !== undefined) b.roof.pitch = op.pitch
      if (op.overhang !== undefined) b.roof.overhang = op.overhang
      if (op.material) b.roof.mat = op.material
      return ok(b.id)
    }
    case 'SET_BRIEF':
      p.brief = op.brief
      return ok()
  }
}

/** one plain line per op, for the assistant's preview */
export function describeOp(g: Pick<Garden, 'items' | 'property'>, op: Op): string {
  const n = (id?: string) => (id ? entityName(g, id) : '')
  switch (op.op) {
    case 'ADD_OBJECT':
      return `Add ${getObject(op.object)?.name ?? op.object}${op.room ? ` to ${n(op.room)}` : op.zone ? ` to ${n(op.zone)}` : ''}`
    case 'ADD_CHAIRS':
      return `Set ${op.count ?? 'chairs'}${op.count ? ' chairs' : ''} around ${n(op.table)}`
    case 'MOVE_OBJECT':
      return `Move ${n(op.id)}`
    case 'ROTATE_OBJECT':
      return `Turn ${n(op.id)} to ${Math.round(op.rotDeg)}°`
    case 'RESIZE_OBJECT':
      return `Resize ${n(op.id)}`
    case 'DELETE':
      return `Remove ${n(op.id)}`
    case 'SET_MATERIAL':
      return `${n(op.target)}${op.slot ? ` ${op.slot}` : ''} → ${getMaterial(op.material)?.name ?? op.material}`
    case 'SET_COLOR':
      return `${n(op.target)} colour → ${op.color}`
    case 'CREATE_ROOM':
      return `New ${getRoomType(op.type)?.name.toLowerCase() ?? 'room'}${op.rect ? ` ${op.rect.w} × ${op.rect.d} m` : ''}`
    case 'RESIZE_ROOM':
      return `${n(op.room)} → ${op.w} × ${op.d} m`
    case 'SET_ROOM_TYPE':
      return `${n(op.room)} becomes a ${getRoomType(op.type)?.name.toLowerCase() ?? op.type}`
    case 'RENAME':
      return `Rename ${n(op.id)} “${op.name}”`
    case 'MOVE_WALL':
      return `Move a wall ${Math.abs(op.offset).toFixed(2)} m`
    case 'ADD_WALL':
      return 'New wall'
    case 'SPLIT_ROOM':
      return `Divide ${n(op.room)}`
    case 'MERGE_ROOMS':
      return `Open ${n(op.a)} into ${n(op.b)}`
    case 'ADD_OPENING':
      return `Add a ${op.kind.replace('-', ' ')}${op.rooms ? ` between ${n(op.rooms[0])} and ${n(op.rooms[1])}` : op.room ? ` on the ${op.side ?? 'south'} side of ${n(op.room)}` : ''}`
    case 'ADD_FLOOR':
      return 'Add a floor'
    case 'ADD_BUILDING':
      return `New building${op.name ? ` “${op.name}”` : ''}`
    case 'CREATE_ZONE':
      return `New ${getZoneType(op.type)?.name.toLowerCase() ?? 'zone'}${op.rect ? ` ${op.rect.w} × ${op.rect.d} m` : ''}`
    case 'SET_SHAPE':
      return `Reshape ${n(op.id)}`
    case 'ADD_FEATURE':
      return `Add ${op.kind}${op.name ? ` “${op.name}”` : ''}`
    case 'ADD_PLANT':
      return `Plant ${op.count && op.count > 1 ? `${op.count} × ` : ''}${getLandscapePlant(op.plant)?.common ?? getPlant(op.plant)?.common ?? op.plant}${op.zone ? ` in ${n(op.zone)}` : ''}`
    case 'SET_STYLE':
      return `Style → ${getStyle(op.style)?.name ?? op.style}`
    case 'SET_ROOF':
      return `Roof${op.kind ? ` → ${op.kind}` : ''}${op.material ? ` in ${getMaterial(op.material)?.name ?? op.material}` : ''}`
    case 'SET_BRIEF':
      return 'Update the brief'
  }
}

/** ids an op touches (for highlighting a preview) */
export function opTargets(op: Op): string[] {
  const o = op as Record<string, unknown>
  return ['id', 'target', 'room', 'wall', 'a', 'b', 'zone', 'building', 'table'].map((k) => o[k]).filter((x): x is string => typeof x === 'string')
}

