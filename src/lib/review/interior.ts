/**
 * Indoor rules: does each room work? Clearances, door swings, room sizes, what a room needs, circulation between
 * rooms, kitchen aisles, crowding, light and ventilation.
 */
import { type DesignObject, getObject, getRoomType } from '@/catalog/design'
import type { Garden, Item } from '@/model/garden'
import type { Building, Floor, RoomShape, Vec2 } from '@/model/property'
import { area, bbox, centroid, convexOverlap, isAxisRect, nodeMap, pointInPolygon, polyDistance, roomPolygon } from '@/lib/property/geom'
import { bodyPoly, clearancePoly, doorZones } from '@/lib/property/objects'
import { formatArea, formatLength } from '@/lib/property/units'
import type { Finding } from './types'

const r1 = (x: number) => Math.round(x * 10) / 10

/** objects whose clearances may overlap each other by design (a sofa and its coffee table, a bed and its nightstand) */
function companions(a: DesignObject, b: DesignObject): boolean {
  const has = (o: DesignObject, f: string) => o.func.includes(f as never)
  const pair = (x: DesignObject, y: DesignObject) =>
    ((has(x, 'dining-table') || has(x, 'island') || has(x, 'counter')) && (has(y, 'dining-chair') || y.archetype === 'stool')) ||
    (has(x, 'table') && !has(x, 'dining-table') && (has(y, 'seating') || has(y, 'sofa'))) ||
    (has(x, 'bed') && (has(y, 'nightstand') || y.archetype === 'bench')) ||
    (has(x, 'desk') && has(y, 'desk-chair')) ||
    (has(x, 'sofa') && y.archetype === 'armchair') ||
    (has(x, 'basin') && has(y, 'toilet'))
  return pair(a, b) || pair(b, a)
}

const onFloorBody = (d: DesignObject | undefined) => !!d && d.mount === 'floor' && d.archetype !== 'rug' && !['pergola', 'umbrella', 'string-lights'].includes(d.archetype)

export interface FloorCtx {
  g: Garden
  building: Building
  floor: Floor
  rooms: { room: RoomShape; poly: Vec2[] }[]
  items: { it: Item; def: DesignObject; room?: RoomShape }[]
  units: 'metric' | 'imperial'
}

