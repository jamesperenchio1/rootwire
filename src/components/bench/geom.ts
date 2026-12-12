/**
 * Where every pin sits on the bench. Cards are either real Wokwi artwork (pin spots come from
 * the element itself) or a clean drawn card with labelled pins. All numbers are bench pixels
 * relative to the card's top-left corner at zoom 1.
 */
import type { CNode } from '@/lib/wiring/circuit'
import { metaOf, type PinMeta } from '@/lib/wiring/pins'
import { WOKWI, type WokwiTag, wokwiLoaders } from './wokwiMap'

export type Dir = { x: number; y: number }
export interface Anchor {
  x: number
  y: number
  /** which way a wire leaves this pin */
  out: Dir
}
export interface PinSpot {
  name: string
  meta: PinMeta
  anchor: Anchor
  /** the pad drawn on a clean card (art cards use an invisible target over the art) */
  r: number
}
export interface CardGeom {
  w: number
  h: number
  art?: { tag: WokwiTag; scale: number; w: number; h: number; top: number }
  /** every pin we can wire */
  pins: PinSpot[]
  /** the pins of the card sit on this side of it ('both' for boards and relays) */
  head: number
}

export const ROW = 28
export const HEAD = 46
export const LEFT: Dir = { x: -1, y: 0 }
export const RIGHT: Dir = { x: 1, y: 0 }
export const UP: Dir = { x: 0, y: -1 }
export const DOWN: Dir = { x: 0, y: 1 }

// ---------------- Wokwi measurement ----------------

export interface WokwiInfo {
  w: number
  h: number
  pins: Record<string, { x: number; y: number }>
}
const infos = new Map<WokwiTag, WokwiInfo>()
const inflight = new Map<WokwiTag, Promise<WokwiInfo | undefined>>()
export const wokwiInfo = (tag: WokwiTag) => infos.get(tag)

