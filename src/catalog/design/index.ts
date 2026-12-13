import { materials as materialInputs } from './materials'
import { objects as objectInputs } from './objects'
import { roomTypes as roomInputs, zoneTypes as zoneInputs } from './spaces'
import { styles as styleInputs } from './styles'
import { DesignObject, Material, type MaterialUse, type ObjectCategory, RoomType, Style, ZoneType } from './types'

export * from './types'

/** parsed, defaults applied; throws at import if an entry is malformed */
export const materials: Material[] = materialInputs.map((m) => Material.parse(m))
export const roomTypes: RoomType[] = roomInputs.map((r) => RoomType.parse(r))
export const zoneTypes: ZoneType[] = zoneInputs.map((z) => ZoneType.parse(z))
export const styles: Style[] = styleInputs.map((s) => Style.parse(s))
export const designObjects: DesignObject[] = objectInputs.map((o) => DesignObject.parse(o))

function index<T extends { id: string }>(list: T[], kind: string) {
  const m = new Map<string, T>()
  for (const x of list) {
    if (m.has(x.id)) throw new Error(`Duplicate ${kind} id: ${x.id}`)
    m.set(x.id, x)
  }
  return m
}

const materialMap = index(materials, 'material')
const roomMap = index(roomTypes, 'room type')
const zoneMap = index(zoneTypes, 'zone type')
const styleMap = index(styles, 'style')
const objectMap = index(designObjects, 'object')

export const getMaterial = (id: string | undefined) => (id ? materialMap.get(id) : undefined)
export const getRoomType = (id: string | undefined) => (id ? roomMap.get(id) : undefined)
export const getZoneType = (id: string | undefined) => (id ? zoneMap.get(id) : undefined)
export const getStyle = (id: string | undefined) => (id ? styleMap.get(id) : undefined)
export const getObject = (id: string | undefined) => (id ? objectMap.get(id) : undefined)
export const isDesignObject = (thing: string) => objectMap.has(thing)

export const materialsFor = (use: MaterialUse) => materials.filter((m) => m.uses.includes(use))

export const OBJECT_CATEGORIES: { id: ObjectCategory; name: string }[] = [
  { id: 'seating', name: 'Seating' },
  { id: 'tables', name: 'Tables' },
  { id: 'beds', name: 'Beds' },
  { id: 'storage', name: 'Storage' },
  { id: 'kitchen', name: 'Kitchen' },
  { id: 'appliances', name: 'Appliances' },
  { id: 'bathroom', name: 'Bathroom' },
  { id: 'lighting', name: 'Lighting' },
  { id: 'textiles', name: 'Rugs & textiles' },
  { id: 'decor', name: 'Decor' },
  { id: 'office', name: 'Office' },
  { id: 'media', name: 'Media & music' },
  { id: 'kids', name: 'Kids' },
  { id: 'fitness', name: 'Fitness' },
  { id: 'outdoor-living', name: 'Outdoor living' },
  { id: 'outdoor-dining', name: 'Outdoor dining' },
  { id: 'outdoor-kitchen', name: 'Outdoor kitchen' },
  { id: 'pool', name: 'Pool' },
  { id: 'garden', name: 'Garden' },
  { id: 'structures', name: 'Structures' },
  { id: 'utilities', name: 'Utilities' },
  { id: 'vehicles', name: 'Vehicles' },
]

/**
 * Rank objects for a space: suggested for the room type first, then ones compatible with it, nudged up when they
 * share the project's style. Everything else stays available, just lower.
 */
export function rankObjects(list: DesignObject[], ctx: { room?: string; style?: string; outdoor?: boolean }): DesignObject[] {
  const rt = ctx.room ? getRoomType(ctx.room) ?? getZoneType(ctx.room) : undefined
  const suggested = rt?.suggested ?? []
  const score = (o: DesignObject) => {
    let s = 0
    const si = suggested.indexOf(o.id)
    if (si >= 0) s += 100 - si
    if (ctx.room && o.rooms.includes(ctx.room)) s += 40
    if (!o.rooms.length) s += 10
    if (ctx.style && o.styles.includes(ctx.style)) s += 25
    if (ctx.style) {
      const st = getStyle(ctx.style)
      if (st) for (const mat of Object.values(o.slots)) if (getMaterial(mat)?.styles.includes(ctx.style)) s += 4
    }
    if (ctx.outdoor !== undefined) {
      const fits = o.place === 'both' || (o.place === 'outdoor') === ctx.outdoor
      s += fits ? 20 : -60
    }
    return s
  }
  return [...list].map((o) => ({ o, s: score(o) })).sort((a, b) => b.s - a.s || a.o.name.localeCompare(b.o.name)).map((x) => x.o)
}

/** materials ranked for a use under a style: the style's own picks first, then any tagged with it */
export function rankMaterials(use: MaterialUse, styleId?: string): Material[] {
  const list = materialsFor(use)
  const st = getStyle(styleId)
  const key = (use === 'counter' ? 'floor' : use === 'trim' ? 'frame' : use) as keyof Style['materials']
  const picks = st?.materials[key] ?? []
  const score = (m: Material) => {
    const i = picks.indexOf(m.id)
    return (i >= 0 ? 100 - i : 0) + (styleId && m.styles.includes(styleId) ? 20 : 0)
  }
  return [...list].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
}

export const catalogCounts = () => ({ objects: designObjects.length, materials: materials.length, roomTypes: roomTypes.length, zoneTypes: zoneTypes.length, styles: styles.length })
