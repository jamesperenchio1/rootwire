/**
 * Copy / paste / duplicate for the garden, as pure functions on a Garden draft.
 * A clip keeps whole families (a bed with its plants, a box with its parts) and any pipe or wire
 * whose two ends are both inside the copied set. Pasting hands out fresh ids for everything.
 */
import { getSmart } from '@/catalog/smart'
import { clampToPlot, containerAt, plantSpot, sizeOf, snap, toLocal, worldPos } from '@/lib/layout'
import { getPlant } from '@/catalog'
import { overlapping } from '@/lib/placement'
import { placeSmart } from '@/lib/mount'
import { type Garden, type Item, type Pipe, type Wire, uid } from '@/model/garden'

export interface Clip {
  /** top-level items in world coordinates, children relative to their parent (as in the garden) */
  items: Item[]
  pipes: Pipe[]
  wires: Wire[]
  /** the middle of the top-level items (where the pointer "holds" the group on paste) */
  origin: { x: number; z: number }
}

/** the ids plus everything inside them */
export function withDescendants(g: Garden, ids: Iterable<string>): Set<string> {
  const all = new Set(ids)
  let grew = true
  while (grew) {
    grew = false
    for (const i of g.items) if (i.parent && all.has(i.parent) && !all.has(i.id)) (all.add(i.id), (grew = true))
  }
  return all
}

