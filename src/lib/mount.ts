/**
 * The mount solver: smart parts know where they belong. Pure functions on a Garden.
 *
 * A Spot is one valid place for one part. For a spot with a `parent`, x/z are relative to the
 * parent's centre (rotated with it) and y is the height above the parent's base. Without a
 * parent they are world metres on the ground. `box` means "an enclosure is added here first".
 */
import { getPlant } from '@/catalog'
import { getSmart, type MountRule, SOIL, type SmartPart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { type Garden, type Item, uid } from '@/model/garden'
import { plantSurface, sizeOf, snap, worldPos } from './layout'
import { whyNotHoused } from './domain'
import { overlapping } from './placement'

export interface Spot {
  parent?: string
  x: number
  z: number
  y: number
  rot: number
  /** plain-English label shown by the glowing disc: "Bottom of Water tank" */
  label: string
  /** item height override (stakes) */
  h?: number
  /** an enclosure is added at x,z and the part goes inside it */
  box?: boolean
}

export type Snap = { ok: true; spot: Spot } | { ok: false; reason: string }

const r3 = (n: number) => Math.round(n * 1000) / 1000
const nameOf = (it: Item) => it.label ?? getThing(it.thing)?.name ?? getSmart(it.thing)?.name ?? 'item'
const isRound = (it: Item) => !!getThing(it.thing)?.round
const topLevel = (g: Garden, ids: string[], ignore?: string) => g.items.filter((i) => !i.parent && i.id !== ignore && ids.includes(i.thing))

/* ------------------------------------------------------------------ boxes */

/** a box's wall and base thickness (metres) */
export const BOX_WALL = 0.012
/** height of a box's inside floor above its base */
export const BOX_FLOOR = 0.012

/** a container you can put parts in (a weatherproof box) */
export const isBoxItem = (it: Item) => getSmart(it.thing)?.role === 'box'

/** what fits inside a box: its own size less the walls and the base */
export function boxInterior(box: Item): { w: number; d: number; h: number } {
  const s = sizeOf(box)
  return { w: Math.max(0, s.w - 2 * BOX_WALL), d: Math.max(0, s.d - 2 * BOX_WALL), h: Math.max(0, s.h - BOX_WALL) }
}

/** does a part this big fit in that box at all? (it may be turned a quarter) */
export function fitsInBox(box: Item, size: { w: number; d: number; h: number }): boolean {
  const i = boxInterior(box)
  const flat = (size.w <= i.w && size.d <= i.d) || (size.d <= i.w && size.w <= i.d)
  return flat && size.h <= i.h
}

/** the smart parts inside a box */
export const boxContents = (g: Garden, boxId: string): Item[] => g.items.filter((i) => i.parent === boxId && !!getSmart(i.thing))

/** the cells on a box's inside floor that a part this big could occupy */
function boxCells(box: Item, size: { w: number; d: number }) {
  const i = boxInterior(box)
  const sx = size.w + 0.012
  const sz = size.d + 0.012
  const cols = Math.floor(i.w / sx + 1e-6)
  const rows = Math.floor(i.d / sz + 1e-6)
  const out: { x: number; z: number; y: number }[] = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) out.push({ x: r3(-i.w / 2 + size.w / 2 + c * sx), z: r3(-i.d / 2 + size.d / 2 + r * sz), y: BOX_FLOOR })
  return out
}

/** put a part inside a box (mutates a draft); returns its new id or a plain reason */
export function addToBox(g: Garden, boxId: string, smartId: string): { id: string } | { reason: string } {
  const box = g.items.find((i) => i.id === boxId)
  const p = getSmart(smartId)
  if (!box || !p) return { reason: 'I don’t know that part.' }
  if (!isBoxItem(box)) return { reason: 'That isn’t a box.' }
  const why = whyNotHoused(box.thing, smartId)
  if (why) return { reason: why }
  if (!fitsInBox(box, p.size)) return { reason: `A ${p.name.toLowerCase()} is too big for this box.` }
  for (const cell of boxCells(box, p.size)) {
    if (taken(g, box.id, cell.x, cell.z, cell.y, p.size)) continue
    const it: Item = { id: uid('s'), thing: smartId, parent: box.id, x: cell.x, z: cell.z, y: cell.y, rot: 0 }
    g.items.push(it)
    return { id: it.id }
  }
  return { reason: `There’s no room left in the ${nameOf(box).toLowerCase()}. Take something out first.` }
}

