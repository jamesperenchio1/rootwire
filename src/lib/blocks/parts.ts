/**
 * What the garden offers the blocks: every sensor channel and every switchable part, with plain names.
 * The dropdowns in the editor, the plain-English read-back and the validation all read from here.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Garden, Item } from '@/model/garden'

export interface Channel {
  id: string
  /** short noun used in sentences ("soil moisture") */
  noun: string
  /** shown after the number ("%") */
  unit: string
  min?: number
  max?: number
  /** a sensible number to start from */
  start: number
  /** which way "dry / low / too hot" is, for recipes */
  hint?: string
}

/** channels per smart sensor id (names as the engine reads them, see engine/electronics.ts) */
export const CHANNELS: Record<string, Channel[]> = {
  'sensor-soil': [{ id: 'moisture', noun: 'soil moisture', unit: '%', min: 0, max: 100, start: 30 }],
  'sensor-dht22': [
    { id: 'temperature', noun: 'air temperature', unit: '°C', min: -40, max: 80, start: 28 },
    { id: 'humidity', noun: 'air humidity', unit: '%', min: 0, max: 100, start: 80 },
  ],
  'sensor-sht45': [
    { id: 'temperature', noun: 'air temperature', unit: '°C', min: -40, max: 80, start: 28 },
    { id: 'humidity', noun: 'air humidity', unit: '%', min: 0, max: 100, start: 80 },
  ],
  'sensor-light': [{ id: 'lux', noun: 'light', unit: 'lux', min: 0, max: 65535, start: 5000 }],
  'sensor-float': [{ id: 'level', noun: 'float switch', unit: '(1 = water ok, 0 = low)', min: 0, max: 1, start: 1 }],
  'sensor-level': [
    { id: 'percent', noun: 'tank level', unit: '%', min: 0, max: 100, start: 20 },
    { id: 'distance', noun: 'distance to the water', unit: 'cm', min: 0, max: 600, start: 100 },
  ],
  'sensor-ph': [{ id: 'ph', noun: 'pH', unit: 'pH', min: 0, max: 14, start: 6.5 }],
  'sensor-ec': [{ id: 'ec', noun: 'nutrient strength (EC)', unit: 'mS/cm', min: 0, max: 10, start: 1.5 }],
  'sensor-watertemp': [{ id: 'temperature', noun: 'water temperature', unit: '°C', min: 0, max: 60, start: 24 }],
  'sensor-rain': [
    { id: 'raining', noun: 'rain', unit: '(1 = raining, 0 = dry)', min: 0, max: 1, start: 1 },
    { id: 'rain', noun: 'rain wetness', unit: '%', min: 0, max: 100, start: 50 },
  ],
}

export const OPS = [
  { id: '<', label: 'below', words: 'is below' },
  { id: '>', label: 'above', words: 'is above' },
  { id: '<=', label: 'at most', words: 'is at most' },
  { id: '>=', label: 'at least', words: 'is at least' },
  { id: '==', label: 'exactly', words: 'is exactly' },
  { id: '!=', label: 'not', words: 'is not' },
] as const
export const opWords = (op: string) => OPS.find((o) => o.id === op)?.words ?? 'is'

export interface SensorChoice {
  item: string
  channel: string
  /** dropdown value: `itemId|channel` */
  value: string
  /** dropdown text */
  label: string
  /** inside a sentence */
  phrase: string
  unit: string
  min?: number
  max?: number
  start: number
}
export interface ActuatorChoice {
  item: string
  label: string
  /** inside a sentence ("the submersible pump") */
  phrase: string
  kind: 'pump' | 'valve' | 'light' | 'air' | 'fan' | 'doser'
  /** a dosing pump: what is in its bottle */
  dose?: 'ph-down' | 'ph-up' | 'nutrient'
}

export interface GardenParts {
  sensors: SensorChoice[]
  actuators: ActuatorChoice[]
  /** plain name of any item that matters here (parts, boxes, beds) */
  nameOf: (id: string) => string
  boards: Item[]
}

const lower = (s: string) => (s.length > 1 && s[1] === s[1]?.toUpperCase() && s[1] !== s[1]?.toLowerCase() ? s : s.charAt(0).toLowerCase() + s.slice(1))
export const lc = lower

const baseName = (it: Item): string => it.label ?? getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? it.thing

