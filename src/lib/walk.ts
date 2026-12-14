'use client'
/**
 * Walking the garden at eye level, and looking closely at one thing.
 *
 * Everything here is plain numbers: no DOM, no three, no React. The 3D layer (`components/scene/PovRig.tsx`) turns the
 * pose into a camera and feeds keystrokes in; the HUD reads the store. That keeps the interesting parts testable, and
 * means the first-person camera can never disagree with where the simulation thinks the garden is.
 *
 * The pose is the eye: `yaw` turns about +Y (0 looks along -z, the way the plot is laid out), `pitch` is clamped
 * short of straight up/down. Movement is in the horizontal plane so looking up does not slow you down.
 */
import { create } from 'zustand'
import { useCloseUp } from './closeup'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import type { ItemState } from '@/engine/types'
import { plantSurface, sizeOf, worldPos } from './layout'
import type { Garden, Item } from '@/model/garden'
import { fmtFlow, fmtTemp, fmtVol } from './units'

/** eye height, metres (a tall adult; everything in the garden is drawn to real size) */
export const EYE = 1.62
/** walking and running speed, metres per second */
export const WALK_MS = 1.4
export const RUN_MS = 3.2
/** climbing speed for Q/E and Space/Ctrl */
export const CLIMB_MS = 1.1
/** never quite straight up or down: the view would flip */
export const PITCH_MAX = (85 * Math.PI) / 180
/** how wide you are, so you stop at a wall instead of inside it */
export const BODY_R = 0.16
/** keep this far inside the plot edge */
export const INSET = 0.25
/** anything lower than this can be stepped over (an in-ground row, a path, a low bed frame) */
export const STEP_OVER = 0.35
/** the eye never goes below this, or above that */
export const LOW = 0.35
export const HIGH = 6
/** how far the eye drops when you crouch, metres */
export const CROUCH_M = 0.6
/** falling and standing back up, metres per second */
export const FALL_MS = 5
export const STAND_MS = 2.5
/** how close to a ladder's rungs you have to be to hold on, metres */
export const LADDER_REACH = 0.45

/** how far from a ladder's rungs you can be and still climb it, and how high it takes you (its top, then the eye above) */
export function ladderAt(g: Garden, x: number, z: number): { id: string; top: number } | undefined {
  for (const it of g.items) {
    if (it.thing !== 'ladder') continue
    const b = boxOf(g, it)
    if (inBox(b, x, z, LADDER_REACH)) return { id: it.id, top: b.y1 + 0.35 }
  }
  return undefined
}

/** how far you can aim at something with E */
export const REACH = 6

export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number }
export type Point = { x: number; z: number }
export type Vec3 = { x: number; y: number; z: number }

/** where an orbit camera was when a walk started, so it can go back exactly */
export type CameraRestore = { pos: [number, number, number]; target: [number, number, number]; zoom?: number; fov?: number }

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** -π..π */
export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2)
  return (t < 0 ? t + Math.PI * 2 : t) - Math.PI
}

/* ------------------------------------------------------------------ where things are */

/** the plot, inset a little so the eye never hangs over the edge */
export function plotBounds(g: Pick<Garden, 'size'>, inset = INSET) {
  const hw = Math.max(0, g.size.w / 2 - inset)
  const hd = Math.max(0, g.size.d / 2 - inset)
  return { x0: -hw, x1: hw, z0: -hd, z1: hd }
}

/**
 * The world height an item's own origin sits at. A plant is drawn on its bed's soil, a smart part at its own `y`;
 * both inside their parent's frame, which may itself be nested (a sensor inside a box inside a tank).
 */
export function baseOf(g: Garden, it: Item): number {
  if (!it.parent) return it.y ?? 0
  const p = g.items.find((i) => i.id === it.parent)
  if (!p) return it.y ?? 0
  return baseOf(g, p) + (it.thing === 'plant' ? plantSurface(p) : (it.y ?? 0))
}

/** the box an item takes up in the world: centre, turn, footprint, and how far it reaches up */
export type Box = { cx: number; cz: number; rot: number; w: number; d: number; y0: number; y1: number }

