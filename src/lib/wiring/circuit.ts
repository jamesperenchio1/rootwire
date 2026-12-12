/**
 * The electrical view of a garden: which boards and parts exist and which pins are wired.
 * The garden stores items and wires; the auto-wirer and the checks work on this plain shape.
 */
import { type Board, getBoard, getPart, type Part } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import type { Garden, Item } from '@/model/garden'
import { worldPos } from '../layout'

export interface CNode {
  /** the garden item id (or a temporary id for a part the auto-wirer is about to add) */
  id: string
  kind: 'controller' | 'part'
  /** SmartPart id */
  smartId: string
  /** boards.ts / parts.ts id */
  catalogId: string
  label: string
  params: Record<string, number | string | boolean>
  board?: Board
  part?: Part
  /** added by the auto-wirer, not in the garden yet */
  added?: boolean
}

export interface CWire {
  id: string
  from: { node: string; pin: string }
  to: { node: string; pin: string }
  color: string
  auto: boolean
}

export interface Circuit {
  controllers: CNode[]
  parts: CNode[]
  wires: CWire[]
}

export const emptyCircuit = (): Circuit => ({ controllers: [], parts: [], wires: [] })

export function nodeOf(it: Item): CNode | undefined {
  const sm = getSmart(it.thing)
  if (!sm) return undefined
  const board = sm.isBoard ? getBoard(sm.catalogId) : undefined
  const part = sm.isBoard ? undefined : getPart(sm.catalogId)
  if (!board && !part) return undefined
  if (part && part.pins.length === 0) return undefined
  return {
    id: it.id,
    kind: board ? 'controller' : 'part',
    smartId: sm.id,
    catalogId: sm.catalogId,
    label: it.label ?? sm.name,
    params: { ...(it.params ?? {}) },
    board,
    part,
  }
}

export const isBoardItem = (it: Item) => !!getSmart(it.thing)?.isBoard
export const isHelperItem = (it: Item) => !!getSmart(it.thing)?.helper

/** every electronic item in the garden */
export function electronics(g: Garden): Item[] {
  return g.items.filter((i) => !!nodeOf(i))
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

/**
 * Which board looks after each part: the board it is already wired to (through relays and
 * supplies too), otherwise the nearest board, preferring one in the same box.
 */
export function assignBoards(g: Garden): Map<string, string> {
  const boards = g.items.filter(isBoardItem)
  const out = new Map<string, string>()
  if (!boards.length) return out
  for (const b of boards) out.set(b.id, b.id)
  // 1. already wired: flood from each board over the wires
  const adj = new Map<string, Set<string>>()
  for (const w of g.wires) {
    for (const [a, b] of [
      [w.from.item, w.to.item],
      [w.to.item, w.from.item],
    ] as const) {
      const s = adj.get(a) ?? new Set()
      s.add(b)
      adj.set(a, s)
    }
  }
  const isBoardId = new Set(boards.map((b) => b.id))
  for (const b of boards) {
    const seen = new Set([b.id])
    let frontier = [b.id]
    while (frontier.length) {
      const next: string[] = []
      for (const cur of frontier)
        for (const o of adj.get(cur) ?? []) {
          if (seen.has(o) || isBoardId.has(o)) continue
          seen.add(o)
          if (!out.has(o)) out.set(o, b.id)
          next.push(o)
        }
      frontier = next
    }
  }
  // 2. the rest go to the nearest board (same box first)
  for (const it of electronics(g)) {
    if (out.has(it.id)) continue
    const w = worldPos(g, it)
    const best = [...boards].sort((a, c) => {
      const sa = a.parent && a.parent === it.parent ? -100 : 0
      const sc = c.parent && c.parent === it.parent ? -100 : 0
      return dist(worldPos(g, a), w) + sa - (dist(worldPos(g, c), w) + sc)
    })[0]
    if (best) out.set(it.id, best.id)
  }
  return out
}

/** the circuit around one board: that board plus the parts it looks after, with their wires */
export function circuitOf(g: Garden, boardId: string, only?: (it: Item) => boolean): Circuit {
  const asg = assignBoards(g)
  const c = emptyCircuit()
  const ids = new Set<string>()
  for (const it of electronics(g)) {
    if (asg.get(it.id) !== boardId) continue
    if (only && !only(it)) continue
    const n = nodeOf(it)
    if (!n) continue
    ids.add(it.id)
    if (n.kind === 'controller') c.controllers.push(n)
    else c.parts.push(n)
  }
  // the chosen board always leads
  c.controllers.sort((a, b) => (a.id === boardId ? -1 : b.id === boardId ? 1 : 0))
  for (const w of g.wires)
    if (ids.has(w.from.item) && ids.has(w.to.item))
      c.wires.push({ id: w.id, from: { node: w.from.item, pin: w.from.pin }, to: { node: w.to.item, pin: w.to.pin }, color: w.color, auto: w.auto })
  return c
}

export const pinKey = (node: string, pin: string) => `${node}.${pin}`
export function splitKey(k: string): { node: string; pin: string } {
  const i = k.indexOf('.')
  return { node: k.slice(0, i), pin: k.slice(i + 1) }
}

/** the board whose bench should open for an item: the board itself, or the one looking after the part */
export function benchBoardFor(g: Garden, itemId: string): string | undefined {
  const it = g.items.find((i) => i.id === itemId)
  if (!it || !nodeOf(it)) return undefined
  if (isBoardItem(it)) return it.id
  return assignBoards(g).get(itemId)
}
