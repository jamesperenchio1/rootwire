import { z } from 'zod'

/**
 * The property: everything above the garden layer. A lot, the buildings on it (floors → wall graph → rooms and
 * openings), outdoor zones ("rooms" without a roof) and linear/area landscape features. Placed objects — furniture,
 * lights, outdoor furniture, trees — are not here: they are `Item`s in `garden.items` (with `floor` set when they
 * stand inside a building), so selection, drag, clipboard, undo and sync treat them like everything else.
 *
 * Every coordinate is metres in lot (world) space, the same frame as `Item.x/z`: the origin is the centre of the
 * lot's bounding box (`garden.size`), x to the east-ish, z to the south-ish (`lot.north` turns the compass).
 * Walls hang off shared nodes so moving a corner moves every wall and room that meets there.
 */

export const Units = z.enum(['metric', 'imperial'])

export const Vec2 = z.object({ x: z.number(), z: z.number() })

/** a wall joint, shared by every wall and room loop that meets there */
export const WallNode = z.object({ id: z.string(), x: z.number(), z: z.number() })

export const WallKind = z.enum(['exterior', 'interior', 'half', 'railing'])

export const Wall = z.object({
  id: z.string(),
  a: z.string(),
  b: z.string(),
  /** set by `classifyWalls` from the room layout unless the user picked half/railing */
  kind: WallKind.default('interior'),
  /** metres; absent = the default for the kind */
  thickness: z.number().positive().optional(),
  /** metres; absent = the floor height (half walls default to 1.05) */
  height: z.number().positive().optional(),
  /** material ids (catalog/design/materials) for each face; absent = the room's or the building's */
  inner: z.string().optional(),
  outer: z.string().optional(),
})

export const RoomShape = z.object({
  id: z.string(),
  name: z.string(),
  /** room type id (catalog/design/roomTypes): kitchen, bedroom, … */
  type: z.string(),
  /** the nodes around the room, in order */
  loop: z.array(z.string()).min(3),
  /** finishes: material ids */
  floor: z.string().optional(),
  wall: z.string().optional(),
  ceiling: z.string().optional(),
  /** colour override for the wall paint (hex), on top of the wall material */
  paint: z.string().optional(),
  ceilingH: z.number().positive().optional(),
})

export const OpeningKind = z.enum(['door', 'double-door', 'sliding', 'window', 'opening', 'garage'])

export const Opening = z.object({
  id: z.string(),
  wall: z.string(),
  /** centre of the opening along the wall, 0 at node a … 1 at node b */
  t: z.number().min(0).max(1),
  kind: OpeningKind,
  w: z.number().positive(),
  h: z.number().positive(),
  /** height of the bottom above the floor (0 for doors) */
  sill: z.number().min(0).default(0),
  /** which end the hinge is at (looking from side 'in') and which side the leaf opens to */
  hinge: z.enum(['a', 'b']).default('a'),
  /** 'left' / 'right' of the wall when walking a → b */
  side: z.enum(['left', 'right']).default('left'),
  /** frame material */
  mat: z.string().optional(),
})

export const Stair = z.object({
  id: z.string(),
  x: z.number(),
  z: z.number(),
  rot: z.number().default(0),
  w: z.number().positive().default(1),
  /** horizontal length of the flight */
  run: z.number().positive().default(3.6),
  kind: z.enum(['straight', 'l-shape', 'spiral']).default('straight'),
  mat: z.string().optional(),
})

export const Floor = z.object({
  id: z.string(),
  name: z.string(),
  /** 0 = ground floor, 1 = first upper floor, -1 = basement */
  level: z.number().int(),
  /** finished floor height above the lot, metres */
  elevation: z.number(),
  /** floor-to-ceiling height */
  height: z.number().positive().default(2.7),
  /** slab thickness under this floor */
  slab: z.number().positive().default(0.2),
  nodes: z.array(WallNode).default([]),
  walls: z.array(Wall).default([]),
  rooms: z.array(RoomShape).default([]),
  openings: z.array(Opening).default([]),
  stairs: z.array(Stair).default([]),
  /** balconies / terraces hanging off this floor: polygons in world space */
  balconies: z.array(z.object({ id: z.string(), polygon: z.array(Vec2).min(3), mat: z.string().optional(), rail: z.boolean().default(true) })).default([]),
})

export const RoofKind = z.enum(['flat', 'gable', 'hip', 'shed', 'none'])

export const Roof = z.object({
  kind: RoofKind.default('hip'),
  /** degrees */
  pitch: z.number().min(0).max(60).default(25),
  overhang: z.number().min(0).max(2).default(0.5),
  mat: z.string().optional(),
  /** gable/shed ridge runs along x (false) or z (true) */
  ridgeZ: z.boolean().default(false),
})

