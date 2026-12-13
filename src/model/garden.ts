import { z } from 'zod'
import { Property } from './property'

/** Where the garden is. Set once from the browser (or a search); templates never change it. */
export const Place = z.object({
  name: z.string(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  timezone: z.string().optional(),
  countryCode: z.string().optional(),
  source: z.enum(['gps', 'search', 'default']),
})

export const GardenKind = z.enum(['balcony', 'backyard', 'indoor', 'greenhouse', 'farm', 'property'])

/** Anything placed in the garden. Plants sit inside a bed/pot via `parent`. */
export const Item = z.object({
  id: z.string(),
  /** id in the things catalog, 'plant', or a smart part/board id from the electronics catalog */
  thing: z.string(),
  /** metres on the ground plane; for children, relative to the parent's centre */
  x: z.number(),
  z: z.number(),
  /** radians around the vertical axis */
  rot: z.number().default(0),
  /** size overrides for resizable things (metres) */
  w: z.number().positive().optional(),
  d: z.number().positive().optional(),
  h: z.number().positive().optional(),
  look: z.string().optional(),
  parent: z.string().optional(),
  /** height above the parent's base (or the ground), metres: smart parts in a tank, over a bed... */
  y: z.number().optional(),
  label: z.string().optional(),
  /** settings of a smart part (e.g. i2cAddress), set by the wiring bench */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
  plantId: z.string().optional(),
  plantedAt: z.string().optional(),
  /** the building floor this object stands on (absent: outdoors, on the lot) */
  floor: z.string().optional(),
  /** design objects: chosen material id per catalog slot (slot → material id) */
  mats: z.record(z.string(), z.string()).optional(),
  /** design objects: colour override for the main slot (hex) */
  color: z.string().optional(),
})

/** One end of a pipe: a port on an item (pump outlet, tank outlet, tap, emitter...) or a bare point */
export const PipeEnd = z.object({
  item: z.string().optional(),
  /** port name on that item, e.g. 'out', 'in', 'outlet' */
  port: z.string().optional(),
  x: z.number(),
  z: z.number(),
  y: z.number().default(0),
})

/** A run of pipe or hose. Water flows from `from` to `to` (flip swaps them). */
export const Pipe = z.object({
  id: z.string(),
  /** id in the pipe-type catalog: 'pvc-16', 'drip-16', 'soaker', 'hose-13', ... */
  kind: z.string(),
  /** laid by the auto-router (re-routed when an end moves); false once the user drags a bend */
  auto: z.boolean().optional(),
  from: PipeEnd,
  to: PipeEnd,
  /** bend points between the ends (world metres, on the ground unless y given) */
  bends: z.array(z.object({ x: z.number(), z: z.number(), y: z.number().default(0) })).default([]),
  /** inline fittings along the run */
  fittings: z.array(z.object({ id: z.string(), kind: z.enum(['tee', 'valve', 'dripper', 'elbow', 'end-cap']), t: z.number().min(0).max(1) })).default([]),
  /** the bore this run is actually laid in, mm (a hydro build sets it from its pipe size) */
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
})

/** An electrical connection between two pins (board ↔ part) */
export const Wire = z.object({
  id: z.string(),
  from: z.object({ item: z.string(), pin: z.string() }),
  to: z.object({ item: z.string(), pin: z.string() }),
  color: z.string().default('#E53935'),
  /** added by auto-wire rather than by hand */
  auto: z.boolean().default(false),
})

/** The garden's brain: block programs per board, and the rules they compile to */
export const Program = z.object({
  /** board item id → Blockly workspace JSON */
  blocks: z.record(z.string(), z.unknown()).default({}),
  /** 'simple' rules engine or 'code' (real firmware in an emulator) */
  mode: z.enum(['simple', 'code']).default('simple'),
  /** board item id → hand-edited source, when the user edits generated code */
  source: z.record(z.string(), z.string()).default({}),
})

/** One picking: what came off one plant, when. Written by the Harvest button, never by the simulation. */
export const Harvest = z.object({
  id: z.string(),
  /** the plant item the crop came off (it may be gone from `items` afterwards) */
  itemId: z.string(),
  /** the plant catalog entry */
  plantId: z.string(),
  /** fresh grams picked */
  g: z.number().nonnegative(),
  /** when it was picked, ISO */
  at: z.string(),
})

export const Garden = z.object({
  v: z.literal(1),
  id: z.string(),
  name: z.string(),
  kind: GardenKind,
  /** plot size in metres */
  size: z.object({ w: z.number().positive(), d: z.number().positive() }),
  place: Place.optional(),
  /** the main soil type (for watering maths) */
  soil: z.enum(['sandy', 'loam', 'clay', 'potting-mix']).default('loam'),
  /** "I water by hand" until smart parts are added */
  watering: z.enum(['hand', 'hose', 'auto']).default('hand'),
  items: z.array(Item).default([]),
  pipes: z.array(Pipe).default([]),
  wires: z.array(Wire).default([]),
  program: Program.default({ blocks: {}, mode: 'simple', source: {} }),
  /** starter kits that were applied ("Auto-water this bed"), so the app remembers the goal */
  intents: z
    .array(z.object({ id: z.string(), kind: z.string(), target: z.string().optional(), items: z.array(z.string()).default([]), at: z.string() }))
    .optional(),
  /** tasks ticked off, by task key */
  done: z.record(z.string(), z.string()).default({}),
  /** every picking so far (optional: gardens saved before harvesting existed have none) */
  harvested: z.array(Harvest).optional(),
  /** the house, rooms, outdoor zones and landscape: absent for a plain garden */
  property: Property.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Place = z.infer<typeof Place>
export type GardenKind = z.infer<typeof GardenKind>
export type Item = z.infer<typeof Item>
export type Garden = z.infer<typeof Garden>
export type Harvest = z.infer<typeof Harvest>
export type Pipe = z.infer<typeof Pipe>
export type PipeEnd = z.infer<typeof PipeEnd>
export type Wire = z.infer<typeof Wire>
export type Program = z.infer<typeof Program>

let n = 0
export const uid = (p = 'i') => `${p}${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

export function newGarden(kind: GardenKind, size: { w: number; d: number }, place?: Place): Garden {
  const now = new Date().toISOString()
  return {
    v: 1,
    id: uid('g'),
    name: 'My garden',
    kind,
    size,
    place,
    soil: kind === 'balcony' || kind === 'indoor' ? 'potting-mix' : 'loam',
    watering: 'hand',
    items: [],
    pipes: [],
    wires: [],
    program: { blocks: {}, mode: 'simple', source: {} },
    done: {},
    createdAt: now,
    updatedAt: now,
  }
}

export const KIND_INFO: Record<GardenKind, { label: string; hint: string; size: { w: number; d: number }; max: number }> = {
  balcony: { label: 'Balcony', hint: 'Pots and planters', size: { w: 3, d: 1.5 }, max: 10 },
  backyard: { label: 'Backyard', hint: 'Beds, lawn, trees', size: { w: 8, d: 6 }, max: 60 },
  indoor: { label: 'Indoor', hint: 'Grow tent or room', size: { w: 2.4, d: 2.4 }, max: 12 },
  greenhouse: { label: 'Greenhouse', hint: 'Benches and beds', size: { w: 4, d: 3 }, max: 30 },
  farm: { label: 'Farm', hint: 'Rows, hydro, scale', size: { w: 40, d: 25 }, max: 500 },
  property: { label: 'Whole property', hint: 'Lot, house, rooms, garden', size: { w: 30, d: 40 }, max: 400 },
}
