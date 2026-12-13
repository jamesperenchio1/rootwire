import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { getObject } from '@/catalog/design'
import { type Garden, type Item, uid } from '@/model/garden'

const r3 = (x: number) => Math.round(x * 1000) / 1000
export const snap = (x: number, step = 0.05) => r3(Math.round(x / step) * step)

export function sizeOf(it: Item): { w: number; d: number; h: number } {
  if (it.thing === 'plant') {
    const p = it.plantId ? getPlant(it.plantId) : undefined
    const s = (p?.spacingCm ?? 30) / 100
    return { w: s, d: s, h: (p?.heightCm ?? 40) / 100 }
  }
  const sm = getSmart(it.thing)
  if (sm) return { w: it.w ?? sm.size.w, d: it.d ?? sm.size.d, h: it.h ?? sm.size.h }
  const t = getThing(it.thing)
  const o = t ? undefined : getObject(it.thing)
  const size = t?.size ?? o?.size
  return { w: it.w ?? size?.w ?? 0.5, d: it.d ?? size?.d ?? 0.5, h: it.h ?? size?.h ?? 0.3 }
}

/** litres a tank or barrel holds (the catalogue figure, scaled by its size) */
export function tankLitres(it: Item): number {
  const t = getThing(it.thing)
  if (!t?.capacityL) return 0
  const sz = sizeOf(it)
  return Math.round(t.capacityL * ((sz.w * sz.d * sz.h) / (t.size.w * t.size.d * t.size.h)))
}

/** world-space centre of an item (children are relative to their parent, rotated with it) */
export function worldPos(g: Garden, it: Item): { x: number; z: number; rot: number } {
  if (!it.parent) return { x: it.x, z: it.z, rot: it.rot }
  const p = g.items.find((i) => i.id === it.parent)
  if (!p) return { x: it.x, z: it.z, rot: it.rot }
  const pw = worldPos(g, p)
  const c = Math.cos(pw.rot)
  const s = Math.sin(pw.rot)
  // three.js rotation about +Y: x' = x cos + z sin, z' = -x sin + z cos
  return { x: pw.x + it.x * c + it.z * s, z: pw.z - it.x * s + it.z * c, rot: pw.rot + it.rot }
}

/** convert a world point into an item's local frame */
export function toLocal(g: Garden, parent: Item, x: number, z: number) {
  const pw = worldPos(g, parent)
  const dx = x - pw.x
  const dz = z - pw.z
  const c = Math.cos(pw.rot)
  const s = Math.sin(pw.rot)
  return { x: dx * c - dz * s, z: dx * s + dz * c }
}

/** top surface height where plants sit */
export function plantSurface(it: Item): number {
  const t = getThing(it.thing)
  if (!t) return 0
  if (it.thing === 'nft-channel') return sizeOf(it).h
  if (it.thing === 'tower') return 0
  return sizeOf(it).h * 0.92
}

/** the plant-holding item under a world point, if any (topmost / smallest wins) */
export function containerAt(g: Garden, x: number, z: number): Item | undefined {
  const hits = g.items.filter((it) => {
    if (it.thing === 'plant' || !getThing(it.thing)?.holdsPlants) return false
    const l = toLocal(g, it, x, z)
    const { w, d } = sizeOf(it)
    if (getThing(it.thing)?.round) return Math.hypot(l.x, l.z) <= w / 2
    return Math.abs(l.x) <= w / 2 && Math.abs(l.z) <= d / 2
  })
  return hits.sort((a, b) => sizeOf(a).w * sizeOf(a).d - sizeOf(b).w * sizeOf(b).d)[0]
}

const spacingOf = (plantId: string) => Math.max(0.05, (getPlant(plantId)?.spacingCm ?? 30) / 100)

/**
 * Where a plant dropped at local point (x,z) in a container should go: snapped to the
 * plant's spacing grid inside the bed, or undefined when there's no room there.
 */
export function plantSpot(
  g: Garden,
  container: Item,
  plantId: string,
  x: number,
  z: number,
): { x: number; z: number } | { error: string } {
  const sp = spacingOf(plantId)
  const { w, d } = sizeOf(container)
  const round = getThing(container.thing)?.round
  if (round) {
    const siblings = g.items.filter((i) => i.parent === container.id)
    if (w < sp * 1.6) {
      if (siblings.length) return { error: 'This pot is full. Use a bigger pot for more plants.' }
      return { x: 0, z: 0 }
    }
  }
  const cols = Math.max(1, Math.floor(w / sp + 1e-6))
  const rows = Math.max(1, Math.floor(d / sp + 1e-6))
  const ox = -((cols - 1) * sp) / 2
  const oz = -((rows - 1) * sp) / 2
  const c = Math.min(cols - 1, Math.max(0, Math.round((x - ox) / sp)))
  const r = Math.min(rows - 1, Math.max(0, Math.round((z - oz) / sp)))
  const spot = { x: r3(ox + c * sp), z: r3(oz + r * sp) }
  const clash = g.items.some((i) => {
    if (i.parent !== container.id || i.thing !== 'plant') return false
    const need = (sp + spacingOf(i.plantId ?? '')) / 2
    return Math.hypot(i.x - spot.x, i.z - spot.z) < need * 0.9
  })
  if (clash) return { error: 'Too close to another plant. Try a free spot.' }
  return spot
}

/** Fill every free spot in a container with a plant at its spacing. Returns how many were added. */
export function fillContainer(g: Garden, container: Item, plantId: string, plantedAt: string): number {
  const sp = spacingOf(plantId)
  const { w, d } = sizeOf(container)
  const round = getThing(container.thing)?.round
  const cols = Math.max(1, Math.floor(w / sp + 1e-6))
  const rows = Math.max(1, Math.floor(d / sp + 1e-6))
  let added = 0
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = -((cols - 1) * sp) / 2 + c * sp
      const z = -((rows - 1) * sp) / 2 + r * sp
      if (round && Math.hypot(x, z) > w / 2) continue
      const spot = plantSpot(g, container, plantId, x, z)
      if ('error' in spot) continue
      g.items.push({ id: uid('p'), thing: 'plant', plantId, plantedAt, parent: container.id, x: spot.x, z: spot.z, rot: Math.random() * Math.PI * 2 })
      added++
    }
  return added
}

/** keep a top-level item inside the plot */
export function clampToPlot(g: Garden, it: Item) {
  if (it.parent) return
  const { w, d } = sizeOf(it)
  const hw = g.size.w / 2
  const hd = g.size.d / 2
  // conservative: use the larger half-extent so rotated items stay in
  const e = it.rot % Math.PI === 0 ? { x: w / 2, z: d / 2 } : { x: Math.max(w, d) / 2, z: Math.max(w, d) / 2 }
  it.x = snap(Math.min(hw - Math.min(e.x, hw), Math.max(-hw + Math.min(e.x, hw), it.x)))
  it.z = snap(Math.min(hd - Math.min(e.z, hd), Math.max(-hd + Math.min(e.z, hd), it.z)))
}

/** delete an item and everything inside it */
export function removeItem(g: Garden, id: string) {
  const gone = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const i of g.items)
      if (i.parent && gone.has(i.parent) && !gone.has(i.id)) {
        gone.add(i.id)
        grew = true
      }
  }
  g.items = g.items.filter((i) => !gone.has(i.id))
}
