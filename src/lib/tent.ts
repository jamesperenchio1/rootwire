/**
 * The grow-tent builder: one config describes a whole tent (size, growing method, plants, lights, fans,
 * sensors, trellis), and `buildTent` turns it into real items, pipes and wires on a garden draft.
 *
 * The 3D preview and the "Place in garden" button both call `buildTent`, on a scratch garden and on the real
 * one, so the preview can never show something the garden will not get.
 */
import { type Garden, type Item, newGarden, uid } from '@/model/garden'
import { putSmart, runAction, wireUp } from './agent'
import { type HydroConfig, hydroDefaults, hydroGardenItems, hydroPlan } from './hydro'
import { sizeOf as sizeOfItem } from './layout'
import { tiePlants } from './support'
import { isBoardItem } from './wiring/circuit'

export type TentMethod = 'dwc' | 'dutch-bucket' | 'soil-container' | 'kratky'

export interface TentConfig {
  /** inside floor, metres (square) */
  size: number
  heightM: number
  method: TentMethod
  plants: number
  lights: number
  fans: number
  /** temperature + humidity sensor */
  airSensor: boolean
  /** water level sensor on the reservoir (methods that have one) */
  waterSensor: boolean
  trellis: boolean
}

export const TENT_METHODS: { id: TentMethod; label: string }[] = [
  { id: 'dwc', label: 'DWC buckets' },
  { id: 'dutch-bucket', label: 'Bato (Dutch) buckets' },
  { id: 'soil-container', label: 'Pots of soil' },
  { id: 'kratky', label: 'Kratky jars' },
]

export const tentDefaults = (): TentConfig => ({ size: 1.2, heightM: 2, method: 'dwc', plants: 4, lights: 1, fans: 1, airSensor: true, waterSensor: false, trellis: false })

const hydroFor = (c: TentConfig): HydroConfig => {
  const base = hydroDefaults(c.method)
  const rows = c.plants > 6 ? 3 : c.plants > 2 ? 2 : 1
  return { ...base, sites: c.plants, rows, spacingM: 0.4, lengthM: Math.max(0.4, Math.ceil(c.plants / rows) * 0.4) }
}

/** what does not add up, in plain words (empty when the tent is fine) */
export function tentFit(c: TentConfig): string[] {
  const out: string[] = []
  const plan = hydroPlan(hydroFor(c))
  if (plan.bounds.w > c.size - 0.05 || plan.bounds.d > c.size - 0.05) out.push(`${c.plants} ${plan.name.toLowerCase()} need ${plan.bounds.w.toFixed(1)} × ${plan.bounds.d.toFixed(1)} m; a ${c.size} m tent is too small. Use fewer plants or a bigger tent.`)
  const area = c.size * c.size
  if (c.lights === 0) out.push('No light: plants in a tent need one.')
  else if (c.lights * 0.6 * 0.15 > area) out.push('That is a lot of light for this tent; it will run hot.')
  if (c.lights > 0 && c.fans === 0 && area > 0.8) out.push('No fan: a lit tent gets hot and damp without moving air.')
  return out
}

export interface TentResult {
  ok: boolean
  reason?: string
  ids: string[]
  notes: string[]
}

