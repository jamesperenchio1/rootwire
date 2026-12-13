/**
 * Growing support: trellis, net, stakes. A plant that climbs (or is trained) is *attached* to a support,
 * tied at several heights, and the garden can tell when it is not: `params.supportId` on the plant item is
 * the single source of truth for the relationship, `params.ties` how many tie points hold it, and
 * `params.training` how it is being trained.
 */
import { getPlant } from '@/catalog'
import { type Garden, type Item } from '@/model/garden'
import { sizeOf, worldPos } from './layout'
import { kindOf } from './domain'

/** plants that need something to climb or be trained on */
const CLIMBERS = new Set(['tomato-indeterminate', 'tomato-cherry', 'cucumber', 'pea-snap', 'grape', 'hops', 'melon-cantaloupe', 'cannabis-photoperiod'])
export const needsSupport = (plantId?: string) => !!plantId && (CLIMBERS.has(plantId) || getPlant(plantId)?.category === 'vine-fruit')

export type Training = 'vertical' | 'scrog' | 'lst' | 'topping'
export const TRAININGS: { id: Training; label: string; hint: string }[] = [
  { id: 'vertical', label: 'Grow it up', hint: 'Tie the main stem upward as it climbs' },
  { id: 'scrog', label: 'Screen of green', hint: 'Weave branches flat through a net' },
  { id: 'lst', label: 'Low-stress training', hint: 'Bend and tie branches down and out' },
  { id: 'topping', label: 'Topping', hint: 'Cut the tip so it bushes out' },
]

/** how far from a support a plant can still be tied to it, metres */
export const TIE_REACH = 0.6

export const isSupport = (it: Item) => kindOf(it.thing) === 'support'

/** distance from a point to a support's footprint (0 inside it) */
function distTo(g: Garden, sup: Item, x: number, z: number): number {
  const sz = sizeOf(sup)
  const w = worldPos(g, sup)
  const dx = x - w.x
  const dz = z - w.z
  const c = Math.cos(-w.rot)
  const s = Math.sin(-w.rot)
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  const ox = Math.max(0, Math.abs(lx) - sz.w / 2)
  const oz = Math.max(0, Math.abs(lz) - sz.d / 2)
  return Math.hypot(ox, oz)
}

/** one tie about every 30 cm of height, at least two */
export const tiesFor = (plantId?: string) => Math.max(2, Math.round(((getPlant(plantId ?? '')?.heightCm ?? 100) / 100) / 0.3))

/** tie every climber within reach to this support (mutates a draft); returns how many were tied */
export function tiePlants(g: Garden, supportId: string, training: Training = 'vertical', reach = TIE_REACH): number {
  const sup = g.items.find((i) => i.id === supportId)
  if (!sup) return 0
  let n = 0
  for (const p of g.items) {
    if (p.thing !== 'plant' || !needsSupport(p.plantId)) continue
    const w = worldPos(g, p)
    if (distTo(g, sup, w.x, w.z) > reach) continue
    p.params = { ...(p.params ?? {}), supportId, ties: tiesFor(p.plantId), training }
    n++
  }
  return n
}

export function untiePlant(g: Garden, plantItemId: string) {
  const p = g.items.find((i) => i.id === plantItemId)
  if (!p?.params) return
  const { supportId: _s, ties: _t, training: _tr, ...rest } = p.params
  p.params = Object.keys(rest).length ? rest : undefined
}

/** what is wrong with how a plant is supported, in plain words (empty when fine or not needed) */
export function supportProblem(g: Garden, plant: Item): string | undefined {
  if (plant.thing !== 'plant' || !needsSupport(plant.plantId)) return undefined
  const name = getPlant(plant.plantId ?? '')?.common.toLowerCase() ?? 'plant'
  const id = plant.params?.supportId
  const sup = typeof id === 'string' ? g.items.find((i) => i.id === id) : undefined
  if (!sup) return typeof id === 'string' ? `A ${name} was tied to a support that is gone.` : `A ${name} has nothing to climb. Add a trellis next to it.`
  const w = worldPos(g, plant)
  if (distTo(g, sup, w.x, w.z) > TIE_REACH) return `A ${name} is too far from its trellis to be tied to it.`
  return undefined
}

/** tie one plant to the nearest support (or `supportId`); returns false when there is none in reach */
export function tieOne(g: Garden, plantItemId: string, training: Training = 'vertical', supportId?: string): boolean {
  const p = g.items.find((i) => i.id === plantItemId)
  if (!p) return false
  const w = worldPos(g, p)
  const cands = g.items.filter((i) => isSupport(i) && (!supportId || i.id === supportId)).map((s) => ({ s, d: distTo(g, s, w.x, w.z) }))
  const best = cands.sort((a, b) => a.d - b.d)[0]
  if (!best || best.d > TIE_REACH) return false
  p.params = { ...(p.params ?? {}), supportId: best.s.id, ties: tiesFor(p.plantId), training }
  return true
}
