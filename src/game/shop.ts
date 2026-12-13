import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Placing } from '@/lib/store'
import { levelOf, priceOf } from './balance'
import { seedPrice } from './state'
import { useGame } from './store'

export interface ShopInfo {
  cost: number
  level: number
  locked: boolean
  afford: boolean
}

/** the price tag of something in the palette, or undefined outside a game */
export function shopInfo(kind: 'plant' | 'thing' | 'smart', id: string): ShopInfo | undefined {
  const s = useGame.getState().s
  if (!s) return undefined
  const p = priceOf(kind === 'plant' ? { thing: 'plant', plantId: id } : { thing: id })
  const cost = kind === 'plant' ? seedPrice(s, id) : p.cost
  const locked = p.level > levelOf(s.xp)
  return { cost, level: p.level, locked, afford: s.coins >= cost }
}

/** why the thing about to be placed cannot be, in a game */
export function lockReason(p: NonNullable<Placing>): string | undefined {
  const i = shopInfo(p.kind, p.id)
  if (!i?.locked) return undefined
  const name = p.kind === 'plant' ? getPlant(p.id)?.common : p.kind === 'smart' ? getSmart(p.id)?.name : getThing(p.id)?.name
  return `${name ?? 'That'} unlocks at level ${i.level}`
}
