/**
 * The domain model: what every kind of object *is*, and what it can do.
 *
 * The catalogs (`things.ts`, `smart.ts`) say what an object looks like and where it mounts. This module
 * answers the conceptual questions the rest of the app keeps asking, in one place, derived from those
 * catalogs so there is nothing to keep in sync:
 *
 *   - `kindOf(id)`         what is it? (enclosure, pump, light, reservoir, bed, support...)
 *   - `capabilitiesOf(id)` what can it do? (consume power, move water, hold plants, house electronics...)
 *   - `canHouse(box, id)`  may this part live inside that enclosure?
 *   - `canLink(a, b)`      may these two be joined, and by what (wire, pipe, signal)?
 *
 * Validation (`validate.ts`), the AI agent's actions and the inspector all use these instead of
 * special-casing ids, so a new part only has to be classified once.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { Item } from '@/model/garden'

export type Kind =
  | 'enclosure' // a weatherproof box: holds electronics, is not electronics
  | 'controller' // a board
  | 'driver' // relay, MOSFET, resistor, diode, fuse
  | 'power-supply' // PSU, buck converter
  | 'sensor'
  | 'pump'
  | 'doser'
  | 'valve'
  | 'light'
  | 'fan'
  | 'power-point' // a mains socket
  | 'water-source' // tap, rain barrel feeding
  | 'reservoir' // tank, barrel
  | 'container' // pot, bucket, bag: holds a plant and its medium
  | 'bed' // raised bed, row, planter
  | 'hydro-channel' // NFT channel, tower
  | 'support' // trellis, stake, net...
  | 'structure' // tent, greenhouse, fence, path, bench
  | 'plant'
  | 'other'

export type Capability =
  | 'power-consumer' // needs power to work
  | 'power-source' // feeds power to others
  | 'switch' // can switch another device
  | 'control-source' // runs a program / decides
  | 'data-source' // produces a reading
  | 'fluid-mover' // pushes water
  | 'fluid-source' // water comes out of it
  | 'fluid-sink' // water goes into it
  | 'light-source'
  | 'air-mover'
  | 'housing' // holds electronics dry
  | 'plant-host' // plants grow in/on it
  | 'plant-support' // plants can be tied to it
  | 'enclosure-space' // you can stand/work inside it

export interface Profile {
  kind: Kind
  caps: Capability[]
  /** can sit inside a weatherproof box */
  housable: boolean
  /** plain label for "what is this" */
  noun: string
}

const NOUN: Record<Kind, string> = {
  enclosure: 'box',
  controller: 'controller',
  driver: 'switch or protection part',
  'power-supply': 'power supply',
  sensor: 'sensor',
  pump: 'pump',
  doser: 'dosing pump',
  valve: 'valve',
  light: 'light',
  fan: 'fan',
  'power-point': 'mains socket',
  'water-source': 'water source',
  reservoir: 'water tank',
  container: 'container',
  bed: 'bed',
  'hydro-channel': 'growing channel',
  support: 'plant support',
  structure: 'structure',
  plant: 'plant',
  other: 'thing',
}

const SUPPORTS = new Set(['trellis', 'net-trellis', 'stake', 'pole', 'cage'])

export function kindOf(id: string): Kind {
  if (id === 'plant') return 'plant'
  const s = getSmart(id)
  if (s) {
    if (s.role === 'box') return 'enclosure'
    if (s.role === 'controller' || s.isBoard) return 'controller'
    if (s.role === 'driver') return 'driver'
    if (s.id === 'outlet-mains') return 'power-point'
    if (s.role === 'power') return 'power-supply'
    if (s.role === 'sensor') return 'sensor'
    if (s.group === 'lights') return 'light'
    if (s.id === 'fan-tent') return 'fan'
    if (s.id.startsWith('valve')) return 'valve'
    if (s.dose) return 'doser'
    if (s.pump || s.id.startsWith('pump')) return 'pump'
    return 'other'
  }
  if (SUPPORTS.has(id)) return 'support'
  const t = getThing(id)
  if (!t) return 'other'
  if (id === 'tank' || id === 'rain-barrel') return 'reservoir'
  if (id === 'tap') return 'water-source'
  if (id === 'nft-channel' || id === 'tower') return 'hydro-channel'
  if (t.group === 'structures') return 'structure'
  if (['raised-bed', 'raised-bed-xl', 'row', 'planter'].includes(id)) return 'bed'
  if (t.holdsPlants) return 'container'
  return 'other'
}

