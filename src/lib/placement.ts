/**
 * What happens when you tap the garden with something picked from the sidebar.
 * Pure functions on a Garden so they can be tested and used for the ghost preview.
 */
import { getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import { type Garden, type Item, uid } from '@/model/garden'
import { designPreview } from './property/placeDesign'
import { clampToPlot, containerAt, plantSpot, sizeOf, snap, toLocal, worldPos } from './layout'

export type Placing =
  | { kind: 'thing'; id: string }
  | { kind: 'plant'; id: string }
  | { kind: 'smart'; id: string }
  | { kind: 'build'; id: string }
  /** a catalogue object or landscape plant (catalog/design), on the floor at `level` when it lands in a room */
  | { kind: 'design'; id: string; level?: number }

export interface Preview {
  ok: boolean
  /** plain-words reason when not ok, or a hint when ok */
  say?: string
  /** world position for the ghost */
  x: number
  z: number
  y: number
  /** the item(s) that would be added (world coordinates for top-level ones) */
  adds: Item[]
}

export const PASS_THROUGH = new Set(['greenhouse', 'tent'])
const isTree = (plantId: string) => {
  const c = getPlant(plantId)?.category
  return c === 'tree' || c === 'tree-fruit' || plantId === 'banana-dwarf'
}

export function footprint(it: Pick<Item, 'x' | 'z' | 'rot'> & { w: number; d: number }) {
  // axis-aligned box of the rotated rectangle
  const c = Math.abs(Math.cos(it.rot))
  const s = Math.abs(Math.sin(it.rot))
  const hw = (it.w * c + it.d * s) / 2
  const hd = (it.w * s + it.d * c) / 2
  return { x0: it.x - hw, x1: it.x + hw, z0: it.z - hd, z1: it.z + hd }
}

/** the top-level item a new footprint would overlap, if any */
export function overlapping(g: Garden, cand: { thing: string; x: number; z: number; rot: number; w: number; d: number }, ignore?: string) {
  if (PASS_THROUGH.has(cand.thing)) return undefined
  const a = footprint(cand)
  const eps = 0.01
  return g.items.find((i) => {
    if (i.parent || i.id === ignore || PASS_THROUGH.has(i.thing)) return false
    if (i.thing === 'plant' && !isTree(i.plantId ?? '')) return false
    const sz = sizeOf(i)
    const tw = i.thing === 'plant' ? sz.w * 0.3 : sz.w
    const td = i.thing === 'plant' ? sz.d * 0.3 : sz.d
    const b = footprint({ x: i.x, z: i.z, rot: i.rot, w: tw, d: td })
    return a.x0 < b.x1 - eps && a.x1 > b.x0 + eps && a.z0 < b.z1 - eps && a.z1 > b.z0 + eps
  })
}

const inPlot = (g: Garden, x: number, z: number) => Math.abs(x) <= g.size.w / 2 && Math.abs(z) <= g.size.d / 2

/** pot or patch that gets made when a plant is dropped on bare ground */
function autoContainerFor(g: Garden, plantId: string): string {
  const sp = getPlant(plantId)?.spacingCm ?? 30
  if (g.kind === 'balcony' || g.kind === 'indoor') return sp <= 25 ? 'pot-s' : sp <= 40 ? 'pot-m' : 'pot-l'
  return 'row'
}

const nameOf = (it: Item) => (it.thing === 'plant' ? getPlant(it.plantId ?? '')?.common : getThing(it.thing)?.name) ?? 'something'

export function preview(g: Garden, placing: Placing, x: number, z: number, now = new Date().toISOString(), rot = 0): Preview {
  const base = { x, z, y: 0 }
  if (!inPlot(g, x, z)) return { ...base, ok: false, say: 'That’s outside your garden.', adds: [] }

  // smart parts are placed by src/lib/smartPlacement.ts, builds by src/lib/blueprint.ts
  if (placing.kind === 'smart' || placing.kind === 'build') return { ...base, ok: false, adds: [] }

  if (placing.kind === 'design') {
    const d = designPreview(g, placing.id, x, z, rot, placing.level)
    return { x: d.item?.x ?? x, z: d.item?.z ?? z, y: 0, ok: d.ok, say: d.say ?? (d.room ? `Into the ${d.room.toLowerCase()}` : undefined), adds: d.item ? [d.item] : [] }
  }

  if (placing.kind === 'thing') {
    const t = getThing(placing.id)
    if (!t) return { ...base, ok: false, adds: [] }
    const it: Item = { id: uid('t'), thing: t.id, x: snap(x), z: snap(z), rot, look: t.looks[0]?.id }
    clampToPlot(g, it)
    const hit = overlapping(g, { thing: t.id, x: it.x, z: it.z, rot, w: t.size.w, d: t.size.d })
    if (hit) return { x: it.x, z: it.z, y: 0, ok: false, say: `It would overlap the ${nameOf(hit).toLowerCase()}.`, adds: [it] }
    return { x: it.x, z: it.z, y: 0, ok: true, adds: [it] }
  }

  const plantId = placing.id
  const p = getPlant(plantId)
  if (!p) return { ...base, ok: false, adds: [] }
  const box = containerAt(g, x, z)
  if (box) {
    if (isTree(plantId) && !/pot-l|grow-bag/.test(box.thing))
      return { ...base, ok: false, say: `${p.common} needs open ground or a big pot.`, adds: [] }
    const l = toLocal(g, box, x, z)
    const spot = plantSpot(g, box, plantId, l.x, l.z)
    if ('error' in spot) return { ...base, ok: false, say: spot.error, adds: [] }
    const child: Item = { id: uid('p'), thing: 'plant', plantId, plantedAt: now, parent: box.id, x: spot.x, z: spot.z, rot: Math.random() * Math.PI * 2 }
    const w = worldPos({ ...g, items: [...g.items, child] }, child)
    return { x: w.x, z: w.z, y: 0, ok: true, adds: [child], say: `Into the ${nameOf(box).toLowerCase()}` }
  }

  // bare ground
  if (isTree(plantId)) {
    const it: Item = { id: uid('p'), thing: 'plant', plantId, plantedAt: now, x: snap(x, 0.1), z: snap(z, 0.1), rot: Math.random() * Math.PI * 2 }
    const hit = overlapping(g, { thing: 'plant', x: it.x, z: it.z, rot: 0, w: 0.4, d: 0.4 })
    if (hit) return { ...base, ok: false, say: `Too close to the ${nameOf(hit).toLowerCase()}.`, adds: [] }
    return { x: it.x, z: it.z, y: 0, ok: true, adds: [it], say: 'Planted in the ground' }
  }
  const cid = autoContainerFor(g, plantId)
  const t = getThing(cid)
  if (!t) return { ...base, ok: false, adds: [] }
  const sp = Math.max(0.2, p.spacingCm / 100)
  const size = cid === 'row' ? { w: snap(Math.max(0.4, sp * 1.1)), d: snap(Math.max(0.4, sp * 1.1)) } : {}
  const c: Item = { id: uid('t'), thing: cid, x: snap(x), z: snap(z), rot: 0, look: t.looks[0]?.id, ...size }
  clampToPlot(g, c)
  const sz = sizeOf(c)
  const hit = overlapping(g, { thing: cid, x: c.x, z: c.z, rot: 0, w: sz.w, d: sz.d })
  if (hit) return { x: c.x, z: c.z, y: 0, ok: false, say: `No room next to the ${nameOf(hit).toLowerCase()}.`, adds: [] }
  const child: Item = { id: uid('p'), thing: 'plant', plantId, plantedAt: now, parent: c.id, x: 0, z: 0, rot: Math.random() * Math.PI * 2 }
  return {
    x: c.x,
    z: c.z,
    y: 0,
    ok: true,
    adds: [c, child],
    say: cid === 'row' ? 'Dig a patch here' : `Plant it in a ${t.name.toLowerCase()}`,
  }
}

/** move a top-level item; returns a reason when it can't go there */
export function moveTo(g: Garden, id: string, x: number, z: number): string | undefined {
  const it = g.items.find((i) => i.id === id)
  if (!it) return
  if (it.parent) {
    // plants move inside their container, or into another one
    const box = containerAt(g, x, z)
    if (!box || box.id === id) return 'Plants need to stay in a bed or pot.'
    const l = toLocal(g, box, x, z)
    const others = { ...g, items: g.items.filter((i) => i.id !== id) }
    const spot = plantSpot(others, box, it.plantId ?? '', l.x, l.z)
    if ('error' in spot) return spot.error
    it.parent = box.id
    it.x = spot.x
    it.z = spot.z
    return
  }
  const sz = sizeOf(it)
  const cand = { ...it, x: snap(x), z: snap(z) }
  clampToPlot(g, cand)
  const hit = overlapping(g, { thing: it.thing, x: cand.x, z: cand.z, rot: it.rot, w: sz.w, d: sz.d }, id)
  if (hit) return `It would overlap the ${nameOf(hit).toLowerCase()}.`
  it.x = cand.x
  it.z = cand.z
}
