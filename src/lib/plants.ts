/**
 * Turning a garden into instanced plants.
 *
 * A garden row can hold thousands of plants. Drawn one mesh each that is thousands of draw
 * calls a frame, which is what made a big template freeze; drawn as one `InstancedMesh` per
 * species it is a couple of dozen. This module is the pure part: it flattens the item tree into
 * world-space plant transforms (species, place, rotation, growth scale, on-screen size) and
 * groups them by species so the scene can hand each group to one instanced mesh.
 */
import { getPlant, type Plant } from '@/catalog'
import { growthOf, growthScale } from './grow'
import { plantSurface, sizeOf, worldPos } from './layout'
import type { Garden, Item } from '@/model/garden'

export type PlantInstance = {
  /** the item id: picking, selection and the inspector all come back to this */
  id: string
  plantId: string
  x: number
  y: number
  z: number
  rot: number
  /** growth scale: 1 when fully grown */
  scale: number
  /** grown spread and height in metres, already scaled (what the camera actually sees) */
  w: number
  h: number
  /** how it is trained: 0 free, 1 vertical, 2 scrog (netted flat), 3 low-stress (bent out), 4 topped */
  train?: number
  /** how hard it has been pruned, 0..1 (three prunings is a lot) */
  prune?: number
}

const TRAIN_CODE: Record<string, number> = { vertical: 1, scrog: 2, lst: 3, topping: 4 }
function careOf(it: Item): { train: number; prune: number } {
  const t = it.params?.training
  return { train: typeof t === 'string' ? (TRAIN_CODE[t] ?? 0) : 0, prune: Math.min(1, (it.care?.pruned ?? 0) / 3) }
}

export type PlantGroup = { plantId: string; plant: Plant; plants: PlantInstance[] }

/** trees are real procedural models (see TreeModel), not one merged blob: they stay out of the field */
export function isTreePlant(plantId: string | undefined): boolean {
  const c = plantId ? getPlant(plantId)?.category : undefined
  return c === 'tree' || c === 'tree-fruit'
}

/** every `y` an item sits at, ancestors included (a box on a bench, a part in a box) */
function heightOf(byId: Map<string, Item>, it: Item): number {
  let y = it.y ?? 0
  let p = it.parent ? byId.get(it.parent) : undefined
  let guard = 0
  while (p && guard++ < 16) {
    y += p.y ?? 0
    p = p.parent ? byId.get(p.parent) : undefined
  }
  return y
}

/**
 * Every plant in the garden, in world space. `mode` matches the Now/Grown switch; while playing
 * the simulation drives the scale instead, so `grown` is right then too (see PlantField).
 *
 * `skip` hides a plant and its contents — the one being dragged has a ghost following the pointer.
 */
export function plantInstances(
  g: Garden,
  opts: { mode?: 'now' | 'grown'; now?: Date; skip?: ReadonlySet<string> } = {},
): PlantInstance[] {
  const mode = opts.mode ?? 'grown'
  const now = opts.now ?? new Date()
  const byId = new Map(g.items.map((i) => [i.id, i]))
  const out: PlantInstance[] = []

  const skipped = (it: Item) => {
    if (!opts.skip?.size) return false
    let cur: Item | undefined = it
    let guard = 0
    while (cur && guard++ < 16) {
      if (opts.skip.has(cur.id)) return true
      cur = cur.parent ? byId.get(cur.parent) : undefined
    }
    return false
  }

  for (const it of g.items) {
    if (it.thing !== 'plant' || !it.plantId) continue
    const plant = getPlant(it.plantId)
    if (!plant || isTreePlant(it.plantId)) continue
    if (skipped(it)) continue
    const scale = mode === 'grown' ? 1 : growthScale(growthOf(it.plantId, it.plantedAt, now))
    const sz = sizeOf(it)
    const size = { w: sz.w * scale, h: sz.h * scale }
    if (it.parent) {
      const parent = byId.get(it.parent)
      if (!parent) continue
      // same maths as the renderer's nested groups: the child sits at (x,z) in the parent's frame
      const p = worldPos(g, parent)
      const c = Math.cos(p.rot)
      const s = Math.sin(p.rot)
      out.push({
        id: it.id,
        plantId: it.plantId,
        x: p.x + it.x * c + it.z * s,
        z: p.z - it.x * s + it.z * c,
        y: heightOf(byId, parent) + plantSurface(parent),
        rot: p.rot + it.rot,
        scale,
        ...size,
        ...careOf(it),
      })
    } else {
      out.push({ id: it.id, plantId: it.plantId, x: it.x, z: it.z, y: it.y ?? 0, rot: it.rot, scale, ...size, ...careOf(it) })
    }
  }
  return out
}

/** one group per species, in a stable order so React keys and draw order do not shuffle */
export function groupPlants(plants: PlantInstance[]): PlantGroup[] {
  const by = new Map<string, PlantInstance[]>()
  for (const p of plants) {
    const list = by.get(p.plantId)
    if (list) list.push(p)
    else by.set(p.plantId, [p])
  }
  const out: PlantGroup[] = []
  for (const [plantId, list] of by) {
    const plant = getPlant(plantId)
    if (plant) out.push({ plantId, plant, plants: list })
  }
  out.sort((a, b) => (a.plantId < b.plantId ? -1 : a.plantId > b.plantId ? 1 : 0))
  return out
}

/* ------------------------------------------------------------------ how big it looks */

const FOV_TAN = (deg: number) => Math.tan((deg * Math.PI) / 360)

/** on-screen height, in pixels, of something `h` metres tall `distance` metres away */
export function screenHeightPx(h: number, distance: number, fovDeg: number, viewportHeight: number): number {
  if (h <= 0 || viewportHeight <= 0) return 0
  const d = Math.max(0.01, distance)
  return (h / (2 * d * FOV_TAN(fovDeg))) * viewportHeight
}

/** the same for a top-down orthographic camera, where `zoom` is pixels per metre */
export function orthoHeightPx(h: number, zoom: number): number {
  return h * zoom
}

export type CameraLike = {
  isOrthographicCamera?: boolean
  isPerspectiveCamera?: boolean
  fov?: number
  zoom?: number
  position: { x: number; y: number; z: number }
}

/**
 * The instances that are big enough on screen to deserve their own leaves, nearest first and
 * never more than `cap`. Everything else is drawn as a stand-in silhouette.
 */
export function fullDetail(
  plants: PlantInstance[],
  camera: CameraLike,
  viewportHeight: number,
  minPx: number,
  cap: number,
): Set<number> {
  const ortho = !!camera.isOrthographicCamera
  const zoom = camera.zoom ?? 1
  const fov = camera.fov ?? 45
  const { x: cx, y: cy, z: cz } = camera.position
  const scored: { i: number; px: number }[] = []
  for (let i = 0; i < plants.length; i++) {
    const p = plants[i] as PlantInstance
    // a squash is wide and short: judge the silhouette, not just the height
    const span = Math.max(p.h, p.w * 0.85)
    let px: number
    if (ortho) px = orthoHeightPx(span, zoom)
    else {
      const dx = p.x - cx
      const dy = p.y - cy
      const dz = p.z - cz
      px = screenHeightPx(span, Math.sqrt(dx * dx + dy * dy + dz * dz), fov, viewportHeight)
    }
    if (px >= minPx) scored.push({ i, px })
  }
  if (scored.length > cap) {
    scored.sort((a, b) => b.px - a.px)
    scored.length = cap
  }
  return new Set(scored.map((s) => s.i))
}
