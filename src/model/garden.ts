import { z } from 'zod'

/** Where the garden is. Set once from the browser (or a search); templates never change it. */
export const Place = z.object({
  name: z.string(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  timezone: z.string().optional(),
  countryCode: z.string().optional(),
  source: z.enum(['gps', 'search', 'default']),
})

export const GardenKind = z.enum(['balcony', 'backyard', 'indoor', 'greenhouse', 'farm'])

/** Anything placed in the garden. Plants sit inside a bed/pot via `parent`. */
export const Item = z.object({
  id: z.string(),
  /** id in the things catalog, or 'plant' */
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
  label: z.string().optional(),
  plantId: z.string().optional(),
  plantedAt: z.string().optional(),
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
  /** tasks ticked off, by task key */
  done: z.record(z.string(), z.string()).default({}),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Place = z.infer<typeof Place>
export type GardenKind = z.infer<typeof GardenKind>
export type Item = z.infer<typeof Item>
export type Garden = z.infer<typeof Garden>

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
}
