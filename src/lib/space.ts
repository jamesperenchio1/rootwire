/**
 * The space a garden is built in: a room, a warehouse, a greenhouse or open ground, with its walls, doors and windows to scale.
 * Everything here is pure (no three.js) so it can be tested; the scene draws it (components/scene/Space.tsx).
 *
 * Coordinates are the garden's: metres, the middle of the plot is 0,0, x runs right and z towards the viewer.
 */
import type { Garden, GardenKind, Opening, Space, Wall } from '@/model/garden'
import { uid } from '@/model/garden'

export type SpaceStyle = Space['style']

export const SPACE_STYLES: Record<SpaceStyle, { label: string; hint: string; kind: GardenKind; size: { w: number; d: number }; height: number; floor: NonNullable<Space['floor']> }> = {
  room: { label: 'Room', hint: 'A spare room, garage or basement with a door and a window', kind: 'indoor', size: { w: 4, d: 3.5 }, height: 2.6, floor: 'wood' },
  warehouse: { label: 'Warehouse', hint: 'A big industrial hall with a roller door and high windows', kind: 'indoor', size: { w: 20, d: 12 }, height: 6, floor: 'concrete' },
  greenhouse: { label: 'Greenhouse', hint: 'Glass walls and roof, benches and beds', kind: 'greenhouse', size: { w: 6, d: 4 }, height: 2.4, floor: 'gravel' },
  outdoor: { label: 'Outdoor plot', hint: 'Open ground under the sky', kind: 'backyard', size: { w: 8, d: 6 }, height: 1, floor: 'grass' },
}

export const WALL_THICK = 0.12
/** the least a wall may be, so a mis-click does not make a sliver */
export const MIN_WALL = 0.3

const id = (p: string) => uid(p)

/** four walls round a w × d floor, their inner faces on the plot edge. Order: back, right, front, left. */
export function rectWalls(w: number, d: number, thick = WALL_THICK): Wall[] {
  const x = w / 2 + thick / 2
  const z = d / 2 + thick / 2
  const corners: [number, number][] = [
    [-x, -z],
    [x, -z],
    [x, z],
    [-x, z],
  ]
  return corners.map(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % 4] as [number, number]
    return { id: id('w'), a: { x: ax, z: az }, b: { x: bx, z: bz }, thick, openings: [] }
  })
}

export const wallLength = (wall: Pick<Wall, 'a' | 'b'>) => Math.hypot(wall.b.x - wall.a.x, wall.b.z - wall.a.z)

/** the point `t` metres along the wall from its start */
export function wallPoint(wall: Pick<Wall, 'a' | 'b'>, t: number) {
  const L = wallLength(wall) || 1
  return { x: wall.a.x + ((wall.b.x - wall.a.x) * t) / L, z: wall.a.z + ((wall.b.z - wall.a.z) * t) / L }
}

/** metres along a wall of the point on it nearest to (x, z), and how far (x, z) is from the wall */
export function projectOnWall(wall: Pick<Wall, 'a' | 'b'>, x: number, z: number) {
  const L = wallLength(wall) || 1
  const ux = (wall.b.x - wall.a.x) / L
  const uz = (wall.b.z - wall.a.z) / L
  const t = (x - wall.a.x) * ux + (z - wall.a.z) * uz
  const c = Math.max(0, Math.min(L, t))
  return { t: c, dist: Math.hypot(wall.a.x + ux * c - x, wall.a.z + uz * c - z) }
}

/** the wall nearest to a point, if it is within `reach` metres */
export function nearestWall(space: Space, x: number, z: number, reach = 0.5): { wall: Wall; t: number; dist: number } | undefined {
  let best: { wall: Wall; t: number; dist: number } | undefined
  for (const wall of space.walls) {
    const p = projectOnWall(wall, x, z)
    if (p.dist <= reach && (!best || p.dist < best.dist)) best = { wall, ...p }
  }
  return best
}

export type WallPiece = { x0: number; x1: number; y0: number; y1: number }

