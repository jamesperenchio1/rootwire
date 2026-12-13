/**
 * What was just put down, so the scene can welcome it: a pop of scale and a puff of dust. The store reports new
 * things here after an edit; the scene reads it when they mount and forgets it a moment later.
 */
import type { Garden } from '@/model/garden'

const born = new Map<string, number>()
export interface Puff {
  x: number
  z: number
  y: number
  at: number
  r: number
}
export const puffs: Puff[] = []
const TTL = 1500

export const bornAt = (id: string) => born.get(id)

/** call with the garden before and after an edit that added items */
export function markFresh(prev: Garden, next: Garden, now = Date.now()) {
  const had = new Set<string>()
  for (const i of prev.items) had.add(i.id)
  let n = 0
  for (const it of next.items) {
    if (had.has(it.id)) continue
    born.set(it.id, now)
    // one puff per new top-level thing (a bed of forty plants is one puff, not forty)
    if (!it.parent && it.thing !== 'plant' && puffs.length < 40) puffs.push({ x: it.x, z: it.z, y: it.y ?? 0, at: now, r: Math.max(0.3, Math.min(1.4, (it.w ?? 0.6) * 0.5)) })
    if (++n > 300) break
  }
  if (born.size > 600) for (const [k, t] of born) if (now - t > TTL * 4) born.delete(k)
  while (puffs.length && now - (puffs[0] as Puff).at > TTL * 2) puffs.shift()
}