const CAPS: Record<Kind, Capability[]> = {
  enclosure: ['housing'],
  controller: ['power-consumer', 'control-source'],
  driver: ['switch'],
  'power-supply': ['power-source', 'power-consumer'],
  sensor: ['power-consumer', 'data-source'],
  pump: ['power-consumer', 'fluid-mover', 'fluid-sink', 'fluid-source'],
  doser: ['power-consumer'],
  valve: ['power-consumer', 'fluid-sink', 'fluid-source'],
  light: ['power-consumer', 'light-source'],
  fan: ['power-consumer', 'air-mover'],
  'power-point': ['power-source'],
  'water-source': ['fluid-source'],
  reservoir: ['fluid-source', 'fluid-sink'],
  container: ['plant-host', 'fluid-sink'],
  bed: ['plant-host', 'fluid-sink'],
  'hydro-channel': ['plant-host', 'fluid-sink'],
  support: ['plant-support'],
  structure: [],
  plant: [],
  other: [],
}

/** the structures you can work inside (lights and fans hang from them) */
const SPACES = new Set(['tent', 'greenhouse'])

export function profileOf(id: string): Profile {
  const kind = kindOf(id)
  const caps = [...CAPS[kind]]
  if (SPACES.has(id)) caps.push('enclosure-space')
  const s = getSmart(id)
  // a part is housable when the catalog mounts it "dry-box": electronics only, never water or plant parts
  const housable = !!s && s.mount.kind === 'dry-box'
  return { kind, caps, housable, noun: NOUN[kind] }
}

export const capabilitiesOf = (id: string): Capability[] => profileOf(id).caps
export const hasCap = (id: string, cap: Capability) => capabilitiesOf(id).includes(cap)
export const nounOf = (id: string): string => profileOf(id).noun

/** why this part may not live in that box, in plain words; undefined when it may */
export function whyNotHoused(boxThing: string, partId: string): string | undefined {
  if (kindOf(boxThing) !== 'enclosure') return 'That is not a box.'
  const p = profileOf(partId)
  const name = (getSmart(partId)?.name ?? partId).toLowerCase()
  if (p.kind === 'enclosure') return 'A box cannot go inside another box.'
  if (p.housable) return undefined
  switch (p.kind) {
    case 'pump':
    case 'valve':
      return `A ${name} moves water, so it goes in or beside a tank, not in an electrical box. The box holds what powers and switches it.`
    case 'light':
      return `A ${name} has to hang over the plants, not sit in a box.`
    case 'fan':
      return `A ${name} has to be out in the tent moving air, not shut in a box.`
    case 'power-point':
      return `A ${name} is where power comes in, it does not go inside a box.`
    case 'sensor':
      return `A ${name} has to be out in the garden to measure anything. Its wire can go to a board in the box.`
    default:
      return `A ${name} does not go in a box.`
  }
}

export const canHouse = (boxThing: string, partId: string) => whyNotHoused(boxThing, partId) === undefined

/** the three ways two objects can be joined */
export type LinkKind = 'wire' | 'pipe' | 'signal'

export interface LinkVerdict {
  ok: boolean
  how?: LinkKind
  /** plain words when not ok */
  reason?: string
}

/**
 * May these two be joined? `from` is the supplier/driver, `to` the consumer.
 * Power and signal run over wires; water runs over pipes. Nonsense (a pump wired to a tank,
 * a pipe from a light) is refused with the reason.
 */
export function canLink(fromThing: string, toThing: string): LinkVerdict {
  const a = profileOf(fromThing)
  const b = profileOf(toThing)
  const an = nounOf(fromThing)
  const bn = nounOf(toThing)
  const fluidOut = a.caps.includes('fluid-source')
  const fluidIn = b.caps.includes('fluid-sink')
  if (fluidOut && fluidIn) return { ok: true, how: 'pipe' }
  if (a.kind === 'power-point' && b.kind !== 'power-supply') return { ok: false, reason: `A mains socket feeds a power supply, not a ${bn} directly. Plug a power supply into it first.` }
  const supplies = a.caps.includes('power-source') || a.caps.includes('control-source') || a.caps.includes('switch')
  const needs = b.caps.includes('power-consumer') || b.caps.includes('switch') || b.caps.includes('data-source')
  if (supplies && needs && a.kind !== 'enclosure' && b.kind !== 'enclosure') return { ok: true, how: a.caps.includes('control-source') && b.kind === 'sensor' ? 'signal' : 'wire' }
  if (a.kind === 'sensor' && b.kind === 'controller') return { ok: true, how: 'signal' }
  if (a.kind === 'enclosure' || b.kind === 'enclosure') return { ok: false, reason: 'A box only holds parts. Wire the parts inside it, not the box.' }
  if (fluidOut !== fluidIn && (a.caps.includes('fluid-mover') || b.caps.includes('fluid-mover') || fluidOut || fluidIn)) return { ok: false, reason: `Water cannot run between a ${an} and a ${bn} that way.` }
  return { ok: false, reason: `A ${an} cannot be connected to a ${bn}.` }
}

/** the item's own profile, honouring that things in the garden are Items */
export const profileOfItem = (it: Item) => profileOf(it.thing)
