/**
 * The game's hand on every garden edit: seeds, things and pipes cost coins, picking a crop sells it, and what you cannot
 * afford or have not unlocked is refused with a plain reason. One place covers every way of editing: the palette, the
 * assistant, the builders, paste, undo.
 */
import { getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import type { EditGate } from '@/lib/store'
import type { Garden, Harvest, Item } from '@/model/garden'
import { levelOf, pipeCost, priceOf, REFUND } from './balance'
import { plantName, sell, seedPrice, type GameState } from './state'
import { useGame } from './store'

const fmt = (n: number) => Math.ceil(n).toLocaleString()

/** a short name for an item, for messages */
const nameOf = (it: Item) => (it.thing === 'plant' ? (getPlant(it.plantId ?? '')?.common ?? 'plant') : (getThing(it.thing)?.name ?? it.thing))

/** what an edit does to the player: costs, refunds, picks to sell. Pure over (state, before, after). */
export function appraise(s: GameState, prev: Garden, next: Garden) {
  const had = new Map(prev.items.map((i) => [i.id, i]))
  const has = new Set(next.items.map((i) => i.id))
  const added = next.items.filter((i) => !had.has(i.id))
  const removed = prev.items.filter((i) => !has.has(i.id))
  const level = levelOf(s.xp)

  let cost = 0
  let locked: { name: string; level: number } | undefined
  for (const it of added) {
    const price = priceOf(it)
    if (price.level > level && !locked) locked = { name: nameOf(it), level: price.level }
    cost += it.thing === 'plant' ? seedPrice(s, it.plantId ?? '') : price.cost
  }
  const hadPipe = new Set(prev.pipes.map((p) => p.id))
  cost += next.pipes.filter((p) => !hadPipe.has(p.id)).length * pipeCost()

  // selling back what you built: half, never for plants (they are picked, not returned)
  let refund = 0
  for (const it of removed) if (it.thing !== 'plant') refund += priceOf(it).cost * REFUND

  const seen = new Set((prev.harvested ?? []).map((h) => h.id))
  const picks = (next.harvested ?? []).filter((h) => !seen.has(h.id))
  const had2 = prev.harvested?.length ?? 0
  const harvestChanged = picks.length > 0 || (next.harvested?.length ?? 0) < had2
  return { added, removed, cost, refund, locked, picks, harvestChanged }
}

/** how big the crop was against the catalogue yield (1 = a full plant) */
const fractionOf = (h: Harvest) => {
  const y = getPlant(h.plantId)?.yieldG ?? 0
  return y > 0 ? h.g / y : 1
}

export const gameGate: EditGate = (prev, next, via) => {
  if (!next.game) return { ok: true }
  const st = useGame.getState()
  const s = st.s
  if (!s) return { ok: true }
  const a = appraise(s, prev, next)

  if (via !== 'edit') {
    // history cannot give a crop back, and it cannot bring a seed in for free
    if (a.harvestChanged || a.added.some((i) => i.thing === 'plant')) return { ok: false, reason: 'A picked crop cannot be put back. Undo skips plants.' }
  }
  if (a.locked) return { ok: false, reason: `${a.locked.name} unlocks at level ${a.locked.level}` }

  const net = a.cost - a.refund
  if (net > s.coins + 0.0001 && net > 0) return { ok: false, reason: `Need ${fmt(net - s.coins)} more coins` }

  return {
    ok: true,
    commit: () => {
      let coinsMade = 0
      let sold = 0
      let level: number | undefined
      let finished: string | undefined
      const spots: GameStore['spots'] = []
      st.update((d) => {
        d.coins -= a.cost
        d.coins += a.refund
        for (const h of a.picks) {
          const r = sell(d, h.plantId, fractionOf(h))
          coinsMade += r.coins
          sold++
          if (r.levelUp) level = r.levelUp
          if (r.finished) finished = plantName(r.finished.plantId)
        }
      })
      for (const h of a.picks) {
        const gone = a.removed.find((i) => i.id === h.itemId)
        if (gone && gone.thing === 'plant') spots.push({ parent: gone.parent, x: gone.x, z: gone.z, plantId: h.plantId })
      }
      if (spots.length) useGame.setState((x) => ({ spots: [...x.spots, ...spots].slice(-400) }))
      if (sold) st.say(`Sold ${sold} for ${fmt(coinsMade)} coins`, 'gold')
      if (finished) st.say(`Contract done: ${finished}`, 'gold')
      if (level) st.say(`Level ${level}! New seeds and parts are in the shop.`, 'good')
    },
  }
}

type GameStore = ReturnType<typeof useGame.getState>
