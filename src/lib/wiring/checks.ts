/**
 * Plain-English checks: runs the electrical rule check on a board's circuit and turns every
 * problem into a friendly sentence with, where one exists, a one-tap fix.
 */
import type { Garden } from '@/model/garden'
import { autowireGarden, addWire } from './apply'
import { type Circuit, circuitOf, nodeOf, pinKey, splitKey } from './circuit'
import { type Issue, runErc, suggestPin } from './erc'
import { buildNetlist, classifyNet, supplyVoltsAt } from './netlist'
import { placeNear } from './apply'

export type Fix =
  | { kind: 'autowire' }
  | { kind: 'remove-wires'; ids: string[] }
  | { kind: 'repower'; node: string; pin: string; volts: number }
  | { kind: 'move-pin'; wire: string; board: string; to: string }
  | { kind: 'set-address'; node: string; addr: number }
  | { kind: 'add-flyback'; load: string }
  | { kind: 'add-pullup'; node: string; pin: string }
  | { kind: 'add-fuse'; psu: string }
  | { kind: 'add-gate-resistor'; node: string }
  | { kind: 'add-relay'; node: string }
  | { kind: 'more-power'; nodes: string[] }

export type CheckLevel = 'problem' | 'heads-up'

export interface Check {
  id: string
  level: CheckLevel
  /** one friendly sentence */
  title: string
  /** item ids to highlight */
  items: string[]
  /** pin keys (item.pin) to highlight */
  pins: string[]
  fix?: { label: string; action: Fix }
  /** stops it being built for real */
  unsafe?: boolean
}

const wireIdsAt = (g: Garden, item: string, pin: string) => g.wires.filter((w) => (w.from.item === item && w.from.pin === pin) || (w.to.item === item && w.to.pin === pin)).map((w) => w.id)

