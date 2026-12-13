/**
 * Electronics: pins, wires, relays, sensors and power.
 *
 * `buildCircuit` reads `garden.wires` once (when a garden is loaded) and works out, in plain English, what each
 * sensor can read and what drives each pump, valve and light. Each tick the engine then
 *   1. lets rules choose levels for actuators (rules.ts),
 *   2. `driveCircuit` sets board pins, flips relays and works out how much each actuator really runs
 *      (relay closed? supply connected? right voltage? supply big enough?), and
 *   3. `readSensor` gives what a board would read from the real world, with noise and optional faults.
 *
 * Wired mode is pin-exact: wires are joined into nets, relay contacts and MOSFETs act as switches between nets.
 * Parts with no wires at all fall back to "logical links" from the kits (`garden.intents`, else the nearest board),
 * so a kit works before anyone opens the wiring bench.
 *
 * Assumptions (kept simple on purpose): boards are powered over USB, supplies are plugged in, and wires have no resistance.
 */
import { getBoard, getPart, type Board, type Part } from '@/catalog'
import { getSmart, smartByCatalog, type SmartPart } from '@/catalog/smart'
import { worldPos } from '@/lib/layout'
import type { Garden, Item } from '@/model/garden'
import { gauss, hashSeed, rngFrom } from './rng'
import { moisturePct } from './soil'
import type { ActuatorBind, BoardBind, Circuit, SensorBind, SensorFault, World } from './types'

const key = (item: string, pin: string) => `${item}|${pin}`

class Dsu {
  private p = new Map<string, string>()
  find(k: string): string {
    let r = this.p.get(k)
    if (r === undefined) {
      this.p.set(k, k)
      return k
    }
    while (r !== this.p.get(r)) {
      const up = this.p.get(r) as string
      this.p.set(r, this.p.get(up) ?? up)
      r = this.p.get(r) as string
    }
    this.p.set(k, r)
    return r
  }
  union(a: string, b: string) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.p.set(ra, rb)
  }
}

export const smartOf = (it: Item): SmartPart | undefined => getSmart(it.thing) ?? smartByCatalog(it.thing)

interface Electro {
  it: Item
  sm: SmartPart
  board?: Board
  part?: Part
}

const NAMES: Record<string, string> = {
  'sensor-soil': 'Soil sensor',
  'sensor-dht22': 'Air sensor',
  'sensor-sht45': 'Air sensor',
  'sensor-light': 'Light sensor',
  'sensor-float': 'Float switch',
  'sensor-level': 'Tank level sensor',
  'sensor-ph': 'pH probe',
  'sensor-ec': 'EC probe',
  'sensor-watertemp': 'Water thermometer',
  'sensor-rain': 'Rain sensor',
}

function actuatorKind(sm: SmartPart): ActuatorBind['kind'] {
  if (sm.id === 'valve-solenoid') return 'valve'
  if (sm.id === 'pump-air') return 'airpump'
  if (sm.dose) return 'doser'
  if (sm.id.startsWith('pump')) return 'pump'
  if (sm.id === 'light-bar') return 'light'
  if (sm.id === 'fan-tent') return 'fan'
  return 'other'
}

interface SwEdge {
  a: string
  b: string
  sw: string
  kind: 'no' | 'nc' | 'ds'
}
interface Via {
  sw: string
  kind: 'no' | 'nc' | 'ds'
  board?: string
  pin?: string
  activeLow: boolean
  /** coil / gate is powered and shares the board's ground */
  live: boolean
}

/** extra data kept next to the public Circuit (not sent to the UI) */
export interface CircuitInternals {
  vias: Record<string, Via[]>
  /** switch item -> control */
  swControl: Record<string, Via>
  idle: Record<string, Record<string, number>>
}
const internals = new WeakMap<Circuit, CircuitInternals>()

/* ------------------------------------------------------------------------------------------------ build */