export function boxOf(g: Garden, it: Item): Box {
  const { w, d, h } = sizeOf(it)
  const wp = worldPos(g, it)
  const y0 = baseOf(g, it)
  return { cx: wp.x, cz: wp.z, rot: wp.rot, w, d, y0, y1: y0 + Math.max(h, 0.02) }
}

/** is a point on the ground inside the box (in the item's own frame, so a turned bed is still a rectangle) */
export function inBox(b: Box, x: number, z: number, pad = 0): boolean {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  const dx = x - b.cx
  const dz = z - b.cz
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  return Math.abs(lx) <= b.w / 2 + pad && Math.abs(lz) <= b.d / 2 + pad
}

/** the item you would walk into at this spot, if any */
export function blockerAt(g: Garden, x: number, z: number, pad = BODY_R): Item | undefined {
  for (const it of g.items) {
    // children are inside something that already blocks (a plant is not a wall, and never holds you up)
    if (it.parent || it.thing === 'plant' || it.thing === 'ladder') continue
    const b = boxOf(g, it)
    if (b.y1 <= STEP_OVER) continue // low enough to step over: a row, a path, a bed frame
    if (b.y0 >= EYE) continue // something overhead you walk under
    if (inBox(b, x, z, pad)) return it
  }
  return undefined
}

/** everything belonging to an item (itself and its contents), as one upright box — what a close-up has to frame */
export type Bounds = { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; cx: number; cz: number; w: number; d: number; h: number }

export function boundsOf(g: Garden, id: string): Bounds | undefined {
  if (!g.items.some((i) => i.id === id)) return undefined
  const ids = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const c of g.items) {
      if (c.parent && ids.has(c.parent) && !ids.has(c.id)) {
        ids.add(c.id)
        grew = true
      }
    }
  }
  let x0 = Number.POSITIVE_INFINITY
  let x1 = Number.NEGATIVE_INFINITY
  let z0 = Number.POSITIVE_INFINITY
  let z1 = Number.NEGATIVE_INFINITY
  let y0 = Number.POSITIVE_INFINITY
  let y1 = Number.NEGATIVE_INFINITY
  for (const c of g.items) {
    if (!ids.has(c.id)) continue
    const b = boxOf(g, c)
    const hw = (Math.abs(Math.cos(b.rot)) * b.w + Math.abs(Math.sin(b.rot)) * b.d) / 2
    const hd = (Math.abs(Math.sin(b.rot)) * b.w + Math.abs(Math.cos(b.rot)) * b.d) / 2
    x0 = Math.min(x0, b.cx - hw)
    x1 = Math.max(x1, b.cx + hw)
    z0 = Math.min(z0, b.cz - hd)
    z1 = Math.max(z1, b.cz + hd)
    y0 = Math.min(y0, b.y0)
    y1 = Math.max(y1, b.y1)
  }
  return { x0, x1, z0, z1, y0, y1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: y1 - y0 }
}

/* ------------------------------------------------------------------ the eye */

/** the unit vector the eye is looking along */
export function lookDir(pose: Pose): Vec3 {
  const cp = Math.cos(pose.pitch)
  return { x: -Math.sin(pose.yaw) * cp, y: Math.sin(pose.pitch), z: -Math.cos(pose.yaw) * cp }
}