/**
 * The solid parts of a wall once its openings are cut out, in the wall's own frame (x along it from the start, y up).
 * Openings are clamped to the wall and to the ceiling, and ones that overlap are merged by the order they are listed.
 */
export function wallPieces(length: number, height: number, openings: Pick<Opening, 'at' | 'w' | 'h' | 'sill'>[]): WallPiece[] {
  const cuts = openings
    .map((o) => ({ x0: Math.max(0, o.at - o.w / 2), x1: Math.min(length, o.at + o.w / 2), y0: Math.max(0, Math.min(height, o.sill)), y1: Math.min(height, o.sill + o.h) }))
    .filter((c) => c.x1 - c.x0 > 0.01 && c.y1 - c.y0 > 0.01)
    .sort((a, b) => a.x0 - b.x0)
  // drop ones that start inside the previous cut
  const clean: typeof cuts = []
  for (const c of cuts) {
    const last = clean[clean.length - 1]
    if (last && c.x0 < last.x1) continue
    clean.push(c)
  }
  const out: WallPiece[] = []
  let x = 0
  for (const c of clean) {
    if (c.x0 - x > 0.005) out.push({ x0: x, x1: c.x0, y0: 0, y1: height })
    if (c.y0 > 0.005) out.push({ x0: c.x0, x1: c.x1, y0: 0, y1: c.y0 })
    if (height - c.y1 > 0.005) out.push({ x0: c.x0, x1: c.x1, y0: c.y1, y1: height })
    x = c.x1
  }
  if (length - x > 0.005) out.push({ x0: x, x1: length, y0: 0, y1: height })
  return out
}

const OPENING_DEFAULTS: Record<Opening['kind'], { w: number; h: number; sill: number }> = {
  door: { w: 0.9, h: 2.05, sill: 0 },
  window: { w: 1.2, h: 1.1, sill: 0.95 },
  roller: { w: 3.2, h: 3.4, sill: 0 },
  vent: { w: 0.5, h: 0.5, sill: 2.0 },
}

export function newOpening(kind: Opening['kind'], at: number, height: number): Opening {
  const d = OPENING_DEFAULTS[kind]
  const h = Math.min(d.h, height - 0.1)
  return { id: id('o'), kind, at, w: d.w, h, sill: Math.max(0, Math.min(d.sill, height - h - 0.05)) }
}

/**
 * Put an opening on a wall, nudged so it sits wholly inside the wall and clear of the others.
 * Returns undefined when the wall has no room for it.
 */
export function placeOpening(wall: Wall, kind: Opening['kind'], at: number, height: number): Opening | undefined {
  const o = newOpening(kind, at, height)
  const L = wallLength(wall)
  if (o.w > L - 0.1) return undefined
  o.at = Math.max(o.w / 2 + 0.05, Math.min(L - o.w / 2 - 0.05, at))
  const clash = wall.openings.some((p) => Math.abs(p.at - o.at) < (p.w + o.w) / 2 + 0.05)
  return clash ? undefined : o
}

/** a Space for a style, with the walls, doors and windows that go with it */
export function makeSpace(style: SpaceStyle, size: { w: number; d: number }, height = SPACE_STYLES[style].height): Space {
  const s = SPACE_STYLES[style]
  if (style === 'outdoor') return { style, height: 1, walls: [], floor: s.floor }
  const walls = rectWalls(size.w, size.d)
  const [back, right, front, left] = walls as [Wall, Wall, Wall, Wall]
  const add = (w: Wall, kind: Opening['kind'], at: number) => {
    const o = placeOpening(w, kind, at, height)
    if (o) w.openings.push(o)
  }
  if (style === 'room') {
    add(front, 'door', wallLength(front) * 0.2)
    add(back, 'window', wallLength(back) / 2)
    add(right, 'window', wallLength(right) / 2)
  } else if (style === 'warehouse') {
    add(front, 'roller', wallLength(front) * 0.3)
    add(front, 'door', wallLength(front) * 0.75)
    for (const w of [back, front]) for (let k = 1; k <= 4; k++) add(w, 'window', (wallLength(w) * k) / 5)
    for (const w of [left, right]) for (let k = 1; k <= 2; k++) add(w, 'window', (wallLength(w) * k) / 3)
    for (const w of [back, front, left, right]) for (const o of w.openings) if (o.kind === 'window') Object.assign(o, { w: 1.6, h: 0.9, sill: Math.min(3.4, height - 1.2) })
  } else if (style === 'greenhouse') {
    add(front, 'door', wallLength(front) / 2)
  }
  return { style, height, walls, floor: s.floor }
}

