/**
 * Moving, turning and deleting a selection (one item or many) as pure functions on a Garden draft.
 */
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { removeItem, sizeOf, snap, worldPos } from '@/lib/layout'
import { overlapping } from '@/lib/placement'
import type { Garden, Item } from '@/model/garden'
import { rootsOf, withDescendants } from './clipboard'

const r3 = (x: number) => Math.round(x * 1000) / 1000
const TAU = Math.PI * 2
export const normAngle = (a: number) => r3(((a % TAU) + TAU) % TAU)

const nameOf = (it: Item) => getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? (it.thing === 'plant' ? 'plant' : 'item')

/** world-axis-aligned box of an item's footprint */
export function footprint(g: Garden, it: Item) {
  const w = worldPos(g, it)
  const s = sizeOf(it)
  const c = Math.abs(Math.cos(w.rot))
  const si = Math.abs(Math.sin(w.rot))
  const hw = (s.w * c + s.d * si) / 2
  const hd = (s.w * si + s.d * c) / 2
  return { x0: w.x - hw, x1: w.x + hw, z0: w.z - hd, z1: w.z + hd, cx: w.x, cz: w.z }
}

/** one box around several items (undefined when empty) */
export function boundsOf(g: Garden, ids: Iterable<string>) {
  let b: { x0: number; x1: number; z0: number; z1: number } | undefined
  for (const id of ids) {
    const it = g.items.find((i) => i.id === id)
    if (!it) continue
    const f = footprint(g, it)
    b = b ? { x0: Math.min(b.x0, f.x0), x1: Math.max(b.x1, f.x1), z0: Math.min(b.z0, f.z0), z1: Math.max(b.z1, f.z1) } : f
  }
  return b && { ...b, cx: (b.x0 + b.x1) / 2, cz: (b.z0 + b.z1) / 2, w: b.x1 - b.x0, d: b.z1 - b.z0 }
}

/** the items a move or turn really applies to: top-level ones (their families come along) */
export const movableRoots = (g: Garden, ids: Iterable<string>) => rootsOf(g, ids).filter((r) => !r.parent)

/**
 * Move a selection by (dx, dz) metres. The group is kept inside the plot and refused when it would land on
 * something that is not part of the selection. Returns a plain-words reason when nothing moved.
 */
export function moveItems(g: Garden, ids: Iterable<string>, dx: number, dz: number, opts: { overlap?: boolean } = {}): { moved: number; error?: string } {
  const list = [...ids]
  const roots = movableRoots(g, list)
  if (!roots.length) {
    const inner = rootsOf(g, list)[0]
    if (!inner) return { moved: 0 }
    return { moved: 0, error: inner.thing === 'plant' ? 'Plants stay on the bed’s grid. Drag one to move it.' : 'Drag this part to another glowing spot.' }
  }
  // keep the whole group inside the plot
  const b = boundsOf(g, roots.map((r) => r.id))
  if (b) {
    const hw = g.size.w / 2
    const hd = g.size.d / 2
    if (b.x0 + dx < -hw) dx = -hw - b.x0
    if (b.x1 + dx > hw) dx = hw - b.x1
    if (b.z0 + dz < -hd) dz = -hd - b.z0
    if (b.z1 + dz > hd) dz = hd - b.z1
    if (b.w > g.size.w) dx = 0
    if (b.d > g.size.d) dz = 0
  }
  dx = r3(dx)
  dz = r3(dz)
  if (!dx && !dz) return { moved: 0, error: 'That is the edge of the garden.' }
  if (opts.overlap !== false) {
    const all = withDescendants(g, roots.map((r) => r.id))
    const rest = { ...g, items: g.items.filter((i) => !all.has(i.id)) }
    for (const r of roots) {
      const s = sizeOf(r)
      const hit = overlapping(rest, { thing: r.thing, x: r.x + dx, z: r.z + dz, rot: r.rot, w: s.w, d: s.d })
      // only complain when the move makes things worse (it was already overlapping before)
      if (hit && !overlapping(rest, { thing: r.thing, x: r.x, z: r.z, rot: r.rot, w: s.w, d: s.d })) return { moved: 0, error: `It would overlap the ${nameOf(hit).toLowerCase()}.` }
    }
  }
  for (const r of roots) {
    r.x = r3(r.x + dx)
    r.z = r3(r.z + dz)
  }
  return { moved: roots.length }
}

/** turn a selection by `delta` radians: around its own middle for one item, around the group's middle for many */
export function rotateItems(g: Garden, ids: Iterable<string>, delta: number): number {
  const list = [...ids]
  const roots = rootsOf(g, list)
  if (!roots.length) return 0
  const tops = roots.filter((r) => !r.parent)
  const around = tops.length > 1 ? boundsOf(g, tops.map((r) => r.id)) : undefined
  const c = Math.cos(delta)
  const s = Math.sin(delta)
  for (const r of roots) {
    if (around && !r.parent) {
      const ox = r.x - around.cx
      const oz = r.z - around.cz
      // three.js turns about +Y: x' = x cos + z sin, z' = -x sin + z cos
      r.x = r3(around.cx + ox * c + oz * s)
      r.z = r3(around.cz - ox * s + oz * c)
    }
    r.rot = normAngle(r.rot + delta)
  }
  return roots.length
}

/** delete the selection (families go with it; pipes and wires follow through the store's clean-up) */
export function deleteItems(g: Garden, ids: Iterable<string>): number {
  const roots = rootsOf(g, ids)
  for (const r of roots) removeItem(g, r.id)
  return roots.length
}

/** 3D arrow keys: which world axis "up" and "right" mean for the current camera */
export function cameraAxes(fx: number, fz: number): { up: [number, number]; right: [number, number] } {
  const len = Math.hypot(fx, fz) || 1
  const nx = fx / len
  const nz = fz / len
  const up: [number, number] = Math.abs(nx) > Math.abs(nz) ? [Math.sign(nx), 0] : [0, Math.sign(nz) || -1]
  // right = forward x up-axis seen from above: (x, z) -> (-z, x)
  const right: [number, number] = [-up[1] || 0, up[0] || 0]
  return { up, right: [right[0] + 0, right[1] + 0] }
}

/** how far an arrow key moves: the grid step, x10 with Shift, 1 cm with Alt */
export const nudgeStep = (e: { shiftKey?: boolean; altKey?: boolean }, grid = 0.05) => (e.altKey ? 0.01 : e.shiftKey ? grid * 10 : grid)

/** round a turn to the nearest step (radians) */
export const snapAngle = (a: number, stepDeg = 15) => normAngle(Math.round(a / ((stepDeg * Math.PI) / 180)) * ((stepDeg * Math.PI) / 180))

export { snap }
