/**
 * Electrical rule check, ported from growflow's ERC and trimmed to what a garden build can hold:
 * wiring correctness, voltage domains, drivers, power budget. Mains wiring is not wired by Rootwire.
 */
import type { Board } from '@/catalog'
import type { Circuit } from './circuit'
import { buildNetlist, classifyNet, loadsOf, mcuPinFor, type Netlist, type PinKey, peers, pinDef, pinKey, splitKey, supplyVoltsAt } from './netlist'

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  code: string
  message: string
  /** item ids and pin keys involved, for highlighting */
  refs: string[]
  fix?: string
  /** machine-readable bits so friendly sentences and fixes can be built */
  data?: Record<string, string | number>
  /** unsafe: should block building it for real */
  safety?: boolean
}

const REQUIRED_ROLES = new Set(['vcc', 'gnd', 'signal-in', 'i2c-sda', 'i2c-scl', 'onewire', 'load+', 'load-', 'gate', 'drain', 'source', 'supply+', 'supply-'])

export function suggestPin(board: Board | undefined, cap: string, avoid: string[] = [], taken: Set<string> = new Set()): string | undefined {
  if (!board) return undefined
  const ok = board.pins.find(
    (x) =>
      x.kind === 'gpio' &&
      !taken.has(x.name) &&
      x.caps.includes(cap as never) &&
      !x.caps.includes('reserved') &&
      !x.caps.includes('strapping') &&
      !x.caps.includes('uart') &&
      !x.caps.includes('i2c-sda') &&
      !x.caps.includes('i2c-scl') &&
      !avoid.some((a) => x.caps.includes(a as never)),
  )
  return ok?.name
}