/** the pose that stands at `eye` looking at `look` */
export function poseToward(eye: Vec3, look: Vec3): Pose {
  const dx = look.x - eye.x
  const dy = look.y - eye.y
  const dz = look.z - eye.z
  return { x: eye.x, y: eye.y, z: eye.z, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
}

export type WalkInput = {
  /** -1..1, forward when positive */
  fwd?: number
  /** -1..1, right when positive */
  side?: number
  /** -1..1, up when positive */
  up?: number
  /** look delta for this frame, radians: +x turns right, +y looks down */
  lookX?: number
  lookY?: number
  run?: boolean
  /** hold to crouch: the eye drops to about a metre */
  crouch?: boolean
  /** walk through things (the plot edge still holds) */
  noclip?: boolean
}

/**
 * One step of walking. Turns by the look delta (pitch clamped), moves in the plane the eye faces, keeps the eye inside
 * the plot and slides along anything too tall to step over instead of stopping dead. When the eye is already inside
 * something (the garden was edited under you, or you walked in through a wall) it lets you walk out rather than
 * freezing in place.
 */
export function stepPose(pose: Pose, input: WalkInput, dt: number, g?: Garden): Pose {
  const t = clamp(dt, 0, 0.1)
  const yaw = wrapAngle(pose.yaw - (input.lookX ?? 0))
  const pitch = clamp(pose.pitch - (input.lookY ?? 0), -PITCH_MAX, PITCH_MAX)
  const fwd = clamp(input.fwd ?? 0, -1, 1)
  const side = clamp(input.side ?? 0, -1, 1)
  const up = clamp(input.up ?? 0, -1, 1)
  const speed = input.run ? RUN_MS : WALK_MS
  let x = pose.x
  let z = pose.z
  // vertical: you climb only on a ladder, and fall (or stand up from a crouch) toward the ground when you are not on one
  const groundY = input.crouch ? EYE - CROUCH_M : EYE
  const lad = g && !input.noclip ? ladderAt(g, pose.x, pose.z) : undefined
  let y: number
  if (input.noclip) y = clamp(pose.y + up * CLIMB_MS * t, LOW, HIGH)
  else if (lad) {
    // on the ladder: forward or up climbs, back or down comes down, no input holds you where you are
    const climb = clamp(up + fwd, -1, 1)
    y = clamp(pose.y + climb * CLIMB_MS * t, groundY, lad.top)
  } else if (pose.y > groundY) y = Math.max(groundY, pose.y - FALL_MS * t)
  else y = Math.min(groundY, pose.y + STAND_MS * t)
  const walkFwd = lad && Math.abs(fwd) > 0 ? 0 : fwd
  if (walkFwd || side) {
    const len = Math.hypot(walkFwd, side)
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const rx = Math.cos(yaw)
    const rz = -Math.sin(yaw)
    const d = speed * t
    x += ((fx * walkFwd + rx * side) / len) * d
    z += ((fz * walkFwd + rz * side) / len) * d
  }
  if (g) {
    const b = plotBounds(g)
    x = clamp(x, b.x0, b.x1)
    z = clamp(z, b.z0, b.z1)
    if (!input.noclip && !blockerAt(g, pose.x, pose.z)) {
      if (blockerAt(g, x, z)) {
        // slide: keep whichever axis is still free, so walking along a bed works
        if (!blockerAt(g, x, pose.z)) z = pose.z
        else if (!blockerAt(g, pose.x, z)) x = pose.x
        else {
          x = pose.x
          z = pose.z
        }
      }
    }
  }
  return { x, y, z, yaw, pitch }
}

/**
 * Where you start walking: near where the camera was, pulled inside the plot and facing the middle — but never with your
 * face inside a fence, a tank or a tree, which would open the walk looking at leaves or a wall.
 */
export function entryPose(g: Garden, from?: Point): Pose {
  const b = plotBounds(g)
  const cx = (b.x0 + b.x1) / 2
  const cz = (b.z0 + b.z1) / 2
  const want = { x: clamp(from?.x ?? cx, b.x0, b.x1), z: clamp(from?.z ?? b.z1, b.z0, b.z1) }
  if (Math.hypot(want.x - cx, want.z - cz) < 0.3) want.z = b.z1 // not on the exact middle
  const { x, z } = clearStand(g, want, b)
  const dx = cx - x
  const dz = cz - z
  return { x, y: EYE, z, yaw: Math.hypot(dx, dz) < 1e-3 ? 0 : Math.atan2(-dx, -dz), pitch: 0 }
}

/**
 * The wanted spot when you can stand there with a view; otherwise the nearest spot that isn't inside something taller
 * than you can step over and doesn't have a tree or a wall right in front of your nose.
 */
function clearStand(g: Garden, want: Point, b: { x0: number; x1: number; z0: number; z1: number }): Point {
  const clutter = (x: number, z: number) => {
    let n = blockerAt(g, x, z) ? 12 : 0
    for (const it of g.items) {
      if (it.parent) continue
      const o = boxOf(g, it)
      if (o.y1 - o.y0 < 1) continue // knee-high: you can see over it
      if (Math.hypot(o.cx - x, o.cz - z) - Math.max(o.w, o.d) / 2 < 1.6) n += 1
    }
    return n
  }
  let best = want
  let bestScore = clutter(want.x, want.z) * 4
  if (bestScore === 0) return best
  for (let r = 0.6; r <= 8; r += 0.6) {
    for (let a = 0; a < 16; a++) {
      const t = (a / 16) * Math.PI * 2
      const x = clamp(want.x + Math.cos(t) * r, b.x0, b.x1)
      const z = clamp(want.z + Math.sin(t) * r, b.z0, b.z1)
      const score = clutter(x, z) * 4 + r * 0.35
      if (score < bestScore) {
        bestScore = score
        best = { x, z }
      }
    }
    if (bestScore < r * 0.35 + 0.01) break // nothing in the way any more
  }
  return best
}

/* ------------------------------------------------------------------ looking closely */

export type Shot = { eye: Vec3; look: Vec3 }

/**
 * "Look closer": a top-down view of one item. The eye sits straight above the item and everything inside it (plants on
 * a bed, the pump and float in a barrel), looking straight down, high enough that the whole footprint fits the lens
 * with a margin. Nothing is hidden or simplified for it: it is the same scene as the planning view, from overhead.
 * The screen's "up" points away from where the viewer was (`from`), so the item keeps its bearings. `fov` is the
 * vertical lens in degrees and `aspect` is width over height.
 */
export function focusShot(g: Garden, id: string, from?: Point, lens: { fov?: number; aspect?: number } = {}): Shot | undefined {
  const b = boundsOf(g, id)
  if (!b) return undefined
  let ax = 0
  let az = 1
  if (from) {
    const dx = from.x - b.cx
    const dz = from.z - b.cz
    const l = Math.hypot(dx, dz)
    if (l > 1e-3) {
      ax = dx / l
      az = dz / l
    }
  }
  // screen up is (-ax, -az): how far the footprint reaches along it and across it
  const hv = (b.w / 2) * Math.abs(ax) + (b.d / 2) * Math.abs(az)
  const hh = (b.w / 2) * Math.abs(az) + (b.d / 2) * Math.abs(ax)
  const t = Math.tan(((lens.fov ?? 45) * Math.PI) / 360)
  const aspect = Math.max(lens.aspect ?? 1.6, 0.2)
  const fit = Math.max(hv / t, hh / (t * aspect), 0.1) * 1.2
  const look = { x: b.cx, y: b.y1, z: b.cz }
  // a hair off the vertical keeps the heading defined (and OrbitControls happy)
  const eps = 0.001
  return { eye: { x: b.cx + ax * eps, y: b.y1 + clamp(fit, 0.6, 40), z: b.cz + az * eps }, look }
}

/** how the orbiting close-up is looking at the thing */
export type InspectAngle = 'angle' | 'top' | 'front' | 'side'

/**
 * "Inspect": an orbit close-up of one item. The camera orbits a point inside the item (OrbitControls does the
 * turning and zooming), starting from a three-quarter view from the side you were looking from, close enough that the
 * item fills the screen. `reach` is how far out you can zoom before the item gets small again.
 */
export function inspectShot(
  g: Garden,
  id: string,
  from?: Point,
  lens: { fov?: number; aspect?: number } = {},
  angle: InspectAngle = 'angle',
): (Shot & { reach: number; near: number }) | undefined {
  const b = boundsOf(g, id)
  if (!b) return undefined
  let ax = 0
  let az = 1
  if (from) {
    const dx = from.x - b.cx
    const dz = from.z - b.cz
    const l = Math.hypot(dx, dz)
    if (l > 1e-3) {
      ax = dx / l
      az = dz / l
    }
  }
  if (angle === 'front') {
    ax = 0
    az = 1
  } else if (angle === 'side') {
    ax = 1
    az = 0
  }
  const radius = Math.max(Math.hypot(b.w, b.d, b.h) / 2, 0.12)
  const t = Math.tan(((lens.fov ?? 45) * Math.PI) / 360)
  const aspect = Math.max(lens.aspect ?? 1.6, 0.2)
  const fit = (radius / Math.min(t, t * aspect)) * 1.05 + 0.08
  const elev = angle === 'top' ? Math.PI / 2 - 0.001 : angle === 'angle' ? 0.62 : 0.12
  const dist = clamp(fit, 0.35, 60)
  const look = { x: b.cx, y: b.y0 + Math.max(b.h, 0.04) * 0.5, z: b.cz }
  const horiz = Math.cos(elev) * dist
  const eps = angle === 'top' ? 0.001 : 0
  return {
    eye: { x: look.x + ax * horiz + (angle === 'top' ? ax * eps : 0), y: Math.max(look.y + Math.sin(elev) * dist, 0.06), z: look.z + az * horiz + (angle === 'top' ? az * eps : 0) },
    look,
    reach: dist * 3,
    near: clamp(radius * 0.02, 0.01, 0.05),
  }
}

/** what is inside an item (its direct contents), for the inspector's parts list */
export function partsOf(g: Garden, id: string): Item[] {
  return g.items.filter((c) => c.parent === id)
}

/** the item the eye is aimed at: the first box the ray enters, preferring what is inside another thing */
export function pickAtEye(g: Garden, pose: Pose, opts: { maxDist?: number; step?: number } = {}): string | undefined {
  const dir = lookDir(pose)
  const max = opts.maxDist ?? REACH
  const step = opts.step ?? 0.05
  const volumes = new Map<string, number>()
  for (const it of g.items) {
    const { w, d, h } = sizeOf(it)
    volumes.set(it.id, Math.max(w, 0.02) * Math.max(d, 0.02) * Math.max(h, 0.02))
  }
  for (let t = 0.12; t <= max; t += step) {
    const x = pose.x + dir.x * t
    const y = pose.y + dir.y * t
    const z = pose.z + dir.z * t
    if (y < -0.1) return undefined // aimed at the ground: nothing out there
    let best: string | undefined
    let bestVol = Number.POSITIVE_INFINITY
    for (const it of g.items) {
      const b = boxOf(g, it)
      if (y < b.y0 - 0.02 || y > b.y1 + 0.02) continue
      if (!inBox(b, x, z)) continue
      const vol = volumes.get(it.id) ?? 1
      if (vol < bestVol) {
        bestVol = vol
        best = it.id
      }
    }
    if (best) return best
    // the eye is in the ground plane and nothing was hit: keep going out to the reach
  }
  return undefined
}

/* ------------------------------------------------------------------ what to say about it */

/** the name to show for an item (its own label, else the catalogue's) */
export function labelFor(it: Item): string {
  if (it.label) return it.label
  if (it.thing === 'plant') return getPlant(it.plantId ?? '')?.common ?? 'Plant'
  return getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? it.thing
}

export type Reading = { label: string; value: string }

const fmtNum = (v: number, digits = 1) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(digits))