/** the space a garden is in: the one it has, or the one its kind implies (so gardens made before spaces existed still get a room) */
export function spaceOf(g: Pick<Garden, 'kind' | 'size' | 'space'>): Space | undefined {
  if (g.space) return g.space
  const style = g.kind === 'indoor' ? 'room' : g.kind === 'greenhouse' ? 'greenhouse' : undefined
  if (!style) return undefined
  // the same object every time for the same garden shape: stable ids, so clicks find their wall and nothing remounts
  const key = `${style}:${g.size.w}x${g.size.d}`
  let sp = implied.get(key)
  if (!sp) implied.set(key, (sp = makeSpace(style, g.size)))
  return sp
}
const implied = new Map<string, Space>()

/** the style that decides how the surroundings look (a balcony, backyard and farm are all open ground) */
export const styleOf = (g: Pick<Garden, 'kind' | 'size' | 'space'>): SpaceStyle => spaceOf(g)?.style ?? 'outdoor'

/** the garden fields that switch a garden to a style: its kind, size and space */
export function spacePreset(style: SpaceStyle, size?: { w: number; d: number }) {
  const s = SPACE_STYLES[style]
  const sz = size ?? s.size
  return { kind: s.kind, size: sz, space: makeSpace(style, sz) }
}

/** snap a point to the grid, and to straight lines from the last point when the pointer is close to one */
export function snapWallPoint(x: number, z: number, from?: { x: number; z: number }, grid = 0.1): { x: number; z: number } {
  let px = Math.round(x / grid) * grid
  let pz = Math.round(z / grid) * grid
  if (from) {
    const dx = Math.abs(px - from.x)
    const dz = Math.abs(pz - from.z)
    if (dz < 0.25 && dz < dx) pz = from.z
    else if (dx < 0.25) px = from.x
  }
  return { x: Math.round(px * 1000) / 1000, z: Math.round(pz * 1000) / 1000 }
}

/**
 * Is the point on the inner side of the walls? True when it is on the same side of every wall as the middle of the room.
 * That is enough for the cut-away (hiding the walls between the camera and the room); it does not need a closed loop.
 */
export function roomCentre(space: Space): { x: number; z: number } {
  if (!space.walls.length) return { x: 0, z: 0 }
  let x = 0
  let z = 0
  for (const w of space.walls) {
    x += w.a.x + w.b.x
    z += w.a.z + w.b.z
  }
  const n = space.walls.length * 2
  return { x: x / n, z: z / n }
}

/** which side of a wall's line a point is on: positive or negative (0 on the line) */
export const sideOf = (wall: Pick<Wall, 'a' | 'b'>, x: number, z: number) => Math.sign((wall.b.x - wall.a.x) * (z - wall.a.z) - (wall.b.z - wall.a.z) * (x - wall.a.x))

/** how much glass a room has facing the sky and its windows, for the light inside: just the windows' area, m² */
export const windowArea = (space: Space) => space.walls.reduce((s, w) => s + w.openings.filter((o) => o.kind === 'window').reduce((t, o) => t + o.w * o.h, 0), 0)

// dev and test helper (like window.__garden): `__space.spacePreset('warehouse')`
if (typeof window !== 'undefined') Object.assign(window, { __space: { spacePreset } })
