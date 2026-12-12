/**
 * What the generators need to know about the hardware around one board: which pin each sensor reads from, which pin
 * switches each pump or light (and whether its relay is active-low), plus friendly constant names for the code.
 *
 * It reuses the engine's electronics reader (`buildCircuit`), so the code uses exactly the pins the wires say. When a
 * kit has no wires yet (the engine then links parts "logically"), the generator wires a throw-away copy of the garden
 * with Auto-wire, so the code still has real pins; the code's header says so.
 *
 * Everything here is plain JSON (`BoardHw`), so the emulator in the engine worker can use it to connect a pin to a sensor.
 */
import { getBoard } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { buildCircuit } from '@/engine/electronics'
import type { Rule } from '@/engine/rules'
import { sizeOf } from '@/lib/layout'
import { autowireGarden } from '@/lib/wiring/apply'
import type { Garden } from '@/model/garden'
import { type GardenParts, partsOf } from '../parts'
import type { Issue } from '../types'

export type Family = 'uno' | 'esp32' | 'pico'

export interface PinRef {
  /** the catalog pin name, "A0", "D7", "GPIO34", "GP26" */
  name: string
  /** what the code writes: Uno "A0" or 7, ESP32/Pico the GPIO number */
  code: string
  /** the GPIO number (Uno: A0 = 14) */
  gpio: number
  analog: boolean
}

export interface SensorHw {
  item: string
  /** plain name ("Soil in Raised bed 1") */
  name: string
  /** a C/Python identifier stem ("SOIL_RAISED_BED_1") */
  ident: string
  smartId: string
  /** channel -> pin (only the channels that can be read) */
  pins: Record<string, PinRef>
  /** extra pins, e.g. the ultrasonic TRIG pin */
  extra: Record<string, PinRef>
  /** i2c address (BH1750 etc) */
  i2cAddress?: number
  /** tank height for level sensors, cm (empty reading) */
  emptyCm?: number
}

export interface ActuatorHw {
  item: string
  name: string
  ident: string
  smartId: string
  kind: 'pump' | 'valve' | 'light' | 'air' | 'fan' | 'other'
  pin?: PinRef
  /** the relay is energised by a LOW pin */
  activeLow: boolean
}

export interface BoardHw {
  board: string
  boardName: string
  family: Family
  /** the catalog id (arduino-uno-r3...) */
  catalogId: string
  sensors: SensorHw[]
  actuators: ActuatorHw[]
  /** the wires did not exist, so Auto-wire's choice was used */
  autowired: boolean
  /** one line per connection, for the code header */
  wiring: string[]
  issues: Issue[]
}

export const familyOf = (catalogId: string): Family | undefined => {
  if (catalogId === 'arduino-uno-r3') return 'uno'
  if (catalogId === 'esp32-devkitc-32e') return 'esp32'
  if (catalogId === 'rpi-pico-2-w') return 'pico'
  return undefined
}

/** which boards can run which language */
export const LANGS: Record<Family, ('arduino' | 'micropython')[]> = {
  uno: ['arduino'],
  esp32: ['arduino', 'micropython'],
  pico: ['micropython'],
}