/** the live numbers for one thing, in the words the caption strip uses. Only what the snapshot carries. */
export function readingsFor(it: Item, s?: ItemState): Reading[] {
  if (!s) return []
  const pct = (v: number) => `${Math.round(v)}%`
  const out: Reading[] = []
  if (s.moisture !== undefined) out.push({ label: it.thing === 'plant' ? 'Soil' : 'Moisture', value: pct(s.moisture) })
  if (s.level !== undefined) out.push({ label: 'Water level', value: pct(s.level * 100) })
  if (s.waterL !== undefined) out.push({ label: 'In the soil', value: fmtVol(s.waterL) })
  if (s.volumeL !== undefined) out.push({ label: 'In the tank', value: fmtVol(s.volumeL) })
  if (s.flowLpm !== undefined) out.push({ label: 'Flow', value: fmtFlow(s.flowLpm) })
  if (s.ec !== undefined) out.push({ label: 'EC', value: `${s.ec.toFixed(2)} mS` })
  if (s.ph !== undefined) out.push({ label: 'pH', value: s.ph.toFixed(1) })
  if (s.tempC !== undefined) out.push({ label: 'Temp', value: fmtTemp(s.tempC) })
  if (s.ppfd !== undefined) out.push({ label: 'Light', value: `${Math.round(s.ppfd)} PPFD` })
  if (s.on !== undefined) out.push({ label: 'Power', value: s.on ? (s.duty !== undefined && s.duty < 0.995 ? pct(s.duty * 100) : 'On') : 'Off' })
  if (s.pins) {
    const high = Object.values(s.pins).filter((v) => v > 0.01).length
    if (high) out.push({ label: 'Pins', value: `${high} high` })
  }
  if (s.value !== undefined) out.push({ label: 'Reading', value: `${fmtNum(s.value)}${s.unit ? ` ${s.unit}` : ''}` })
  if (s.status && s.status !== 'ok') out.push({ label: 'Sensor', value: s.status })
  if (s.problem) out.push({ label: 'Problem', value: s.problem })
  if (s.health !== undefined) out.push({ label: 'Health', value: pct(s.health * 100) })
  if (s.stage) out.push({ label: 'Stage', value: s.stage })
  if (s.puddleL !== undefined && s.puddleL > 0.05) out.push({ label: 'Puddle', value: fmtVol(s.puddleL, undefined, 2) })
  return out
}

