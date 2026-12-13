/**
 * Where the light actually lands. A grow light is not an even blanket: it is brightest straight underneath and falls away to
 * the sides and corners, so a plant a metre off the middle can get a third of what the label says.
 *
 * Each lamp is a lamp with a cosine-power beam, I(θ) = I0·cos^m θ. Its total light is its PPF (µmol/s, times 0.8 for what
 * reaches a canopy), and 2π·I0/(m+1) = that, so I0 follows. On a flat canopy at height h below the lamp, a point r metres
 * to the side gets  E = I0·cos^(m+3) θ / h²  with  cos θ = h/√(h²+r²).  Lamps add.
 */
import { getPart, getPlant } from '@/catalog'
import { smartOf } from '@/engine/electronics'
import type { Garden, Item } from '@/model/garden'
import { plantSurface, sizeOf, worldPos } from './layout'

export type Lamp = { id: string; x: number; y: number; z: number; /** µmol/s that reach a canopy */ flux: number }

/** how focused a panel is: 1 = a plain diffuser, higher = a tighter beam */
export const BEAM = 1.5
/** a lamp closer than this to the canopy is treated as this high, so the middle does not go to infinity */
const MIN_H = 0.12

/** the height of an item's base above the ground (its own `y` plus its ancestors') */
function baseY(g: Garden, it: Item): number {
  let y = it.y ?? 0
  let p = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
  let guard = 0
  while (p && guard++ < 16) {
    y += p.y ?? 0
    p = p.parent ? g.items.find((i) => i.id === p?.parent) : undefined
  }
  return y
}

/** every grow light in the garden, with what it puts out. `duty` is the snapshot's share of time each is on (all on when planning). */
export function lampsOf(g: Garden, duty?: (id: string) => number | undefined): Lamp[] {
  const out: Lamp[] = []
  for (const it of g.items) {
    const sm = smartOf(it)
    if (!sm || sm.id !== 'light-bar') continue
    const ppf = getPart(sm.catalogId)?.physics.ppfUmolPerS ?? 66
    const d = duty ? (duty(it.id) ?? 0) : 1
    if (d <= 0.001) continue
    const w = worldPos(g, it)
    const parent = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
    // a light inside a tent hangs from its ceiling; otherwise `y` is its own height
    out.push({ id: it.id, x: w.x, z: w.z, y: baseY(g, it) + (parent ? sizeOf(it).h : 0), flux: ppf * 0.8 * d })
  }
  return out
}

/** PPFD (µmol/m²/s) at a point of a canopy `y` metres above the ground */
export function ppfdAt(lamps: Lamp[], x: number, y: number, z: number, m = BEAM): number {
  let e = 0
  for (const l of lamps) {
    const h = Math.max(MIN_H, l.y - y)
    if (l.y - y < 0.01) continue // a lamp below the canopy lights nothing of it
    const r2 = (l.x - x) ** 2 + (l.z - z) ** 2
    const cos = h / Math.sqrt(h * h + r2)
    const i0 = (l.flux * (m + 1)) / (2 * Math.PI)
    e += (i0 * cos ** (m + 3)) / (h * h)
  }
  return e
}

/** how high the canopy is: the average top of the plants, so the map shows the light the leaves get */
export function canopyHeight(g: Garden): number {
  let sum = 0
  let n = 0
  for (const it of g.items) {
    if (it.thing !== 'plant' || !it.plantId) continue
    const p = getPlant(it.plantId)
    if (!p) continue
    const parent = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
    sum += (it.parent ? baseY(g, parent as Item) + (parent ? plantSurface(parent) : 0) : (it.y ?? 0)) + Math.min(1.5, p.heightCm / 100) * 0.8
    n++
  }
  return n ? Math.max(0.1, sum / n) : 0.3
}

export type LightStats = { mean: number; min: number; max: number; /** share of the sampled canopy under `dead` */ deadShare: number; evenness: number }

/** how even the light is over a rectangle of canopy (a plot, or a tent's floor), sampled on a grid */
export function lightStats(lamps: Lamp[], y: number, rect: { x0: number; x1: number; z0: number; z1: number }, dead = 150, n = 24): LightStats {
  let sum = 0
  let min = Number.POSITIVE_INFINITY
  let max = 0
  let low = 0
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const v = ppfdAt(lamps, rect.x0 + ((i + 0.5) / n) * (rect.x1 - rect.x0), y, rect.z0 + ((j + 0.5) / n) * (rect.z1 - rect.z0))
      sum += v
      min = Math.min(min, v)
      max = Math.max(max, v)
      if (v < dead) low++
    }
  const mean = sum / (n * n)
  return { mean, min: Number.isFinite(min) ? min : 0, max, deadShare: low / (n * n), evenness: max > 0 ? min / max : 0 }
}