export function checksFor(g: Garden, boardId: string): Check[] {
  const c = circuitOf(g, boardId)
  if (!c.controllers.length) return []
  const nl = buildNetlist(c)
  const issues = runErc(c, nl)
  const label = (id: string) => nl.nodes.get(id)?.label ?? 'A part'
  const boardName = c.controllers[0]?.label ?? 'the board'
  const out: Check[] = []
  const board = c.controllers[0]
  const taken = new Set<string>()
  for (const w of c.wires) for (const e of [w.from, w.to]) if (e.node === boardId) taken.add(e.pin)

  // group "pin not connected" by part
  const unconnected = new Map<string, Issue[]>()
  const rest: Issue[] = []
  for (const i of issues) {
    if (i.code === 'unconnected') {
      const n = String(i.data?.node)
      unconnected.set(n, [...(unconnected.get(n) ?? []), i])
    } else rest.push(i)
  }
  for (const [node, list] of unconnected) {
    const part = nl.nodes.get(node)?.part
    const need = part?.pins.filter((p) => !p.external && list.some((i) => i.data?.pin === p.name)).length ?? 0
    const total = part?.pins.filter((p) => !p.external && ['vcc', 'gnd', 'signal-in', 'i2c-sda', 'i2c-scl', 'onewire', 'load+', 'load-', 'gate', 'drain', 'source'].includes(p.role)).length ?? need
    const isActuator = part?.category === 'actuator'
    const word = (n: string) => (n === '+' ? 'the plus (+) side' : n === '-' ? 'the minus (−) side' : n)
    const names = list.map((i) => word(String(i.data?.pin))).join(' and ')
    out.push({
      id: `unconnected:${node}`,
      level: 'problem',
      title:
        need >= total
          ? isActuator
            ? `${label(node)} is not hooked up to power yet.`
            : `${label(node)} is not wired to ${boardName} yet.`
          : `${label(node)} is missing a wire on ${names}.`,
      items: [node],
      pins: list.map((i) => pinKey(node, String(i.data?.pin))),
      fix: { label: need >= total ? 'Wire it for me' : 'Finish the wiring', action: { kind: 'autowire' } },
    })
  }

  const dedupe = new Set<string>()
  for (const i of rest) {
    const d = i.data ?? {}
    const node = String(d.node ?? '')
    const refsItems = [...new Set(i.refs.map((r) => (r.includes('.') ? splitKey(r).node : r)))].filter((r) => nl.nodes.has(r))
    const base: Check = { id: `${i.code}:${i.refs.join('|')}`, level: i.severity === 'error' ? 'problem' : 'heads-up', title: i.message, items: refsItems, pins: i.refs.filter((r) => r.includes('.')), unsafe: i.safety }
    const push = (over: Partial<Check>) => {
      if (dedupe.has(base.id)) return
      dedupe.add(base.id)
      out.push({ ...base, ...over })
    }
    switch (i.code) {
      case 'gpio-overcurrent':
        push({ title: `${label(node)} needs more power than a ${boardName} pin can give. Add a relay.`, fix: { label: 'Add a relay', action: { kind: 'add-relay', node } } })
        break
      case 'short': {
        const w = findJoin(c, i.refs, 'short')
        push({ title: 'Power is wired straight to ground. Something would burn out.', fix: w ? { label: 'Remove that wire', action: { kind: 'remove-wires', ids: [w] } } : undefined })
        break
      }
      case 'supply-conflict': {
        const w = findJoin(c, i.refs, 'conflict')
        push({ title: i.message.replace('Different supplies tied together', 'Two different power sources are joined together'), fix: w ? { label: 'Remove that wire', action: { kind: 'remove-wires', ids: [w] } } : undefined })
        break
      }
      case 'overvoltage': {
        const part = nl.nodes.get(node)?.part
        const pin = part?.pins.find((p) => p.name === d.pin)
        const can = (pin?.minV ?? 0) <= 3.35 && (pin?.maxV ?? 0) >= 3.25
        push({
          title: `${label(node)} would get ${d.volts} V but only takes up to ${d.max} V. It would break.`,
          fix: can ? { label: 'Use the 3.3 V pin', action: { kind: 'repower', node, pin: String(d.pin), volts: 3.3 } } : undefined,
        })
        break
      }
      case 'logic-level': {
        const part = nl.nodes.get(node)?.part
        const pin = part?.pins.find((p) => p.name === d.vccPin)
        const can = !!pin && (pin.minV ?? 0) <= 3.35
        push({
          title: `${label(node)} runs on ${d.volts} V, so it sends ${d.volts} V signals. ${boardName} pins only handle 3.3 V and could be damaged.`,
          fix: can ? { label: 'Power it from 3.3 V', action: { kind: 'repower', node, pin: String(d.vccPin), volts: 3.3 } } : undefined,
        })
        break
      }
      case 'needs-analog':
      case 'adc2-wifi':
      case 'strapping':
      case 'reserved-pin':
      case 'input-only':
      case 'needs-pwm': {
        const part = nl.nodes.get(node)?.part
        const ch = part?.channels.find((x) => x.pin === d.pin)
        const cap = i.code === 'needs-pwm' ? 'pwm' : ch?.kind === 'analog' ? 'analog' : 'digital'
        const avoid = i.code === 'needs-analog' || i.code === 'adc2-wifi' ? ['adc2'] : i.code === 'input-only' || ch?.direction === 'in' ? ['input-only'] : []
        const to = suggestPin(board?.board, cap, avoid, taken)
        const w = wireIdsAt(g, node, String(d.pin)).find((id) => {
          const wr = g.wires.find((x) => x.id === id)
          return wr && (wr.from.item === boardId || wr.to.item === boardId)
        })
        const titles: Record<string, string> = {
          'needs-analog': `${label(node)} sends an analog signal but ${d.boardPin} can only read on/off.`,
          'adc2-wifi': `${d.boardPin} cannot read analog while Wi-Fi is on, so ${label(node)} would not work.`,
          strapping: `${d.boardPin} is checked when the board starts. ${label(node)} on it could stop ${boardName} from booting.`,
          'reserved-pin': `${d.boardPin} is used by the board itself. ${label(node)} cannot use it.`,
          'input-only': `${d.boardPin} can only listen. It cannot switch ${label(node)}.`,
          'needs-pwm': `${label(node)} needs a dimming pin and ${d.boardPin} cannot do that.`,
        }
        push({ title: titles[i.code] as string, level: i.code === 'strapping' ? 'heads-up' : 'problem', fix: to && w ? { label: `Move it to ${to}`, action: { kind: 'move-pin', wire: w, board: boardId, to } } : undefined })
        break
      }
      case 'i2c-address': {
        const alt = Number(d.alt)
        push({ title: `${i.message}`, fix: alt >= 0 ? { label: `Switch ${label(node)} to 0x${alt.toString(16)}`, action: { kind: 'set-address', node, addr: alt } } : { label: 'Wire it again', action: { kind: 'autowire' } } })
        break
      }
      case 'missing-pullup':
        push({ title: `${label(node)} needs a small pull-up resistor on ${d.pin} so the board can hear it.`, fix: { label: 'Add the resistor', action: { kind: 'add-pullup', node, pin: String(d.pin) } } })
        break
      case 'flyback':
        push({ title: `${label(String(d.load))} is a motor-type part. Add a flyback diode so a voltage spike cannot hurt the board when it stops.`, fix: { label: 'Add the diode', action: { kind: 'add-flyback', load: String(d.load) } } })
        break
      case 'gate-pulldown':
        push({ title: `${label(node)} needs a small resistor so it stays off while ${boardName} starts up.`, fix: { label: 'Add the resistor', action: { kind: 'add-gate-resistor', node } } })
        break
      case 'psu-overload': {
        const loads = i.refs.filter((r) => !r.includes('.'))
        push({ title: `${label(node)} cannot supply everything on it: the parts could draw ${Number(d.amps).toFixed(1)} A and it gives ${d.max} A. Add another supply.`, fix: { label: 'Add another supply', action: { kind: 'more-power', nodes: [node, ...loads] } } })
        break
      }
      case 'no-fuse':
        push({ title: `${label(node)} has no fuse. If a wire shorts, nothing cuts the power.`, fix: { label: 'Add a fuse', action: { kind: 'add-fuse', psu: node } } })
        break
      case 'unpowered':
        push({ title: `${label(node)} is not connected to a power source.`, fix: { label: 'Wire it for me', action: { kind: 'autowire' } } })
        break
      case 'no-ground':
        push({ title: `${label(node)} is not connected to ground, so the circuit is not complete.`, fix: { label: 'Wire it for me', action: { kind: 'autowire' } } })
        break
      case 'no-mcu-pin':
        push({ title: `${label(node)}: ${d.pin} goes nowhere. It should go to a pin on ${boardName}.`, fix: { label: 'Wire it for me', action: { kind: 'autowire' } } })
        break
      case 'load-voltage':
        push({ title: `${label(node)} is made for ${d.want} V but is getting ${d.volts} V.` })
        break
      case 'rail-budget':
        push({ title: `${i.message} Power the biggest parts from the 12 V supply instead.` })
        break
      default:
        push({})
    }
  }

  // sort: problems first, then heads-up
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'problem' ? -1 : 1))
  return out
}