/* ------------------------------------------------------------------ the store */

export type WalkStore = {
  /** first person is on */
  on: boolean
  pose: Pose
  /** the orbit camera to put back when the walk ends */
  restore?: CameraRestore
  /** walk through things */
  noclip: boolean
  /** the item being examined up close (the camera and the models both read this) */
  focus?: string
  /** where the eye stood when the close-up started */
  back?: Pose
  /** the mouse is captured, so moving it looks around */
  locked: boolean
  /** what the crosshair is on right now */
  hover?: string
  /** where the left-thumb joystick was put down and how far it is pulled, in page pixels (for the HUD to draw) */
  stick?: { x: number; y: number; dx: number; dy: number }
  /** on-screen buttons currently held: -1..1 each (forward, strafe right, turn right, look down) */
  pad: { fwd: number; side: number; turn: number; tilt: number }
  setPad: (p: Partial<{ fwd: number; side: number; turn: number; tilt: number }>) => void
  enter: (fromCamera?: CameraRestore) => void
  leave: () => void
  toggle: (fromCamera?: CameraRestore) => void
  setPose: (pose: Pose) => void
  step: (input: WalkInput, dt: number, g?: Garden) => Pose
  setNoclip: (on: boolean) => void
  setLocked: (locked: boolean) => void
  setHover: (id?: string) => void
  setStick: (stick?: { x: number; y: number; dx: number; dy: number }) => void
  /** frame this item close up, or `undefined` to step back to where you were */
  focusOn: (id?: string) => void
  /** which side the orbit close-up should show (changing it re-frames the shot) */
  angle: InspectAngle
  setAngle: (a: InspectAngle) => void
}

