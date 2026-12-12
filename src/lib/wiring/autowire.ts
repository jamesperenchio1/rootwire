/**
 * Deterministic electrical design, ported from growflow. Given a circuit (a board and the parts
 * around it) this picks pins, adds the helpers a design needs (pull-up resistors, flyback diodes,
 * relays or MOSFETs, a 12 V supply, a fuse) and returns every wire, the same way every time.
 *
 * Wires the person drew by hand are kept. Wires and helpers from an earlier auto-wire are rebuilt.
 */
import { type BoardPin, getPart, type Part } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { type CNode, type Circuit, type CWire, pinKey } from './circuit'
import { buildNetlist, loadsOf } from './netlist'
import { metaOf, wireColor } from './pins'

export interface AutowireOptions {
  /** actuator node ids that should be dimmed or speed-controlled with PWM */
  pwm?: string[]
}

export interface Drive {
  driver: string
  channel: 'switch' | 'pwm'
}

export interface AutowireResult {
  circuit: Circuit
  /** actuator node id -> what switches it */
  control: Record<string, Drive>
  /** nodes that were added (helpers, relays, supplies) */
  added: CNode[]
  /** plain-words notes about what was added */
  notes: string[]
  /** things that could not be wired; the design needs a different part or board */
  problems: string[]
}

const FUSES = [1, 2, 3, 5, 7.5, 10, 15, 20]
const PSU_SMART = { 12: 'psu-12v' } as Record<number, string>

const isHelper = (n: CNode) => !!getSmart(n.smartId)?.helper

