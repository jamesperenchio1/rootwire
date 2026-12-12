/** Nets: which pins are electrically joined. Ported from growflow's netlist, on a Circuit. */
import type { BoardPin, Part, PartPin } from '@/catalog'
import { type Circuit, type CNode, pinKey, splitKey } from './circuit'

export { pinKey, splitKey }
export type PinKey = string

export interface Net {
  id: number
  pins: PinKey[]
}

export interface Netlist {
  nodes: Map<string, CNode>
  nets: Net[]
  netOf: Map<PinKey, number>
  /** wires that reference unknown items or pins */
  dangling: { wireId: string; end: string; reason: string }[]
  /** pins that have at least one wire */
  wired: Set<PinKey>
}

class UnionFind {
  parent = new Map<string, string>()
  find(a: string): string {
    if (!this.parent.has(a)) this.parent.set(a, a)
    let r = a
    while (this.parent.get(r) !== r) r = this.parent.get(r) as string
    let x = a
    while (this.parent.get(x) !== r) {
      const n = this.parent.get(x) as string
      this.parent.set(x, r)
      x = n
    }
    return r
  }
  union(a: string, b: string) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent.set(ra, rb)
  }
}

/** a two-terminal protection part (fuse) passes current straight through */
const isPassThrough = (n: CNode) => n.part?.category === 'protection' && n.part.pins.length === 2

export function buildNetlist(c: Circuit): Netlist {
  const nodes = new Map<string, CNode>()
  for (const n of [...c.controllers, ...c.parts]) nodes.set(n.id, n)
  const uf = new UnionFind()
  const dangling: Netlist['dangling'] = []
  const wired = new Set<PinKey>()
  const pinExists = (n: CNode, pin: string) => (n.board ? n.board.pins.some((x) => x.name === pin) : (n.part?.pins.some((x) => x.name === pin) ?? false))

  for (const w of c.wires) {
    let ok = true
    for (const [label, end] of [
      ['from', w.from],
      ['to', w.to],
    ] as const) {
      const node = nodes.get(end.node)
      if (!node) {
        dangling.push({ wireId: w.id, end: label, reason: `unknown item "${end.node}"` })
        ok = false
      } else if (!pinExists(node, end.pin)) {
        dangling.push({ wireId: w.id, end: label, reason: `${node.label} has no pin "${end.pin}"` })
        ok = false
      }
    }
    if (!ok) continue
    const a = pinKey(w.from.node, w.from.pin)
    const b = pinKey(w.to.node, w.to.pin)
    wired.add(a)
    wired.add(b)
    uf.union(a, b)
  }
  // fuses are wires with a limit
  for (const n of c.parts)
    if (isPassThrough(n) && n.part) {
      const [p1, p2] = n.part.pins
      if (p1 && p2 && wired.has(pinKey(n.id, p1.name)) && wired.has(pinKey(n.id, p2.name))) uf.union(pinKey(n.id, p1.name), pinKey(n.id, p2.name))
    }

  const groups = new Map<string, PinKey[]>()
  for (const k of wired) {
    const r = uf.find(k)
    const g = groups.get(r)
    if (g) g.push(k)
    else groups.set(r, [k])
  }
  const nets: Net[] = []
  const netOf = new Map<PinKey, number>()
  let i = 0
  for (const pins of groups.values()) {
    const net = { id: i++, pins: pins.sort() }
    nets.push(net)
    for (const k of pins) netOf.set(k, net.id)
  }
  return { nodes, nets, netOf, dangling, wired }
}

export function pinDef(nl: Netlist, k: PinKey): { node: CNode; boardPin?: BoardPin; partPin?: PartPin } | undefined {
  const { node, pin } = splitKey(k)
  const n = nl.nodes.get(node)
  if (!n) return undefined
  if (n.board) {
    const bp = n.board.pins.find((x) => x.name === pin)
    return bp ? { node: n, boardPin: bp } : undefined
  }
  const pp = n.part?.pins.find((x) => x.name === pin)
  return pp ? { node: n, partPin: pp } : undefined
}

/** all pin keys on the same net as `k` (including k), or just [k] if unwired */
export function peers(nl: Netlist, k: PinKey): PinKey[] {
  const id = nl.netOf.get(k)
  return id === undefined ? [k] : (nl.nets[id]?.pins ?? [k])
}

export type NetClass = { kind: 'supply'; volts: number; source: PinKey } | { kind: 'ground' } | { kind: 'mains-l' | 'mains-n' | 'mains-pe' } | { kind: 'signal' }

/** what a net carries, from the sources on it */
export function classifyNet(nl: Netlist, net: Net): NetClass[] {
  const out: NetClass[] = []
  for (const k of net.pins) {
    const d = pinDef(nl, k)
    if (!d) continue
    if (d.boardPin) {
      if (d.boardPin.kind === 'power' && d.boardPin.supplyV !== undefined) out.push({ kind: 'supply', volts: d.boardPin.supplyV, source: k })
      if (d.boardPin.kind === 'ground') out.push({ kind: 'ground' })
    } else if (d.partPin) {
      const role = d.partPin.role
      const part: Part | undefined = d.node.part
      if (role === 'supply+' && part?.output) out.push({ kind: 'supply', volts: part.output.volts, source: k })
      if (role === 'supply-') out.push({ kind: 'ground' })
      if (role === 'ac-l' && part?.category === 'power') out.push({ kind: 'mains-l' })
      if (role === 'ac-n' && part?.category === 'power') out.push({ kind: 'mains-n' })
      if (role === 'ac-pe') out.push({ kind: 'mains-pe' })
    }
  }
  return out
}

/** supply voltage seen by a part's VCC-type pin */
export function supplyVoltsAt(nl: Netlist, k: PinKey): number | undefined {
  for (const pk of peers(nl, k)) {
    const d = pinDef(nl, pk)
    if (d?.boardPin?.kind === 'power' && d.boardPin.supplyV !== undefined) return d.boardPin.supplyV
    if (d?.partPin?.role === 'supply+' && d.node.part?.output) return d.node.part.output.volts
  }
  return undefined
}

/** the controller pin wired to a part pin, if any */
export function mcuPinFor(nl: Netlist, k: PinKey): { controllerId: string; pin: string } | undefined {
  for (const pk of peers(nl, k)) {
    const { node, pin } = splitKey(pk)
    if (nl.nodes.get(node)?.kind === 'controller') return { controllerId: node, pin }
  }
  return undefined
}

/** follow driver outputs to the loads they switch (through fuses) */
export function loadsOf(nl: Netlist, driverId: string): string[] {
  const part = nl.nodes.get(driverId)?.part
  if (!part) return []
  const outPins = part.pins.filter((p) => ['contact-no', 'ac-out-l', 'drain'].includes(p.role)).map((p) => pinKey(driverId, p.name))
  const found = new Set<string>()
  const seen = new Set<PinKey>()
  const queue = [...outPins]
  let hops = 0
  while (queue.length && hops < 400) {
    hops++
    const k = queue.shift() as PinKey
    if (seen.has(k)) continue
    seen.add(k)
    for (const pk of peers(nl, k)) {
      const { node: n } = splitKey(pk)
      if (n === driverId) continue
      const info = nl.nodes.get(n)
      if (!info?.part) continue
      if (info.part.category === 'actuator') found.add(n)
      if (info.part.category === 'protection' && info.part.pins.length === 2) for (const other of info.part.pins) queue.push(pinKey(n, other.name))
    }
  }
  return [...found]
}