/** stand a part on the free ground beside its box (mutates a draft); wires stay attached to the item */
export function takeOutOfBox(g: Garden, childId: string): { x: number; z: number } | { reason: string } {
  const it = g.items.find((i) => i.id === childId)
  const box = it?.parent ? g.items.find((i) => i.id === it.parent) : undefined
  if (!it || !box) return { reason: 'That isn’t inside anything.' }
  const at = worldPos(g, box)
  const spot = freeGroundNear(g, sizeOf(it), at.x, at.z, it.id)
  if (!spot) return { reason: 'There’s no free ground beside the box for it.' }
  it.parent = undefined
  it.x = spot.x
  it.z = spot.z
  it.y = undefined
  it.rot = at.rot
  return spot
}

/** a part that goes exactly where you point instead of snapping to a spot (a box) */
export const isFreePlaced = (smartId: string) => getSmart(smartId)?.mount.kind === 'ground'

/** local → world, three.js rotation about +Y */
function toWorld(px: number, pz: number, prot: number, x: number, z: number) {
  const c = Math.cos(prot)
  const s = Math.sin(prot)
  return { x: px + x * c + z * s, z: pz - x * s + z * c }
}

/** where a spot is in the world (x, z, rot; y is the spot's y) */
export function spotWorld(g: Garden, s: Spot) {
  const p = s.parent ? g.items.find((i) => i.id === s.parent) : undefined
  if (!p) return { x: s.x, y: s.y, z: s.z, rot: s.rot }
  const pw = worldPos(g, p)
  const w = toWorld(pw.x, pw.z, pw.rot, s.x, s.z)
  return { x: w.x, y: s.y, z: w.z, rot: pw.rot + s.rot }
}

/** world position of a water port on a placed smart item (for pipes) */
export function portWorld(g: Garden, it: Item, portName: string): { x: number; y: number; z: number } | undefined {
  const port = getSmart(it.thing)?.ports?.find((p) => p.name === portName)
  if (!port) return undefined
  const w = worldPos(g, it)
  const o = toWorld(w.x, w.z, w.rot, port.x, port.z)
  return { x: o.x, y: (it.y ?? 0) + port.y, z: o.z }
}

const inPlot = (g: Garden, x: number, z: number, hw: number, hd: number) => Math.abs(x) + hw <= g.size.w / 2 + 1e-6 && Math.abs(z) + hd <= g.size.d / 2 + 1e-6

/** a free patch of ground for a footprint? */
function groundFree(g: Garden, x: number, z: number, rot: number, w: number, d: number, ignore?: string) {
  const c = Math.abs(Math.cos(rot))
  const s = Math.abs(Math.sin(rot))
  const hw = (w * c + d * s) / 2
  const hd = (w * s + d * c) / 2
  if (!inPlot(g, x, z, hw, hd)) return false
  return !overlapping(g, { thing: 'smart', x, z, rot, w, d }, ignore)
}

/** children of a host that would collide with a box at local (x,z,y) */
function taken(g: Garden, hostId: string, x: number, z: number, y: number, size: { w: number; d: number; h: number }, ignore?: string) {
  return g.items.some((c) => {
    if (c.parent !== hostId || c.id === ignore || c.thing === 'plant') return false
    const cs = sizeOf(c)
    const cy = c.y ?? 0
    const xz = Math.abs(c.x - x) < (cs.w + size.w) / 2 - 0.002 && Math.abs(c.z - z) < (cs.d + size.d) / 2 - 0.002
    const yy = y < cy + cs.h && cy < y + size.h
    return xz && yy
  })
}