export function autowire(input: Circuit, opts: AutowireOptions = {}): AutowireResult {
  const notes: string[] = []
  const problems: string[] = []
  const control: Record<string, Drive> = {}
  const pwmWanted = new Set(opts.pwm ?? [])

  // ---- start from the hand-made part only ----
  const helperIds = new Set(input.parts.filter(isHelper).map((n) => n.id))
  const parts: CNode[] = input.parts.filter((n) => !isHelper(n)).map((n) => ({ ...n, params: { ...n.params } }))
  const kept: CWire[] = input.wires.filter((w) => !w.auto && !helperIds.has(w.from.node) && !helperIds.has(w.to.node)).map((w) => ({ ...w }))
  const out: Circuit = { controllers: input.controllers.map((n) => ({ ...n, params: { ...n.params } })), parts, wires: kept }

  const ctl = out.controllers[0]
  const board = ctl?.board
  if (!ctl || !board) {
    problems.push('Add a brain board first.')
    return { circuit: out, control, added: [], notes, problems }
  }
  const M = ctl.id

  const ids = new Set([...out.controllers, ...out.parts].map((n) => n.id))
  const uid = (base: string) => {
    let n = 1
    let id = base
    while (ids.has(id)) id = `${base}${++n}`
    ids.add(id)
    return id
  }
  const added: CNode[] = []
  const addPart = (smartId: string, base: string, label: string, params: CNode['params'] = {}): CNode => {
    const sm = getSmart(smartId)
    const part = sm ? getPart(sm.catalogId) : undefined
    if (!sm || !part) throw new Error(`autowire: unknown part ${smartId}`)
    const n: CNode = { id: uid(base), kind: 'part', smartId, catalogId: sm.catalogId, label, params, part, added: true }
    out.parts.push(n)
    added.push(n)
    return n
  }
  const nodeById = (id: string) => [...out.controllers, ...out.parts].find((n) => n.id === id)

  // pins with a hand-made wire are left alone; shared rails (board power/ground, supply outputs) take many wires
  const userWired = new Set<string>()
  for (const w of kept) {
    userWired.add(pinKey(w.from.node, w.from.pin))
    userWired.add(pinKey(w.to.node, w.to.pin))
  }
  const isShared = (id: string, pin: string) => {
    const n = nodeById(id)
    if (n?.board) {
      const bp = n.board.pins.find((x) => x.name === pin)
      return bp?.kind === 'power' || bp?.kind === 'ground'
    }
    const pp = n?.part?.pins.find((x) => x.name === pin)
    return pp?.role === 'supply+' || pp?.role === 'supply-'
  }
  let wseq = 0
  const wire = (a: string, pa: string, b: string, pb: string, color?: string) => {
    if ((!isShared(a, pa) && userWired.has(pinKey(a, pa))) || (!isShared(b, pb) && userWired.has(pinKey(b, pb)))) return
    const na = nodeById(a)
    const nb = nodeById(b)
    const ma = na && metaOf(na, pa)
    const mb = nb && metaOf(nb, pb)
    out.wires.push({
      id: `aw${++wseq}`,
      from: { node: a, pin: pa },
      to: { node: b, pin: pb },
      color: color ?? (ma && mb ? wireColor(ma, mb) : '#F2EFE6'),
      auto: true,
    })
  }

  // ---- board rails ----
  const rail = (v: number) =>
    board.pins
      .filter((x) => x.kind === 'power' && x.supplyV === v)
      .sort((a, b) => (b.maxMa ?? 1000) - (a.maxMa ?? 1000))[0]?.name
  const R3 = rail(3.3)
  const R5 = rail(5)
  const GND = board.pins.find((x) => x.kind === 'ground')?.name ?? 'GND'

  // ---- pin allocator ----
  const used = new Set<string>([board.i2c.sda, board.i2c.scl])
  for (const bp of board.pins) if (bp.gpio === undefined && (bp.caps.includes('i2c-sda') || bp.caps.includes('i2c-scl'))) used.add(bp.name)
  for (const w of kept)
    for (const e of [w.from, w.to]) if (e.node === M) used.add(e.pin)
  type Need = 'analog' | 'input' | 'output' | 'pwm'
  const usable = (bp: BoardPin) => bp.kind === 'gpio' && !bp.caps.includes('reserved') && !bp.caps.includes('usb') && !used.has(bp.name)
  const fits = (bp: BoardPin, need: Need) => {
    if (need === 'analog') return bp.caps.includes('analog') && !(bp.caps.includes('adc2') && board.wifi)
    if (need === 'input') return true
    if (bp.caps.includes('input-only')) return false
    if (need === 'pwm') return bp.caps.includes('pwm')
    return true
  }
  // keep scarce capabilities free, avoid strapping and serial pins
  const cost = (bp: BoardPin, need: Need) => {
    let c = 0
    if (bp.caps.includes('strapping')) c += 100
    if (bp.caps.includes('uart')) c += 50
    if (bp.caps.includes('i2c-sda') || bp.caps.includes('i2c-scl')) c += 30
    if (bp.caps.includes('spi')) c += 3
    if (need !== 'analog' && bp.caps.includes('analog') && !bp.caps.includes('adc2')) c += 10
    if (need !== 'pwm' && bp.caps.includes('pwm')) c += 1
    if (need === 'input' && bp.caps.includes('input-only')) c -= 5
    if (bp.caps.includes('dac')) c += 2
    return c
  }
  const take = (need: Need, what: string): string | undefined => {
    const cands = board.pins
      .filter((bp) => usable(bp) && fits(bp, need))
      .map((bp, i) => ({ bp, c: cost(bp, need) * 1000 + i }))
      .sort((a, b) => a.c - b.c)
    const pick = cands[0]?.bp
    if (!pick) {
      const anyAnalog = board.pins.some((bp) => bp.caps.includes('analog'))
      problems.push(
        need === 'analog' && !anyAnalog
          ? `${board.name} cannot read analog sensors, so ${what} cannot be read. Use a digital (I2C) sensor instead, or a different board.`
          : `${board.name} has no free ${need === 'analog' ? 'analog ' : need === 'pwm' ? 'dimming ' : ''}pin left for ${what}. Use a bigger board or I2C sensors.`,
      )
      return undefined
    }
    used.add(pick.name)
    return pick.name
  }

  /** the rail for a part's power pin: 3.3 V when its signal goes into a 3.3 V board, else 5 V */
  const pickRail = (part: Part, minV: number, maxV: number, feedsMcu: boolean) => {
    const ok = (v: number) => v >= minV - 0.05 && v <= maxV + 0.05
    const order = feedsMcu && board.logicV === 3.3 ? [3.3, 5] : [5, 3.3]
    for (const v of order) {
      const name = v === 3.3 ? R3 : R5
      if (name && ok(v)) {
        if (v === 5 && feedsMcu && board.logicV === 3.3 && part.channels.some((c) => c.pin))
          problems.push(`${part.model} needs ${minV} to ${maxV} V, so its signal would be too strong for ${board.name}'s 3.3 V pins. Choose a part that works at 3.3 V.`)
        return name
      }
    }
    return undefined
  }

  // ---- addresses on the I2C bus ----
  const addrs = new Map<number, string>()

  // ---- sensors, displays, comms ----
  const signalParts = out.parts.filter((n) => !n.added && n.part && ['sensor', 'display', 'comms'].includes(n.part.category))
  for (const pi of signalParts) {
    const part = pi.part as Part
    const name = pi.label
    const vcc = part.pins.find((x) => x.role === 'vcc')
    const feeds = part.channels.some((c) => c.direction === 'out')
    let vccRail: string | undefined
    if (vcc) {
      const minV = vcc.minV ?? part.supply?.minV ?? 3.3
      const maxV = vcc.maxV ?? part.supply?.maxV ?? 5
      vccRail = pickRail(part, minV, maxV, feeds)
      if (vccRail) wire(M, vccRail, pi.id, vcc.name)
      else problems.push(`${name} needs ${minV} to ${maxV} V and ${board.name} has no such power pin.`)
    }
    for (const g of part.pins.filter((x) => x.role === 'gnd')) wire(M, GND, pi.id, g.name)

    const sda = part.pins.find((x) => x.role === 'i2c-sda')
    const scl = part.pins.find((x) => x.role === 'i2c-scl')
    if (sda && scl) {
      if (board.i2c.sda === 'NC') problems.push(`${board.name} has no I2C pins for ${name}.`)
      else {
        wire(M, board.i2c.sda, pi.id, sda.name)
        wire(M, board.i2c.scl, pi.id, scl.name)
        const choices = typeof pi.params.i2cAddress === 'number' ? [pi.params.i2cAddress, ...part.i2cAddresses] : part.i2cAddresses
        const free = choices.find((a) => !addrs.has(a))
        if (free === undefined && choices.length)
          problems.push(`${name} and ${addrs.get(choices[0] as number)} both want I2C address 0x${choices[0]?.toString(16)}. Remove one, or add an I2C multiplexer (TCA9548A).`)
        else if (free !== undefined) {
          addrs.set(free, name)
          if (free !== part.i2cAddresses[0]) {
            pi.params.i2cAddress = free
            notes.push(`${name} set to I2C address 0x${free.toString(16)}.`)
          } else if (pi.params.i2cAddress !== undefined) delete pi.params.i2cAddress
        }
      }
    }

    const done = new Set<string>()
    for (const ch of part.channels) {
      if (!ch.pin || ch.direction !== 'out' || done.has(ch.pin)) continue
      done.add(ch.pin)
      const pin = part.pins.find((x) => x.name === ch.pin)
      if (!pin) continue
      const g = userWired.has(pinKey(pi.id, pin.name)) ? undefined : take(ch.kind === 'analog' ? 'analog' : ch.kind === 'onewire' ? 'output' : 'input', name)
      if (g) wire(M, g, pi.id, pin.name)
      // one-wire data needs a pull-up to the supply
      const pull = part.needs.find((nd) => nd.kind === 'pullup' && nd.pin === pin.name)
      if (g && pull && pin.role === 'onewire' && vccRail) {
        const r = addPart('helper-pullup', `${pi.id}Pullup`, `Pull-up for ${name}`)
        wire(r.id, '1', pi.id, pin.name)
        wire(r.id, '2', M, vccRail, '#D7263D')
        notes.push(`A 4.7 kΩ pull-up resistor was added for ${name}.`)
      }
      // two-leg switches: the other leg goes to ground, the board's own pull-up does the rest
      if (pin.role === 'passive') for (const other of part.pins.filter((x) => x.role === 'passive' && x.name !== pin.name)) wire(M, GND, pi.id, other.name)
    }

    // control inputs with no channel (address select, trigger)
    for (const pin of part.pins.filter((x) => x.role === 'signal-in')) {
      if (part.channels.some((c) => c.pin === pin.name)) continue
      if (pin.name === 'ADDR') {
        wire(M, GND, pi.id, pin.name)
        continue
      }
      if (userWired.has(pinKey(pi.id, pin.name))) continue
      const g = take('output', `${name} ${pin.name}`)
      if (g) wire(M, g, pi.id, pin.name)
    }
    if (part.pins.some((x) => x.role === 'uart-tx')) problems.push(`${name}: serial (TX/RX) wiring is not automatic yet. Wire it by hand.`)
  }

  // ---- actuators and their drivers ----
  const actuators = out.parts.filter((n) => !n.added && n.part?.category === 'actuator')
  const drivers = out.parts.filter((n) => !n.added && n.part?.category === 'driver')
  const claimed = new Set<string>()
  // a driver the person already wired to a load keeps that load
  const handNl = buildNetlist({ controllers: out.controllers, parts: out.parts, wires: kept })
  const handDrives = new Map<string, string>()
  for (const d of drivers) for (const l of loadsOf(handNl, d.id)) handDrives.set(l, d.id)
  const driverFor = (act: CNode, ok: (d: Part) => boolean) => {
    const mine = handDrives.get(act.id)
    if (mine && !claimed.has(mine)) return drivers.find((d) => d.id === mine)
    const free = drivers.find((d) => {
      if (claimed.has(d.id)) return false
      if ([...handDrives.values()].includes(d.id)) return false
      return !!d.part && ok(d.part)
    })
    return free
  }

  type DcLoad = { act: CNode; part: Part; via: 'relay' | 'mosfet'; driver: CNode }
  const dc = new Map<number, DcLoad[]>()

  for (const act of actuators) {
    const part = act.part as Part
    const name = act.label
    const load = part.load
    if (!load) continue
    if (load.ac) {
      problems.push(`${name} runs on mains power. Rootwire does not wire mains for you: have an electrician install it.`)
      continue
    }
    const wantPwm = pwmWanted.has(act.id)
    let drv = driverFor(act, (d) => {
      const s = d.switching
      if (!s?.dc || s.maxV < load.volts || s.maxA < load.amps) return false
      return wantPwm ? d.id === 'irlz44n' : true
    })
    let via: DcLoad['via']
    if (drv) via = drv.catalogId === 'irlz44n' ? 'mosfet' : 'relay'
    else if (wantPwm && load.amps <= 3) {
      drv = addPart('mosfet-driver', `${act.id}Fet`, `${name} MOSFET`)
      via = 'mosfet'
      notes.push(`A MOSFET switch was added so ${name} can be dimmed.`)
    } else {
      if (wantPwm) problems.push(`${name} draws ${load.amps} A: too much to dim from a 3.3 V board, so it gets a plain on/off relay.`)
      drv = addPart('relay-1ch', `${act.id}Relay`, `${name} relay`)
      via = 'relay'
      notes.push(`A relay was added for ${name}.`)
    }
    claimed.add(drv.id)
    const list = dc.get(load.volts) ?? []
    list.push({ act, part, via, driver: drv })
    dc.set(load.volts, list)
    if (via === 'relay') {
      if (!R5) problems.push(`${board.name} has no 5 V pin for the relay.`)
      else wire(M, R5, drv.id, 'VCC')
      wire(M, GND, drv.id, 'GND')
      const g = userWired.has(pinKey(drv.id, 'IN')) ? undefined : take('output', `${name} relay`)
      if (g) wire(M, g, drv.id, 'IN')
      if (g) control[act.id] = { driver: drv.id, channel: 'switch' }
    } else {
      const g = userWired.has(pinKey(drv.id, 'G')) ? undefined : take('pwm', `${name} MOSFET`)
      if (g) wire(M, g, drv.id, 'G', '#D9822B')
      const r = addPart('helper-gate-resistor', `${drv.id}Pulldown`, 'Gate resistor')
      wire(r.id, '1', drv.id, 'G')
      wire(r.id, '2', drv.id, 'S')
      if (g) control[act.id] = { driver: drv.id, channel: 'pwm' }
    }
  }

  // drivers nobody uses
  for (const d of drivers) if (!claimed.has(d.id) && ![...handDrives.values()].includes(d.id)) problems.push(`${d.label} does not switch anything yet. Remove it or add something for it to switch.`)

  // ---- DC supplies: pack loads at 80 % of each supply's rating ----
  for (const [v, loads] of dc) {
    const smartId = PSU_SMART[v]
    if (!smartId) {
      for (const l of loads) problems.push(`${l.act.label} runs at ${v} V and there is no ${v} V supply part yet.`)
      continue
    }
    const spec = getPart(getSmart(smartId)?.catalogId ?? '')
    const outAmps = spec?.output?.amps ?? 1
    const cap = outAmps * 0.8
    type Bin = { psu: CNode; amps: number; fuse?: CNode }
    const bins: Bin[] = out.parts
      .filter((n) => !n.added && n.part?.category === 'power' && n.part.output?.volts === v && n.part.output.mainsInput)
      .map((psu) => ({ psu, amps: 0 }))
    const newBin = () => {
      const psu = addPart(smartId, bins.length ? `psu${v}v${bins.length + 1}` : `psu${v}v`, `${v} V supply`)
      const b: Bin = { psu, amps: 0 }
      bins.push(b)
      notes.push(`A ${v} V power supply was added.`)
      return b
    }
    const sorted = [...loads].sort((a, b) => (b.part.load?.amps ?? 0) - (a.part.load?.amps ?? 0))
    for (const l of sorted) {
      const amps = l.part.load?.amps ?? 0
      if (amps > outAmps) {
        problems.push(`${l.act.label} draws ${amps} A, more than one ${v} V supply gives.`)
        continue
      }
      const bin = bins.find((b) => b.amps + amps <= cap) ?? newBin()
      bin.amps += amps
      const S = bin.psu.id
      if (!bin.fuse) {
        bin.fuse = addPart('helper-fuse', `${S}Fuse`, 'Fuse', { ratingA: 5 })
        wire(S, 'V+', bin.fuse.id, '1')
      }
      const plus = l.part.pins.find((x) => x.role === 'load+')?.name ?? '+'
      const minus = l.part.pins.find((x) => x.role === 'load-')?.name ?? '-'
      const d = l.driver
      if (l.via === 'relay') {
        wire(bin.fuse.id, '2', d.id, 'COM')
        wire(d.id, 'NO', l.act.id, plus)
        wire(l.act.id, minus, S, 'V-')
      } else {
        wire(bin.fuse.id, '2', l.act.id, plus)
        wire(l.act.id, minus, d.id, 'D')
        wire(d.id, 'S', S, 'V-')
        wire(S, 'V-', M, GND)
      }
      if (l.part.load?.inductive) {
        const di = addPart('helper-diode', `${l.act.id}Diode`, `Flyback for ${l.act.label}`)
        wire(di.id, 'K', l.act.id, plus)
        wire(di.id, 'A', l.act.id, minus)
        notes.push(`A flyback diode was added across ${l.act.label}.`)
      }
    }
    for (const b of bins) {
      if (!b.fuse) continue
      const rating = FUSES.find((f) => f >= b.amps * 1.25) ?? FUSES[FUSES.length - 1]
      b.fuse.params.ratingA = rating as number
      b.fuse.label = `${rating} A fuse`
    }
  }

  return { circuit: out, control, added, notes, problems }
}

/** which board pins are still free (for hints) */
export function freePins(c: Circuit, controllerId: string): string[] {
  const ctl = c.controllers.find((x) => x.id === controllerId)
  if (!ctl?.board) return []
  const usedPins = new Set<string>()
  for (const w of c.wires) for (const e of [w.from, w.to]) if (e.node === controllerId) usedPins.add(e.pin)
  return ctl.board.pins.filter((x) => x.kind === 'gpio' && !x.caps.includes('reserved') && !usedPins.has(x.name)).map((x) => x.name)
}
