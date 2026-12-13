/**
 * Edits to a building's wall graph. Every function mutates a draft (call inside `useGarden.edit`) and keeps the
 * graph consistent: walls meet at shared nodes, a point dropped on a wall splits it, rooms are loops of nodes, and
 * openings stay on their wall (re-parented with a new `t` when a wall splits).
 *
 * Coordinates are lot space (metres). Functions that can fail return a plain-English reason instead of throwing.
 */
import { uid } from '@/model/garden'
import type { Building, Floor, Opening, OpeningKind, Property, RoomShape, Vec2, Wall, WallKind } from '@/model/property'
import { wallThickness } from '@/model/property'
import {
  area,
  bbox,
  centroid,
  closestOnSegment,
  dist,
  EPS,
  JOIN_TOL,
  nodeMap,
  pointInPolygon,
  projectT,
  r3,
  roomPolygon,
  segmentIntersection,
  signedArea,
  wallEnds,
} from './geom'

/* ------------------------------------------------------------------ lookups */

export function findBuilding(p: Property, id: string): Building | undefined {
  return p.buildings.find((b) => b.id === id)
}

/** the floor with this id anywhere in the property, with its building */
export function findFloor(p: Property | undefined, floorId: string | undefined): { building: Building; floor: Floor } | undefined {
  if (!p || !floorId) return undefined
  for (const building of p.buildings) {
    const floor = building.floors.find((f) => f.id === floorId)
    if (floor) return { building, floor }
  }
  return undefined
}

/** which floor holds an entity (wall, room, opening, node, stair) */
export function floorOf(p: Property | undefined, entityId: string): { building: Building; floor: Floor } | undefined {
  if (!p) return undefined
  for (const building of p.buildings)
    for (const floor of building.floors)
      if (
        floor.walls.some((w) => w.id === entityId) ||
        floor.rooms.some((r) => r.id === entityId) ||
        floor.openings.some((o) => o.id === entityId) ||
        floor.nodes.some((n) => n.id === entityId) ||
        floor.stairs.some((s) => s.id === entityId) ||
        floor.balconies.some((s) => s.id === entityId)
      )
        return { building, floor }
  return undefined
}

/** the room on a floor that contains a point (the smallest one, if rooms overlap) */
export function roomAt(f: Floor, p: Vec2): RoomShape | undefined {
  const nodes = nodeMap(f)
  let best: RoomShape | undefined
  let bestA = Infinity
  for (const r of f.rooms) {
    const poly = roomPolygon(f, r.loop, nodes)
    if (poly.length < 3 || !pointInPolygon(p, poly)) continue
    const a = area(poly)
    if (a < bestA) {
      bestA = a
      best = r
    }
  }
  return best
}

/** the wall nearest a point, within `maxD` */
export function nearestWall(f: Floor, p: Vec2, maxD = 0.5): { wall: Wall; t: number; d: number; point: Vec2 } | undefined {
  const nodes = nodeMap(f)
  let best: { wall: Wall; t: number; d: number; point: Vec2 } | undefined
  for (const w of f.walls) {
    const e = wallEnds(f, w, nodes)
    if (!e) continue
    const c = closestOnSegment(p, e[0], e[1])
    if (c.d <= maxD && (!best || c.d < best.d)) best = { wall: w, t: c.t, d: c.d, point: c.point }
  }
  return best
}

/* ------------------------------------------------------------------ nodes */

function nodeNear(f: Floor, p: Vec2, tol = JOIN_TOL) {
  let best: Floor['nodes'][number] | undefined
  let bd = tol
  for (const n of f.nodes) {
    const d = dist(n, p)
    if (d <= bd) {
      bd = d
      best = n
    }
  }
  return best
}

function newNode(f: Floor, p: Vec2): string {
  const id = uid('n')
  f.nodes.push({ id, x: r3(p.x), z: r3(p.z) })
  return id
}

/**
 * Split a wall at a point on it: the wall keeps a→new, a copy takes new→b. Openings move to whichever half holds
 * their centre, and every room loop that walks a↔b gets the new node in between.
 */
