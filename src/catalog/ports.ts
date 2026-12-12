/**
 * Where water comes from and goes to. Ports are positions on an item, in metres, local to the item's
 * bottom centre (before the item's rotation). Smart parts (pumps, valves) declare their own ports in
 * smart.ts and are found through the lookup registered at the bottom of that file.
 */
import { getThing } from './things'

export type PortDir = 'up' | 'down' | 'x+' | 'x-' | 'z+' | 'z-'
export interface Port {
  name: string
  role: 'out' | 'in'
  x: number
  y: number
  z: number
  /** which way the pipe leaves the port */
  dir?: PortDir
}
export interface PumpSpec {
  maxFlowLph: number
  maxHeadM: number
  curve?: 'linear' | 'quadratic'
}
export interface SmartWater {
  ports: Port[]
  pump?: PumpSpec
}

let lookup: (thing: string) => SmartWater | undefined = () => undefined
export function setSmartWaterLookup(fn: (thing: string) => SmartWater | undefined) {
  lookup = fn
}
export const smartWater = (thing: string): SmartWater | undefined => lookup(thing) ?? PUMP_FALLBACK[thing]

/** a tap on the wall: mains water, bar */
export const DEFAULT_TAP_BAR = 3
/** fraction of a tank's height that holds water by default */
export const DEFAULT_LEVEL = 0.7

export const isTap = (thing: string) => thing === 'tap'
export const isTank = (thing: string) => thing === 'tank' || thing === 'rain-barrel'
export const isBucket = (thing: string) => thing === 'dwc-bucket' || thing === 'tower'

/**
 * Ports of a placed thing. `surfaceY` is the height of its soil / water surface (from layout.plantSurface).
 * Beds and pots have `in` (where the line arrives) and `far` (where a drip line ends).
 */
export function portsFor(thing: string, size: { w: number; d: number; h: number }, surfaceY: number): Port[] {
  const sw = smartWater(thing)
  if (sw) return sw.ports
  const t = getThing(thing)
  if (!t) return []
  const { w, d, h } = size
  if (thing === 'tap') return [{ name: 'out', role: 'out', x: 0, y: 0.45, z: d / 2, dir: 'z+' }]
  if (isTank(thing)) {
    const r = t.round ? w / 2 : w / 2
    return [
      { name: 'out', role: 'out', x: r, y: 0.06, z: 0, dir: 'x+' },
      { name: 'in', role: 'in', x: 0, y: h, z: 0, dir: 'up' },
    ]
  }
  if (isBucket(thing)) return [{ name: 'in', role: 'in', x: 0, y: h, z: 0, dir: 'up' }]
  if (t.holdsPlants) {
    if (t.round) {
      const R = Math.max(0.05, w * 0.3)
      // a drip ring: starts on the -x side and runs once around
      return [
        { name: 'in', role: 'in', x: -R, y: surfaceY, z: 0, dir: 'up' },
        { name: 'far', role: 'in', x: -R * Math.SQRT1_2, y: surfaceY, z: -R * Math.SQRT1_2, dir: 'up' },
      ]
    }
    const path = bedPath(w, d, surfaceY)
    const a = path[0] as { x: number; y: number; z: number }
    const b = path[path.length - 1] as { x: number; y: number; z: number }
    return [
      { name: 'in', role: 'in', x: a.x, y: surfaceY, z: a.z, dir: 'up' },
      { name: 'far', role: 'in', x: b.x, y: surfaceY, z: b.z, dir: 'up' },
    ]
  }
  return []
}

/** metres between neighbouring drip rows in a bed */
const ROW_GAP = 0.4

/**
 * The drip line of a rectangular bed, local metres: it runs along the bed and back, one row every ~40 cm
 * (a serpentine), from the feed point `in` to `far`. Narrow beds get one straight row.
 */
export function bedPath(w: number, d: number, y: number): { x: number; y: number; z: number }[] {
  const lx = Math.max(0.05, ((w >= d ? w : d) - 0.1) / 2)
  const lz = Math.max(0.05, ((w >= d ? d : w) - 0.1) / 2)
  const rows = 1 + Math.floor((2 * lz) / ROW_GAP + 0.25)
  const pts: { x: number; y: number; z: number }[] = []
  for (let k = 0; k < rows; k++) {
    const across = rows === 1 ? 0 : -lz + (k * 2 * lz) / (rows - 1)
    const [from, to] = k % 2 === 0 ? [-lx, lx] : [lx, -lx]
    pts.push({ x: from, y, z: across }, { x: to, y, z: across })
  }
  // swap the axes for a bed that is longer in z
  return w >= d ? pts : pts.map((p) => ({ x: p.z, y, z: p.x }))
}

/** points of the drip tail for a round container (ring) in local metres, from `in` around to `far` */
export function ringPoints(w: number, y: number): { x: number; y: number; z: number }[] {
  const R = Math.max(0.05, w * 0.3)
  const pts = []
  for (let i = 0; i < 8; i++) {
    const a = Math.PI - (i * Math.PI) / 4
    pts.push({ x: Math.cos(a) * R, y, z: Math.sin(a) * R })
  }
  return pts
}

/** built-in fallback so a plain pump from the electronics catalog still works */
export const PUMP_FALLBACK: Record<string, SmartWater> = {
  'pump-12v-submersible': { ports: [{ name: 'out', role: 'out', x: 0.035, y: 0.05, z: 0, dir: 'x+' }], pump: { maxFlowLph: 500, maxHeadM: 3 } },
}

/** pumps the builder offers, litres an hour; a stronger pump also lifts higher */
export const PUMP_MODELS: PumpSpec[] = [
  { maxFlowLph: 300, maxHeadM: 1.4 },
  { maxFlowLph: 500, maxHeadM: 1.8 },
  { maxFlowLph: 900, maxHeadM: 2.7 },
  { maxFlowLph: 1500, maxHeadM: 3.9 },
  { maxFlowLph: 3000, maxHeadM: 6.9 },
]

/**
 * The real curve of a placed pump: per-item `params.maxFlowLph` / `params.maxHeadM` win over the
 * catalogue figure, so a hydro build can size its own pump without inventing a new catalogue part.
 */
export function pumpSpecFor(thing: string, params?: Record<string, string | number | boolean>): PumpSpec | undefined {
  const spec = smartWater(thing)?.pump
  if (!spec) return undefined
  const flow = params?.maxFlowLph
  const head = params?.maxHeadM
  return {
    ...spec,
    maxFlowLph: typeof flow === 'number' && flow > 0 ? flow : spec.maxFlowLph,
    maxHeadM: typeof head === 'number' && head > 0 ? head : spec.maxHeadM,
  }
}