/** a wire that directly joins a power pin to ground (or two different supplies) inside the given pins */
function findJoin(c: Circuit, refs: string[], kind: 'short' | 'conflict'): string | undefined {
  const nl = buildNetlist(c)
  const set = new Set(refs)
  const cls = (k: string) => {
    const net = nl.nets.find((n) => n.pins.includes(k))
    void net
    const { node, pin } = splitKey(k)
    const n = nl.nodes.get(node)
    if (n?.board) {
      const p = n.board.pins.find((x) => x.name === pin)
      return p?.kind === 'ground' ? 'gnd' : p?.kind === 'power' ? `v${p.supplyV}` : ''
    }
    const p = n?.part?.pins.find((x) => x.name === pin)
    if (p?.role === 'supply-' || p?.role === 'gnd') return 'gnd'
    if (p?.role === 'supply+') return `v${n?.part?.output?.volts}`
    return ''
  }
  const wires = c.wires.filter((w) => set.has(pinKey(w.from.node, w.from.pin)) || set.has(pinKey(w.to.node, w.to.pin)))
  const direct = wires.find((w) => {
    const a = cls(pinKey(w.from.node, w.from.pin))
    const b = cls(pinKey(w.to.node, w.to.pin))
    if (!a || !b) return false
    return kind === 'short' ? (a === 'gnd') !== (b === 'gnd') : a !== 'gnd' && b !== 'gnd' && a !== b
  })
  if (direct) return direct.id
  // not a direct join: the most recent hand-drawn wire in the tangle
  return [...wires].reverse().find((w) => !w.auto)?.id ?? wires[wires.length - 1]?.id
}

