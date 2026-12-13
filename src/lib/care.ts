/**
 * Hands-on plant care as plain edits to a garden: prune, train, dig up, plant out, take a cutting.
 * Pure (no store, no DOM) so it is testable; the tool belt calls these inside `edit`.
 *
 * What care does to the crop is deliberately gentle and legible:
 *  - Pruning (a leafy herb or a fruiting plant): +6 % yield each time, up to three prunings; pruning again within
 *    5 days only stresses it (-3 %).
 *  - Training (ties, a trellis clip): +8 % yield, up to twice, and only while the plant is still growing.
 *  - Transplanting sets a plant back: it keeps its age but loses 2 days of growth.
 *  - A cutting is a new plant from a mature one: it starts again at day 0 (fine for herbs and vines, a waste for
 *    plants you grow from seed such as lettuce), and the mother is left alone.
 */
import { getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import { daysSince } from './grow'
import { plantSpot } from './layout'
import { type Garden, type Item, uid } from '@/model/garden'

const DAY = 86_400_000
export const PRUNE_GAIN = 0.06
export const TRAIN_GAIN = 0.08
export const PRUNE_REST_DAYS = 5
export const TRANSPLANT_SETBACK_DAYS = 2

/** the multiplier on a plant's crop from the care it has had */
export function careFactor(c: Item['care']): number {
  if (!c) return 1
  return 1 + PRUNE_GAIN * Math.min(3, c.pruned) + TRAIN_GAIN * Math.min(2, c.trained)
}

export type CareResult = { ok: true; say: string } | { ok: false; say: string }
const no = (say: string): CareResult => ({ ok: false, say })
const yes = (say: string): CareResult => ({ ok: true, say })

const plantOf = (g: Garden, id: string) => {
  const it = g.items.find((i) => i.id === id)
  return it && it.thing === 'plant' ? it : undefined
}

export function prune(g: Garden, id: string, now = new Date()): CareResult {
  const it = plantOf(g, id)
  if (!it) return no('Nothing to prune there.')
  const p = getPlant(it.plantId ?? '')
  if (!p) return no('Nothing to prune there.')
  const age = daysSince(it.plantedAt, now)
  if (age < 14) return no(`The ${p.common.toLowerCase()} is too young to prune. Give it a couple of weeks.`)
  const care = (it.care ??= { pruned: 0, trained: 0 })
  const last = care.lastPruneAt ? Date.parse(care.lastPruneAt) : undefined
  const tooSoon = last !== undefined && now.getTime() - last < PRUNE_REST_DAYS * DAY
  care.lastPruneAt = now.toISOString()
  if (tooSoon) {
    care.pruned = Math.max(0, care.pruned - 0.5)
    return no(`Pruned the ${p.common.toLowerCase()} again too soon: it is stressed. Leave it ${PRUNE_REST_DAYS} days between prunings.`)
  }
  const spent = care.pruned >= 3
  care.pruned = Math.min(3, care.pruned + 1)
  return yes(spent ? `Pruned the ${p.common.toLowerCase()}. It has had all the benefit from pruning.` : `Pruned the ${p.common.toLowerCase()}: bushier growth and a bigger crop to come.`)
}

export function train(g: Garden, id: string, now = new Date(), stage?: string): CareResult {
  const it = plantOf(g, id)
  if (!it) return no('Nothing to tie up there.')
  const p = getPlant(it.plantId ?? '')
  if (!p) return no('Nothing to tie up there.')
  if (stage === 'harvest-ready' || stage === 'dead') return no(`Too late to tie the ${p.common.toLowerCase()} up: it is done growing.`)
  const age = daysSince(it.plantedAt, now)
  if (age < 10) return no(`The ${p.common.toLowerCase()} is too small to tie up yet.`)
  const care = (it.care ??= { pruned: 0, trained: 0 })
  if (care.trained >= 2) return no(`The ${p.common.toLowerCase()} is already well trained.`)
  care.trained++
  return yes(`Tied the ${p.common.toLowerCase()} to its support: it will catch more light.`)
}

/** a plant lifted out of the ground, on its way to somewhere else */
export type Held = { kind: 'plant' | 'cutting'; plantId: string; plantedAt: string; care?: Item['care']; from?: { parent: string; x: number; z: number } }

/** dig a plant up. It leaves the garden until `plantOut` puts it back. */
export function digUp(g: Garden, id: string, now = new Date()): { held?: Held; say: string } {
  const it = plantOf(g, id)
  if (!it || !it.plantId) return { say: 'Nothing to dig up there.' }
  const p = getPlant(it.plantId)
  const held: Held = {
    kind: 'plant',
    plantId: it.plantId,
    // moving a plant sets it back a little
    plantedAt: new Date(Date.parse(it.plantedAt ?? now.toISOString()) + TRANSPLANT_SETBACK_DAYS * DAY).toISOString(),
    care: it.care ? { ...it.care } : undefined,
    from: it.parent ? { parent: it.parent, x: it.x, z: it.z } : undefined,
  }
  g.items = g.items.filter((i) => i.id !== id)
  return { held, say: `Lifted the ${p?.common.toLowerCase() ?? 'plant'} out with its roots. Click a bed, pot or channel to plant it.` }
}

/** a cutting from a mature plant; the mother stays */
export function takeCutting(g: Garden, id: string, now = new Date()): { held?: Held; say: string } {
  const it = plantOf(g, id)
  const p = it ? getPlant(it.plantId ?? '') : undefined
  if (!it || !p || !it.plantId) return { say: 'Nothing to take a cutting from there.' }
  if (daysSince(it.plantedAt, now) < 21) return { say: `The ${p.common.toLowerCase()} is too young to take a cutting from. Wait until it has a few weeks of growth.` }
  return { held: { kind: 'cutting', plantId: it.plantId, plantedAt: now.toISOString() }, say: `Took a cutting from the ${p.common.toLowerCase()}. Click a bed, pot or channel to plant it.` }
}

/** put what you are holding into a container (or the container a plant stands in) */
export function plantOut(g: Garden, held: Held, targetId: string): CareResult {
  let container = g.items.find((i) => i.id === targetId)
  if (container?.thing === 'plant' && container.parent) container = g.items.find((i) => i.id === container?.parent)
  if (!container || !getThing(container.thing)?.holdsPlants) return no('Aim at a bed, pot or channel to plant it.')
  const spot = plantSpot(g, container, held.plantId, 0, 0)
  if ('error' in spot) {
    // the centre is taken: try the free places across the container
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const s = plantSpot(g, container, held.plantId, Math.cos(a) * 0.6 * (container.w ?? 0.5), Math.sin(a) * 0.6 * (container.d ?? 0.5))
      if (!('error' in s)) return place(g, held, container, s)
    }
    return no(spot.error)
  }
  return place(g, held, container, spot)
}

function place(g: Garden, held: Held, container: Item, spot: { x: number; z: number }): CareResult {
  const p = getPlant(held.plantId)
  g.items.push({ id: uid('p'), thing: 'plant', plantId: held.plantId, plantedAt: held.plantedAt, parent: container.id, x: spot.x, z: spot.z, rot: Math.random() * Math.PI * 2, care: held.care, ...(held.kind === 'cutting' ? { propagation: 'clone' as const } : {}) })
  return yes(`Planted the ${p?.common.toLowerCase() ?? 'plant'}.`)
}