export function runErc(c: Circuit, nl: Netlist = buildNetlist(c)): Issue[] {
  const issues: Issue[] = []
  const add = (i: Issue) => issues.push(i)

  for (const d of nl.dangling) add({ severity: 'error', code: 'bad-wire', message: `A wire (${d.end} end) is broken: ${d.reason}.`, refs: [d.wireId], data: { wire: d.wireId } })

  if (c.controllers.length === 0 && c.parts.length > 0) add({ severity: 'error', code: 'no-controller', message: 'Add a brain board to run the parts.', refs: [] })

  // ---- net level: shorts and mixed supplies ----
  for (const net of nl.nets) {
    const cls = classifyNet(nl, net)
    const supplies = cls.filter((x) => x.kind === 'supply') as { kind: 'supply'; volts: number; source: PinKey }[]
    const hasGround = cls.some((x) => x.kind === 'ground')
    const volts = new Set(supplies.map((s) => s.volts))
    if (supplies.length && hasGround)
      add({ severity: 'error', code: 'short', message: `Short circuit: ${supplies[0]?.source} (${supplies[0]?.volts} V) is wired straight to ground.`, refs: net.pins, fix: 'Remove the wire joining power and ground.', safety: true, data: { net: net.id } })
    if (volts.size > 1) add({ severity: 'error', code: 'supply-conflict', message: `Different supplies tied together (${[...volts].join(' V and ')} V).`, refs: net.pins, fix: 'Each supply must be on its own wire.', safety: true, data: { net: net.id } })
  }

  const busAddrs = new Map<string, Map<number, string>>()
  const railLoad = new Map<PinKey, { maxMa: number; ma: number; label: string }>()

  for (const pi of c.parts) {
    const node = nl.nodes.get(pi.id)
    const part = node?.part
    if (!node || !part) continue
    const k = (pin: string) => pinKey(pi.id, pin)

    // unconnected required pins
    for (const pin of part.pins) {
      if (pin.external || !REQUIRED_ROLES.has(pin.role)) continue
      if (part.category === 'power' && (pin.role === 'supply+' || pin.role === 'supply-')) continue
      if (!nl.wired.has(k(pin.name)))
        add({
          severity: part.category === 'sensor' || part.category === 'driver' || part.category === 'actuator' ? 'error' : 'warning',
          code: 'unconnected',
          message: `${node.label}: pin ${pin.name} is not connected.`,
          refs: [k(pin.name), pi.id],
          data: { node: pi.id, pin: pin.name, role: pin.role },
        })
    }

    // supply voltage range
    for (const pin of part.pins.filter((x) => x.role === 'vcc')) {
      const v = supplyVoltsAt(nl, k(pin.name))
      if (v === undefined) {
        if (nl.wired.has(k(pin.name))) add({ severity: 'error', code: 'unpowered', message: `${node.label}: ${pin.name} is not connected to a power source.`, refs: [k(pin.name), pi.id], data: { node: pi.id, pin: pin.name } })
        continue
      }
      const min = pin.minV ?? part.supply?.minV
      const max = pin.maxV ?? part.supply?.maxV
      if (max !== undefined && v > max + 0.05)
        add({ severity: 'error', code: 'overvoltage', message: `${node.label}: ${v} V on ${pin.name} is more than its ${max} V maximum. It will be damaged.`, refs: [k(pin.name), pi.id], data: { node: pi.id, pin: pin.name, volts: v, max }, fix: `Power it from a ${max >= 3.3 ? '3.3 V' : 'lower'} pin.`, safety: true })
      if (min !== undefined && v < min - 0.05)
        add({ severity: 'warning', code: 'undervoltage', message: `${node.label}: ${v} V on ${pin.name} is below its ${min} V minimum and may not work reliably.`, refs: [k(pin.name), pi.id], data: { node: pi.id, pin: pin.name, volts: v, min } })
      for (const pk of peers(nl, k(pin.name))) {
        const d = pinDef(nl, pk)
        if (d?.boardPin?.kind === 'power' && d.boardPin.maxMa) {
          const r = railLoad.get(pk) ?? { maxMa: d.boardPin.maxMa, ma: 0, label: `${d.node.label} ${d.boardPin.name}` }
          r.ma += part.supply?.typMa ?? 10
          railLoad.set(pk, r)
        }
      }
    }

    // ground
    for (const pin of part.pins.filter((x) => x.role === 'gnd')) {
      if (!nl.wired.has(k(pin.name))) continue
      const grounded = peers(nl, k(pin.name)).some((pk) => {
        const d = pinDef(nl, pk)
        return d?.boardPin?.kind === 'ground' || d?.partPin?.role === 'supply-'
      })
      if (!grounded) add({ severity: 'error', code: 'no-ground', message: `${node.label}: ${pin.name} is not connected to ground.`, refs: [k(pin.name), pi.id], data: { node: pi.id, pin: pin.name } })
    }

    // signals to the board: capability and logic level
    for (const ch of part.channels) {
      if (!ch.pin) continue
      const m = mcuPinFor(nl, k(ch.pin))
      if (!m) {
        if (nl.wired.has(k(ch.pin)) && ch.kind !== 'i2c') add({ severity: 'warning', code: 'no-mcu-pin', message: `${node.label}: ${ch.pin} is not wired to a board pin.`, refs: [k(ch.pin), pi.id], data: { node: pi.id, pin: ch.pin } })
        continue
      }
      const board = nl.nodes.get(m.controllerId)?.board
      const bp = board?.pins.find((x) => x.name === m.pin)
      if (!board || !bp) continue
      const ref = [k(ch.pin), pinKey(m.controllerId, m.pin), pi.id]
      const base = { node: pi.id, pin: ch.pin, board: m.controllerId, boardPin: m.pin }
      if (bp.kind !== 'gpio') {
        add({ severity: 'error', code: 'not-gpio', message: `${node.label}: ${ch.pin} is wired to ${m.pin}, which is not a signal pin.`, refs: ref, safety: bp.kind === 'power', data: base })
        continue
      }
      if (bp.caps.includes('reserved')) add({ severity: 'error', code: 'reserved-pin', message: `${m.pin} on ${board.name} is used by the board itself. Use another pin.`, refs: ref, data: { ...base, suggest: suggestPin(board, ch.kind === 'analog' ? 'analog' : 'digital') ?? '' } })
      if (ch.direction === 'out' && ch.kind === 'analog') {
        if (!bp.caps.includes('analog')) add({ severity: 'error', code: 'needs-analog', message: `${node.label} sends an analog signal, but ${m.pin} cannot read analog.`, refs: ref, data: { ...base, suggest: suggestPin(board, 'analog', ['adc2']) ?? '' } })
        else if (bp.caps.includes('adc2') && board.wifi) add({ severity: 'error', code: 'adc2-wifi', message: `${m.pin} cannot read analog while Wi-Fi is on.`, refs: ref, data: { ...base, suggest: suggestPin(board, 'analog', ['adc2']) ?? '' } })
      }
      if (ch.direction === 'in') {
        if (bp.caps.includes('input-only')) add({ severity: 'error', code: 'input-only', message: `${m.pin} can only listen and cannot switch ${node.label}.`, refs: ref, data: { ...base, suggest: suggestPin(board, 'digital', ['input-only']) ?? '' } })
        if (ch.kind === 'pwm' && !bp.caps.includes('pwm')) add({ severity: 'error', code: 'needs-pwm', message: `${node.label} needs a dimming (PWM) pin but ${m.pin} has none.`, refs: ref, data: { ...base, suggest: suggestPin(board, 'pwm') ?? '' } })
        const minCtl = part.switching?.minControlV
        if (minCtl !== undefined && board.logicV < minCtl - 0.05) add({ severity: 'error', code: 'drive-level', message: `${node.label} needs ${minCtl} V to switch; ${board.name} gives ${board.logicV} V.`, refs: ref, data: base })
      }
      if (bp.caps.includes('strapping')) add({ severity: 'warning', code: 'strapping', message: `${m.pin} is checked when the board starts; ${node.label} may stop it from booting.`, refs: ref, data: { ...base, suggest: suggestPin(board, ch.kind === 'analog' ? 'analog' : ch.direction === 'in' ? 'pwm' : 'digital', ch.direction === 'in' ? ['input-only'] : []) ?? '' } })
      if (ch.direction === 'out' && (ch.kind === 'analog' || ch.kind === 'digital')) {
        const vccPin = part.pins.find((x) => x.role === 'vcc')
        const sv = vccPin ? supplyVoltsAt(nl, k(vccPin.name)) : undefined
        if (sv !== undefined && sv > board.logicV + 0.3 && sv <= (vccPin?.maxV ?? 99))
          add({ severity: 'error', code: 'logic-level', message: `${node.label} runs on ${sv} V, so its signal can reach ${sv} V. ${m.pin} on ${board.name} only handles ${board.logicV} V.`, refs: ref, fix: `Power ${node.label} from 3.3 V.`, data: { ...base, node: pi.id, vccPin: vccPin?.name ?? '', volts: sv } })
      }
    }

    // I2C wiring and address clashes
    const sda = part.pins.find((x) => x.role === 'i2c-sda')
    const scl = part.pins.find((x) => x.role === 'i2c-scl')
    if (sda && scl) {
      const a = mcuPinFor(nl, k(sda.name))
      const b = mcuPinFor(nl, k(scl.name))
      if (a && b) {
        const board = nl.nodes.get(a.controllerId)?.board
        if (board) {
          const flexible = /ESP32|RP2350|RP2040|BCM/.test(board.mcu)
          const pa = board.pins.find((x) => x.name === a.pin)
          const pb = board.pins.find((x) => x.name === b.pin)
          const okA = flexible ? pa?.kind === 'gpio' && !pa.caps.includes('input-only') : pa?.caps.includes('i2c-sda')
          const okB = flexible ? pb?.kind === 'gpio' && !pb.caps.includes('input-only') : pb?.caps.includes('i2c-scl')
          if (!okA || !okB) add({ severity: 'error', code: 'i2c-pins', message: `${node.label}: the two-wire (I2C) connection must use ${board.i2c.sda} and ${board.i2c.scl} on ${board.name} (it uses ${a.pin} and ${b.pin}).`, refs: [k(sda.name), k(scl.name), pi.id], data: { node: pi.id, board: a.controllerId } })
          else if (!flexible && (pa?.caps.includes('i2c-scl') || pb?.caps.includes('i2c-sda'))) add({ severity: 'error', code: 'i2c-swapped', message: `${node.label}: the data (SDA) and clock (SCL) wires look swapped.`, refs: [k(sda.name), k(scl.name), pi.id], data: { node: pi.id } })
          const bus = `${a.controllerId}:${a.pin}`
          const addr = typeof pi.params.i2cAddress === 'number' ? pi.params.i2cAddress : part.i2cAddresses[0]
          if (addr !== undefined) {
            const m = busAddrs.get(bus) ?? new Map<number, string>()
            const clash = m.get(addr)
            if (clash) add({ severity: 'error', code: 'i2c-address', message: `Two parts share I2C address 0x${addr.toString(16)}: ${clash} and ${node.label}.`, refs: [pi.id], data: { node: pi.id, alt: part.i2cAddresses[1] ?? -1, other: clash } })
            m.set(addr, node.label)
            busAddrs.set(bus, m)
          }
        }
      }
    }

    // pull-ups the part needs
    for (const need of part.needs.filter((n) => n.kind === 'pullup' && n.pin)) {
      const pin = need.pin as string
      if (!nl.wired.has(k(pin))) continue
      if (part.pins.find((x) => x.name === pin)?.role === 'passive') continue
      if (need.note.includes('built in') || part.id === 'yf-s201') continue
      const hasPullup = peers(nl, k(pin)).some((pk) => {
        const { node: n, pin: rp } = splitKey(pk)
        const info = nl.nodes.get(n)
        if (info?.part?.category !== 'passive' || !info.part.physics.ohms) return false
        const other = info.part.pins.find((x) => x.name !== rp)
        return other ? supplyVoltsAt(nl, pinKey(n, other.name)) !== undefined : false
      })
      if (!hasPullup) add({ severity: 'error', code: 'missing-pullup', message: `${node.label} needs a pull-up resistor on ${pin}.`, refs: [k(pin), pi.id], data: { node: pi.id, pin }, fix: `Add a resistor: ${need.note}.` })
    }

    // drivers: what they switch
    if (part.category === 'driver' && part.switching) {
      for (const lid of loadsOf(nl, pi.id)) {
        const ln = nl.nodes.get(lid)
        const lp = ln?.part
        if (!ln || !lp?.load) continue
        const sw = part.switching
        const refs = [pi.id, lid]
        const data = { driver: pi.id, load: lid }
        if (lp.load.ac && !sw.ac) add({ severity: 'error', code: 'driver-ac', message: `${node.label} cannot switch mains power, but ${ln.label} uses it.`, refs, safety: true, data })
        if (!lp.load.ac && !sw.dc) add({ severity: 'error', code: 'driver-dc', message: `${node.label} cannot switch ${ln.label}.`, refs, data })
        if (lp.load.volts > sw.maxV) add({ severity: 'error', code: 'driver-voltage', message: `${ln.label} runs at ${lp.load.volts} V, more than the ${sw.maxV} V that ${node.label} can switch.`, refs, safety: true, data })
        if (lp.load.amps > sw.maxA) add({ severity: 'error', code: 'driver-current', message: `${ln.label} draws ${lp.load.amps} A; ${node.label} is rated for ${sw.maxA} A.`, refs, safety: true, data })
        if (part.id === 'irlz44n' && lp.load.amps > 3) add({ severity: 'warning', code: 'mosfet-3v3', message: `${node.label} on a 3.3 V board is weak above 3 A (${ln.label} draws ${lp.load.amps} A).`, refs, data })
        if (lp.load.inductive) {
          const plus = lp.pins.find((x) => x.role === 'load+')
          const minus = lp.pins.find((x) => x.role === 'load-')
          const diode =
            plus &&
            minus &&
            peers(nl, pinKey(lid, plus.name)).some((pk) => {
              const { node: n, pin: dp } = splitKey(pk)
              const dn = nl.nodes.get(n)
              if (dn?.part?.id !== 'diode-1n4007' || dp !== 'K') return false
              return peers(nl, pinKey(n, 'A')).includes(pinKey(lid, minus.name))
            })
          if (!diode) add({ severity: part.id === 'irlz44n' ? 'error' : 'warning', code: 'flyback', message: `${ln.label} is a motor-type load: add a flyback diode across it.`, refs, data: { ...data, load: lid }, fix: 'Place a 1N4007 diode across the load.' })
        }
        if (part.id === 'relay-module-1ch-5v' && lp.load.ac) add({ severity: 'error', code: 'hobby-relay-mains', message: `Hobby relay modules are not safe for mains loads (${ln.label}).`, refs, safety: true, data })
      }
      if (part.id === 'irlz44n') {
        const hasPulldown = peers(nl, pinKey(pi.id, 'G')).some((pk) => {
          const { node: n } = splitKey(pk)
          const info = nl.nodes.get(n)
          if (!info?.part?.physics.ohms) return false
          return info.part.pins.some((x) => peers(nl, pinKey(n, x.name)).includes(pinKey(pi.id, 'S')))
        })
        if (!hasPulldown) add({ severity: 'warning', code: 'gate-pulldown', message: `${node.label}: add a 10 kΩ resistor so the load stays off while the board starts.`, refs: [pi.id], data: { node: pi.id } })
      }
    }

    // loads wired straight to a board pin
    if (part.category === 'actuator' && part.load) {
      for (const pin of part.pins.filter((x) => x.role === 'load+')) {
        const m = mcuPinFor(nl, k(pin.name))
        if (m) {
          const bp = nl.nodes.get(m.controllerId)?.board?.pins.find((x) => x.name === m.pin)
          if (bp?.kind === 'gpio') add({ severity: 'error', code: 'gpio-overcurrent', message: `${node.label} is wired straight to ${m.pin}. A board pin cannot power a ${part.load.amps} A device.`, refs: [k(pin.name), pi.id], fix: 'Switch it with a relay.', safety: true, data: { node: pi.id, pin: pin.name, boardPin: m.pin, board: m.controllerId, amps: part.load.amps } })
        }
      }
      if (!part.load.ac) {
        const plus = part.pins.find((x) => x.role === 'load+')
        let v: number | undefined
        if (plus) v = supplyVoltsAt(nl, k(plus.name))
        if (v === undefined && plus)
          for (const pk of peers(nl, k(plus.name))) {
            const { node: n } = splitKey(pk)
            if (nl.nodes.get(n)?.part?.id === 'relay-module-1ch-5v') v = supplyVoltsAt(nl, pinKey(n, 'COM'))
          }
        if (v !== undefined && Math.abs(v - part.load.volts) > part.load.volts * 0.15)
          add({ severity: v > part.load.volts ? 'error' : 'warning', code: 'load-voltage', message: `${node.label} is made for ${part.load.volts} V but is fed ${v} V.`, refs: [pi.id], safety: v > part.load.volts, data: { node: pi.id, volts: v, want: part.load.volts } })
      }
    }
  }

  // board rail budgets
  for (const r of railLoad.values())
    if (r.ma > r.maxMa) add({ severity: 'warning', code: 'rail-budget', message: `${r.label} supplies about ${Math.round(r.ma)} mA but is rated for ${r.maxMa} mA.`, refs: [], fix: 'Power heavy parts from a separate supply that shares the ground.', data: {} })

  // power supply budgets and fuses
  for (const pi of c.parts) {
    const part = nl.nodes.get(pi.id)?.part
    if (!part?.output) continue
    const plus = part.pins.find((x) => x.role === 'supply+')
    if (!plus || !nl.wired.has(pinKey(pi.id, plus.name))) continue
    let amps = 0
    const counted = new Set<string>()
    for (const pk of peers(nl, pinKey(pi.id, plus.name))) {
      const { node: n } = splitKey(pk)
      const info = nl.nodes.get(n)
      if (!info?.part) continue
      if (info.part.load && !counted.has(n)) {
        counted.add(n)
        amps += info.part.load.amps
      }
      if (info.part.category === 'driver')
        for (const l of loadsOf(nl, n)) {
          const lp = nl.nodes.get(l)?.part
          if (lp?.load && !lp.load.ac && !counted.has(l)) {
            counted.add(l)
            amps += lp.load.amps
          }
        }
    }
    const label = pi.label
    if (amps > part.output.amps) add({ severity: 'error', code: 'psu-overload', message: `${label} can give ${part.output.amps} A but what is plugged into it can draw up to ${amps.toFixed(1)} A.`, refs: [pi.id], fix: 'Use a bigger supply or a second one.', safety: true, data: { node: pi.id, amps, max: part.output.amps } })
    else if (amps > part.output.amps * 0.8) add({ severity: 'warning', code: 'psu-headroom', message: `${label} is running above 80 % of what it can give (${amps.toFixed(1)} A of ${part.output.amps} A).`, refs: [pi.id], data: { node: pi.id } })
    // a fuse right after the supply
    if (amps > 0) {
      const fused = c.wires.some((w) => {
        const other = w.from.node === pi.id && w.from.pin === plus.name ? w.to.node : w.to.node === pi.id && w.to.pin === plus.name ? w.from.node : undefined
        return other ? nl.nodes.get(other)?.part?.category === 'protection' : false
      })
      if (!fused) add({ severity: 'warning', code: 'no-fuse', message: `${label} has no fuse. If a wire shorts, nothing will cut the power.`, refs: [pi.id], data: { node: pi.id } })
    }
  }

  return issues
}