/** run a fix on a draft garden. Returns a plain-words line for the toast. */
export function applyFix(g: Garden, boardId: string, fix: Fix): string {
  switch (fix.kind) {
    case 'autowire': {
      const r = autowireGarden(g, boardId)
      return r.problems.length ? r.problems[0] ?? 'Done.' : r.notes[0] ?? 'Wired it up.'
    }
    case 'remove-wires':
      g.wires = g.wires.filter((w) => !fix.ids.includes(w.id))
      return 'Removed the wire.'
    case 'repower': {
      for (const id of wireIdsAt(g, fix.node, fix.pin)) g.wires = g.wires.filter((w) => w.id !== id)
      const bd = g.items.find((i) => i.id === boardId)
      const b = bd && nodeOf(bd)?.board
      const rail = b?.pins.find((p) => p.kind === 'power' && p.supplyV === fix.volts)
      if (rail) addWire(g, { item: boardId, pin: rail.name }, { item: fix.node, pin: fix.pin }, undefined, false)
      return `Now powered from ${fix.volts} V.`
    }
    case 'move-pin': {
      const w = g.wires.find((x) => x.id === fix.wire)
      if (!w) return 'That wire is gone.'
      const end = w.from.item === fix.board ? w.from : w.to
      end.pin = fix.to
      return `Moved the wire to ${fix.to}.`
    }
    case 'set-address': {
      const it = g.items.find((i) => i.id === fix.node)
      if (it) it.params = { ...(it.params ?? {}), i2cAddress: fix.addr }
      return `Set to address 0x${fix.addr.toString(16)}.`
    }
    case 'add-flyback': {
      const load = g.items.find((i) => i.id === fix.load)
      const n = load && nodeOf(load)
      const plus = n?.part?.pins.find((p) => p.role === 'load+')?.name
      const minus = n?.part?.pins.find((p) => p.role === 'load-')?.name
      const board = g.items.find((i) => i.id === boardId)
      if (!load || !plus || !minus || !board) return 'I could not add the diode.'
      const d = placeNear(g, 'helper-diode', board, `Flyback for ${load.label ?? n?.label}`)
      if (!d) return 'There was no room for the diode.'
      addWire(g, { item: d.id, pin: 'K' }, { item: load.id, pin: plus }, undefined, true)
      addWire(g, { item: d.id, pin: 'A' }, { item: load.id, pin: minus }, undefined, true)
      return 'Added a flyback diode.'
    }
    case 'add-pullup': {
      const part = g.items.find((i) => i.id === fix.node)
      const board = g.items.find((i) => i.id === boardId)
      if (!part || !board) return 'I could not add the resistor.'
      const c = circuitOf(g, boardId)
      const nl = buildNetlist(c)
      const pn = nodeOf(part)?.part
      const vcc = pn?.pins.find((p) => p.role === 'vcc')
      const v = (vcc && supplyVoltsAt(nl, pinKey(part.id, vcc.name))) || 3.3
      const bd = nodeOf(board)?.board
      const rail = bd?.pins.find((p) => p.kind === 'power' && p.supplyV === v) ?? bd?.pins.find((p) => p.kind === 'power' && p.supplyV === 3.3)
      const r = placeNear(g, 'helper-pullup', board, `Pull-up for ${part.label ?? pn?.name}`)
      if (!r || !rail) return 'There was no room for the resistor.'
      addWire(g, { item: r.id, pin: '1' }, { item: part.id, pin: fix.pin }, undefined, true)
      addWire(g, { item: r.id, pin: '2' }, { item: boardId, pin: rail.name }, '#D7263D', true)
      return 'Added a pull-up resistor.'
    }
    case 'add-gate-resistor': {
      const board = g.items.find((i) => i.id === boardId)
      if (!board) return ''
      const r = placeNear(g, 'helper-gate-resistor', board, 'Gate resistor')
      if (!r) return 'There was no room for the resistor.'
      addWire(g, { item: r.id, pin: '1' }, { item: fix.node, pin: 'G' }, undefined, true)
      addWire(g, { item: r.id, pin: '2' }, { item: fix.node, pin: 'S' }, undefined, true)
      return 'Added the resistor.'
    }
    case 'add-fuse': {
      const board = g.items.find((i) => i.id === boardId)
      const psu = g.items.find((i) => i.id === fix.psu)
      if (!board || !psu) return ''
      const touching = g.wires.filter((w) => (w.from.item === psu.id && w.from.pin === 'V+') || (w.to.item === psu.id && w.to.pin === 'V+'))
      const f = placeNear(g, 'helper-fuse', board, 'Fuse', { ratingA: 5 })
      if (!f) return 'There was no room for the fuse.'
      for (const w of touching) {
        const other = w.from.item === psu.id ? w.to : w.from
        g.wires = g.wires.filter((x) => x.id !== w.id)
        addWire(g, { item: f.id, pin: '2' }, { item: other.item, pin: other.pin }, w.color, w.auto)
      }
      addWire(g, { item: psu.id, pin: 'V+' }, { item: f.id, pin: '1' }, '#D7263D', true)
      return 'Added a fuse.'
    }
    case 'add-relay': {
      // take the load off the board pin and let the wirer build relay, supply and fuse around it
      const it = g.items.find((i) => i.id === fix.node)
      const n = it && nodeOf(it)
      const pins = n?.part?.pins.filter((p) => p.role === 'load+' || p.role === 'load-').map((p) => p.name) ?? []
      g.wires = g.wires.filter((w) => !((w.from.item === fix.node && pins.includes(w.from.pin)) || (w.to.item === fix.node && pins.includes(w.to.pin))))
      const r = autowireGarden(g, boardId)
      return r.problems[0] ?? 'Added a relay and a power supply.'
    }
    case 'more-power': {
      const ids = new Set(fix.nodes)
      g.wires = g.wires.filter((w) => {
        if (!ids.has(w.from.item) && !ids.has(w.to.item)) return true
        const roles = [w.from, w.to].map((e) => g.items.find((i) => i.id === e.item)).map((it, k) => (it ? nodeOf(it)?.part?.pins.find((p) => p.name === [w.from, w.to][k]?.pin)?.role : undefined))
        return !roles.some((r) => r && ['load+', 'load-', 'contact-com', 'contact-no', 'supply+', 'supply-', 'drain', 'source'].includes(r))
      })
      const r = autowireGarden(g, boardId)
      return r.problems[0] ?? 'Added another supply.'
    }
  }
}