export function buildCircuit(g: Garden, names: Record<string, string>): Circuit {
  const c: Circuit = { boards: {}, sensors: {}, actuators: {}, psus: {}, switches: {}, warnings: [], wired: g.wires.length > 0 }
  const inn: CircuitInternals = { vias: {}, swControl: {}, idle: {} }
  internals.set(c, inn)
  const nm = (id: string) => names[id] ?? 'part'
  const warn = (s: string) => {
    if (!c.warnings.includes(s)) c.warnings.push(s)
  }

  const els: Electro[] = []
  for (const it of g.items) {
    const sm = smartOf(it)
    if (!sm) continue
    els.push({ it, sm, board: getBoard(sm.catalogId), part: getPart(sm.catalogId) })
  }
  if (!els.length) return c
  const byItem = new Map(els.map((e) => [e.it.id, e]))
  const dsu = new Dsu()
  const wiredItems = new Set<string>()
  const validPin = (e: Electro | undefined, pin: string) => !!e && (e.board ? e.board.pins.some((p) => p.name === pin) : !!e.part?.pins.some((p) => p.name === pin))
  for (const w of g.wires) {
    const a = byItem.get(w.from.item)
    const b = byItem.get(w.to.item)
    if (!a || !b || !validPin(a, w.from.pin) || !validPin(b, w.to.pin)) continue
    dsu.union(key(w.from.item, w.from.pin), key(w.to.item, w.to.pin))
    wiredItems.add(w.from.item)
    wiredItems.add(w.to.item)
  }
  // a fuse is just a wire (until it blows): its two ends are one net
  for (const e of els) if (e.part?.category === 'protection' && e.part.pins.length === 2 && !e.part.pins.some((p) => p.mains)) dsu.union(key(e.it.id, e.part.pins[0]!.name), key(e.it.id, e.part.pins[1]!.name))
  const root = (item: string, pin: string) => dsu.find(key(item, pin))

  /* ---- voltages and grounds */
  const volts = new Map<string, { v: number; src: string }>()
  const grounds = new Set<string>()
  const setV = (r: string, v: number, src: string) => {
    const cur = volts.get(r)
    if (cur && Math.abs(cur.v - v) > 0.3 && cur.src !== src) {
      warn(`Two different power rails (${cur.v} V and ${v} V) are wired together. Separate them before turning anything on.`)
      volts.set(r, { v: 0, src: 'short' })
      return
    }
    if (!cur) volts.set(r, { v, src })
  }
  for (const e of els) {
    if (e.board) {
      c.boards[e.it.id] = { item: e.it.id, smartId: e.sm.id, catalogId: e.sm.catalogId, name: nm(e.it.id), logicV: e.board.logicV, powered: true, pins: {} }
      for (const p of e.board.pins) {
        if (p.kind === 'power' && p.supplyV) setV(root(e.it.id, p.name), p.supplyV, e.it.id)
        if (p.kind === 'ground') grounds.add(root(e.it.id, p.name))
      }
    }
  }
  const plusSrc = new Map<string, string>() // root -> psu item
  const minusSrc = new Map<string, string>()
  const supplies = els.filter((e) => e.part?.output)
  for (const pass of [0, 1]) {
    for (const e of supplies) {
      const out = e.part?.output
      if (!out || !e.part) continue
      const plus = e.part.pins.find((p) => p.role === 'supply+')
      const minus = e.part.pins.find((p) => p.role === 'supply-')
      if (!plus || !minus) continue
      let on = out.mainsInput
      if (!on) {
        const inp = e.part.pins.find((p) => p.role === 'vcc')
        const v = inp ? (volts.get(root(e.it.id, inp.name))?.v ?? 0) : 0
        on = v >= (inp?.minV ?? 4.5)
      }
      if (!on) continue
      if (pass === 0 || !plusSrc.has(root(e.it.id, plus.name))) {
        setV(root(e.it.id, plus.name), out.volts, e.it.id)
        plusSrc.set(root(e.it.id, plus.name), e.it.id)
        minusSrc.set(root(e.it.id, minus.name), e.it.id)
        grounds.add(root(e.it.id, minus.name))
        c.psus[e.it.id] = { volts: out.volts, amps: out.amps }
      }
    }
  }
  const voltsAt = (item: string, pin: string | undefined) => (pin ? (volts.get(root(item, pin))?.v ?? 0) : 0)

  /* ---- which board pins sit on a net */
  const gpioOnNet = new Map<string, { board: string; pin: string; caps: string[] }[]>()
  for (const e of els) {
    if (!e.board) continue
    for (const p of e.board.pins) {
      if (p.kind !== 'gpio') continue
      const r = root(e.it.id, p.name)
      const l = gpioOnNet.get(r) ?? []
      l.push({ board: e.it.id, pin: p.name, caps: p.caps as string[] })
      gpioOnNet.set(r, l)
    }
  }
  const boardGnd = (board: string) => {
    const e = byItem.get(board)
    const p = e?.board?.pins.find((x) => x.kind === 'ground')
    return p ? root(board, p.name) : undefined
  }

  /* ---- switches: relays and MOSFETs */
  const edges: SwEdge[] = []
  for (const e of els) {
    const part = e.part
    if (!part || part.category !== 'driver') continue
    const pin = (role: string) => part.pins.find((p) => p.role === role)?.name
    const com = pin('contact-com')
    const gate = pin('gate')
    if (com) {
      const inPin = pin('signal-in') ?? 'IN'
      const ctl = gpioOnNet.get(root(e.it.id, inPin))?.[0]
      const vcc = pin('vcc')
      const gndPin = pin('gnd')
      const minV = part.supply?.minV ?? 4.5
      let live = !!ctl
      if (!ctl) warn(`${nm(e.it.id)}: its signal pin isn't wired to a pin on a brain board, so it will never click.`)
      else {
        const v = voltsAt(e.it.id, vcc)
        if (v < minV) {
          live = false
          warn(`${nm(e.it.id)} isn't getting ${minV >= 4.5 ? '5 V' : 'enough'} power on its power pin, so its switch can't click.`)
        }
        if (gndPin && root(e.it.id, gndPin) !== boardGnd(ctl.board)) {
          live = false
          warn(`${nm(e.it.id)} and its brain board don't share a ground wire. Connect their GND pins.`)
        }
        if (ctl.caps.includes('input-only')) {
          live = false
          warn(`${nm(e.it.id)} is wired to a pin that can only listen (${ctl.pin}), so it can't switch anything. Pick another pin.`)
        }
        if (ctl.caps.includes('reserved')) warn(`${nm(e.it.id)} is wired to ${ctl.pin}, which the board uses internally. Pick another pin.`)
      }
      const via: Via = { sw: e.it.id, kind: 'no', board: ctl?.board, pin: ctl?.pin, activeLow: !!part.switching?.activeLow, live }
      inn.swControl[e.it.id] = via
      c.switches[e.it.id] = { on: false, duty: 0 }
      const no = pin('contact-no')
      const nc = pin('contact-nc')
      if (no) edges.push({ a: root(e.it.id, com), b: root(e.it.id, no), sw: e.it.id, kind: 'no' })
      if (nc) edges.push({ a: root(e.it.id, com), b: root(e.it.id, nc), sw: e.it.id, kind: 'nc' })
    } else if (gate) {
      const d = pin('drain') ?? 'D'
      const s = pin('source') ?? 'S'
      const ctl = gpioOnNet.get(root(e.it.id, gate))?.[0]
      let live = !!ctl
      if (!ctl) warn(`${nm(e.it.id)}: the gate pin isn't wired to a board pin, so it stays off.`)
      else if (root(e.it.id, s) !== boardGnd(ctl.board)) {
        live = false
        warn(`${nm(e.it.id)}: its source pin must also go to the board's GND, or it can't switch.`)
      }
      inn.swControl[e.it.id] = { sw: e.it.id, kind: 'ds', board: ctl?.board, pin: ctl?.pin, activeLow: false, live }
      c.switches[e.it.id] = { on: false, duty: 0 }
      edges.push({ a: root(e.it.id, d), b: root(e.it.id, s), sw: e.it.id, kind: 'ds' })
    }
  }
  const adj = new Map<string, SwEdge[]>()
  for (const ed of edges) {
    for (const [x, y] of [[ed.a, ed.b], [ed.b, ed.a]] as const) {
      const l = adj.get(x) ?? []
      l.push({ ...ed, a: x, b: y })
      adj.set(x, l)
    }
  }
  /** shortest chain of switches from a net to any of `targets` (root -> psu) */
  const search = (start: string, targets: Map<string, string>): { psu: string; path: SwEdge[] }[] => {
    const seen = new Map<string, SwEdge[]>([[start, []]])
    const q = [start]
    const found: { psu: string; path: SwEdge[] }[] = []
    while (q.length) {
      const r = q.shift() as string
      const path = seen.get(r) as SwEdge[]
      const psu = targets.get(r)
      if (psu) found.push({ psu, path })
      if (path.length >= 3) continue
      for (const ed of adj.get(r) ?? []) {
        if (seen.has(ed.b)) continue
        seen.set(ed.b, [...path, ed])
        q.push(ed.b)
      }
    }
    return found
  }

  /* ---- logical links for parts with no wires (from kits, else the nearest board) */
  const boards = els.filter((e) => e.board)
  const intentOf = (id: string) => g.intents?.find((k) => k.items.includes(id))
  const logicalBoard = (it: Item): string | undefined => {
    const k = intentOf(it.id)
    const fromKit = k?.items.map((i) => byItem.get(i)).find((e) => e?.board)
    if (fromKit) return fromKit.it.id
    const w = worldPos(g, it)
    let best: string | undefined
    let bd = 25
    for (const b of boards) {
      const bw = worldPos(g, b.it)
      const d = Math.hypot(bw.x - w.x, bw.z - w.z)
      if (d < bd) {
        bd = d
        best = b.it.id
      }
    }
    return best
  }

  /* ---- actuators */
  for (const e of els) {
    if (e.sm.role !== 'actuator' || !e.part) continue
    const kind = actuatorKind(e.sm)
    const load = e.part.load
    const bind: ActuatorBind = {
      item: e.it.id,
      smartId: e.sm.id,
      catalogId: e.sm.catalogId,
      kind,
      activeLow: false,
      alwaysOn: false,
      powered: false,
      loadAmps: load?.amps ?? 0.5,
      loadV: load?.volts ?? 12,
      voltRatio: 1,
      logical: false,
      issues: [],
    }
    c.actuators[e.it.id] = bind
    const plusName = e.part.pins.find((p) => p.role === 'load+')?.name ?? '+'
    const minusName = e.part.pins.find((p) => p.role === 'load-')?.name ?? '-'
    if (!wiredItems.has(e.it.id)) {
      // logical link
      bind.logical = true
      bind.powered = true
      bind.boardId = logicalBoard(e.it)
      const relay = intentOf(e.it.id)?.items.map((i) => byItem.get(i)).find((x) => x?.part?.category === 'driver')
      if (relay) {
        bind.via = relay.it.id
        c.switches[relay.it.id] ??= { on: false, duty: 0 }
      }
      continue
    }
    const plus = root(e.it.id, plusName)
    const minus = root(e.it.id, minusName)
    const ps = search(plus, plusSrc)
    const ms = search(minus, minusSrc)
    let best: { psu: string; path: SwEdge[]; n: number } | undefined
    for (const a of ps)
      for (const b of ms)
        if (a.psu === b.psu) {
          const n = a.path.length + b.path.length
          if (!best || n < best.n) best = { psu: a.psu, path: [...a.path, ...b.path], n }
        }
    if (!best) {
      // maybe backwards
      const rp = search(plus, minusSrc)
      const rm = search(minus, plusSrc)
      if (rp.length && rm.length) bind.issues.push(`${nm(e.it.id)} is wired backwards (plus and minus swapped). Swap its two wires.`)
      else if (!ps.length && !ms.length) bind.issues.push(`${nm(e.it.id)} isn't connected to a power supply. Wire its + and - through a relay to a 12 V supply.`)
      else if (!ms.length) bind.issues.push(`${nm(e.it.id)} has no wire back to the power supply's minus side, so it can't run.`)
      else bind.issues.push(`${nm(e.it.id)} has no wire from the power supply's plus side (through a relay), so it can't run.`)
      for (const s of bind.issues) warn(s)
      continue
    }
    bind.psu = best.psu
    bind.powered = true
    const vias: Via[] = []
    const seenSw = new Set<string>()
    for (const ed of best.path) {
      if (seenSw.has(ed.sw)) continue
      seenSw.add(ed.sw)
      const ctl = inn.swControl[ed.sw]
      if (ctl) vias.push({ ...ctl, kind: ed.kind })
    }
    inn.vias[e.it.id] = vias
    bind.alwaysOn = vias.length === 0
    const first = vias[0]
    if (first) {
      bind.boardId = first.board
      bind.pin = first.pin
      bind.via = first.sw
      bind.activeLow = first.activeLow
    }
    const psuVolts = c.psus[best.psu]?.volts ?? bind.loadV
    bind.voltRatio = psuVolts / bind.loadV
    if (bind.voltRatio < 0.5) {
      bind.issues.push(`${nm(e.it.id)} needs ${bind.loadV} V but only gets ${psuVolts} V, so it won't run.`)
      bind.powered = false
    } else if (bind.voltRatio < 0.85) bind.issues.push(`${nm(e.it.id)} needs ${bind.loadV} V but only gets ${psuVolts} V, so it runs weakly.`)
    if (bind.alwaysOn && kind !== 'light') bind.issues.push(`${nm(e.it.id)} is wired straight to the power supply with no relay in between, so it is always on.`)
    for (const s of bind.issues) warn(s)
    // MOSFET driving something heavy from a 3.3 V board
    for (const v of vias)
      if (v.kind === 'ds' && v.board && (c.boards[v.board]?.logicV ?? 5) < 4 && bind.loadAmps > 3) warn(`${nm(e.it.id)} draws ${bind.loadAmps} A. A MOSFET driven at 3.3 V only switches loads up to about 3 A well.`)
  }

  /* ---- sensors */
  for (const e of els) {
    if (e.sm.role !== 'sensor' || !e.part) continue
    const part = e.part
    const bind: SensorBind = { item: e.it.id, smartId: e.sm.id, catalogId: e.sm.catalogId, ch: {}, powered: true, logical: false, issues: [] }
    c.sensors[e.it.id] = bind
    const what = NAMES[e.sm.id] ?? nm(e.it.id)
    if (!wiredItems.has(e.it.id)) {
      bind.logical = true
      bind.boardId = logicalBoard(e.it)
      for (const ch of part.channels) bind.ch[ch.name] = bind.boardId ? { ok: true, board: bind.boardId, pin: '(kit link)' } : { ok: false, why: 'no brain board nearby' }
      if (e.sm.id === 'sensor-level') bind.ch.percent = bind.ch.distance as SensorBind['ch'][string]
      continue
    }
    const vccPin = part.pins.find((p) => p.role === 'vcc')
    const gndPin = part.pins.find((p) => p.role === 'gnd')
    const v = vccPin ? voltsAt(e.it.id, vccPin.name) : undefined
    const minV = vccPin?.minV ?? part.supply?.minV ?? 3
    const maxV = vccPin?.maxV ?? part.supply?.maxV ?? 5.5
    if (vccPin && (v ?? 0) < minV - 0.2) {
      bind.powered = false
      bind.issues.push(`${what} isn't getting power. Wire its VCC pin to a ${minV <= 3.3 ? '3.3 V or 5 V' : '5 V'} pin.`)
    } else if (vccPin && (v ?? 0) > maxV + 0.7) {
      bind.powered = false
      bind.burnt = true
      bind.issues.push(`${what} is connected to ${v} V but only handles up to ${maxV} V. It would be damaged.`)
    }
    const chans = part.channels.filter((ch) => ch.direction === 'out')
    for (const ch of chans) {
      const sigNames: string[] = []
      if (ch.kind === 'i2c') sigNames.push(...part.pins.filter((p) => p.role === 'i2c-sda' || p.role === 'i2c-scl').map((p) => p.name))
      else if (ch.pin) sigNames.push(ch.pin)
      let board: string | undefined
      let pinName: string | undefined
      let why: string | undefined
      for (const sn of sigNames) {
        const list = gpioOnNet.get(root(e.it.id, sn))
        const hit = list?.[0]
        if (!hit) {
          why = `${what}: the ${sn} pin isn't wired to a pin on a brain board.`
          continue
        }
        board = hit.board
        pinName = hit.pin
        why = undefined
        if (ch.kind === 'analog') {
          const b = byItem.get(hit.board)?.board
          if (!hit.caps.includes('analog')) why = `${what} gives a dial-like (analog) signal, but ${hit.pin} can only read on/off. Use an analog pin (A0 on an Uno, GPIO32 to 39 on an ESP32).`
          else if (hit.caps.includes('adc2') && b?.wifi) why = `${what} is on ${hit.pin}, which can't read analog values while Wi-Fi is on. Move it to GPIO32 to 39.`
        } else if (ch.kind === 'digital' || ch.kind === 'onewire') {
          if (hit.caps.includes('reserved')) why = `${what} is wired to ${hit.pin}, which the board uses internally. Pick another pin.`
        }
        if (why) break
      }
      if (!why && ch.kind === 'i2c') {
        const sda = part.pins.find((p) => p.role === 'i2c-sda')
        const scl = part.pins.find((p) => p.role === 'i2c-scl')
        const a = sda ? gpioOnNet.get(root(e.it.id, sda.name))?.[0] : undefined
        const b = scl ? gpioOnNet.get(root(e.it.id, scl.name))?.[0] : undefined
        if (a && b && a.board !== b.board) why = `${what}'s two data wires go to different boards.`
      }
      // ultrasonic trigger line
      const trig = part.pins.find((p) => p.name === 'TRIG')
      if (!why && trig && !gpioOnNet.get(root(e.it.id, trig.name))?.[0]) why = `${what}: its TRIG pin isn't wired to a board pin.`
      if (!why && !bind.powered) why = bind.issues[0]
      // ground shared with the board
      if (!why && board && gndPin && root(e.it.id, gndPin.name) !== boardGnd(board)) why = `${what} and the brain board don't share a ground wire. Connect GND to GND.`
      // a float switch has two passive legs: one to the pin, one to GND
      if (!why && e.sm.id === 'sensor-float' && board) {
        const other = part.pins.find((p) => p.name !== ch.pin)
        if (other && root(e.it.id, other.name) !== boardGnd(board)) why = 'The float switch needs its second wire connected to GND.'
      }
      bind.ch[ch.name] = why ? { ok: false, why } : { ok: true, board, pin: pinName }
      if (!why && board) bind.boardId ??= board
      if (!why && board && vccPin && (v ?? 0) > 3.6 && (c.boards[board]?.logicV ?? 5) < 4 && (ch.kind === 'analog' || ch.kind === 'digital'))
        bind.issues.push(`${what} runs on ${v} V, but this board's pins only take 3.3 V. Power it from 3V3 or add a level shifter, or the board can be damaged.`)
    }
    if (e.sm.id === 'sensor-level' && bind.ch.distance) bind.ch.percent = bind.ch.distance
    for (const ch of Object.values(bind.ch)) if (!ch.ok && ch.why) bind.issues.push(ch.why)
    for (const s of new Set(bind.issues)) warn(s)
  }

  // board pin idle states
  for (const [id, b] of Object.entries(c.boards)) {
    const idle: Record<string, number> = {}
    for (const via of Object.values(inn.swControl)) if (via.board === id && via.pin) idle[via.pin] = via.activeLow ? 1 : 0
    inn.idle[id] = idle
    b.pins = { ...idle }
  }
  return c
}