export function splitWall(f: Floor, wallId: string, p: Vec2): string | undefined {
  const w = f.walls.find((x) => x.id === wallId)
  if (!w) return undefined
  const e = wallEnds(f, w)
  if (!e) return undefined
  const [a, b] = e
  const L = dist(a, b)
  const t = projectT(p, a, b)
  if (t * L < JOIN_TOL) return w.a
  if ((1 - t) * L < JOIN_TOL) return w.b
  const n = newNode(f, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
  const second: Wall = { ...w, id: uid('w'), a: n, b: w.b }
  const oldB = w.b
  w.b = n
  f.walls.push(second)
  for (const o of f.openings) {
    if (o.wall !== w.id) continue
    if (o.t <= t) o.t = r3(o.t / t)
    else {
      o.wall = second.id
      o.t = r3((o.t - t) / (1 - t))
    }
  }
  for (const r of f.rooms) insertBetween(r.loop, w.a, oldB, n)
  return n
}

/** in a loop, put `n` between consecutive `a` and `b` (either order) */
function insertBetween(loop: string[], a: string, b: string, n: string) {
  for (let i = 0; i < loop.length; i++) {
    const x = loop[i]
    const y = loop[(i + 1) % loop.length]
    if ((x === a && y === b) || (x === b && y === a)) {
      loop.splice(i + 1, 0, n)
      return
    }
  }
}

/** an existing node at p, a split of the wall p lies on, or a new free node */
export function nodeAt(f: Floor, p: Vec2): string {
  const near = nodeNear(f, p)
  if (near) return near.id
  const nodes = nodeMap(f)
  for (const w of f.walls) {
    const e = wallEnds(f, w, nodes)
    if (!e) continue
    const c = closestOnSegment(p, e[0], e[1])
    if (c.d <= JOIN_TOL && c.t > 0 && c.t < 1) return splitWall(f, w.id, c.point) ?? newNode(f, p)
  }
  return newNode(f, p)
}

const wallBetween = (f: Floor, a: string, b: string) => f.walls.find((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))

/* ------------------------------------------------------------------ walls */

/**
 * Draw a wall from p to q. Existing nodes on the line are reused, walls it crosses are split at the crossing, and
 * the line becomes one wall per stretch between joints. Returns the node ids along the line (p … q).
 */
export function addWall(f: Floor, p: Vec2, q: Vec2, opts: { kind?: WallKind; thickness?: number; height?: number } = {}): string[] {
  if (dist(p, q) < JOIN_TOL * 2) return []
  // split walls crossing the new line first, so their nodes are on it
  const crossings: Vec2[] = []
  const nodes = nodeMap(f)
  for (const w of [...f.walls]) {
    const e = wallEnds(f, w, nodes)
    if (!e) continue
    const hit = segmentIntersection(p, q, e[0], e[1])
    if (!hit) continue
    // touching at an end of either segment is handled by nodeAt below
    const L = dist(e[0], e[1])
    if (hit.u * L > JOIN_TOL && (1 - hit.u) * L > JOIN_TOL) crossings.push(hit.point)
  }
  const ids = [nodeAt(f, p), ...crossings.map((c) => nodeAt(f, c)), nodeAt(f, q)]
  // every node lying on the line (from earlier walls, collinear overlaps) joins the chain
  const P = f.nodes.find((n) => n.id === ids[0]) as Vec2
  const Q = f.nodes.find((n) => n.id === ids[ids.length - 1]) as Vec2
  const L = dist(P, Q)
  const on = new Map<string, number>()
  for (const n of f.nodes) {
    const c = closestOnSegment(n, P, Q)
    if (c.d <= JOIN_TOL) on.set(n.id, c.t * L)
  }
  for (const id of ids) if (!on.has(id)) on.set(id, projectT(f.nodes.find((n) => n.id === id) as Vec2, P, Q) * L)
  const chain = [...on.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id)
  const dedup = chain.filter((id, i) => i === 0 || id !== chain[i - 1])
  for (let i = 0; i < dedup.length - 1; i++) {
    const a = dedup[i]
    const b = dedup[i + 1]
    if (wallBetween(f, a, b)) continue
    f.walls.push({ id: uid('w'), a, b, kind: opts.kind ?? 'interior', ...(opts.thickness ? { thickness: opts.thickness } : {}), ...(opts.height ? { height: opts.height } : {}) })
  }
  return dedup
}

/** move one joint: every wall and room meeting there follows */
export function moveNode(f: Floor, nodeId: string, p: Vec2) {
  const n = f.nodes.find((x) => x.id === nodeId)
  if (!n) return
  n.x = r3(p.x)
  n.z = r3(p.z)
}

/** slide a wall sideways by `offset` metres along its normal (both of its nodes move) */
export function moveWall(f: Floor, wallId: string, offset: number) {
  const w = f.walls.find((x) => x.id === wallId)
  if (!w) return
  const e = wallEnds(f, w)
  if (!e) return
  const [a, b] = e
  const L = dist(a, b)
  if (L < EPS) return
  const nx = -(b.z - a.z) / L
  const nz = (b.x - a.x) / L
  for (const id of [w.a, w.b]) {
    const n = f.nodes.find((x) => x.id === id)
    if (n) {
      n.x = r3(n.x + nx * offset)
      n.z = r3(n.z + nz * offset)
    }
  }
}

/** delete a wall; rooms that used it lose their boundary and are merged or dropped by the caller */
export function deleteWall(f: Floor, wallId: string) {
  const w = f.walls.find((x) => x.id === wallId)
  if (!w) return
  // two rooms either side merge into one (the open-plan move)
  const sides = f.rooms.filter((r) => hasEdge(r.loop, w.a, w.b))
  if (sides.length === 2) {
    mergeRooms(f, sides[0].id, sides[1].id)
    return
  }
  f.walls = f.walls.filter((x) => x.id !== wallId)
  f.openings = f.openings.filter((o) => o.wall !== wallId)
  for (const r of sides) f.rooms = f.rooms.filter((x) => x.id !== r.id)
  cleanup(f)
}

const hasEdge = (loop: string[], a: string, b: string) => loop.some((x, i) => {
  const y = loop[(i + 1) % loop.length]
  return (x === a && y === b) || (x === b && y === a)
})

/* ------------------------------------------------------------------ rooms */

/** the nodes along the closed polygon, including joints that lie on its edges, in order */
function perimeterChain(f: Floor, poly: Vec2[]): string[] {
  const out: string[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const L = dist(a, b)
    const on: [string, number][] = []
    for (const n of f.nodes) {
      const c = closestOnSegment(n, a, b)
      if (c.d <= JOIN_TOL && c.t * L < L - JOIN_TOL) on.push([n.id, c.t * L])
    }
    on.sort((x, y) => x[1] - y[1])
    for (const [id] of on) if (out[out.length - 1] !== id) out.push(id)
  }
  if (out.length > 1 && out[0] === out[out.length - 1]) out.pop()
  return out
}

/**
 * Draw a room from a polygon: walls along every edge (sharing and splitting what is already there), and a room
 * whose loop walks every joint on its boundary. Returns the new room id.
 */
export function drawRoom(f: Floor, polygon: Vec2[], opts: { type?: string; name?: string } = {}): string | undefined {
  if (polygon.length < 3 || area(polygon) < 0.25) return undefined
  // keep loops clockwise on the plan so edge directions compare between rooms
  const poly = signedArea(polygon) < 0 ? [...polygon].reverse() : polygon
  for (let i = 0; i < poly.length; i++) addWall(f, poly[i], poly[(i + 1) % poly.length])
  const loop = perimeterChain(f, poly)
  if (loop.length < 3) return undefined
  const id = uid('r')
  f.rooms.push({ id, name: opts.name ?? 'Room', type: opts.type ?? 'living', loop })
  classifyWalls(f)
  return id
}

/** the rooms of a floor as polygons */
export function roomPolygons(f: Floor) {
  const nodes = nodeMap(f)
  return f.rooms.map((r) => ({ room: r, poly: roomPolygon(f, r.loop, nodes) }))
}

/** room area in m² */
export function roomArea(f: Floor, roomId: string): number {
  const r = f.rooms.find((x) => x.id === roomId)
  return r ? area(roomPolygon(f, r.loop)) : 0
}

/**
 * Resize a room to `w` × `d` metres by stretching its joints away from its north-west corner (the bounding box's
 * min corner). Neighbouring rooms that share those joints stretch with it, like moving the wall in a plan.
 */
export function setRoomSize(f: Floor, roomId: string, w: number, d: number, anchor: 'min' | 'center' = 'min') {
  const r = f.rooms.find((x) => x.id === roomId)
  if (!r || w <= 0 || d <= 0) return
  const poly = roomPolygon(f, r.loop)
  const b = bbox(poly)
  if (b.w < EPS || b.d < EPS) return
  const ox = anchor === 'min' ? b.minX : b.cx
  const oz = anchor === 'min' ? b.minZ : b.cz
  const sx = w / b.w
  const sz = d / b.d
  // nodes on the room's far edges move; nodes of other rooms beyond the far edge shift with them
  const moved = new Set(r.loop)
  const shiftX = (w - b.w) * (anchor === 'min' ? 1 : 0.5)
  const shiftZ = (d - b.d) * (anchor === 'min' ? 1 : 0.5)
  for (const n of f.nodes) {
    if (moved.has(n.id)) {
      n.x = r3(ox + (n.x - ox) * sx)
      n.z = r3(oz + (n.z - oz) * sz)
    } else {
      // keep the rest of the house attached: anything past the room's far edge moves by the same amount
      if (n.x > b.maxX - JOIN_TOL) n.x = r3(n.x + shiftX)
      else if (anchor === 'center' && n.x < b.minX + JOIN_TOL) n.x = r3(n.x - shiftX)
      if (n.z > b.maxZ - JOIN_TOL) n.z = r3(n.z + shiftZ)
      else if (anchor === 'center' && n.z < b.minZ + JOIN_TOL) n.z = r3(n.z - shiftZ)
    }
  }
}

/**
 * Split a room with a wall from p to q (both on its boundary). The room keeps the half containing its first
 * joint; the other half becomes a new room of the same type. Returns the new room id or a reason.
 */
export function splitRoom(f: Floor, roomId: string, p: Vec2, q: Vec2): { id: string } | { error: string } {
  const r = f.rooms.find((x) => x.id === roomId)
  if (!r) return { error: 'No such room.' }
  const ids = addWall(f, p, q)
  if (ids.length < 2) return { error: 'The dividing wall is too short.' }
  const a = ids[0]
  const b = ids[ids.length - 1]
  const ia = r.loop.indexOf(a)
  const ib = r.loop.indexOf(b)
  if (ia < 0 || ib < 0) return { error: 'Start and end the dividing wall on the room’s walls.' }
  const walk = (from: number, to: number) => {
    const out: string[] = []
    for (let i = from; ; i = (i + 1) % r.loop.length) {
      out.push(r.loop[i])
      if (i === to) break
    }
    return out
  }
  const inner = ids.slice(1, -1)
  const loop1 = [...walk(ia, ib), ...[...inner].reverse()]
  const loop2 = [...walk(ib, ia), ...inner]
  if (loop1.length < 3 || loop2.length < 3) return { error: 'That wall does not cut the room in two.' }
  r.loop = loop1
  const id = uid('r')
  f.rooms.push({ ...r, id, name: `${r.name} 2`, loop: loop2 })
  classifyWalls(f)
  return { id }
}

/**
 * Merge two rooms that share walls: the shared walls go, and the first room takes the joined outline (open plan).
 */
export function mergeRooms(f: Floor, aId: string, bId: string): string | undefined {
  const A = f.rooms.find((x) => x.id === aId)
  const B = f.rooms.find((x) => x.id === bId)
  if (!A || !B || A === B) return 'Pick two different rooms.'
  const nodes = nodeMap(f)
  const orient = (loop: string[]) => (signedArea(roomPolygon(f, loop, nodes)) < 0 ? [...loop].reverse() : loop)
  const edges = (loop: string[]) => loop.map((x, i) => [x, loop[(i + 1) % loop.length]] as [string, string])
  const ea = edges(orient(A.loop))
  const eb = edges(orient(B.loop))
  const key = (x: string, y: string) => `${x}>${y}`
  const sa = new Set(ea.map(([x, y]) => key(x, y)))
  const sb = new Set(eb.map(([x, y]) => key(x, y)))
  const shared = ea.filter(([x, y]) => sb.has(key(y, x)))
  if (!shared.length) return 'Those rooms do not share a wall.'
  const keep = [...ea.filter(([x, y]) => !sb.has(key(y, x))), ...eb.filter(([x, y]) => !sa.has(key(y, x)))]
  // chain the remaining edges into one loop
  const next = new Map(keep.map(([x, y]) => [x, y]))
  const start = keep[0][0]
  const loop = [start]
  for (let cur = next.get(start); cur && cur !== start && loop.length <= keep.length; cur = next.get(cur)) loop.push(cur)
  if (loop.length !== keep.length) return 'Those rooms only touch at a corner.'
  for (const [x, y] of shared) {
    const w = wallBetween(f, x, y)
    if (w) {
      f.walls = f.walls.filter((z) => z.id !== w.id)
      f.openings = f.openings.filter((o) => o.wall !== w.id)
    }
  }
  A.loop = loop
  f.rooms = f.rooms.filter((x) => x.id !== B.id)
  cleanup(f)
  classifyWalls(f)
  return undefined
}

/** delete a room and the walls only it used */
export function deleteRoom(f: Floor, roomId: string) {
  const r = f.rooms.find((x) => x.id === roomId)
  if (!r) return
  f.rooms = f.rooms.filter((x) => x.id !== roomId)
  const used = new Set<string>()
  for (const o of f.rooms) for (let i = 0; i < o.loop.length; i++) used.add([o.loop[i], o.loop[(i + 1) % o.loop.length]].sort().join('|'))
  const mine = new Set(r.loop.map((x, i) => [x, r.loop[(i + 1) % r.loop.length]].sort().join('|')))
  const drop = new Set(f.walls.filter((w) => {
    const k = [w.a, w.b].sort().join('|')
    return mine.has(k) && !used.has(k)
  }).map((w) => w.id))
  f.walls = f.walls.filter((w) => !drop.has(w.id))
  f.openings = f.openings.filter((o) => !drop.has(o.wall))
  cleanup(f)
  classifyWalls(f)
}

/** drop nodes nothing uses and openings whose wall is gone; heal nodes left in the middle of a straight run */
export function cleanup(f: Floor) {
  const wallIds = new Set(f.walls.map((w) => w.id))
  f.openings = f.openings.filter((o) => wallIds.has(o.wall))
  const used = new Set<string>()
  for (const w of f.walls) {
    used.add(w.a)
    used.add(w.b)
  }
  for (const r of f.rooms) for (const n of r.loop) used.add(n)
  f.nodes = f.nodes.filter((n) => used.has(n.id))
  // a room loop may still name a node whose walls were removed (merge): drop it when it is collinear
  const nodes = nodeMap(f)
  for (const r of f.rooms) {
    r.loop = r.loop.filter((id, i, loop) => {
      const deg = f.walls.filter((w) => w.a === id || w.b === id).length
      if (deg > 0) return true
      const p = nodes.get(loop[(i - 1 + loop.length) % loop.length])
      const n = nodes.get(id)
      const q = nodes.get(loop[(i + 1) % loop.length])
      return !(p && n && q && closestOnSegment(n, p, q).d < JOIN_TOL)
    })
  }
}

/* ------------------------------------------------------------------ wall kinds and outlines */

/**
 * Mark walls on the outline of the floor's rooms 'exterior' and the rest 'interior' (half walls and railings are
 * the user's choice and stay). Exterior walls are thicker.
 */
export function classifyWalls(f: Floor) {
  const count = new Map<string, number>()
  for (const r of f.rooms)
    for (let i = 0; i < r.loop.length; i++) {
      const k = [r.loop[i], r.loop[(i + 1) % r.loop.length]].sort().join('|')
      count.set(k, (count.get(k) ?? 0) + 1)
    }
  for (const w of f.walls) {
    if (w.kind === 'half' || w.kind === 'railing') continue
    const c = count.get([w.a, w.b].sort().join('|')) ?? 0
    w.kind = c >= 2 ? 'interior' : 'exterior'
  }
}

/** the outline(s) of all rooms on a floor: edges used by exactly one room, chained into loops */
export function footprint(f: Floor): Vec2[][] {
  const nodes = nodeMap(f)
  const dir = new Map<string, [string, string]>()
  const count = new Map<string, number>()
  for (const r of f.rooms) {
    const loop = signedArea(roomPolygon(f, r.loop, nodes)) < 0 ? [...r.loop].reverse() : r.loop
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]
      const b = loop[(i + 1) % loop.length]
      const k = [a, b].sort().join('|')
      count.set(k, (count.get(k) ?? 0) + 1)
      dir.set(k, [a, b])
    }
  }
  const next = new Map<string, string>()
  for (const [k, c] of count) if (c === 1) {
    const [a, b] = dir.get(k) as [string, string]
    next.set(a, b)
  }
  const loops: Vec2[][] = []
  const seen = new Set<string>()
  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const ids: string[] = []
    for (let cur: string | undefined = start; cur && !seen.has(cur); cur = next.get(cur)) {
      seen.add(cur)
      ids.push(cur)
    }
    const poly = roomPolygon(f, ids, nodes)
    if (poly.length >= 3) loops.push(poly)
  }
  return loops
}