interface Solved {
  spots: Spot[]
  hosts: number
}

/* ------------------------------------------------------------------ rule solvers */

const FLOOR = 0.015

function inTank(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'in-tank' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    if (p.size.w + 0.02 > hs.w || p.size.d + 0.02 > hs.d) continue
    const long = hs.w >= hs.d
    const offs = isRound(h) ? [0, -hs.w * 0.22, hs.w * 0.22] : [0, -(long ? hs.w : hs.d) * 0.28, (long ? hs.w : hs.d) * 0.28]
    for (const o of offs) {
      const x = long ? o : 0
      const z = long ? 0 : o
      if (taken(g, h.id, x, z, FLOOR, p.size, ignore)) continue
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y: FLOOR, rot: 0, label: `Bottom of ${nameOf(h)}` })
    }
  }
  return { spots, hosts: hosts.length }
}

function inSolution(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'in-solution' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    const maxWater = Math.min(hs.h * 0.75, 0.6)
    if (p.size.w + 0.02 > hs.w || p.size.d + 0.02 > hs.d || p.size.h > hs.h) continue
    const cand: [number, number][] = isRound(h)
      ? [[hs.w * 0.25, 0], [-hs.w * 0.25, 0], [0, hs.w * 0.25], [0, -hs.w * 0.25]]
      : [[hs.w * 0.3, hs.d * 0.22], [-hs.w * 0.3, hs.d * 0.22], [hs.w * 0.3, -hs.d * 0.22], [-hs.w * 0.3, -hs.d * 0.22]]
    const y = Math.max(0.03, Math.min(0.05, maxWater - p.size.h))
    for (const [x, z] of cand) {
      if (taken(g, h.id, x, z, y, p.size, ignore)) continue
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y: r3(y), rot: 0, label: `In the water of ${nameOf(h)}` })
    }
  }
  return { spots, hosts: hosts.length }
}

function tankWall(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'tank-wall' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    const y = r3(Math.max(0.05, hs.h * 0.18))
    const t = p.size.d / 2 + 0.012
    const cand: [number, number, number][] = isRound(h)
      ? [0, 1, 2, 3].map((k) => [Math.sin((k * Math.PI) / 2) * (hs.w / 2 - t), Math.cos((k * Math.PI) / 2) * (hs.w / 2 - t), (k * Math.PI) / 2] as [number, number, number])
      : [
          [0, hs.d / 2 - t, 0],
          [0, -(hs.d / 2 - t), Math.PI],
          [hs.w / 2 - t, 0, Math.PI / 2],
          [-(hs.w / 2 - t), 0, -Math.PI / 2],
        ]
    for (const [x, z, rot] of cand) {
      if (taken(g, h.id, x, z, y, p.size, ignore)) continue
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y, rot, label: `Low mark on ${nameOf(h)}` })
    }
  }
  return { spots, hosts: hosts.length }
}

function tankLid(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'tank-lid' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    const y = r3(hs.h + (h.thing === 'tank' ? 0.015 : 0))
    if (taken(g, h.id, 0, 0, y, p.size, ignore)) continue
    spots.push({ parent: h.id, x: 0, z: 0, y, rot: 0, label: `Lid of ${nameOf(h)}` })
  }
  return { spots, hosts: hosts.length }
}

