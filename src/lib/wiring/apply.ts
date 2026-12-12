/**
 * Putting wires and helper parts into a real garden (call inside `edit`).
 * Helpers become real items, placed by the mount solver in the same box as the board when possible.
 */
import { getSmart } from '@/catalog/smart'
import { type Garden, type Item, uid, type Wire } from '@/model/garden'
import { freeGroundNear, itemsFor, validSpots } from '../mount'
import { worldPos } from '../layout'
import { autowire, type AutowireOptions } from './autowire'
import { circuitOf, isHelperItem, nodeOf } from './circuit'
import { metaOf, wireColor } from './pins'

export interface WireEnd {
  item: string
  pin: string
}

/** drop wires to items that are gone, and helper parts nothing is wired to any more */
export function pruneWiring(g: Garden) {
  const ids = new Set(g.items.map((i) => i.id))
  if (g.wires.some((w) => !ids.has(w.from.item) || !ids.has(w.to.item))) g.wires = g.wires.filter((w) => ids.has(w.from.item) && ids.has(w.to.item))
  const wired = new Set<string>()
  for (const w of g.wires) {
    wired.add(w.from.item)
    wired.add(w.to.item)
  }
  const orphan = g.items.filter((i) => isHelperItem(i) && !wired.has(i.id)).map((i) => i.id)
  if (orphan.length) {
    const gone = new Set(orphan)
    g.items = g.items.filter((i) => !gone.has(i.id))
  }
}

/** put a new electronic part in the box next to the board (or the nearest valid place) */
export function placeNear(g: Garden, smartId: string, near: Item, label?: string, params?: Item['params']): Item | undefined {
  const sm = getSmart(smartId)
  if (!sm) return undefined
  const spots = validSpots(g, smartId)
  const spot = spots.find((s) => s.parent && s.parent === near.parent && !s.box) ?? spots.find((s) => s.parent && !s.box) ?? spots[0]
  let item: Item | undefined
  if (spot) {
    const items = itemsFor(smartId, spot)
    g.items.push(...items)
    item = items[items.length - 1]
  } else {
    const w = worldPos(g, near)
    const at = freeGroundNear(g, sm.size, w.x + 0.3, w.z)
    if (at) {
      item = { id: uid('s'), thing: smartId, x: at.x, z: at.z, rot: 0 }
      g.items.push(item)
    }
  }
  if (!item) return undefined
  if (label && label !== sm.name) item.label = label
  if (params) item.params = { ...(item.params ?? {}), ...params }
  return item
}

export function addWire(g: Garden, a: WireEnd, b: WireEnd, color?: string, auto = false): Wire | undefined {
  if (a.item === b.item && a.pin === b.pin) return undefined
  const ia = g.items.find((i) => i.id === a.item)
  const ib = g.items.find((i) => i.id === b.item)
  const na = ia && nodeOf(ia)
  const nb = ib && nodeOf(ib)
  if (!na || !nb) return undefined
  const ma = metaOf(na, a.pin)
  const mb = metaOf(nb, b.pin)
  if (!ma || !mb) return undefined
  // the same two pins cannot be joined twice
  if (g.wires.some((w) => (w.from.item === a.item && w.from.pin === a.pin && w.to.item === b.item && w.to.pin === b.pin) || (w.from.item === b.item && w.from.pin === b.pin && w.to.item === a.item && w.to.pin === a.pin))) return undefined
  const w: Wire = { id: uid('w'), from: { ...a }, to: { ...b }, color: color ?? wireColor(ma, mb), auto }
  g.wires.push(w)
  return w
}

export interface WireOutcome {
  ok: boolean
  notes: string[]
  problems: string[]
  /** ids of items the auto-wirer added */
  added: string[]
}

/** wire every part this board looks after: rebuilds earlier auto-wiring, keeps hand-drawn wires */
export function autowireGarden(g: Garden, boardId: string, opts: AutowireOptions = {}): WireOutcome {
  const board = g.items.find((i) => i.id === boardId)
  if (!board || !getSmart(board.thing)?.isBoard) return { ok: false, notes: [], problems: ['Add a brain board first.'], added: [] }
  const circuit = circuitOf(g, boardId)
  const res = autowire(circuit, opts)

  // clear the previous auto-wiring around this board
  const mine = new Set([...circuit.controllers, ...circuit.parts].map((n) => n.id))
  const oldHelpers = new Set(g.items.filter((i) => mine.has(i.id) && isHelperItem(i)).map((i) => i.id))
  g.wires = g.wires.filter((w) => !(w.auto && (mine.has(w.from.item) || mine.has(w.to.item))) && !oldHelpers.has(w.from.item) && !oldHelpers.has(w.to.item))
  g.items = g.items.filter((i) => !oldHelpers.has(i.id))

  // add the new parts
  const idOf = new Map<string, string>()
  const added: string[] = []
  for (const n of res.added) {
    const it = placeNear(g, n.smartId, board, n.label, n.params)
    if (it) {
      idOf.set(n.id, it.id)
      added.push(it.id)
    } else res.problems.push(`There was no room for the ${n.label}. Make space around the board and try again.`)
  }
  // i2c addresses chosen by the wirer
  for (const n of res.circuit.parts) {
    if (n.added) continue
    const it = g.items.find((i) => i.id === n.id)
    if (!it) continue
    const addr = n.params.i2cAddress
    if (typeof addr === 'number') it.params = { ...(it.params ?? {}), i2cAddress: addr }
    else if (it.params && 'i2cAddress' in it.params) {
      const { i2cAddress: _drop, ...rest } = it.params
      it.params = Object.keys(rest).length ? rest : undefined
    }
  }
  // wires
  for (const w of res.circuit.wires) {
    if (!w.auto) continue
    const a = idOf.get(w.from.node) ?? w.from.node
    const b = idOf.get(w.to.node) ?? w.to.node
    if (!g.items.some((i) => i.id === a) || !g.items.some((i) => i.id === b)) continue
    addWire(g, { item: a, pin: w.from.pin }, { item: b, pin: w.to.pin }, w.color, true)
  }
  return { ok: true, notes: res.notes, problems: res.problems, added }
}

/** remove every wire (and helper) around a board */
export function clearWires(g: Garden, boardId: string) {
  const circuit = circuitOf(g, boardId)
  const mine = new Set([...circuit.controllers, ...circuit.parts].map((n) => n.id))
  g.wires = g.wires.filter((w) => !(mine.has(w.from.item) && mine.has(w.to.item)))
  pruneWiring(g)
}
