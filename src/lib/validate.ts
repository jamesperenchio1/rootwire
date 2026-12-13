/**
 * The central "is this garden valid?" layer. Pure: a Garden in, plain-English findings out.
 *
 * Everything that wants to know whether the garden works (the System check panel, the AI agent after it
 * edits, tests) asks here instead of re-deriving it. Rules are small functions over the domain model
 * (`domain.ts`), so a new kind of part is checked as soon as it is classified. Heavy lifting stays in the
 * tested cores: electrical rules in `wiring/checks`, water in `hydraulics`.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { getZoneType, isDesignObject } from '@/catalog/design'
import { pointInPolygon } from './property/geom'
import { isLandscapePlant } from '@/catalog/design/landscape'
import type { Garden, Item } from '@/model/garden'
import { hasCap, kindOf, whyNotHoused } from './domain'
import { allOn, solveNetwork } from './hydraulics'
import { sizeOf, worldPos } from './layout'
import { isTreePlant } from './plants'
import { supportProblem } from './support'
import { footprint, PASS_THROUGH } from './placement'
import { checksFor } from './wiring/checks'
import { isBoardItem } from './wiring/circuit'

export type Level = 'problem' | 'warning' | 'ok'

export interface Finding {
  id: string
  level: Level
  /** one plain sentence */
  title: string
  /** items to highlight */
  items: string[]
  /** which part of the garden this is about */
  area: 'layout' | 'power' | 'water' | 'plants' | 'boxes'
}

const name = (it: Item) => it.label ?? getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? 'Something'
const SOLID_SKIP = new Set(['path', 'fence', 'plant', 'row', ...PASS_THROUGH])

function layout(g: Garden): Finding[] {
  const out: Finding[] = []
  // furniture, fittings and landscape plants of a property are judged by the design review (lib/review), which
  // knows their real sizes, which floor they stand on and which ones belong together (a rug under a sofa)
  const top = g.items.filter((i) => !i.parent && !isDesignObject(i.thing) && !isLandscapePlant(i.thing))
  for (const it of top) {
    if (it.thing === 'path' || it.thing === 'plant') continue
    const s = sizeOf(it)
    const f = footprint({ x: it.x, z: it.z, rot: it.rot, w: s.w, d: s.d })
    const eps = 0.02
    if (f.x0 < -g.size.w / 2 - eps || f.x1 > g.size.w / 2 + eps || f.z0 < -g.size.d / 2 - eps || f.z1 > g.size.d / 2 + eps)
      out.push({ id: `bounds:${it.id}`, level: 'warning', title: `${name(it)} sticks out past the edge of the garden.`, items: [it.id], area: 'layout' })
  }
  const solid = top.filter((i) => !SOLID_SKIP.has(i.thing) && !getSmart(i.thing)?.helper)
  for (let a = 0; a < solid.length; a++)
    for (let b = a + 1; b < solid.length; b++) {
      const A = solid[a] as Item
      const B = solid[b] as Item
      const sa = sizeOf(A)
      const sb = sizeOf(B)
      const fa = footprint({ x: A.x, z: A.z, rot: A.rot, w: sa.w, d: sa.d })
      const fb = footprint({ x: B.x, z: B.z, rot: B.rot, w: sb.w, d: sb.d })
      const e = 0.03
      if (fa.x0 < fb.x1 - e && fa.x1 > fb.x0 + e && fa.z0 < fb.z1 - e && fa.z1 > fb.z0 + e)
        out.push({ id: `overlap:${A.id}:${B.id}`, level: 'warning', title: `${name(A)} and ${name(B)} are on top of each other.`, items: [A.id, B.id], area: 'layout' })
    }
  return out
}

/** parts that were put somewhere their kind does not belong (an old save, or an edit that skipped the rules) */
function boxes(g: Garden): Finding[] {
  const out: Finding[] = []
  for (const it of g.items) {
    if (!it.parent) continue
    const box = g.items.find((b) => b.id === it.parent)
    if (!box || kindOf(box.thing) !== 'enclosure') continue
    const why = whyNotHoused(box.thing, it.thing)
    if (why) out.push({ id: `housed:${it.id}`, level: 'problem', title: `${name(it)} is inside ${name(box).toLowerCase()}. ${why}`, items: [it.id, box.id], area: 'boxes' })
  }
  return out
}