/** every exterior outline of a building's ground floor (for roofs, setbacks, tree distances) */
export function buildingFootprint(b: Building): Vec2[][] {
  const ground = [...b.floors].sort((x, y) => Math.abs(x.level) - Math.abs(y.level))[0]
  return ground ? footprint(ground) : []
}

/* ------------------------------------------------------------------ openings */

export const OPENING_DEFAULTS: Record<OpeningKind, { w: number; h: number; sill: number }> = {
  door: { w: 0.9, h: 2.1, sill: 0 },
  'double-door': { w: 1.6, h: 2.1, sill: 0 },
  sliding: { w: 2.4, h: 2.2, sill: 0 },
  window: { w: 1.2, h: 1.2, sill: 0.9 },
  opening: { w: 1.2, h: 2.2, sill: 0 },
  garage: { w: 2.6, h: 2.2, sill: 0 },
}

/** clamp an opening's centre so it fits the wall with a little return each side; reason if it can't fit */
function fitOnWall(f: Floor, wallId: string, t: number, w: number, ignore?: string): { t: number } | { error: string } {
  const wall = f.walls.find((x) => x.id === wallId)
  if (!wall) return { error: 'No such wall.' }
  const e = wallEnds(f, wall)
  if (!e) return { error: 'No such wall.' }
  const L = dist(e[0], e[1])
  const margin = wallThickness(wall) / 2 + 0.05
  if (w + 2 * margin > L + EPS) return { error: `That needs ${(w + 2 * margin).toFixed(2)} m of wall; this one is ${L.toFixed(2)} m.` }
  let s = Math.max(margin + w / 2, Math.min(L - margin - w / 2, t * L))
  // push clear of neighbours on the same wall
  const others = f.openings.filter((o) => o.wall === wallId && o.id !== ignore).map((o) => ({ s: o.t * L, w: o.w }))
  for (const o of others) {
    const gap = (o.w + w) / 2 + 0.1
    if (Math.abs(s - o.s) < gap) s = s < o.s ? o.s - gap : o.s + gap
  }
  if (s - w / 2 < margin - EPS || s + w / 2 > L - margin + EPS) return { error: 'No room on that wall next to the other openings.' }
  for (const o of others) if (Math.abs(s - o.s) < (o.w + w) / 2 + 0.1 - EPS) return { error: 'No room on that wall next to the other openings.' }
  return { t: r3(s / L) }
}