/** four spots around a host on bare ground (one per side), each with room for the part */
function around(g: Garden, h: Item, size: { w: number; d: number }, gap: number, ignore?: string, alongSide = true) {
  const hs = sizeOf(h)
  const round = isRound(h)
  const hw = hs.w / 2
  const hd = round ? hs.w / 2 : hs.d / 2
  const out: { x: number; z: number; rot: number }[] = []
  const hr = worldPos(g, h)
  const sides: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0]]
  for (const [sx, sz] of sides) {
    // the part's long side runs along the wall, so it stays tight to the host
    const partRot = alongSide ? (sx !== 0 ? Math.PI / 2 : 0) : 0
    const depth = alongSide ? size.d : sx !== 0 ? size.w : size.d
    const reach = (sx !== 0 ? hw : hd) + gap + depth / 2
    let found: { x: number; z: number; rot: number } | undefined
    const shifts = [0, 0.3, -0.3]
    for (const sh of shifts) {
      const along = sh * (sx !== 0 ? hd * 2 : hw * 2)
      const lx = sx * reach + (sx === 0 ? along : 0)
      const lz = sz * reach + (sz === 0 ? along : 0)
      const w = toWorld(hr.x, hr.z, hr.rot, lx, lz)
      const rot = hr.rot + partRot
      if (groundFree(g, snap(w.x, 0.01), snap(w.z, 0.01), rot, size.w, size.d, ignore)) {
        found = { x: snap(w.x, 0.01), z: snap(w.z, 0.01), rot }
        break
      }
    }
    if (found) out.push(found)
  }
  return out
}

function beside(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'beside' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts)
    for (const a of around(g, h, p.size, 0.06, ignore)) spots.push({ x: a.x, z: a.z, y: 0, rot: a.rot, label: `Beside ${nameOf(h)}` })
  return { spots, hosts: hosts.length }
}

/** the tallest grown plant (m) in a container, or in everything inside a tent */
function plantsHeight(g: Garden, h: Item): number {
  let plants = g.items.filter((i) => i.parent === h.id && i.thing === 'plant')
  if (h.thing === 'tent') {
    const hs = sizeOf(h)
    plants = g.items.filter((i) => {
      if (i.thing !== 'plant') return false
      const w = worldPos(g, i)
      const l = toWorld(0, 0, 0, w.x - h.x, w.z - h.z)
      return Math.abs(l.x) <= hs.w / 2 && Math.abs(l.z) <= hs.d / 2
    })
  }
  return plants.reduce((m, i) => Math.max(m, (getPlant(i.plantId ?? '')?.heightCm ?? 40) / 100), 0)
}

function overPlants(g: Garden, p: SmartPart, rule: Extract<MountRule, { kind: 'over-plants' }>, ignore?: string): Solved {
  const hosts = topLevel(g, rule.hosts, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    if (rule.corners) {
      // up in the corners, clear of the lights over the middle: back corners first
      const y = r3(Math.max(0.6, hs.h * 0.75))
      const cx = hs.w / 2 - p.size.w / 2 - 0.03
      const cz = hs.d / 2 - p.size.d / 2 - 0.03
      for (const [x, z] of [[cx, -cz], [-cx, -cz], [cx, cz], [-cx, cz]] as [number, number][]) {
        if (taken(g, h.id, x, z, y, p.size, ignore)) continue
        spots.push({ parent: h.id, x: r3(x), z: r3(z), y, rot: 0, label: `In the corner of ${nameOf(h)}` })
      }
      continue
    }
    const base = h.thing === 'tent' ? 0 : plantSurface(h)
    const tall = Math.max(0.15, plantsHeight(g, h))
    let y = base + tall + rule.gap
    if (h.thing === 'tent') y = Math.min(hs.h - 0.1, Math.max(0.6, y))
    y = r3(y)
    const long = hs.w >= hs.d
    const rot = long ? 0 : Math.PI / 2
    const len = long ? hs.w : hs.d
    const offs = len > 1 ? [0, -len * 0.25, len * 0.25] : [0]
    for (const o of offs) {
      const x = long ? o : 0
      const z = long ? 0 : o
      if (taken(g, h.id, x, z, y, p.size, ignore)) continue
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y, rot, label: `Above ${nameOf(h)}` })
    }
  }
  return { spots, hosts: hosts.length }
}

