import type { Dir } from './geom'

export interface Pt {
  x: number
  y: number
}

/** a smooth cable between two pins that leaves each pin the way it faces */
export function wirePath(a: Pt, ao: Dir, b: Pt, bo: Dir): string {
  const d = Math.hypot(a.x - b.x, a.y - b.y)
  const k = Math.min(260, Math.max(46, d * 0.45))
  return `M ${a.x} ${a.y} C ${a.x + ao.x * k} ${a.y + ao.y * k}, ${b.x + bo.x * k} ${b.y + bo.y * k}, ${b.x} ${b.y}`
}

/** the middle of the curve (for the little dot you tap) */
export function wireMid(a: Pt, ao: Dir, b: Pt, bo: Dir): Pt {
  const d = Math.hypot(a.x - b.x, a.y - b.y)
  const k = Math.min(260, Math.max(46, d * 0.45))
  const c1 = { x: a.x + ao.x * k, y: a.y + ao.y * k }
  const c2 = { x: b.x + bo.x * k, y: b.y + bo.y * k }
  return { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
}