export const identOf = (name: string, taken: Set<string>): string => {
  const base =
    name
      .normalize('NFKD')
      .replace(/[^\w\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .toUpperCase()
      .replace(/^(\d)/, '_$1') || 'PART'
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`
  taken.add(id)
  return id
}

function pinRef(family: Family, name: string, gpioOf: (n: string) => number | undefined, analog: boolean): PinRef {
  const gpio = gpioOf(name) ?? (name.startsWith('A') ? 14 + Number(name.slice(1)) : Number(name.replace(/\D/g, '')))
  if (family === 'uno') return { name, code: name.startsWith('A') ? name : name.replace(/^D/, ''), gpio, analog }
  return { name, code: String(Number(name.replace(/\D/g, ''))), gpio, analog }
}

/** every item id a rule touches */
export function refsOf(rules: Rule[]): { sensors: { item: string; channel?: string }[]; targets: string[] } {
  const sensors: { item: string; channel?: string }[] = []
  const targets: string[] = []
  const walk = (c: Rule['if'] extends (infer C)[] | undefined ? C : never): void => {
    if (c.kind === 'sensor') sensors.push(c.sensor)
    else if (c.kind === 'not') walk(c.cond)
    else if (c.kind === 'any') for (const x of c.conds) walk(x)
  }
  for (const r of rules) {
    if (r.when.type === 'sensor') sensors.push(r.when.sensor)
    for (const c of r.if ?? []) walk(c)
    for (const a of r.do) if (a.do !== 'notify') targets.push(a.target.item)
  }
  return { sensors, targets }
}

const defaultCh: Record<string, string> = {
  'sensor-soil': 'moisture',
  'sensor-dht22': 'temperature',
  'sensor-sht45': 'temperature',
  'sensor-light': 'lux',
  'sensor-float': 'level',
  'sensor-level': 'percent',
  'sensor-ph': 'ph',
  'sensor-ec': 'ec',
  'sensor-watertemp': 'temperature',
  'sensor-rain': 'raining',
}

/** read the hardware for the rules of one board */
export function resolveHardware(garden: Garden, boardId: string, rules: Rule[], parts: GardenParts = partsOf(garden)): BoardHw {
  const issues: Issue[] = []
  const boardItem = garden.items.find((i) => i.id === boardId)
  const sm = boardItem && getSmart(boardItem.thing)
  const catalogId = sm?.catalogId ?? ''
  const family = familyOf(catalogId) ?? 'esp32'
  const hw: BoardHw = { board: boardId, boardName: sm?.name ?? parts.nameOf(boardId), family, catalogId, sensors: [], actuators: [], autowired: false, wiring: [], issues }
  if (!boardItem || !sm?.isBoard) {
    issues.push({ kind: 'empty', text: 'Add a brain board (Arduino Uno, ESP32 or Pico) to get real code.' })
    return hw
  }
  if (!familyOf(catalogId)) issues.push({ kind: 'unknown', text: `${sm.name} runs Linux, not an Arduino or MicroPython sketch. Real code is for the Uno, ESP32 and Pico.` })
  const board = getBoard(catalogId)
  const gpioOf = (n: string) => board?.pins.find((p) => p.name === n)?.gpio

  const refs = refsOf(rules)
  const used = [...new Set([...refs.sensors.map((s) => s.item), ...refs.targets])]
  // wired for real, or logically linked by a kit?
  const names = Object.fromEntries(garden.items.map((i) => [i.id, parts.nameOf(i.id)]))
  let g = garden
  let circuit = buildCircuit(g, names)
  const unlinked = used.some((id) => circuit.sensors[id]?.logical || circuit.actuators[id]?.logical)
  if (unlinked) {
    const copy = JSON.parse(JSON.stringify(garden)) as Garden
    const res = autowireGarden(copy, boardId)
    if (res.ok) {
      g = copy
      circuit = buildCircuit(g, names)
      hw.autowired = true
    }
  }

  const taken = new Set<string>()
  for (const id of used) {
    const it = g.items.find((i) => i.id === id)
    const s = it && getSmart(it.thing)
    if (!it || !s) {
      issues.push({ kind: 'unknown', text: 'A rule uses a part that was removed, so it is left out of the code.' })
      continue
    }
    const nm = parts.nameOf(id)
    const sb = circuit.sensors[id]
    const ab = circuit.actuators[id]
    if (sb) {
      const pins: Record<string, PinRef> = {}
      const extra: Record<string, PinRef> = {}
      for (const [ch, b] of Object.entries(sb.ch)) {
        if (!b.ok || !b.pin || !b.board) {
          if (b.why) issues.push({ kind: 'blank', text: b.why })
          continue
        }
        if (b.board !== boardId) {
          issues.push({ kind: 'blank', text: `${nm} is wired to a different board, so this board's code can't read it.` })
          continue
        }
        const bp = board?.pins.find((p) => p.name === b.pin)
        pins[ch] = pinRef(family, b.pin, gpioOf, !!bp?.caps.includes('analog'))
      }
      if (s.id === 'sensor-level') {
        // the engine wires TRIG on a second pin: read it from the wires
        const trigWire = g.wires.find((w) => (w.from.item === id && w.from.pin === 'TRIG') || (w.to.item === id && w.to.pin === 'TRIG'))
        const other = trigWire && (trigWire.from.item === id ? trigWire.to : trigWire.from)
        if (other && other.item === boardId) extra.TRIG = pinRef(family, other.pin, gpioOf, false)
      }
      const tank = (() => {
        let cur = it
        for (let n = 0; cur?.parent && n < 6; n++) cur = g.items.find((i) => i.id === cur?.parent) ?? cur
        return cur
      })()
      const sizeH = tank && tank !== it ? sizeOf(tank).h : 0.4
      hw.sensors.push({
        item: id,
        name: nm,
        ident: identOf(nm, taken),
        smartId: s.id,
        pins,
        extra,
        i2cAddress: typeof it.params?.i2cAddress === 'number' ? it.params.i2cAddress : s.id === 'sensor-light' ? 0x23 : undefined,
        emptyCm: s.id === 'sensor-level' ? Math.round(20 + sizeH * 100) : undefined,
      })
      continue
    }
    if (ab) {
      const kind = ab.kind === 'airpump' ? 'air' : ab.kind === 'fan' ? 'fan' : ab.kind === 'other' ? 'other' : ab.kind
      let pin: PinRef | undefined
      if (ab.boardId && ab.boardId !== boardId) issues.push({ kind: 'blank', text: `${nm} is switched by a different board, so this board's code can't drive it.` })
      else if (ab.pin && ab.pin !== '(kit link)') {
        const bp = board?.pins.find((p) => p.name === ab.pin)
        pin = pinRef(family, ab.pin, gpioOf, !!bp?.caps.includes('analog'))
      } else if (ab.alwaysOn) issues.push({ kind: 'blank', text: `${nm} is wired straight to the power supply, so no code can switch it. Put a relay in between.` })
      else issues.push({ kind: 'blank', text: `${nm} has no relay wired to this board yet, so the code has no pin to switch it. Wire it on the bench first.` })
      hw.actuators.push({ item: id, name: nm, ident: identOf(nm, taken), smartId: s.id, kind: kind as ActuatorHw['kind'], pin, activeLow: ab.activeLow })
    }
  }
  for (const s of hw.sensors) for (const [ch, p] of Object.entries(s.pins)) hw.wiring.push(`${s.name} (${ch}) -> ${p.name}`)
  for (const a of hw.actuators) if (a.pin) hw.wiring.push(`${a.name} relay -> ${a.pin.name}${a.activeLow ? ' (active LOW)' : ''}`)
  return hw
}

export const defaultChannelOf = (smartId: string) => defaultCh[smartId]