export const useWalk = create<WalkStore>((set, get) => ({
  on: false,
  pose: { x: 0, y: EYE, z: 0, yaw: 0, pitch: 0 },
  noclip: false,
  locked: false,
  pad: { fwd: 0, side: 0, turn: 0, tilt: 0 },
  setPad: (p) => set((st) => ({ pad: { ...st.pad, ...p } })),
  enter: (fromCamera) => set({ on: true, restore: fromCamera ?? undefined, focus: undefined, back: undefined, locked: false }),
  // the camera to go back to belongs to one walk: a later walk captures its own
  leave: () => set({ on: false, restore: undefined, focus: undefined, back: undefined, locked: false, hover: undefined, stick: undefined, pad: { fwd: 0, side: 0, turn: 0, tilt: 0 } }),
  toggle: (fromCamera) => (get().on ? get().leave() : get().enter(fromCamera)),
  setPose: (pose) => set({ pose }),
  step: (input, dt, g) => {
    const pose = stepPose(get().pose, input, dt, g)
    set({ pose })
    return pose
  },
  setNoclip: (noclip) => set({ noclip }),
  setLocked: (locked) => set({ locked }),
  setHover: (hover) => {
    if (get().hover !== hover) set({ hover })
  },
  setStick: (stick) => set({ stick }),
  angle: 'angle',
  setAngle: (angle) => set({ angle }),
  focusOn: (id) => {
    // inspecting a part opens its flat close-up panel (the old orbit close-up is retired; its leftover `focus` branches are dead)
    useCloseUp.getState().open(id)
  },
}))

// dev and test helper (like window.__garden and window.__play)
if (typeof window !== 'undefined') Object.assign(window, { __walk: useWalk })