function inSoil(g: Garden, p: SmartPart, _rule: Extract<MountRule, { kind: 'in-soil' }>, ignore?: string): Solved {
  const hosts = topLevel(g, SOIL, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    const round = isRound(h)
    const plants = g.items.filter((i) => i.parent === h.id && i.thing === 'plant')
    const depth = 0.065 // pushed in up to the white line
    const y = r3(Math.max(hs.h > 0.1 ? 0.03 : -0.065, plantSurface(h) - depth))
    const inner = (x: number, z: number) => (round ? Math.hypot(x, z) <= hs.w / 2 - 0.04 : Math.abs(x) <= hs.w / 2 - 0.04 && Math.abs(z) <= hs.d / 2 - 0.04)
    let cand: [number, number][] = []
    // between neighbouring plants first
    for (let a = 0; a < plants.length; a++)
      for (let b = a + 1; b < plants.length; b++) {
        const pa = plants[a]
        const pb = plants[b]
        if (Math.hypot(pa.x - pb.x, pa.z - pb.z) < 0.75) cand.push([(pa.x + pb.x) / 2, (pa.z + pb.z) / 2])
      }
    cand = cand.filter(([x, z]) => plants.every((q) => Math.hypot(q.x - x, q.z - z) > 0.05))
    if (!plants.length || cand.length < 3) {
      const qx = round ? hs.w * 0.22 : hs.w / 4
      const qz = round ? hs.w * 0.22 : hs.d / 4
      cand.push(...([[qx, qz], [-qx, qz], [qx, -qz], [-qx, -qz]] as [number, number][]).filter(([x, z]) => plants.every((q) => Math.hypot(q.x - x, q.z - z) > 0.07)))
      if (round && hs.w < 0.4) cand.push([0, 0])
    }
    const seen: [number, number][] = []
    for (const [x, z] of cand.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]))) {
      if (!inner(x, z) || seen.length >= 8) continue
      if (seen.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.12)) continue
      if (taken(g, h.id, x, z, y, p.size, ignore)) continue
      seen.push([x, z])
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y, rot: 0, label: `In the soil of ${nameOf(h)}` })
    }
  }
  return { spots, hosts: hosts.length }
}

function canopy(g: Garden, p: SmartPart, _rule: Extract<MountRule, { kind: 'canopy' }>, ignore?: string): Solved {
  const hosts = topLevel(g, SOIL, ignore)
  const spots: Spot[] = []
  for (const h of hosts) {
    const hs = sizeOf(h)
    const round = isRound(h)
    const tall = plantsHeight(g, h) || 0.4
    const stake = r3(Math.min(1.2, Math.max(0.3, tall * 0.7)))
    const surface = plantSurface(h)
    const cand: [number, number][] = round
      ? [[hs.w * 0.3, hs.w * 0.3], [-hs.w * 0.3, -hs.w * 0.3]]
      : [[hs.w / 2 - 0.05, hs.d / 2 - 0.05], [-(hs.w / 2 - 0.05), hs.d / 2 - 0.05], [hs.w / 2 - 0.05, -(hs.d / 2 - 0.05)], [-(hs.w / 2 - 0.05), -(hs.d / 2 - 0.05)]]
    for (const [x, z] of cand) {
      if (taken(g, h.id, x, z, surface, { ...p.size, h: stake }, ignore)) continue
      spots.push({ parent: h.id, x: r3(x), z: r3(z), y: r3(surface), rot: 0, h: stake, label: `At plant height in ${nameOf(h)}` })
    }
    for (const a of around(g, h, { w: p.size.w, d: p.size.d }, 0.05, ignore, false).slice(0, 2))
      spots.push({ x: a.x, z: a.z, y: 0, rot: 0, h: stake, label: `On a stake beside ${nameOf(h)}` })
  }
  return { spots, hosts: hosts.length }
}

/** a loose scatter of ground points to show where a free-standing part could go */
function groundScatter(g: Garden, p: SmartPart, ignore?: string, notUnder = false): Spot[] {
  const out: Spot[] = []
  const under = notUnder ? g.items.filter((i) => !i.parent && (i.thing === 'greenhouse' || i.thing === 'tent') && i.id !== ignore) : []
  const nx = Math.max(2, Math.min(4, Math.round(g.size.w / 1.5)))
  const nz = Math.max(2, Math.min(3, Math.round(g.size.d / 1.5)))
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x = snap(-g.size.w / 2 + ((i + 0.5) * g.size.w) / nx, 0.05)
      const z = snap(-g.size.d / 2 + ((j + 0.5) * g.size.d) / nz, 0.05)
      if (!groundOk(g, p, x, z, under, ignore)) continue
      out.push({ x, z, y: 0, rot: 0, label: 'Open ground' })
    }
  return out
}