function power(g: Garden): Finding[] {
  const out: Finding[] = []
  const boards = g.items.filter(isBoardItem)
  const consumers = g.items.filter((i) => ['pump', 'valve', 'light', 'fan'].includes(kindOf(i.thing)))
  if (consumers.length && !boards.length && !g.items.some((i) => kindOf(i.thing) === 'power-supply'))
    out.push({
      id: 'power:no-source',
      level: 'warning',
      title: `${consumers.length === 1 ? name(consumers[0] as Item) : `${consumers.length} pumps, valves and lights`} ${consumers.length === 1 ? 'has' : 'have'} no power or controller yet. Add a controller and a power supply.`,
      items: consumers.map((c) => c.id),
      area: 'power',
    })
  for (const b of boards) {
    for (const c of checksFor(g, b.id)) out.push({ id: `wire:${c.id}`, level: c.level === 'problem' ? 'problem' : 'warning', title: c.title, items: c.items, area: 'power' })
  }
  return out
}

function water(g: Garden): Finding[] {
  const out: Finding[] = []
  const pumps = g.items.filter((i) => kindOf(i.thing) === 'pump' && i.thing !== 'pump-air')
  for (const p of pumps) {
    const piped = g.pipes.some((pp) => pp.from.item === p.id || pp.to.item === p.id)
    if (!piped) out.push({ id: `water:unpiped:${p.id}`, level: 'warning', title: `${name(p)} is not piped to anything, so it has nowhere to send water.`, items: [p.id], area: 'water' })
  }
  if (g.pipes.length || pumps.length) {
    const sol = solveNetwork(g, allOn(g))
    sol.warnings.forEach((w, i) => out.push({ id: `water:hyd:${i}`, level: 'warning', title: w, items: [], area: 'water' }))
  }
  return out
}

function plants(g: Garden): Finding[] {
  const out: Finding[] = []
  for (const it of g.items) {
    if (it.thing !== 'plant' || isTreePlant(it.plantId)) continue // trees go straight into the ground
    const sp = supportProblem(g, it)
    if (sp) out.push({ id: `plant:support:${it.id}`, level: 'warning', title: sp, items: [it.id], area: 'plants' })
    const host = it.parent ? g.items.find((p) => p.id === it.parent) : undefined
    // on a property, a plant inside a bed, lawn or veg-garden zone is planted in the ground
    const inGround = !host && !!g.property?.zones.some((z) => getZoneType(z.type)?.planted && pointInPolygon(it, z.polygon))
    if (!host && !inGround && !hasCap(it.thing, 'plant-host'))
      out.push({ id: `plant:loose:${it.id}`, level: 'warning', title: `A plant is standing loose, not in a pot, bed or bucket.`, items: [it.id], area: 'plants' })
    else if (host && !hasCap(host.thing, 'plant-host')) out.push({ id: `plant:host:${it.id}`, level: 'problem', title: `A plant is planted in ${name(host).toLowerCase()}, which cannot hold plants.`, items: [it.id, host.id], area: 'plants' })
  }
  return out
}

/** everything wrong (or reassuringly right) with a garden; problems first */
export function validateGarden(g: Garden): Finding[] {
  const found = [...boxes(g), ...power(g), ...water(g), ...plants(g), ...layout(g)]
  const rank = { problem: 0, warning: 1, ok: 2 } as const
  const seen = new Set<string>()
  const list = found.filter((f) => !seen.has(f.id) && seen.add(f.id))
  const pumps = g.items.filter((i) => kindOf(i.thing) === 'pump' && i.thing !== 'pump-air')
  if (pumps.length && !list.some((f) => f.area === 'water')) list.push({ id: 'ok:water', level: 'ok', title: 'Water is connected: every pump is piped.', items: [], area: 'water' })
  if (g.items.some(isBoardItem) && !list.some((f) => f.area === 'power')) list.push({ id: 'ok:power', level: 'ok', title: 'Wiring looks fine.', items: [], area: 'power' })
  return list.sort((a, b) => rank[a.level] - rank[b.level])
}

/** the item worldPos for tests and the agent */
export const where = (g: Garden, it: Item) => worldPos(g, it)