export function addOpening(f: Floor, wallId: string, t: number, kind: OpeningKind, size: Partial<Pick<Opening, 'w' | 'h' | 'sill'>> = {}): { id: string } | { error: string } {
  const d = OPENING_DEFAULTS[kind]
  const w = size.w ?? d.w
  const fit = fitOnWall(f, wallId, t, w)
  if ('error' in fit) return fit
  const id = uid('o')
  f.openings.push({ id, wall: wallId, t: fit.t, kind, w, h: size.h ?? d.h, sill: size.sill ?? d.sill, hinge: 'a', side: 'left' })
  return { id }
}

export function moveOpening(f: Floor, id: string, wallId: string, t: number): string | undefined {
  const o = f.openings.find((x) => x.id === id)
  if (!o) return 'No such opening.'
  const fit = fitOnWall(f, wallId, t, o.w, id)
  if ('error' in fit) return fit.error
  o.wall = wallId
  o.t = fit.t
  return undefined
}

export function resizeOpening(f: Floor, id: string, w: number, h?: number, sill?: number): string | undefined {
  const o = f.openings.find((x) => x.id === id)
  if (!o) return 'No such opening.'
  const fit = fitOnWall(f, o.wall, o.t, w, id)
  if ('error' in fit) return fit.error
  o.w = w
  o.t = fit.t
  if (h !== undefined) o.h = h
  if (sill !== undefined) o.sill = sill
  return undefined
}