function groundOk(g: Garden, p: SmartPart, x: number, z: number, under: Item[], ignore?: string) {
  if (!groundFree(g, x, z, 0, p.size.w, p.size.d, ignore)) return false
  return !under.some((u) => {
    const s = sizeOf(u)
    return Math.abs(x - u.x) <= s.w / 2 + p.size.w / 2 && Math.abs(z - u.z) <= s.d / 2 + p.size.d / 2
  })
}

function openGround(g: Garden, p: SmartPart, _rule: Extract<MountRule, { kind: 'open-ground' }>, ignore?: string): Solved {
  if (g.kind === 'greenhouse' || g.kind === 'indoor') return { spots: [], hosts: 0 }
  return { spots: groundScatter(g, p, ignore, true), hosts: 1 }
}

/** places for a new box beside tanks and beds (or loose ground when there are none) */
function boxSpots(g: Garden, ignore?: string): Spot[] {
  const box = getSmart('enclosure')
  if (!box) return []
  const hosts = g.items.filter((i) => !i.parent && i.id !== ignore && (i.thing === 'tank' || i.thing === 'rain-barrel' || SOIL.includes(i.thing)))
  const spots: Spot[] = []
  for (const h of hosts) {
    const a = around(g, h, box.size, 0.15, ignore)[0]
    if (a) spots.push({ x: a.x, z: a.z, y: 0, rot: a.rot, box: true, label: `New box beside ${nameOf(h)}` })
  }
  if (!hosts.length) for (const s of groundScatter(g, box, ignore)) spots.push({ ...s, box: true, label: 'New box on open ground' })
  return spots
}

function dryBox(g: Garden, p: SmartPart, _rule: Extract<MountRule, { kind: 'dry-box' }>, ignore?: string): Solved {
  const boxes = topLevel(g, ['enclosure'], ignore)
  const spots: Spot[] = []
  for (const b of boxes)
    for (const cell of boxCells(b, p.size)) {
      if (taken(g, b.id, cell.x, cell.z, cell.y, p.size, ignore)) continue
      spots.push({ parent: b.id, x: cell.x, z: cell.z, y: cell.y, rot: 0, label: `Inside ${nameOf(b)}` })
    }
  if (spots.length) return { spots, hosts: boxes.length }
  return { spots: boxSpots(g, ignore), hosts: boxes.length || 1 }
}

function groundBox(g: Garden, p: SmartPart, ignore?: string): Solved {
  const hosts = g.items.filter((i) => !i.parent && i.id !== ignore && (i.thing === 'tank' || i.thing === 'rain-barrel' || SOIL.includes(i.thing)))
  const spots: Spot[] = []
  for (const h of hosts)
    for (const a of around(g, h, p.size, 0.15, ignore).slice(0, 2)) spots.push({ x: a.x, z: a.z, y: 0, rot: a.rot, label: `Beside ${nameOf(h)}` })
  if (!spots.length) spots.push(...groundScatter(g, p, ignore))
  return { spots, hosts: 1 }
}

function solve(g: Garden, p: SmartPart, ignore?: string): Solved {
  const r = p.mount
  switch (r.kind) {
    case 'in-tank':
      return inTank(g, p, r, ignore)
    case 'in-solution':
      return inSolution(g, p, r, ignore)
    case 'tank-wall':
      return tankWall(g, p, r, ignore)
    case 'tank-lid':
      return tankLid(g, p, r, ignore)
    case 'beside':
      return beside(g, p, r, ignore)
    case 'in-soil':
      return inSoil(g, p, r, ignore)
    case 'over-plants':
      return overPlants(g, p, r, ignore)
    case 'canopy':
      return canopy(g, p, r, ignore)
    case 'open-ground':
      return openGround(g, p, r, ignore)
    case 'ground':
      return groundBox(g, p, ignore)
    case 'dry-box':
      return dryBox(g, p, r, ignore)
  }
}