export function loadWokwi(tag: WokwiTag): Promise<WokwiInfo | undefined> {
  const have = infos.get(tag)
  if (have) return Promise.resolve(have)
  const run = inflight.get(tag)
  if (run) return run
  const p = (async () => {
    if (typeof document === 'undefined') return undefined
    try {
      await wokwiLoaders[tag]()
      const el = document.createElement(tag) as HTMLElement & { updateComplete?: Promise<unknown>; pinInfo?: { name: string; x: number; y: number }[] }
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none'
      host.appendChild(el)
      document.body.appendChild(host)
      await el.updateComplete
      const svg = el.shadowRoot?.querySelector('svg')
      const r = (svg ?? el).getBoundingClientRect()
      const info: WokwiInfo = { w: r.width, h: r.height, pins: {} }
      // pin coordinates are in the element's own pixels; the rendered svg may be a different size
      const vb = (svg?.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
      const k = vb.length === 4 && vb[2] ? r.width / (vb[2] as number) : 1
      void k
      for (const p of el.pinInfo ?? []) info.pins[p.name] = { x: p.x, y: p.y }
      host.remove()
      if (info.w > 0) infos.set(tag, info)
      return infos.get(tag)
    } catch (err) {
      console.warn('wokwi art failed', tag, err)
      return undefined
    }
  })()
  inflight.set(tag, p)
  void p.then(() => inflight.delete(tag))
  return p
}

// ---------------- Drawn cards ----------------

const hidden = (n: CNode, pin: string) => !!n.part?.pins.find((p) => p.name === pin)?.external

/** the pin names a card shows */
export function visiblePins(n: CNode): string[] {
  // pins wired to the board's flash chip can never be used, so they are not shown
  if (n.board) return n.board.pins.filter((p) => p.kind !== 'nc' && !p.caps.includes('reserved')).map((p) => p.name)
  return (n.part?.pins ?? []).filter((p) => !hidden(n, p.name)).map((p) => p.name)
}

type Side = 'left' | 'right'
/** which edge of a part's card a pin sits on, given the edge that faces the board */
function sideOf(n: CNode, pin: string, facing: Side): Side {
  const far: Side = facing === 'left' ? 'right' : 'left'
  const role = n.part?.pins.find((p) => p.name === pin)?.role
  const cat = n.part?.category
  if (cat === 'driver') return ['contact-com', 'contact-no', 'contact-nc', 'drain', 'source', 'ac-in-l', 'ac-out-l'].includes(role ?? '') ? far : facing
  if (cat === 'power') return far
  if (n.part?.pins.length === 2 && (cat === 'passive' || cat === 'protection')) return n.part.pins[0]?.name === pin ? facing : far
  return facing
}

/** a clean card with labelled pins; `facing` is the edge toward the board */
export function drawnGeom(n: CNode, facing: Side): CardGeom {
  const names = visiblePins(n)
  const w = n.board ? 320 : n.part?.pins.length === 2 && ['passive', 'protection'].includes(n.part.category) ? 168 : 214
  const rows: Record<Side, string[]> = { left: [], right: [] }
  if (n.board) {
    // the pins sit the way the real board's headers do: left/top header on the left, right/bottom on the right
    const sorted = [...n.board.pins.filter((p) => p.kind !== 'nc' && !p.caps.includes('reserved'))].sort((a, b) => a.index - b.index)
    for (const p of sorted) rows[p.side === 'left' || p.side === 'top' ? 'left' : 'right'].push(p.name)
  } else for (const p of names) rows[sideOf(n, p, facing)].push(p)
  const count = Math.max(rows.left.length, rows.right.length, 1)
  const h = HEAD + count * ROW + 12
  const pins: PinSpot[] = []
  for (const side of ['left', 'right'] as const)
    rows[side].forEach((name, i) => {
      const meta = metaOf(n, name)
      if (!meta) return
      pins.push({ name, meta, r: 7, anchor: { x: side === 'left' ? 0 : w, y: HEAD + i * ROW + ROW / 2, out: side === 'left' ? LEFT : RIGHT } })
    })
  return { w, h, pins, head: HEAD }
}

// ---------------- Wokwi art cards ----------------

const EDGE_PAD = 16
export function artGeom(n: CNode, smartId: string, facing: Side): CardGeom | undefined {
  const spec = WOKWI[smartId]
  if (!spec) return undefined
  const info = wokwiInfo(spec.tag)
  if (!info) return undefined
  const aw = info.w * spec.scale
  const ah = info.h * spec.scale
  const w = aw + EDGE_PAD * 2
  const top = 34
  const pins: PinSpot[] = []
  const missing: string[] = []
  for (const name of visiblePins(n)) {
    const meta = metaOf(n, name)
    if (!meta) continue
    const hits = spec.pin(name).filter((p) => info.pins[p])
    if (!hits.length) {
      missing.push(name)
      continue
    }
    const p = info.pins[hits[0] as string] as { x: number; y: number }
    const x = EDGE_PAD + p.x * spec.scale
    const y = top + p.y * spec.scale
    // leave the art through the nearest edge
    const dl = p.x
    const dr = info.w - p.x
    const dt = p.y
    const db = info.h - p.y
    const m = Math.min(dl, dr, dt, db)
    const out = m === dl ? LEFT : m === dr ? RIGHT : m === dt ? UP : DOWN
    pins.push({ name, meta, r: 6, anchor: { x, y, out } })
  }
  // pins the art does not show sit in a little strip under it
  const stripTop = top + ah + 8
  const perRow = Math.max(1, Math.floor((w - 12) / 74))
  missing.forEach((name, i) => {
    const meta = metaOf(n, name)
    if (!meta) return
    const row = Math.floor(i / perRow)
    const col = i % perRow
    pins.push({ name, meta, r: 6, anchor: { x: 12 + col * 74 + 6, y: stripTop + 22 + row * 24, out: DOWN } })
  })
  const strip = missing.length ? 22 + Math.ceil(missing.length / perRow) * 24 + 6 : 0
  void facing
  return { w, h: top + ah + 10 + strip, art: { tag: spec.tag, scale: spec.scale, w: aw, h: ah, top }, pins, head: top }
}

export function cardGeom(n: CNode, facing: Side): CardGeom {
  return artGeom(n, n.smartId, facing) ?? drawnGeom(n, facing)
}
