/**
 * The design catalog: materials, room and zone types, styles and placeable objects. Everything here is data
 * validated by zod at import (see ./index.ts), so adding an object is one more entry in a category file, and a
 * typo in a material or room id fails the catalog test instead of rendering a pink box.
 */
import { z } from 'zod'

/* ------------------------------------------------------------------ materials */

export const MaterialUse = z.enum(['floor', 'wall', 'ceiling', 'trim', 'facade', 'roof', 'ground', 'counter', 'fabric', 'frame', 'metal', 'glass', 'water'])

/** a PBR texture set fetched by scripts/fetch-assets.mjs (or none: flat colour) */
export const TextureKey = z.enum(['grass', 'soil', 'wood', 'concrete', 'gravel', 'paving', 'bark', 'plastic', 'woodfloor', 'tiles', 'bricks', 'marble', 'plaster', 'fabric', 'roof', 'stone'])

export const Material = z.object({
  id: z.string(),
  name: z.string(),
  uses: z.array(MaterialUse).min(1),
  /** base colour (multiplies the texture when there is one) */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  roughness: z.number().min(0).max(1).default(0.7),
  metalness: z.number().min(0).max(1).default(0),
  opacity: z.number().min(0).max(1).default(1),
  texture: TextureKey.optional(),
  /** texture repeat size in metres */
  tile: z.number().positive().default(1),
  /** styles it belongs to (style ids) */
  styles: z.array(z.string()).default([]),
  /** rough installed cost per m² (or per item for fabrics), in the catalog currency */
  price: z.number().min(0).optional(),
  outdoor: z.boolean().default(false),
  /** tone used for warmth/consistency analysis */
  tone: z.enum(['warm', 'neutral', 'cool']).default('neutral'),
  maintenance: z.enum(['low', 'medium', 'high']).default('medium'),
})

/* ------------------------------------------------------------------ rooms and zones */

export const RoomGroup = z.enum(['living', 'sleeping', 'kitchen', 'wet', 'work', 'circulation', 'service', 'leisure', 'outdoor'])

export const RoomType = z.object({
  id: z.string(),
  name: z.string(),
  group: RoomGroup,
  /** sensible minimums for review (m², m) */
  minArea: z.number().positive(),
  minWidth: z.number().positive(),
  /** a comfortable size, for templates and the assistant */
  typical: z.object({ w: z.number(), d: z.number() }),
  /** object functions (DesignObject.func) a working room of this type needs */
  needs: z.array(z.string()).default([]),
  /** object ids that suit it, best first */
  suggested: z.array(z.string()).default([]),
  /** rooms it should connect to directly (room type ids, or zone type ids for outdoor links) */
  adjacent: z.array(z.string()).default([]),
  /** default finishes (material ids) */
  floor: z.string(),
  wall: z.string(),
  ceiling: z.string().default('plaster-white'),
  /** wet rooms want tiles and ventilation; private rooms want doors */
  wet: z.boolean().default(false),
  privacy: z.enum(['public', 'semi', 'private']).default('semi'),
  /** target illuminance, lux */
  lux: z.number().positive().default(150),
  /** plan fill colour */
  tint: z.string(),
})

export const ZoneType = z.object({
  id: z.string(),
  name: z.string(),
  surface: z.string(),
  /** object functions an outdoor room of this kind needs (e.g. seating, shade) */
  needs: z.array(z.string()).default([]),
  suggested: z.array(z.string()).default([]),
  adjacent: z.array(z.string()).default([]),
  /** planted zones accept plants dropped onto them */
  planted: z.boolean().default(false),
  /** people sit here for long: wants shade */
  wantsShade: z.boolean().default(false),
  minArea: z.number().positive().default(4),
  tint: z.string(),
})

/* ------------------------------------------------------------------ styles */

export const Style = z.object({
  id: z.string(),
  name: z.string(),
  blurb: z.string(),
  /** the palette: main colours, accents */
  palette: z.array(z.string()).min(3),
  /** preferred materials, best first, per use */
  materials: z.object({
    floor: z.array(z.string()).default([]),
    wall: z.array(z.string()).default([]),
    facade: z.array(z.string()).default([]),
    roof: z.array(z.string()).default([]),
    ground: z.array(z.string()).default([]),
    fabric: z.array(z.string()).default([]),
    frame: z.array(z.string()).default([]),
  }),
  roof: z.enum(['flat', 'gable', 'hip', 'shed', 'none']).default('gable'),
  tone: z.enum(['warm', 'neutral', 'cool']).default('neutral'),
  /** plant character for the landscape: tag words matched against plants */
  planting: z.array(z.string()).default([]),
  /** words describing it, for search and the assistant */
  tags: z.array(z.string()).default([]),
})

/* ------------------------------------------------------------------ objects */