/* ------------------------------------------------------------------ public API */

/** every valid spot for a smart part, each with a plain-English label */
export function validSpots(g: Garden, smartId: string, ignoreItem?: string): Spot[] {
  const p = getSmart(smartId)
  return p ? solve(g, p, ignoreItem).spots : []
}

/** the reason there is nowhere to put it, in plain words */
export function whyNot(g: Garden, smartId: string, ignoreItem?: string): string {
  const p = getSmart(smartId)
  if (!p) return 'I don’t know that part.'
  const s = solve(g, p, ignoreItem)
  if (s.spots.length) return ''
  const none = (p.mount as { none: string }).none
  if (s.hosts === 0) return none
  return `There’s no free spot left for the ${p.name.toLowerCase()}. Try a bigger one or free some space.`
}

const FREE_KINDS = new Set<MountRule['kind']>(['open-ground', 'ground'])

export interface SnapOpts {
  /** the item being moved (its own space counts as free) */
  ignore?: string
  /** dragging: farther than this from any spot is "not there" (metres) */
  maxDist?: number
  /** dragging: a free-standing part only goes exactly where you point */
  strict?: boolean
  /** turn (radians) for a part that goes exactly where you point (R while placing) */
  rot?: number
}

/** the nearest valid spot to a world point, or a reason in plain words */
export function snapToSpot(g: Garden, smartId: string, x: number, z: number, opts: SnapOpts = {}): Snap {
  const p = getSmart(smartId)
  if (!p) return { ok: false, reason: 'I don’t know that part.' }

  // a box goes exactly where you point: any free patch of ground, at any angle
  if (p.mount.kind === 'ground') {
    const rot = opts.rot ?? 0
    const sx = snap(x, 0.05)
    const sz = snap(z, 0.05)
    const c = Math.abs(Math.cos(rot))
    const s = Math.abs(Math.sin(rot))
    const hw = (p.size.w * c + p.size.d * s) / 2
    const hd = (p.size.w * s + p.size.d * c) / 2
    if (!inPlot(g, sx, sz, hw, hd)) return { ok: false, reason: 'The box would stick out past the edge of the garden.' }
    const hit = overlapping(g, { thing: 'smart', x: sx, z: sz, rot, w: p.size.w, d: p.size.d }, opts.ignore)
    if (hit) return { ok: false, reason: `There’s something in the way there (the ${nameOf(hit).toLowerCase()}).` }
    return { ok: true, spot: { x: sx, z: sz, y: 0, rot, label: 'Open ground' } }
  }

  const s = solve(g, p, opts.ignore)
  if (!s.spots.length) return { ok: false, reason: whyNot(g, smartId, opts.ignore) }

  // free-standing parts go exactly where you tap, when that ground is fine
  if (FREE_KINDS.has(p.mount.kind)) {
    const sx = snap(x, 0.05)
    const sz = snap(z, 0.05)
    const under = p.mount.kind === 'open-ground' ? g.items.filter((i) => !i.parent && (i.thing === 'greenhouse' || i.thing === 'tent')) : []
    if (groundOk(g, p, sx, sz, under, opts.ignore)) return { ok: true, spot: { x: sx, z: sz, y: 0, rot: 0, label: 'Open ground' } }
    if (opts.strict) {
      const inside = under.some((u) => {
        const us = sizeOf(u)
        return Math.abs(sx - u.x) <= us.w / 2 && Math.abs(sz - u.z) <= us.d / 2
      })
      return { ok: false, reason: inside ? 'A rain sensor needs open sky, not a roof.' : 'There’s something in the way there.' }
    }
  }

  let best: Spot | undefined
  let bd = Number.POSITIVE_INFINITY
  for (const sp of s.spots) {
    const w = spotWorld(g, sp)
    const dd = Math.hypot(w.x - x, w.z - z)
    if (dd < bd) {
      bd = dd
      best = sp
    }
  }
  if (!best) return { ok: false, reason: whyNot(g, smartId, opts.ignore) }
  if (opts.maxDist !== undefined && bd > opts.maxDist) {
    const none = (p.mount as { none: string }).none
    return { ok: false, reason: `${none.split('. ')[0].replace(/\.$/, '')}. Move it over one.` }
  }
  return { ok: true, spot: best }
}