export function floorCtx(g: Garden, building: Building, floor: Floor): FloorCtx {
  const nodes = nodeMap(floor)
  const rooms = floor.rooms.map((room) => ({ room, poly: roomPolygon(floor, room.loop, nodes) }))
  const items = g.items
    .filter((i) => i.floor === floor.id && !i.parent)
    .map((it) => {
      const def = getObject(it.thing)
      if (!def) return undefined
      // smallest room containing the item's centre
      let best: RoomShape | undefined
      let bestA = Infinity
      for (const r of rooms) if (pointInPolygon(it, r.poly)) {
        const a = area(r.poly)
        if (a < bestA) {
          bestA = a
          best = r.room
        }
      }
      return { it, def, room: best }
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
  return { g, building, floor, rooms, items, units: g.property?.units ?? 'metric' }
}

/** rooms connected by doors/openings; 'outside' for exterior doors */
export function roomGraph(floor: Floor): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>(floor.rooms.map((r) => [r.id, new Set<string>()]))
  const edgeRooms = new Map<string, string[]>()
  for (const r of floor.rooms)
    for (let i = 0; i < r.loop.length; i++) {
      const k = [r.loop[i], r.loop[(i + 1) % r.loop.length]].sort().join('|')
      edgeRooms.set(k, [...(edgeRooms.get(k) ?? []), r.id])
    }
  for (const o of floor.openings) {
    if (o.kind === 'window') continue
    const w = floor.walls.find((x) => x.id === o.wall)
    if (!w) continue
    const rs = edgeRooms.get([w.a, w.b].sort().join('|')) ?? []
    if (rs.length === 2) {
      graph.get(rs[0])?.add(rs[1])
      graph.get(rs[1])?.add(rs[0])
    } else if (rs.length === 1) graph.get(rs[0])?.add('outside')
  }
  return graph
}

/** windows per room */
function windowsByRoom(floor: Floor): Map<string, number> {
  const m = new Map<string, number>()
  for (const o of floor.openings) {
    if (o.kind !== 'window' && o.kind !== 'sliding') continue
    const w = floor.walls.find((x) => x.id === o.wall)
    if (!w) continue
    for (const r of floor.rooms)
      for (let i = 0; i < r.loop.length; i++) {
        const a = r.loop[i]
        const b = r.loop[(i + 1) % r.loop.length]
        if ((a === w.a && b === w.b) || (a === w.b && b === w.a)) m.set(r.id, (m.get(r.id) ?? 0) + o.w * o.h)
      }
  }
  return m
}

export function interiorFindings(c: FloorCtx): Finding[] {
  const out: Finding[] = []
  const { floor, units } = c
  const L = (m: number) => formatLength(m, units)
  const at = (p: { x: number; z: number }) => ({ x: p.x, z: p.z, floor: floor.id })

  // ---- clearances between objects, and against the room's walls
  const bodies = c.items.filter((x) => onFloorBody(x.def)).map((x) => ({ ...x, body: bodyPoly(x.it) }))
  for (const a of bodies) {
    const cl = a.def.clearance
    if (cl.front + cl.back + cl.left + cl.right <= 0) continue
    const zone = clearancePoly(a.it, a.def)
    for (const b of bodies) {
      if (a === b || companions(a.def, b.def)) continue
      if (!convexOverlap(zone, b.body, 0.03)) continue
      const isTable = a.def.func.includes('dining-table')
      out.push({
        id: `clearance:${a.it.id}:${b.it.id}`,
        rule: 'clearance',
        category: 'clearance',
        severity: 'warn',
        message: isTable
          ? `Dining chairs at the ${a.def.name.toLowerCase()} have too little room: the ${b.def.name.toLowerCase()} is in the ${L(cl.front)} needed to pull a chair out.`
          : `The ${b.def.name.toLowerCase()} is in the space the ${a.def.name.toLowerCase()} needs to be used (${L(Math.max(cl.front, cl.left, cl.right, cl.back))}).`,
        targets: [a.it.id, b.it.id],
        at: at(a.it),
      })
    }
    // the clearance must stay in the room (no walking into a wall)
    if (a.room) {
      const poly = c.rooms.find((r) => r.room.id === a.room?.id)?.poly ?? []
      const outside = zone.filter((p) => !pointInPolygon(p, poly)).length
      if (outside >= 2 && !a.def.func.includes('wardrobe')) {
        const isTable = a.def.func.includes('dining-table')
        out.push({
          id: `clearance-wall:${a.it.id}`,
          rule: 'clearance-wall',
          category: 'clearance',
          severity: 'warn',
          message: isTable ? `The ${a.def.name.toLowerCase()} is too close to the wall: chairs need about ${L(cl.front)} behind them.` : `The ${a.def.name.toLowerCase()} needs ${L(Math.max(cl.front, cl.left, cl.right))} clear in front; a wall is in the way.`,
          targets: [a.it.id],
          at: at(a.it),
        })
      }
    }
  }

  // ---- doors that can't open
  const zones = doorZones(floor)
  for (const z of zones)
    for (const b of bodies) {
      if (!convexOverlap(z.poly, b.body, 0.02)) continue
      const op = floor.openings.find((o) => o.id === z.opening)
      out.push({
        id: `door-blocked:${z.opening}:${b.it.id}`,
        rule: 'door-blocked',
        category: 'circulation',
        severity: 'bad',
        message: `The ${op?.kind === 'sliding' ? 'sliding door' : op?.kind === 'opening' ? 'doorway' : 'door'} is blocked by the ${b.def.name.toLowerCase()}.`,
        targets: [z.opening, b.it.id],
        at: at(centroid(z.poly)),
      })
    }

  // ---- rooms: size, what they need, crowding, light
  const graph = roomGraph(floor)
  const windows = windowsByRoom(floor)
  for (const { room, poly } of c.rooms) {
    const rt = getRoomType(room.type)
    if (!rt || poly.length < 3) continue
    const A = area(poly)
    const bb = bbox(poly)
    const narrow = isAxisRect(poly) ? Math.min(bb.w, bb.d) : Math.sqrt(A)
    const mid = at(centroid(poly))
    if (A < rt.minArea * 0.999)
      out.push({ id: `room-small:${room.id}`, rule: 'room-small', category: 'space', severity: A < rt.minArea * 0.75 ? 'bad' : 'warn', message: `${room.name} is ${formatArea(A, units)}; a ${rt.name.toLowerCase()} usually needs at least ${formatArea(rt.minArea, units)}.`, targets: [room.id], at: mid })
    else if (narrow < rt.minWidth * 0.999)
      out.push({ id: `room-narrow:${room.id}`, rule: 'room-narrow', category: 'space', severity: 'warn', message: `${room.name} is only ${L(narrow)} wide; ${L(rt.minWidth)} is a workable minimum for a ${rt.name.toLowerCase()}.`, targets: [room.id], at: mid })

    const inRoom = c.items.filter((x) => x.room?.id === room.id)
    const funcs = new Set(inRoom.flatMap((x) => x.def.func))
    for (const need of rt.needs) {
      if (funcs.has(need as never)) continue
      if (need === 'light' && (windows.get(room.id) ?? 0) > 0 && rt.group === 'circulation') continue
      const sug = rt.suggested.map((id) => getObject(id)).find((o) => o?.func.includes(need as never))
      out.push({
        id: `room-needs:${room.id}:${need}`,
        rule: 'room-needs',
        category: 'function',
        severity: need === 'light' ? 'info' : 'warn',
        message: `${room.name} has no ${need.replace('-', ' ')}${need === 'light' ? ' fitting' : ''}.`,
        targets: [room.id],
        at: mid,
        fix: sug ? { label: `Add ${sug.name.toLowerCase()}`, ops: [{ op: 'ADD_OBJECT', object: sug.id, room: room.id }] } : undefined,
      })
    }

    // crowding: share of the floor covered by furniture
    const covered = inRoom.filter((x) => onFloorBody(x.def)).reduce((s, x) => s + area(bodyPoly(x.it)), 0)
    if (A > 0 && covered / A > 0.55)
      out.push({ id: `crowded:${room.id}`, rule: 'crowded', category: 'space', severity: 'warn', message: `${room.name} is crowded: furniture covers ${Math.round((covered / A) * 100)}% of the floor (aim under 50%).`, targets: [room.id], at: mid })

    // misplaced objects (a bathtub in a kitchen)
    for (const x of inRoom)
      if (x.def.rooms.length && !x.def.rooms.includes(room.type) && x.def.mount === 'floor' && ['bath', 'toilet', 'bed', 'cooktop', 'parking'].some((f) => x.def.func.includes(f as never)))
        out.push({ id: `misplaced:${x.it.id}`, rule: 'misplaced', category: 'function', severity: 'info', message: `A ${x.def.name.toLowerCase()} in the ${room.name.toLowerCase()} is unusual — check the room type.`, targets: [x.it.id, room.id], at: at(x.it) })

    // light: fittings + daylight against the room type's target
    const lumens = inRoom.reduce((s, x) => s + (x.def.light?.lumens ?? 0), 0)
    const glass = windows.get(room.id) ?? 0
    const lux = lumens * 0.5 / Math.max(1, A)
    if (!lumens && !glass && rt.group !== 'service')
      out.push({ id: `dark:${room.id}`, rule: 'dark', category: 'lighting', severity: 'warn', message: `${room.name} has no window and no light fitting.`, targets: [room.id], at: mid, fix: { label: 'Add a ceiling light', ops: [{ op: 'ADD_OBJECT', object: 'ceiling-light', room: room.id }] } })
    else if (lumens && lux < rt.lux * 0.5 && rt.group !== 'circulation')
      out.push({ id: `dim:${room.id}`, rule: 'dim', category: 'lighting', severity: 'info', message: `${room.name} lighting is low: about ${Math.round(lux)} lx against ${rt.lux} lx for a ${rt.name.toLowerCase()}.`, targets: [room.id], at: mid, fix: { label: 'Add downlights', ops: [{ op: 'ADD_OBJECT', object: 'ceiling-light', room: room.id }] } })
    if (!glass && rt.group !== 'circulation' && rt.group !== 'service' && !rt.wet)
      out.push({ id: `no-daylight:${room.id}`, rule: 'no-daylight', category: 'lighting', severity: rt.group === 'sleeping' ? 'warn' : 'info', message: `${room.name} has no window.`, targets: [room.id], at: mid })
    if (rt.wet && !glass)
      out.push({ id: `wet-vent:${room.id}`, rule: 'wet-vent', category: 'function', severity: 'info', message: `${room.name} has no window: plan an extractor fan.`, targets: [room.id], at: mid })

    // circulation: every room needs a way in
    const links = graph.get(room.id) ?? new Set()
    if (!links.size)
      out.push({ id: `no-door:${room.id}`, rule: 'no-door', category: 'circulation', severity: 'bad', message: `${room.name} has no door or opening.`, targets: [room.id], at: mid })
    if (rt.privacy === 'private' && rt.group === 'sleeping') {
      const via = [...links].filter((x) => x !== 'outside').map((id) => floor.rooms.find((r) => r.id === id))
      if (via.length && via.every((r) => r && getRoomType(r.type)?.group === 'sleeping'))
        out.push({ id: `through-bedroom:${room.id}`, rule: 'through-bedroom', category: 'circulation', severity: 'warn', message: `${room.name} is only reached through ${via[0]?.name}.`, targets: [room.id], at: mid })
    }
  }

  // reachability from the front door
  const start = floor.rooms.find((r) => graph.get(r.id)?.has('outside') && getRoomType(r.type)?.group !== 'service')?.id ?? floor.rooms.find((r) => graph.get(r.id)?.has('outside'))?.id
  if (start && floor.level === 0) {
    const seen = new Set([start])
    const q = [start]
    while (q.length) for (const n of graph.get(q.shift() as string) ?? []) if (n !== 'outside' && !seen.has(n)) {
      seen.add(n)
      q.push(n)
    }
    for (const r of floor.rooms)
      if (!seen.has(r.id) && (graph.get(r.id)?.size ?? 0) > 0)
        out.push({ id: `unreachable:${r.id}`, rule: 'unreachable', category: 'circulation', severity: 'warn', message: `${r.name} can’t be reached from the front door without going outside.`, targets: [r.id] })
  } else if (!start && floor.level === 0 && floor.rooms.length)
    out.push({ id: `no-entrance:${floor.id}`, rule: 'no-entrance', category: 'circulation', severity: 'bad', message: `${floor.name} has no door to the outside.`, targets: [floor.id] })

  // kitchen work aisle: island to counters
  for (const isl of c.items.filter((x) => x.def.func.includes('island'))) {
    const others = c.items.filter((x) => x !== isl && x.room?.id === isl.room?.id && (x.def.func.includes('counter') || x.def.func.includes('fridge') || x.def.func.includes('cooktop') || x.def.func.includes('sink')))
    for (const o of others) {
      const d = polyDistance(bodyPoly(isl.it), bodyPoly(o.it))
      if (d < 1.0 - 1e-3)
        out.push({ id: `aisle:${isl.it.id}:${o.it.id}`, rule: 'aisle', category: 'function', severity: d < 0.85 ? 'bad' : 'warn', message: `Only ${L(r1(d))} between the island and the ${o.def.name.toLowerCase()}: 1.0–1.2 m lets two people pass and doors open.`, targets: [isl.it.id, o.it.id], at: at(isl.it) })
    }
  }

  // objects standing outside any room on a built floor
  if (c.rooms.length)
    for (const x of c.items)
      if (!x.room && x.def.mount === 'floor')
        out.push({ id: `outside-room:${x.it.id}`, rule: 'outside-room', category: 'function', severity: 'warn', message: `The ${x.def.name.toLowerCase()} is outside the rooms on ${floor.name.toLowerCase()}.`, targets: [x.it.id], at: at(x.it) })

  // narrow doors
  for (const o of floor.openings)
    if ((o.kind === 'door' || o.kind === 'opening') && o.w < 0.8)
      out.push({ id: `narrow-door:${o.id}`, rule: 'narrow-door', category: 'accessibility', severity: 'info', message: `A ${formatLength(o.w, units)} door is narrow for a wheelchair or furniture; 0.85–0.9 m is easier.`, targets: [o.id] })

  return out
}