/** build the tent and everything in it onto a draft garden, centred at `at` */
export function buildTent(g: Garden, c: TentConfig, at: { x: number; z: number }): TentResult {
  const notes: string[] = []
  const ids: string[] = []
  const hc = hydroFor(c)
  // growing system first (the tent itself would count as something to sit on)
  const placed = hydroGardenItems(g, hc, at)
  if (!placed.ok) return { ok: false, reason: placed.reason ?? 'That does not fit here.', ids, notes }
  const plan = placed.plan
  if (plan.bounds.w > c.size - 0.05 || plan.bounds.d > c.size - 0.05) return { ok: false, reason: tentFit(c)[0] ?? 'The plants do not fit in the tent.', ids, notes }
  g.items.push(...placed.items)
  g.pipes.push(...placed.pipes)
  ids.push(...placed.items.map((i) => i.id))
  const tent: Item = { id: uid('t'), thing: 'tent', x: at.x, z: at.z, rot: 0, w: c.size, d: c.size, h: c.heightM }
  g.items.push(tent)
  ids.push(tent.id)

  const add = (thing: string, count: number, label: string) => {
    if (count <= 0) return
    const r = putSmart(g, thing, count, tent)
    ids.push(...r.added)
    if (r.short) notes.push(r.short)
    else if (r.added.length < count) notes.push(`There was room for ${r.added.length} of ${count} ${label}.`)
  }

  // lights come with a brain, a relay and a box (the light kit); everything else wires onto that board
  if (c.lights > 0) {
    const r = runAction(g, { type: 'ADD_LIGHT', target: tent.id, count: c.lights })
    ids.push(...r.added)
    if (!r.ok) notes.push(r.say)
  } else if (c.fans > 0 || c.airSensor) {
    const r = runAction(g, { type: 'ADD_OBJECT', thing: 'board-esp32', target: tent.id })
    ids.push(...r.added)
  }
  add('fan-tent', c.fans, 'fans')
  if (c.airSensor) {
    const s: Item = { id: uid('s'), thing: 'sensor-dht22', parent: tent.id, x: c.size / 2 - 0.1, z: -c.size / 2 + 0.12, y: Math.min(1.2, c.heightM - 0.6), rot: 0 }
    g.items.push(s)
    ids.push(s.id)
  }
  if (c.waterSensor) {
    const tank = g.items.find((i) => i.thing === 'tank')
    if (tank) add('sensor-level', 1, 'water sensors')
    else notes.push('This method has no reservoir, so there is nothing for a water sensor to watch.')
  }
  if (c.trellis) {
    const t: Item = { id: uid('t'), thing: 'net-trellis', x: at.x, z: at.z - c.size / 2 + 0.1, rot: 0, w: Math.max(0.6, c.size - 0.2), h: Math.min(1.5, c.heightM - 0.3) }
    g.items.push(t)
    ids.push(t.id)
    const n = tiePlants(g, t.id, 'scrog', c.size)
    if (!n) notes.push('The trellis is up, but these plants do not climb, so nothing is tied to it.')
  }
  if (g.items.some(isBoardItem)) {
    const w = wireUp(g)
    if (w) notes.push(w)
  }
  return { ok: true, ids, notes }
}

/** an empty garden with the tent built in it: what the preview draws */
export function tentGarden(c: TentConfig): Garden | undefined {
  const g = newGarden('indoor', { w: 20, d: 20 })
  const r = buildTent(g, c, { x: 0, z: 0 })
  return r.ok ? g : undefined
}


/** a free place for this tent: scans the plot from the middle out and takes the first that builds */
export function tentSpot(g: Garden, c: TentConfig): { x: number; z: number } | undefined {
  const half = c.size / 2 + 0.2
  if (half * 2 > g.size.w || half * 2 > g.size.d) return undefined
  const step = 0.5
  const hx = g.size.w / 2 - half
  const hz = g.size.d / 2 - half
  const cands: { x: number; z: number; r: number }[] = []
  for (let x = 0; x <= hx + 1e-6; x += step) for (let z = 0; z <= hz + 1e-6; z += step) for (const sx of x ? [1, -1] : [1]) for (const sz of z ? [1, -1] : [1]) cands.push({ x: sx * x, z: sz * z, r: Math.hypot(x, z) })
  cands.sort((a, b) => a.r - b.r)
  const free = (x: number, z: number) =>
    !g.items.some((i) => {
      if (i.parent) return false
      const s = sizeOfItem(i)
      return Math.abs(i.x - x) < half + s.w / 2 - 0.01 && Math.abs(i.z - z) < half + s.d / 2 - 0.01
    })
  for (const c0 of cands) {
    if (!free(c0.x, c0.z)) continue
    const trial: Garden = JSON.parse(JSON.stringify(g))
    if (buildTent(trial, c, c0).ok) return { x: c0.x, z: c0.z }
  }
  return undefined
}

// dev and test helper (like window.__garden): `__garden.getState().edit((d) => __tent.build(d, { ...__tent.defaults(), size: 2.4, lights: 1 }, { x: 0, z: 0 }))`
if (typeof window !== 'undefined') Object.assign(window, { __tent: { build: buildTent, defaults: tentDefaults } })