/* ------------------------------------------------------------------ floors and buildings */

export function newFloor(level: number, elevation: number, name?: string): Floor {
  return { id: uid('f'), name: name ?? (level === 0 ? 'Ground floor' : level < 0 ? 'Basement' : `Floor ${level + 1}`), level, elevation, height: 2.7, slab: 0.2, nodes: [], walls: [], rooms: [], openings: [], stairs: [], balconies: [] }
}

export function newBuilding(name = 'House'): Building {
  return { id: uid('b'), name, floors: [newFloor(0, 0)], roof: { kind: 'hip', pitch: 25, overhang: 0.5, ridgeZ: false } }
}

/**
 * Add a floor above the top one. With `copyOutline`, the new floor gets the outline of the one below as its
 * exterior walls and a single room covering it, ready to be divided.
 */
export function addFloorAbove(b: Building, copyOutline = true): Floor {
  const top = [...b.floors].sort((x, y) => y.level - x.level)[0]
  const f = newFloor(top.level + 1, r3(top.elevation + top.height + top.slab))
  if (copyOutline) for (const poly of footprint(top)) drawRoom(f, poly, { type: 'hall', name: 'Landing' })
  b.floors.push(f)
  return f
}

/** translate everything on a building (all floors) */
export function moveBuilding(b: Building, dx: number, dz: number) {
  for (const f of b.floors) {
    for (const n of f.nodes) {
      n.x = r3(n.x + dx)
      n.z = r3(n.z + dz)
    }
    for (const s of f.stairs) {
      s.x = r3(s.x + dx)
      s.z = r3(s.z + dz)
    }
    for (const bal of f.balconies) for (const p of bal.polygon) {
      p.x = r3(p.x + dx)
      p.z = r3(p.z + dz)
    }
  }
}

/** a room's label point: its centroid, nudged inside for L-shaped rooms */
export function roomLabelPoint(poly: Vec2[]): Vec2 {
  const c = centroid(poly)
  if (pointInPolygon(c, poly)) return c
  // fall back to the middle of the longest horizontal chord through the bbox centre
  const b = bbox(poly)
  for (let k = 1; k < 10; k++) for (const s of [1, -1]) {
    const p = { x: c.x, z: c.z + (s * k * b.d) / 20 }
    if (pointInPolygon(p, poly)) return p
  }
  return c
}
