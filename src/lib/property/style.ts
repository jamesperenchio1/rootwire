/**
 * Applying a style to the whole property: building shell, room finishes, terraces and soft furnishings take the
 * style's preferred materials. Wet rooms keep their tiles, lawns and decks keep their surface, and objects only
 * change the slots they actually have.
 */
import { getMaterial, getObject, getRoomType, getStyle, getZoneType } from '@/catalog/design'
import type { MaterialUse } from '@/catalog/design/types'
import type { Garden } from '@/model/garden'

const HARD_ZONES = new Set(['patio', 'outdoor-dining', 'outdoor-kitchen', 'lounge', 'firepit-area', 'pool-area', 'courtyard', 'entry-garden', 'driveway'])

/** the first id in `ids` that is a material for `use` (and outdoor-rated when asked) */
function pick(ids: string[], use: MaterialUse, outdoor = false): string | undefined {
  return ids.find((id) => {
    const m = getMaterial(id)
    return m && m.uses.includes(use) && (!outdoor || m.outdoor)
  })
}

/** returns how many finishes changed */
export function restyle(g: Garden, styleId: string): number {
  const st = getStyle(styleId)
  const p = g.property
  if (!st || !p) return 0
  let n = 0
  const put = <T extends object, K extends keyof T>(o: T, k: K, v: T[K] | undefined) => {
    if (v === undefined || o[k] === v) return
    o[k] = v
    n++
  }
  p.style = st.id
  for (const b of p.buildings) {
    b.style = st.id
    put(b, 'facade', pick(st.materials.facade, 'facade'))
    put(b.roof, 'mat', pick(st.materials.roof, 'roof'))
    if (b.roof.kind !== 'none') put(b.roof, 'kind', st.roof)
    for (const f of b.floors)
      for (const r of f.rooms) {
        const rt = getRoomType(r.type)
        if (rt?.wet || rt?.group === 'service' || rt?.group === 'outdoor') continue
        put(r, 'floor', pick(st.materials.floor, 'floor'))
        put(r, 'wall', pick(st.materials.wall, 'wall'))
      }
  }
  for (const z of p.zones) {
    if (!HARD_ZONES.has(z.type)) continue
    const outdoorGround = st.materials.ground.filter((id) => id !== 'lawn' && !id.startsWith('deck'))
    put(z, 'surface', pick(outdoorGround, 'ground', true) ?? pick(outdoorGround, 'floor', true) ?? getZoneType(z.type)?.surface)
  }
  for (const it of g.items) {
    const def = getObject(it.thing)
    if (!def) continue
    const outdoor = def.place === 'outdoor'
    for (const slot of ['fabric', 'frame'] as const) {
      if (!(slot in def.slots)) continue
      const m = pick(st.materials[slot], slot, outdoor)
      if (!m) continue
      it.mats ??= {}
      put(it.mats, slot, m)
    }
  }
  return n
}