/** the items that placing `smartId` at `spot` adds (a box first when the spot asks for one) */
export function itemsFor(smartId: string, spot: Spot): Item[] {
  if (spot.box) {
    const box: Item = { id: uid('s'), thing: 'enclosure', x: spot.x, z: spot.z, rot: spot.rot }
    if (smartId === 'enclosure') return [box]
    const p = getSmart(smartId)
    const bs = getSmart('enclosure')?.size ?? { w: 0.32, d: 0.22 }
    const part: Item = {
      id: uid('s'),
      thing: smartId,
      parent: box.id,
      x: r3(-(bs.w / 2 - 0.02 - (p?.size.w ?? 0.05) / 2)),
      z: r3(-(bs.d / 2 - 0.02 - (p?.size.d ?? 0.05) / 2)),
      y: 0.012,
      rot: 0,
    }
    return [box, part]
  }
  const it: Item = { id: uid('s'), thing: smartId, x: spot.x, z: spot.z, rot: spot.rot }
  if (spot.parent) it.parent = spot.parent
  if (spot.y) it.y = spot.y
  if (spot.h) it.h = spot.h
  return [it]
}

/** convenience for kits and tests: snap to a point and add the result to a draft garden */
export function placeSmart(g: Garden, smartId: string, x: number, z: number, opts?: SnapOpts): { ok: true; items: Item[]; spot: Spot } | { ok: false; reason: string } {
  const s = snapToSpot(g, smartId, x, z, opts)
  if (!s.ok) return s
  const items = itemsFor(smartId, s.spot)
  g.items.push(...items)
  return { ok: true, items, spot: s.spot }
}

/** move an existing smart item to a spot near (x, z); returns a reason when it can't go there */
export function moveSmart(g: Garden, id: string, x: number, z: number): string | undefined {
  const it = g.items.find((i) => i.id === id)
  if (!it) return
  const s = snapToSpot(g, it.thing, x, z, { ignore: id, maxDist: 1.6, strict: true, rot: it.rot })
  if (!s.ok) return s.reason
  const sp = s.spot
  if (sp.box) {
    const box: Item = { id: uid('s'), thing: 'enclosure', x: sp.x, z: sp.z, rot: sp.rot }
    g.items.push(box)
    it.parent = box.id
    const bs = getSmart('enclosure')?.size ?? { w: 0.32, d: 0.22 }
    const ps = sizeOf(it)
    it.x = r3(-(bs.w / 2 - 0.02 - ps.w / 2))
    it.z = r3(-(bs.d / 2 - 0.02 - ps.d / 2))
    it.y = 0.012
    it.rot = 0
    it.h = undefined
    return
  }
  it.parent = sp.parent
  it.x = sp.x
  it.z = sp.z
  it.rot = sp.rot
  it.y = sp.y || undefined
  it.h = sp.h
}

/** a free patch of ground near a point for something of this size (spiral search) */
export function freeGroundNear(g: Garden, size: { w: number; d: number }, x: number, z: number, ignore?: string): { x: number; z: number } | undefined {
  for (let ring = 0; ring <= 24; ring++) {
    const r = ring * 0.2
    const steps = ring === 0 ? 1 : ring * 8
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2
      const cx = snap(x + Math.cos(a) * r, 0.05)
      const cz = snap(z + Math.sin(a) * r, 0.05)
      if (groundFree(g, cx, cz, 0, size.w, size.d, ignore)) return { x: cx, z: cz }
    }
  }
  return undefined
}