/* ------------------------------------------------------------------------------------------------ run */

export interface DriveResult {
  /** per actuator duty after everything, 0..1 */
  duty: Record<string, number>
  /** psu overloads this step: psu -> {need, have} */
  overload: Record<string, { need: number; have: number }>
  /** amps drawn per psu */
  amps: Record<string, number>
}

/** Turn rule levels into pin states, relay clicks and actuator duty. */
export function driveCircuit(w: World, levels: Record<string, number>): DriveResult {
  const c = w.circuit
  const inn = internals.get(c)
  const out: DriveResult = { duty: {}, overload: {}, amps: {} }
  if (!inn) return out
  // reset pins to idle
  for (const [id, b] of Object.entries(c.boards)) b.pins = { ...(inn.idle[id] ?? {}) }
  const setPin = (via: Via, level: number) => {
    if (!via.board || !via.pin) return
    const b = c.boards[via.board]
    if (!b) return
    const high = via.activeLow ? 1 - level : level
    // two actuators on one pin: the stronger request wins
    const idle = via.activeLow ? 1 : 0
    const cur = b.pins[via.pin] ?? idle
    b.pins[via.pin] = via.activeLow ? Math.min(cur, high) : Math.max(cur, high)
  }
  // 1. rule levels -> pins
  for (const [item, level] of Object.entries(levels)) {
    if (level <= 0) continue
    const vias = inn.vias[item]
    if (vias) for (const v of vias) setPin(v, level)
    else if (inn.swControl[item]) setPin(inn.swControl[item] as Via, level)
  }
  // 2. relays: coil follows the pin
  const pinHigh = (v: Via) => {
    const b = v.board ? c.boards[v.board] : undefined
    const raw = b && v.pin ? (b.pins[v.pin] ?? 0) : 0
    return v.activeLow ? 1 - raw : raw
  }
  for (const [id, sw] of Object.entries(c.switches)) {
    const ctl = inn.swControl[id]
    sw.duty = ctl?.live ? pinHigh(ctl) : 0
    sw.on = sw.duty > 0
  }
  // logical relays click with the actuator they were kitted with
  // 3. actuators
  const need: Record<string, number> = {}
  for (const a of Object.values(c.actuators)) {
    let d = 0
    const manual = w.manual[a.item]
    if (a.logical) {
      d = Math.min(1, levels[a.item] ?? 0)
      if (a.via && d > 0) {
        const sw = c.switches[a.via]
        if (sw) {
          sw.duty = Math.max(sw.duty, d)
          sw.on = true
        }
      }
      if (!a.boardId && d > 0 && !manual) d = 0
    } else if (a.powered) {
      const vias = inn.vias[a.item] ?? []
      d = 1
      for (const v of vias) {
        const pin = v.live ? pinHigh(v) : 0
        const cond = v.kind === 'nc' ? 1 - pin : pin
        d *= v.kind === 'nc' && !v.live ? 1 : cond
      }
      if (a.voltRatio < 0.85) d *= Math.max(0, (a.voltRatio - 0.5) / 0.35)
    }
    if (w.burnt[a.item]) d = 0
    if (manual?.on !== undefined) d = manual.on ? (manual.level ?? 1) : 0
    out.duty[a.item] = d
    if (a.psu && d > 0) need[a.psu] = (need[a.psu] ?? 0) + a.loadAmps * d
  }
  // 4. supply limits: a weak supply sags and everything on it slows
  for (const [psu, amps] of Object.entries(need)) {
    out.amps[psu] = amps
    const have = c.psus[psu]?.amps ?? Number.POSITIVE_INFINITY
    if (amps > have * 1.001) {
      out.overload[psu] = { need: amps, have }
      const f = have / amps
      for (const a of Object.values(c.actuators)) if (a.psu === psu && !w.manual[a.item]) out.duty[a.item] = (out.duty[a.item] ?? 0) * f
    }
  }
  return out
}