/** selected items that have no selected ancestor (the ones that carry the rest along) */
export function rootsOf(g: Garden, ids: Iterable<string>): Item[] {
  const set = new Set(ids)
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const out: Item[] = []
  for (const id of set) {
    const it = byId.get(id)
    if (!it) continue
    let p = it.parent
    let covered = false
    while (p) {
      if (set.has(p)) {
        covered = true
        break
      }
      p = byId.get(p)?.parent
    }
    if (!covered) out.push(it)
  }
  return out
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

export function copyItems(g: Garden, ids: Iterable<string>): Clip | undefined {
  const roots = rootsOf(g, ids)
  if (!roots.length) return undefined
  const all = withDescendants(g, roots.map((r) => r.id))
  const items = g.items.filter((i) => all.has(i.id)).map((i) => clone(i) as Item)
  // world position of every root
  const rootPos = roots.map((r) => (r.parent ? worldPos(g, r) : { x: r.x, z: r.z }))
  const origin = { x: rootPos.reduce((a, p) => a + p.x, 0) / rootPos.length, z: rootPos.reduce((a, p) => a + p.z, 0) / rootPos.length }
  // a root that lives inside something that was not copied keeps its world spot, so paste can re-seat it
  for (const r of roots) {
    if (!r.parent) continue
    const c = items.find((i) => i.id === r.id) as Item
    const w = worldPos(g, r)
    c.x = w.x
    c.z = w.z
    c.rot = w.rot
    c.parent = undefined
    c.y = r.y
    ;(c as Item & { _orphan?: string })._orphan = r.parent
  }
  // pipes and wires with both ends inside the copied set (pipes may hang off other copied pipes)
  const pipeIds = new Set<string>()
  const endIn = (e: { item?: string }) => !!e.item && (all.has(e.item) || pipeIds.has(e.item))
  let grew = true
  while (grew) {
    grew = false
    for (const p of g.pipes) if (!pipeIds.has(p.id) && endIn(p.from) && endIn(p.to)) (pipeIds.add(p.id), (grew = true))
  }
  const pipes = g.pipes.filter((p) => pipeIds.has(p.id)).map((p) => clone(p) as Pipe)
  const wires = g.wires.filter((w) => all.has(w.from.item) && all.has(w.to.item)).map((w) => clone(w) as Wire)
  return { items, pipes, wires, origin }
}

/** the plant spot at (x, z) in a bed, or the nearest free one when that is taken */
export function freePlantSpot(g: Garden, box: Item, plantId: string, x: number, z: number): { x: number; z: number } | { error: string } {
  const first = plantSpot(g, box, plantId, x, z)
  if (!('error' in first)) return first
  const sp = Math.max(0.05, (getPlant(plantId)?.spacingCm ?? 30) / 100)
  const { w, d } = sizeOf(box)
  let best: { x: number; z: number } | undefined
  let bd = Number.POSITIVE_INFINITY
  for (let lx = -w / 2; lx <= w / 2 + 1e-6; lx += sp)
    for (let lz = -d / 2; lz <= d / 2 + 1e-6; lz += sp) {
      const s = plantSpot(g, box, plantId, lx, lz)
      if ('error' in s) continue
      const dist = Math.hypot(s.x - x, s.z - z)
      if (dist < bd) (bd = dist), (best = s)
    }
  return best ?? { error: first.error }
}

export interface PasteResult {
  /** the new top-level items (and their plants) */
  ids: string[]
  roots: string[]
  error?: string
}

const rootsOfClip = (clip: Clip) => {
  const ids = new Set(clip.items.map((i) => i.id))
  return clip.items.filter((i) => !i.parent || !ids.has(i.parent))
}

/**
 * Paste a clip so its middle lands at (x, z). Mutates the draft. Plants that were copied without their bed go
 * into the bed or pot under the pointer; smart parts copied alone go to the nearest valid spot.
 */
export function pasteClip(g: Garden, clip: Clip, x: number, z: number): PasteResult {
  const dx = x - clip.origin.x
  const dz = z - clip.origin.z
  const map = new Map<string, string>()
  for (const it of clip.items) map.set(it.id, uid(it.id.replace(/[^a-z]/gi, '').charAt(0) || 'i'))
  const fittingMap = new Map<string, string>()
  const roots = rootsOfClip(clip)
  const added: Item[] = []
  let error: string | undefined

  // the whole group must stay in the plot: shift it back if it would stick out
  let sx = dx
  let sz = dz
  const top = roots.filter((r) => !(r as Item & { _orphan?: string })._orphan && r.thing !== 'plant')
  if (top.length) {
    let x0 = Number.POSITIVE_INFINITY
    let x1 = Number.NEGATIVE_INFINITY
    let z0 = Number.POSITIVE_INFINITY
    let z1 = Number.NEGATIVE_INFINITY
    for (const r of top) {
      const s = sizeOf(r)
      const c = Math.abs(Math.cos(r.rot))
      const si = Math.abs(Math.sin(r.rot))
      const hw = (s.w * c + s.d * si) / 2
      const hd = (s.w * si + s.d * c) / 2
      x0 = Math.min(x0, r.x + dx - hw)
      x1 = Math.max(x1, r.x + dx + hw)
      z0 = Math.min(z0, r.z + dz - hd)
      z1 = Math.max(z1, r.z + dz + hd)
    }
    const hw = g.size.w / 2
    const hd = g.size.d / 2
    if (x1 - x0 <= g.size.w) sx += Math.max(0, -hw - x0) - Math.max(0, x1 - hw)
    if (z1 - z0 <= g.size.d) sz += Math.max(0, -hd - z0) - Math.max(0, z1 - hd)
  }

  for (const it of clip.items) {
    const orphan = (it as Item & { _orphan?: string })._orphan
    const copy = clone(it) as Item & { _orphan?: string }
    copy._orphan = undefined
    delete copy._orphan
    copy.id = map.get(it.id) as string
    if (copy.parent && map.has(copy.parent)) {
      copy.parent = map.get(copy.parent)
      added.push(copy)
      continue
    }
    // a root
    copy.parent = undefined
    if (it.thing === 'plant' && orphan !== undefined) {
      const box = containerAt(g, x + (it.x - clip.origin.x), z + (it.z - clip.origin.z)) ?? containerAt(g, x, z)
      if (!box) {
        error = 'Paste plants onto a bed or pot.'
        continue
      }
      const l = toLocal(g, box, x + (it.x - clip.origin.x), z + (it.z - clip.origin.z))
      const spot = freePlantSpot({ ...g, items: [...g.items, ...added] }, box, it.plantId ?? '', l.x, l.z)
      if ('error' in spot) {
        error = spot.error
        continue
      }
      copy.parent = box.id
      copy.x = spot.x
      copy.z = spot.z
      copy.rot = Math.random() * Math.PI * 2
      added.push(copy)
      continue
    }
    if (getSmart(it.thing) && orphan !== undefined) {
      const r = placeSmart({ ...g, items: [...g.items, ...added] }, it.thing, x + (it.x - clip.origin.x), z + (it.z - clip.origin.z))
      if (!r.ok) {
        error = r.reason
        continue
      }
      // placeSmart pushed into a throwaway copy; redo it on the real draft so ids stay ours
      for (const n of r.items) {
        const real = n.id === r.items[r.items.length - 1].id ? { ...n, id: copy.id, label: it.label, params: it.params } : n
        added.push(real as Item)
      }
      continue
    }
    copy.x = it.x + sx
    copy.z = it.z + sz
    if (!it.parent || orphan === undefined) {
      const c = copy as Item
      clampToPlot(g, c)
      copy.x = c.x
      copy.z = c.z
    }
    added.push(copy)
  }
  g.items.push(...added)

  const idOf = (id: string | undefined) => (id ? (map.get(id) ?? pipeMap.get(id) ?? id) : id)
  const pipeMap = new Map<string, string>()
  for (const p of clip.pipes) pipeMap.set(p.id, uid('w'))
  for (const p of clip.pipes) for (const f of p.fittings) fittingMap.set(f.id, uid('f'))
  const copied = new Set(added.map((i) => i.id))
  for (const p of clip.pipes) {
    const q = clone(p) as Pipe
    q.id = pipeMap.get(p.id) as string
    for (const e of [q.from, q.to]) {
      const wasPipe = !!e.item && pipeMap.has(e.item)
      e.item = idOf(e.item)
      if (wasPipe && e.port) e.port = fittingMap.get(e.port) ?? e.port
      e.x += sx
      e.z += sz
    }
    q.bends = q.bends.map((b) => ({ ...b, x: b.x + sx, z: b.z + sz }))
    q.fittings = q.fittings.map((f) => ({ ...f, id: fittingMap.get(f.id) as string }))
    // an end that points at an item that did not make it (orphan re-seated) is dropped
    for (const e of [q.from, q.to]) if (e.item && !copied.has(e.item) && !g.pipes.some((o) => o.id === e.item) && !pipeMap.has(p.id)) e.item = undefined
    g.pipes.push(q)
  }
  for (const w of clip.wires) {
    if (!copied.has(map.get(w.from.item) as string) || !copied.has(map.get(w.to.item) as string)) continue
    g.wires.push({ ...clone(w), id: uid('w'), from: { ...w.from, item: map.get(w.from.item) as string }, to: { ...w.to, item: map.get(w.to.item) as string } })
  }
  const rootIds = roots.map((r) => map.get(r.id) as string).filter((id) => copied.has(id))
  return { ids: [...copied], roots: rootIds, error: rootIds.length ? undefined : error }
}

/**
 * Duplicate: paste next to the original. Tries a few offsets (to the right, below, ...) and takes the first
 * where the copy does not sit on top of something else.
 */
export function duplicateItems(g: Garden, ids: Iterable<string>): PasteResult | undefined {
  const clip = copyItems(g, ids)
  if (!clip) return undefined
  const roots = rootsOfClip(clip)
  // plants and parts that live inside something: copy beside the original (inside the same bed when it has room)
  const inner = roots.some((r) => r.thing === 'plant' || !!getSmart(r.thing))
  if (inner) return pasteClip(g, clip, clip.origin.x + 0.3, clip.origin.z + 0.3)
  let w = 0.5
  let d = 0.5
  for (const r of roots) {
    const s = sizeOf(r)
    w = Math.max(w, s.w)
    d = Math.max(d, s.d)
  }
  const step = Math.max(0.5, snap(w + 0.1, 0.1))
  const tries: [number, number][] = [
    [step, 0],
    [0, snap(d + 0.1, 0.1)],
    [-step, 0],
    [0, -snap(d + 0.1, 0.1)],
    [step, snap(d + 0.1, 0.1)],
    [-step, snap(d + 0.1, 0.1)],
    [step, -snap(d + 0.1, 0.1)],
    [-step, -snap(d + 0.1, 0.1)],
  ]
  const ok = (ox: number, oz: number) => {
    for (const r of roots) {
      const s = sizeOf(r)
      const cx = r.x + ox
      const cz = r.z + oz
      if (Math.abs(cx) > g.size.w / 2 || Math.abs(cz) > g.size.d / 2) return false
      if (overlapping(g, { thing: r.thing, x: cx, z: cz, rot: r.rot, w: s.w, d: s.d }, undefined)) return false
    }
    return true
  }
  const pick = tries.find(([ox, oz]) => ok(ox, oz)) ?? [0.5, 0.5]
  return pasteClip(g, clip, clip.origin.x + pick[0], clip.origin.z + pick[1])
}
