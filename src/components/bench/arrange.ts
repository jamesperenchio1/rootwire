/** Tidy automatic layout for the bench, and the positions the person dragged parts to. */
import { create } from 'zustand'
import type { Circuit, CNode } from '@/lib/wiring/circuit'
import { getSmart } from '@/catalog/smart'
import { cardGeom } from './geom'

export interface Pos {
  x: number
  y: number
}

const KEY = 'rootwire:bench'
const read = (): Record<string, Pos> => {
  try {
    return typeof localStorage === 'undefined' ? {} : (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Pos>)
  } catch {
    return {}
  }
}

/** positions the person chose, by item id (kept in the browser) */
export const useBenchPos = create<{ pos: Record<string, Pos>; set: (id: string, p: Pos) => void; reset: (ids: string[]) => void }>((set, get) => ({
  pos: read(),
  set: (id, p) => {
    const pos = { ...get().pos, [id]: p }
    set({ pos })
    try {
      localStorage.setItem(KEY, JSON.stringify(pos))
    } catch {}
  },
  reset: (ids) => {
    const pos = { ...get().pos }
    for (const id of ids) delete pos[id]
    set({ pos })
    try {
      localStorage.setItem(KEY, JSON.stringify(pos))
    } catch {}
  },
}))

type Col = 'sensor' | 'driver' | 'load' | 'helper'
function colOf(n: CNode): Col {
  const sm = getSmart(n.smartId)
  if (sm?.helper) return 'helper'
  const cat = n.part?.category
  if (cat === 'actuator') return 'load'
  if (cat === 'driver' || cat === 'power' || cat === 'protection') return 'driver'
  return 'sensor'
}

export interface Arranged {
  pos: Record<string, Pos>
  /** which edge of each card faces the board */
  facing: Record<string, 'left' | 'right'>
}

/**
 * Board in the middle. Sensors on the left, relays and supplies to its right, devices they switch
 * further right. Helpers sit under whatever they are wired to.
 */
export function arrange(nodes: CNode[], wires: Circuit['wires'], saved: Record<string, Pos>, narrow = false): Arranged {
  const boards = nodes.filter((n) => n.board)
  const parts = nodes.filter((n) => !n.board)
  const pos: Record<string, Pos> = {}
  const facing: Record<string, 'left' | 'right'> = {}
  const GAP = 26
  const COLGAP = 190
  const geom = (n: CNode, f: 'left' | 'right') => cardGeom(n, f)

  // boards stack down the middle
  let by = 0
  const bw = Math.max(...boards.map((b) => geom(b, 'right').w), 0)
  for (const b of boards) {
    const gm = geom(b, 'right')
    pos[b.id] = { x: -gm.w / 2, y: by }
    facing[b.id] = 'right'
    by += gm.h + 60
  }
  const bh = Math.max(by - 60, 0)

  const cols: Record<Col, CNode[]> = { sensor: [], driver: [], load: [], helper: [] }
  for (const p of parts) cols[colOf(p)].push(p)
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  // each helper hangs under the first part it is wired to (else under the first relay or supply)
  const hostOf = new Map<string, string>()
  const placed = new Set([...cols.sensor, ...cols.driver, ...cols.load].map((n) => n.id))
  for (const h of cols.helper) {
    const link = wires.find((w) => (w.from.node === h.id && placed.has(w.to.node)) || (w.to.node === h.id && placed.has(w.from.node)))
    const other = link ? (link.from.node === h.id ? link.to.node : link.from.node) : undefined
    const host = other ?? cols.driver[0]?.id ?? cols.sensor[0]?.id ?? cols.load[0]?.id
    if (host) hostOf.set(h.id, host)
  }
  // a helper wired to a load or sensor sits in that column; its host may itself be a column member
  const withHelpers = (list: CNode[]) => list.flatMap((n) => [n, ...cols.helper.filter((h) => hostOf.get(h.id) === n.id)])
  const stack = (list: CNode[], x: (w: number) => number, f: 'left' | 'right') => {
    const items = withHelpers(list)
    const hs = items.map((n) => geom(n, f).h)
    const total = hs.reduce((a, b) => a + b, 0) + GAP * Math.max(0, items.length - 1)
    let y = Math.max(0, bh / 2 - total / 2)
    items.forEach((n, i) => {
      const gw = geom(n, f).w
      const head = list.find((m) => m.id === n.id) ?? list.find((m) => m.id === hostOf.get(n.id))
      const hw = head ? geom(head, f).w : gw
      pos[n.id] = { x: x(hw) + (hw - gw) / 2, y }
      facing[n.id] = f
      y += (hs[i] as number) + GAP
    })
  }
  if (narrow) {
    // phone: sensors beside the board, relays and the things they switch in two columns underneath
    const NG = 64
    const sensorW = Math.max(...cols.sensor.map((n) => geom(n, 'right').w), 0)
    const left = sensorW ? sensorW + NG : 0
    for (const b of boards) pos[b.id] = { x: left, y: (pos[b.id] as Pos).y }
    const stackAt = (list: CNode[], x: number, y0: number, f: 'left' | 'right') => {
      let y = y0
      for (const n of withHelpers(list)) {
        const gm = geom(n, f)
        const head = list.find((m) => m.id === n.id) ?? list.find((m) => m.id === hostOf.get(n.id))
        const hw = head ? geom(head, f).w : gm.w
        pos[n.id] = { x: x + (hw - gm.w) / 2, y }
        facing[n.id] = f
        y += gm.h + GAP
      }
      return y
    }
    const sy = stackAt(cols.sensor, 0, 0, 'right')
    const top = Math.max(bh, sy) + 80
    const dw = Math.max(...cols.driver.map((n) => geom(n, 'left').w), 0)
    stackAt(cols.driver, 0, top, 'left')
    stackAt(cols.load, dw + NG + 60, top, 'left')
    for (const h of cols.helper) if (!pos[h.id]) {
      pos[h.id] = { x: 0, y: top + 400 }
      facing[h.id] = 'left'
    }
    for (const id of Object.keys(saved)) if (pos[id]) pos[id] = saved[id] as Pos
    return { pos, facing }
  }
  stack(cols.sensor, (w) => -bw / 2 - COLGAP - w, 'right')
  const driverW = Math.max(...cols.driver.map((n) => geom(n, 'left').w), 0)
  stack(cols.driver, () => bw / 2 + COLGAP, 'left')
  stack(cols.load, () => bw / 2 + COLGAP + driverW + COLGAP, 'left')
  for (const h of cols.helper) if (!pos[h.id]) {
    pos[h.id] = { x: bw / 2 + COLGAP, y: bh + 80 }
    facing[h.id] = 'left'
  }
  void nodeById
  // push down anything the helpers landed on
  for (const id of Object.keys(saved)) if (pos[id]) pos[id] = saved[id] as Pos
  // facing follows where a card ends up, so pins face the board even after a drag
  const cx = boards.length ? (pos[boards[0]?.id as string]?.x ?? 0) + geom(boards[0] as CNode, 'right').w / 2 : 0
  for (const n of parts) {
    const p = pos[n.id]
    if (p) facing[n.id] = p.x + geom(n, 'left').w / 2 < cx ? 'right' : 'left'
  }
  return { pos, facing }
}