export const ObjectCategory = z.enum([
  'seating',
  'tables',
  'beds',
  'storage',
  'kitchen',
  'appliances',
  'bathroom',
  'lighting',
  'decor',
  'textiles',
  'office',
  'kids',
  'fitness',
  'media',
  'outdoor-living',
  'outdoor-dining',
  'outdoor-kitchen',
  'pool',
  'garden',
  'structures',
  'vehicles',
  'utilities',
])

/** the procedural model that draws it (components/scene/property/archetypes.ts) */
export const Archetype = z.enum([
  'box',
  'cabinet',
  'counter',
  'island',
  'table',
  'round-table',
  'coffee-table',
  'chair',
  'stool',
  'armchair',
  'sofa',
  'sectional',
  'bed',
  'crib',
  'desk',
  'shelf',
  'wardrobe',
  'dresser',
  'nightstand',
  'tv',
  'floor-lamp',
  'table-lamp',
  'pendant',
  'ceiling-light',
  'wall-light',
  'downlight',
  'rug',
  'curtain',
  'mirror',
  'art',
  'vase',
  'potted-plant',
  'fridge',
  'range',
  'cooktop',
  'dishwasher',
  'washer',
  'sink',
  'toilet',
  'bathtub',
  'shower',
  'vanity',
  'lounger',
  'umbrella',
  'grill',
  'firepit',
  'pergola',
  'gazebo',
  'shed',
  'bench',
  'planter',
  'hammock',
  'heater',
  'outdoor-shower',
  'trampoline',
  'car',
  'bollard',
  'water-feature',
  'piano',
  'treadmill',
  'bike',
  'fan',
  'string-lights',
  'fence-panel',
  'swing',
])

export const ObjectFunc = z.enum([
  'seating',
  'sofa',
  'dining-table',
  'dining-chair',
  'bed',
  'nightstand',
  'wardrobe',
  'storage',
  'counter',
  'island',
  'sink',
  'cooktop',
  'oven',
  'fridge',
  'dishwasher',
  'washer',
  'toilet',
  'shower',
  'bath',
  'basin',
  'desk',
  'desk-chair',
  'tv',
  'light',
  'rug',
  'shade',
  'grill',
  'fire',
  'lounger',
  'table',
  'mirror',
  'plant',
  'art',
  'crib',
  'exercise',
  'parking',
])

export const Clearance = z.object({
  /** free space needed to use it, metres, in its own frame: front is +z (the way it faces) */
  front: z.number().min(0).default(0),
  back: z.number().min(0).default(0),
  left: z.number().min(0).default(0),
  right: z.number().min(0).default(0),
})

export const DesignObject = z.object({
  id: z.string(),
  name: z.string(),
  category: ObjectCategory,
  archetype: Archetype,
  /** what it does, for review rules and room needs */
  func: z.array(ObjectFunc).default([]),
  /** default size, metres */
  size: z.object({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }),
  resizable: z.boolean().default(false),
  clearance: Clearance.default({ front: 0, back: 0, left: 0, right: 0 }),
  /** room/zone type ids it suits; empty = anywhere it can stand */
  rooms: z.array(z.string()).default([]),
  styles: z.array(z.string()).default([]),
  /** material slots the model has, with their defaults */
  slots: z.record(z.string(), z.string()).default({}),
  price: z.number().min(0).default(0),
  mount: z.enum(['floor', 'wall', 'ceiling', 'counter']).default('floor'),
  /** height above the floor for wall/ceiling mounts (wall: centre height) */
  mountY: z.number().optional(),
  place: z.enum(['indoor', 'outdoor', 'both']).default('indoor'),
  light: z.object({ lumens: z.number().positive(), kelvin: z.number().positive(), kind: z.enum(['ambient', 'task', 'accent']) }).optional(),
  seats: z.number().int().min(0).optional(),
  sleeps: z.number().int().min(0).optional(),
  tags: z.array(z.string()).default([]),
  hint: z.string().optional(),
})

export type MaterialUse = z.infer<typeof MaterialUse>
export type TextureKey = z.infer<typeof TextureKey>
export type Material = z.infer<typeof Material>
export type RoomGroup = z.infer<typeof RoomGroup>
export type RoomType = z.infer<typeof RoomType>
export type ZoneType = z.infer<typeof ZoneType>
export type Style = z.infer<typeof Style>
export type ObjectCategory = z.infer<typeof ObjectCategory>
export type Archetype = z.infer<typeof Archetype>
export type ObjectFunc = z.infer<typeof ObjectFunc>
export type DesignObject = z.infer<typeof DesignObject>
export type DesignObjectInput = z.input<typeof DesignObject>
export type MaterialInput = z.input<typeof Material>
export type RoomTypeInput = z.input<typeof RoomType>
export type ZoneTypeInput = z.input<typeof ZoneType>
export type StyleInput = z.input<typeof Style>
