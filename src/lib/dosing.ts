/**
 * What a dosing pump or a bottle pours: which generic products from the engine's chemistry (engine/hydro/products.ts)
 * go in, so a hand dose and a dosing pump change the water exactly the same way (ions, alkalinity, pH and EC all
 * come from the chemistry model, not from a shortcut here).
 *  - pH Down: phosphoric acid 25 % (adds phosphorus too: watch it)
 *  - pH Up: potassium hydroxide, diluted (adds potassium)
 *  - Nutrients A+B: Part A and Part B grow, half each
 */
import { RESERVOIRS } from '@/catalog/smart'
import type { Garden, Item } from '@/model/garden'
import { worldPos } from './layout'

export type DoseKind = 'ph-down' | 'ph-up' | 'nutrient'

export const DOSE_INFO: Record<DoseKind, { name: string; short: string; /** product ids, each getting an equal share of the amount */ products: string[] }> = {
  'ph-down': { name: 'pH Down', short: 'pH−', products: ['ph-down-phos'] },
  'ph-up': { name: 'pH Up', short: 'pH+', products: ['ph-up-koh'] },
  nutrient: { name: 'Nutrients A+B', short: 'A+B', products: ['part-a', 'part-b-grow'] },
}

/** the product pours that make up `ml` of a concentrate */
export function dosePours(kind: DoseKind, ml: number): { product: string; amount: number }[] {
  const ps = DOSE_INFO[kind].products
  return ps.map((product) => ({ product, amount: ml / ps.length }))
}

/** how far from a reservoir a dosing pump or probe can stand and still be taken to belong to it, metres */
export const DOSE_REACH_M = 1.5

/**
 * The reservoir an item belongs to: the one it sits inside (a probe in a tank), else the nearest within reach.
 * `isReservoir` lets the engine ask only for reservoirs that really hold solution.
 */
export function nearestReservoir(g: Garden, id: string, isReservoir: (it: Item) => boolean = (it) => RESERVOIRS.includes(it.thing)): string | undefined {
  const it = g.items.find((i) => i.id === id)
  if (!it) return undefined
  const host = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
  if (host && isReservoir(host)) return host.id
  const p = worldPos(g, it)
  let best: string | undefined
  let bd = DOSE_REACH_M
  for (const r of g.items) {
    if (r.id === id || !isReservoir(r)) continue
    const q = worldPos(g, r)
    const d = Math.hypot(q.x - p.x, q.z - p.z)
    if (d <= bd) {
      bd = d
      best = r.id
    }
  }
  return best
}