/* ------------------------------------------------------------------------------------------------ sensors */

/** host item of a sensor that sits in/on something (tank, bed...) */
function hostOf(w: World, itemId: string): Item | undefined {
  const it = w.byId.get(itemId)
  return it?.parent ? w.byId.get(it.parent) : undefined
}
function rootHost(w: World, itemId: string): Item | undefined {
  let cur = w.byId.get(itemId)
  for (let n = 0; cur?.parent && n < 6; n++) cur = w.byId.get(cur.parent)
  return cur
}

const SIGMA: Record<string, number> = { '%': 0.8, '°C': 0.15, '%RH': 1, lx: 0.03, pH: 0.05, 'mS/cm': 0.02, cm: 0.5, none: 0 }

interface Truth {
  value: number
  unit: string
}

/** the real-world value a sensor channel is measuring (before noise) */
export function truth(w: World, smartId: string, itemId: string, channel: string): Truth | undefined {
  const host = hostOf(w, itemId)
  const ci = host ? w.cIndex[host.id] : undefined
  const cont = ci !== undefined ? w.containers[ci] : undefined
  const zone = w.zones[w.zoneOf[itemId] ?? 0] ?? w.zones[0]
  const res = (() => {
    const r = rootHost(w, itemId)
    if (!r) return undefined
    const t = w.tanks[r.id]
    if (t) return { frac: t.volumeL / Math.max(1e-6, t.capacityL), ec: t.ec, ph: t.ph, tempC: t.tempC, h: r.h }
    const cc = w.containers[w.cIndex[r.id] ?? -1]
    if (cc?.hydro === 'bucket') return { frac: cc.volumeL / Math.max(1e-6, cc.capacityL), ec: cc.ec, ph: cc.ph, tempC: cc.tempC, h: r.h }
    return undefined
  })()
  switch (smartId) {
    case 'sensor-soil':
      return cont ? { value: moisturePct(cont), unit: '%' } : undefined
    case 'sensor-dht22':
    case 'sensor-sht45':
      if (channel === 'humidity') return { value: zone?.rhPct ?? w.now.rhPct, unit: '%RH' }
      return { value: zone?.tempC ?? w.now.tempC, unit: '°C' }
    case 'sensor-light': {
      if (cont) return { value: Math.min(65535, cont.ppfd * 54), unit: 'lx' }
      return { value: Math.min(65535, w.now.solarWm2 * 2.1 * 54), unit: 'lx' }
    }
    case 'sensor-float':
      return res ? { value: res.frac > 0.15 ? 1 : 0, unit: 'on/off' } : undefined
    case 'sensor-level': {
      if (!res) return undefined
      const hCm = (res.h ?? 0.4) * 100
      if (channel === 'percent') return { value: res.frac * 100, unit: '%' }
      return { value: Math.max(20, 20 + hCm * (1 - res.frac)), unit: 'cm' }
    }
    case 'sensor-ph':
      return res ? { value: res.ph, unit: 'pH' } : undefined
    case 'sensor-ec':
      return res ? { value: res.ec, unit: 'mS/cm' } : undefined
    case 'sensor-watertemp':
      return res ? { value: res.tempC, unit: '°C' } : undefined
    case 'sensor-rain':
      if (channel === 'raining') return { value: w.now.rainMmH > 0.05 ? 1 : 0, unit: 'on/off' }
      return { value: w.now.rainMmH > 0.05 ? Math.min(100, 35 + w.now.rainMmH * 25) : 0, unit: '%' }
    default:
      return undefined
  }
}