export function actuatorKind(it: Item): ActuatorChoice['kind'] | undefined {
  const sm = getSmart(it.thing)
  if (sm) {
    if (sm.dose) return 'doser'
    if (sm.id === 'pump-air') return 'air'
    if (sm.id === 'valve-solenoid') return 'valve'
    if (sm.id === 'light-bar') return 'light'
    if (sm.id.startsWith('pump')) return 'pump'
    if (sm.id.startsWith('fan')) return 'fan'
    return undefined
  }
  if (it.thing.startsWith('fan') || /\bfan\b/i.test(it.label ?? '')) return 'fan'
  return undefined
}

export const isSensorItem = (it: Item) => !!CHANNELS[getSmart(it.thing)?.id ?? '']
export const isBoardItem = (it: Item) => !!getSmart(it.thing)?.isBoard

/** all choices for a garden. Names get a number when two parts would read the same ("Pump 1", "Pump 2"). */
export function partsOf(g: Garden): GardenParts {
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const placeName = (it: Item): string => {
    const base = baseName(it)
    if (it.label) return base
    const same = g.items.filter((i) => !i.label && i.thing === it.thing)
    return same.length > 1 ? `${base} ${same.indexOf(it) + 1}` : base
  }
  const names = new Map<string, string>()
  const base = (it: Item): string => {
    const sm = getSmart(it.thing)
    const parent = it.parent ? byId.get(it.parent) : undefined
    if (sm?.id === 'sensor-soil' && parent) return `Soil in ${placeName(parent)}`
    if (sm?.isBoard && parent) return `${placeName(it)} in ${placeName(parent)}`
    return it.label ?? sm?.name ?? getThing(it.thing)?.name ?? it.thing
  }
  const relevant = g.items.filter((i) => isSensorItem(i) || actuatorKind(i) || isBoardItem(i))
  const count = new Map<string, number>()
  for (const it of relevant) count.set(base(it), (count.get(base(it)) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const it of relevant) {
    const b = base(it)
    if ((count.get(b) ?? 0) > 1) {
      const k = (seen.get(b) ?? 0) + 1
      seen.set(b, k)
      names.set(it.id, `${b} ${k}`)
    } else names.set(it.id, b)
  }
  const nameOf = (id: string) => {
    const n = names.get(id)
    if (n) return n
    const it = byId.get(id)
    return it ? placeName(it) : 'a part that was removed'
  }

  const sensors: SensorChoice[] = []
  const nounCount = new Map<string, number>()
  for (const it of g.items) for (const ch of CHANNELS[getSmart(it.thing)?.id ?? ''] ?? []) nounCount.set(ch.noun, (nounCount.get(ch.noun) ?? 0) + 1)
  for (const it of g.items) {
    const sm = getSmart(it.thing)
    const chans = CHANNELS[sm?.id ?? '']
    if (!sm || !chans) continue
    const nm = nameOf(it.id)
    for (const ch of chans) {
      const soil = sm.id === 'sensor-soil'
      sensors.push({
        item: it.id,
        channel: ch.id,
        value: `${it.id}|${ch.id}`,
        label: chans.length > 1 ? `${nm}: ${ch.noun}` : nm,
        phrase: soil ? lower(nm) : (nounCount.get(ch.noun) ?? 0) > 1 ? `${ch.noun} (${nm})` : ch.noun,
        unit: ch.unit,
        min: ch.min,
        max: ch.max,
        start: ch.start,
      })
    }
  }
  const actuators: ActuatorChoice[] = []
  for (const it of g.items) {
    const kind = actuatorKind(it)
    if (!kind) continue
    const nm = nameOf(it.id)
    actuators.push({ item: it.id, label: nm, phrase: `the ${lower(nm)}`, kind, dose: getSmart(it.thing)?.dose?.kind })
  }
  return { sensors, actuators, nameOf, boards: g.items.filter(isBoardItem) }
}

/** split a dropdown value `itemId|channel` */
export function splitSensor(v: unknown): { item: string; channel?: string } {
  const s = typeof v === 'string' ? v : ''
  const i = s.indexOf('|')
  if (i < 0) return { item: s }
  const ch = s.slice(i + 1)
  return { item: s.slice(0, i), channel: ch || undefined }
}
export const joinSensor = (item: string, channel?: string) => `${item}|${channel ?? ''}`

/** channel info for a rule's sensor reference (falls back to the sensor's first channel) */
export function channelOf(g: Garden, ref: { item: string; channel?: string }): Channel | undefined {
  const it = g.items.find((i) => i.id === ref.item)
  const list = CHANNELS[(it && getSmart(it.thing)?.id) ?? '']
  if (!list) return undefined
  return list.find((c) => c.id === ref.channel) ?? list[0]
}