export const Building = z.object({
  id: z.string(),
  name: z.string(),
  floors: z.array(Floor).min(1),
  roof: Roof.default({ kind: 'hip', pitch: 25, overhang: 0.5, ridgeZ: false }),
  /** facade material for exterior wall faces */
  facade: z.string().optional(),
  trim: z.string().optional(),
  style: z.string().optional(),
})

/** an outdoor room: patio, deck, lawn, pool area, vegetable garden… */
export const Zone = z.object({
  id: z.string(),
  name: z.string(),
  /** zone type id (catalog/design/zoneTypes) */
  type: z.string(),
  polygon: z.array(Vec2).min(3),
  /** ground surface material id */
  surface: z.string().optional(),
  /** raised decks and sunken patios, metres */
  elevation: z.number().default(0),
})

export const FeatureKind = z.enum(['path', 'fence', 'wall', 'hedge', 'pool', 'spa', 'pond', 'driveway', 'deck', 'edging', 'steps'])

/** a landscape feature drawn as a polyline (path, fence, hedge) or a closed shape (pool, pond, driveway) */
export const Feature = z.object({
  id: z.string(),
  kind: FeatureKind,
  name: z.string().optional(),
  points: z.array(Vec2).min(2),
  closed: z.boolean().default(false),
  /** path/driveway/hedge width, fence post spacing is derived */
  width: z.number().positive().default(1),
  height: z.number().min(0).default(0),
  /** water depth for pools/ponds */
  depth: z.number().min(0).optional(),
  mat: z.string().optional(),
  /** gates along a fence or wall: position 0..1 along the whole line, width in metres */
  gates: z.array(z.object({ id: z.string(), t: z.number().min(0).max(1), w: z.number().positive() })).default([]),
})

export const Lot = z.object({
  /** the property line, world metres */
  boundary: z.array(Vec2).min(3),
  /** compass: radians from -z to true north */
  north: z.number().default(0),
  /** building setback from the boundary, metres (for review) */
  setback: z.number().min(0).optional(),
  terrain: z.object({ kind: z.enum(['flat', 'slope']).default('flat'), fall: z.number().default(0), dir: z.number().default(0) }).optional(),
  /** where the street is: index of the boundary edge facing it */
  street: z.number().int().min(0).optional(),
})

export const Property = z.object({
  lot: Lot,
  units: Units.default('metric'),
  /** architectural direction for the whole property (catalog/design/styles id) */
  style: z.string().optional(),
  buildings: z.array(Building).default([]),
  zones: z.array(Zone).default([]),
  features: z.array(Feature).default([]),
  /** lifestyle intent: the design brief, plain words (for review and the assistant) */
  brief: z.string().optional(),
})

export type Units = z.infer<typeof Units>
export type Vec2 = z.infer<typeof Vec2>
export type WallNode = z.infer<typeof WallNode>
export type WallKind = z.infer<typeof WallKind>
export type Wall = z.infer<typeof Wall>
export type RoomShape = z.infer<typeof RoomShape>
export type OpeningKind = z.infer<typeof OpeningKind>
export type Opening = z.infer<typeof Opening>
export type Stair = z.infer<typeof Stair>
export type Floor = z.infer<typeof Floor>
export type Roof = z.infer<typeof Roof>
export type Building = z.infer<typeof Building>
export type Zone = z.infer<typeof Zone>
export type FeatureKind = z.infer<typeof FeatureKind>
export type Feature = z.infer<typeof Feature>
export type Lot = z.infer<typeof Lot>
export type Property = z.infer<typeof Property>

export const WALL_DEFAULTS: Record<WallKind, { thickness: number; height?: number }> = {
  exterior: { thickness: 0.2 },
  interior: { thickness: 0.1 },
  half: { thickness: 0.1, height: 1.05 },
  railing: { thickness: 0.05, height: 1.05 },
}

export const wallThickness = (w: Wall) => w.thickness ?? WALL_DEFAULTS[w.kind].thickness
export const wallHeight = (w: Wall, f: Floor) => w.height ?? WALL_DEFAULTS[w.kind].height ?? f.height

/** a rectangular lot centred on the origin */
export function rectLot(w: number, d: number): Lot {
  return {
    boundary: [
      { x: -w / 2, z: -d / 2 },
      { x: w / 2, z: -d / 2 },
      { x: w / 2, z: d / 2 },
      { x: -w / 2, z: d / 2 },
    ],
    north: 0,
    street: 2,
  }
}

export function emptyProperty(w: number, d: number, style?: string, units: Units = 'metric'): Property {
  return { lot: rectLot(w, d), units, style, buildings: [], zones: [], features: [] }
}
