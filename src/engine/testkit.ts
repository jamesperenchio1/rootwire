/** helpers shared by engine tests (not shipped) */
import '@/catalog/smart'
import { connectPipe } from '@/lib/pipes'
import { type Garden, newGarden, type Wire } from '@/model/garden'
import type { HourlyWeather } from './weather'

export const DAY = 86_400_000
/** 2026-06-10 00:00 UTC */
export const START = Date.UTC(2026, 5, 10, 0, 0, 0)

/** constant weather for `days` days from START */
export function fixedWeather(o: { tempC?: number; rhPct?: number; rainMm?: number; days?: number; cloud?: number; start?: number } = {}): HourlyWeather {
  const n = (o.days ?? 40) * 24
  return {
    startMs: o.start ?? START,
    tempC: Array.from({ length: n }, (_, i) => (o.tempC ?? 22) + 5 * Math.cos(((i % 24) - 15) / 24 * 2 * Math.PI)),
    rhPct: Array(n).fill(o.rhPct ?? 50),
    rainMm: Array.from({ length: n }, (_, i) => ((o.rainMm ?? 0) > 0 && i % 24 >= 8 && i % 24 < 12 ? (o.rainMm as number) / 4 : 0)),
    cloudPct: Array(n).fill(o.cloud ?? 10),
    windKmh: Array(n).fill(8),
  }
}

export function bedGarden(kind: Garden['kind'] = 'backyard'): Garden {
  const g = newGarden(kind, { w: 12, d: 8 }, { name: 'Test', lat: 45, lon: 0, source: 'default' })
  g.soil = 'loam'
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  return g
}

export function plant(g: Garden, id: string, parent: string, plantId: string, x = 0, z = 0, ageDays = 40) {
  g.items.push({ id, thing: 'plant', plantId, parent, x, z, rot: 0, plantedAt: new Date(START - ageDays * DAY).toISOString() })
}

/** tank + pump in it + a pipe to the bed */
export function pumpedGarden(): Garden {
  const g = bedGarden()
  g.items.push({ id: 'tank', thing: 'tank', x: -3, z: 2, rot: 0, look: 'clear' })
  g.items.push({ id: 'pump', thing: 'pump-submersible', x: 0, z: 0, rot: 0, parent: 'tank', y: 0.02 })
  connectPipe(g, { item: 'pump', port: 'out', x: 0, z: 0 }, { item: 'bed', x: 0, z: 0 }, 'pvc-20')
  return g
}

let wn = 0
export const wire = (g: Garden, a: [string, string], b: [string, string]) => {
  const w: Wire = { id: `w${wn++}`, from: { item: a[0], pin: a[1] }, to: { item: b[0], pin: b[1] }, color: '#E53935', auto: false }
  g.wires.push(w)
}

/** a full wired relay chain: ESP32 pin -> relay -> 12 V supply -> pump */
export function wireRelayChain(g: Garden, o: { pin?: string; board?: string; relay?: string; psu?: string; pump?: string; sensor?: string; sensorPin?: string } = {}) {
  const board = o.board ?? 'esp'
  const relay = o.relay ?? 'relay'
  const psu = o.psu ?? 'psu'
  const pump = o.pump ?? 'pump'
  wire(g, [board, o.pin ?? 'GPIO26'], [relay, 'IN'])
  wire(g, [board, '5V'], [relay, 'VCC'])
  wire(g, [board, 'GND'], [relay, 'GND'])
  wire(g, [psu, 'V+'], [relay, 'COM'])
  wire(g, [relay, 'NO'], [pump, '+'])
  wire(g, [pump, '-'], [psu, 'V-'])
  if (o.sensor) {
    wire(g, [board, '3V3'], [o.sensor, 'VCC'])
    wire(g, [board, 'GND'], [o.sensor, 'GND'])
    wire(g, [board, o.sensorPin ?? 'GPIO34'], [o.sensor, 'AOUT'])
  }
}
