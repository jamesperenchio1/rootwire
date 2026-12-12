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
    const lx = Math.max(0.05, (w - 0.1) / 2)
    const lz = Math.max(0.05, (d - 0.1) / 2)
    if (w >= d) {
      return [
        { name: 'in', role: 'in', x: -lx, y: surfaceY, z: 0, dir: 'up' },
        { name: 'far', role: 'in', x: lx, y: surfaceY, z: 0, dir: 'up' },
      ]
    }
    return [
      { name: 'in', role: 'in', x: 0, y: surfaceY, z: -lz, dir: 'up' },
      { name: 'far', role: 'in', x: 0, y: surfaceY, z: lz, dir: 'up' },
    ]
  }
  return []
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