/** default channel for a sensor in the UI / rules */
export function sensorChannels(smartId: string): string[] {
  switch (smartId) {
    case 'sensor-dht22':
    case 'sensor-sht45':
      return ['temperature', 'humidity']
    case 'sensor-level':
      return ['percent', 'distance']
    case 'sensor-rain':
      return ['rain', 'raining']
    case 'sensor-soil':
      return ['moisture']
    case 'sensor-light':
      return ['lux']
    case 'sensor-float':
      return ['level']
    case 'sensor-ph':
      return ['ph']
    case 'sensor-ec':
      return ['ec']
    case 'sensor-watertemp':
      return ['temperature']
    default:
      return []
  }
}

/** What the board reads for a sensor channel right now. Undefined when it can't be read. Pure in (seed, step). */
export function readSensor(w: World, itemId: string, channel?: string): { value: number; unit: string; why?: string } | undefined {
  const b = w.circuit.sensors[itemId]
  if (!b) return undefined
  const chs = sensorChannels(b.smartId)
  const ch = channel && chs.includes(channel) ? channel : (chs[0] as string)
  const cb = b.ch[ch] ?? b.ch[chs[0] as string]
  if (!cb) return undefined
  if (!cb.ok || w.burnt[itemId]) return { value: Number.NaN, unit: '', why: w.burnt[itemId] ? 'burnt out' : cb.why }
  const fault = w.faults[itemId]
  if (fault === 'dead') return { value: Number.NaN, unit: '', why: 'no signal (broken)' }
  const tr = truth(w, b.smartId, itemId, ch)
  if (!tr) return { value: Number.NaN, unit: '', why: 'not placed where it can measure anything' }
  const k = `${itemId}:${ch}`
  if (fault === 'stuck') return { value: w.held[k] ?? tr.value, unit: tr.unit }
  let v = tr.value
  const sigma = (SIGMA[tr.unit] ?? 0) * (tr.unit === 'lx' ? Math.max(20, Math.abs(v)) : 1) * w.options.noise * (fault === 'noisy' ? 8 : 1)
  if (sigma > 0) v += gauss(rngFrom(hashSeed(w.seed, itemId, ch, w.steps))) * sigma
  if (fault === 'drift') v += ((w.t - (w.faultAt[itemId] ?? w.t)) / 3_600_000) * (tr.unit === '%' ? 2 : tr.unit === '°C' ? 0.5 : 0.1)
  if (tr.unit === '%' || tr.unit === '%RH') v = Math.max(0, Math.min(100, v))
  if (tr.unit === 'on/off') v = tr.value
  if (tr.unit === '°C') v = Math.round(v * 10) / 10
  else if (tr.unit === 'pH' || tr.unit === 'mS/cm') v = Math.round(v * 100) / 100
  else if (tr.unit === '%' || tr.unit === '%RH' || tr.unit === 'cm') v = Math.round(v * 10) / 10
  return { value: v, unit: tr.unit }
}

export type { BoardBind, SensorFault }
export { actuatorKind }
