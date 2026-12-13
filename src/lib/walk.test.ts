import { useCloseUp } from './closeup'
import { beforeEach, describe, expect, it } from 'vitest'
import { newGarden, type Garden, type Item } from '@/model/garden'
import {
  BODY_R,
  EYE,
  INSET,
  PITCH_MAX,
  RUN_MS,
  WALK_MS,
  baseOf,
  blockerAt,
  boundsOf,
  entryPose,
  focusShot,
  labelFor,
  lookDir,
  pickAtEye,
  plotBounds,
  poseToward,
  readingsFor,
  stepPose,
  useWalk,
  wrapAngle,
  type Pose,
} from './walk'

function garden(): Garden {
  return newGarden('backyard', { w: 10, d: 8 })
}

const at = (x: number, z: number, yaw = 0, pitch = 0): Pose => ({ x, y: EYE, z, yaw, pitch })

const item = (g: Garden, id: string) => g.items.find((i) => i.id === id) as Item

/** walk for `n` frames of `dt`, feeding the same input (a key held down) */
function hold(pose: Pose, input: Parameters<typeof stepPose>[1], n: number, dt: number, g?: Garden) {
  let p = pose
  for (let i = 0; i < n; i++) p = stepPose(p, input, dt, g)
  return p
}

describe('walking the plot', () => {
  it('stands inside the plot at eye height, facing the middle', () => {
    const g = garden()
    // the default camera is off the +x/+z corner: the eye is pulled to the corner of the plot
    const p = entryPose(g, { x: 40, z: 40 })
    const b = plotBounds(g)
    expect(p.y).toBe(EYE)
    expect(p.x).toBeCloseTo(b.x1)
    expect(p.z).toBeCloseTo(b.z1)
    const d = lookDir(p)
    expect(d.x).toBeLessThan(0) // the middle is -x from there
    expect(d.z).toBeLessThan(0) // and -z
    expect(Math.abs(d.y)).toBeLessThan(1e-9)
  })

  it('walks forward along the way it faces and sideways across it', () => {
    const g = garden()
    const p = at(0, 2)
    const fwd = stepPose(p, { fwd: 1 }, 0.1, g)
    expect(fwd.z).toBeCloseTo(2 - WALK_MS * 0.1)
    expect(fwd.x).toBeCloseTo(0)
    const right = stepPose(p, { side: 1 }, 0.1, g)
    expect(right.x).toBeCloseTo(WALK_MS * 0.1)
    expect(right.z).toBeCloseTo(2)
  })

  it('runs faster than it walks, and never strafes faster diagonally', () => {
    const g = garden()
    const p = at(0, 2)
    const walk = stepPose(p, { fwd: 1 }, 0.1, g)
    const run = stepPose(p, { fwd: 1, run: true }, 0.1, g)
    expect(2 - run.z).toBeCloseTo(RUN_MS * 0.1)
    expect(2 - run.z).toBeGreaterThan(2 - walk.z)
    const diag = stepPose(p, { fwd: 1, side: 1 }, 0.1, g)
    expect(Math.hypot(diag.x - p.x, diag.z - p.z)).toBeCloseTo(WALK_MS * 0.1)
  })

  it('turns right when the mouse goes right and clamps the pitch short of straight up', () => {
    const p = at(0, 0)
    expect(stepPose(p, { lookX: 0.2 }, 0.016).yaw).toBeCloseTo(-0.2)
    let up = p
    for (let i = 0; i < 60; i++) up = stepPose(up, { lookY: -0.2 }, 0.016)
    expect(up.pitch).toBeCloseTo(PITCH_MAX)
    let down = p
    for (let i = 0; i < 60; i++) down = stepPose(down, { lookY: 0.2 }, 0.016)
    expect(down.pitch).toBeCloseTo(-PITCH_MAX)
    // a whole lap comes back to where it started
    let spin = p
    for (let i = 0; i < 16; i++) spin = stepPose(spin, { lookX: Math.PI / 8 }, 0.016)
    expect(Math.cos(spin.yaw)).toBeCloseTo(1)
    expect(spin.yaw).toBeCloseTo(0)
  })

  it('cannot fly: with no ladder near, up does nothing and you stay on the ground', () => {
    const p = at(0, 0)
    expect(hold(p, { up: 1 }, 40, 0.1, garden()).y).toBe(EYE)
  })

  it('climbs a ladder to its top by walking into it, and comes down again', () => {
    const g = garden()
    g.items.push({ id: 'l', thing: 'ladder', x: 2, z: 0, rot: 0 })
    const p = at(2, 0.2)
    const up = hold(p, { fwd: 1 }, 60, 0.1, g)
    expect(up.y).toBeGreaterThan(2.4)
    expect(up.y).toBeLessThanOrEqual(2.4 + 0.35 + 1e-9)
    const held = hold(up, {}, 10, 0.1, g)
    expect(held.y).toBe(up.y)
    const down = hold(up, { fwd: -1 }, 60, 0.1, g)
    expect(down.y).toBe(EYE)
  })

  it('falls back to the ground when you step off the ladder, and crouches lower', () => {
    const g = garden()
    g.items.push({ id: 'l', thing: 'ladder', x: 2, z: 0, rot: 0 })
    const high = { ...at(5, 0), y: 2.5 }
    expect(hold(high, {}, 20, 0.1, g).y).toBe(EYE)
    expect(hold(at(0, 0), { crouch: true }, 40, 0.1, g).y).toBeCloseTo(EYE - 0.6)
  })

  it('never walks off the plot, whatever the direction', () => {
    const g = garden()
    const b = plotBounds(g)
    expect(b.x1).toBeCloseTo(5 - INSET)
    let p = at(0, 0)
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      p = hold({ ...p, yaw }, { fwd: 1, run: true }, 120, 0.1, g)
    }
    expect(p.x).toBeGreaterThanOrEqual(b.x0)
    expect(p.x).toBeLessThanOrEqual(b.x1)
    expect(p.z).toBeGreaterThanOrEqual(b.z0)
    expect(p.z).toBeLessThanOrEqual(b.z1)
    // and hard against the far edge after running at it
    const far = hold(at(0, 0, 0), { fwd: 1, run: true }, 300, 0.1, g)
    expect(far.z).toBeCloseTo(b.z0)
  })
})

describe('what it collides with', () => {
  it('will not walk through a raised bed, a tank, a bench or a fence', () => {
    const g = garden()
    g.items.push({ id: 'bed', thing: 'raised-bed-xl', x: 0, z: 0, rot: 0 })
    expect(blockerAt(g, 0, 0)).toBeDefined()
    expect(blockerAt(g, 0.6, 0.5)).toBeDefined()
    expect(blockerAt(g, 3, 2)).toBeUndefined()
    // stopped short of the bed instead of ending up inside it
    const p = hold(at(0, 2), { fwd: 1 }, 200, 0.05, g)
    expect(p.z).toBeGreaterThan(0.5)
    expect(blockerAt(g, p.x, p.z)).toBeUndefined()

    for (const thing of ['tank', 'bench', 'fence', 'rain-barrel', 'greenhouse', 'tent']) {
      const h = garden()
      h.items.push({ id: thing, thing, x: 0, z: 0, rot: 0 })
      expect(blockerAt(h, 0, 0), thing).toBeDefined()
    }
  })

  it('steps over an in-ground row, a path and a low bed frame', () => {
    const g = garden()
    g.items.push({ id: 'row', thing: 'row', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'path', thing: 'path', x: 0, z: 1, rot: 0 })
    g.items.push({ id: 'low', thing: 'raised-bed', x: 0, z: 2.6, rot: 0 })
    expect(blockerAt(g, 0, 0)).toBeUndefined()
    expect(blockerAt(g, 0, 1)).toBeUndefined()
    expect(blockerAt(g, 0, 2.6)).toBeUndefined()
    const p = hold(at(0, 3.4), { fwd: 1 }, 200, 0.05, g)
    expect(p.z).toBeLessThan(0) // walked right over all of them
  })

  it('turns a plant into nothing you can bump into', () => {
    const g = garden()
    g.items.push({ id: 'pot', thing: 'pot-l', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'tom', thing: 'plant', plantId: 'tomato', x: 0, z: 0, rot: 0, parent: 'pot' })
    // the pot itself is 45 cm tall: solid. The plant on it is not a second wall.
    expect(blockerAt(g, 0, 0)?.id).toBe('pot')
    expect(blockerAt(g, 0.02, 0.02)?.id).toBe('pot')
  })

  it('slides along a wall instead of stopping dead', () => {
    const g = garden()
    g.items.push({ id: 'bed', thing: 'raised-bed-xl', x: 0, z: 0, rot: 0 })
    const p = at(-3, 3)
    // walking diagonally into the bed: it keeps moving on the free axis
    const q = hold(p, { fwd: 1, side: 1 }, 60, 0.05, g)
    expect(q.x).toBeGreaterThan(p.x + 0.5)
    expect(q.z).toBeGreaterThan(0.5)
    expect(blockerAt(g, q.x, q.z)).toBeUndefined()
  })

  it('lets you walk out when the garden changed under your feet', () => {
    const g = garden()
    const stuck = at(0, 0) // inside where the bed is about to appear
    g.items.push({ id: 'bed', thing: 'raised-bed-xl', x: 0, z: 0, rot: 0 })
    expect(blockerAt(g, stuck.x, stuck.z)).toBeDefined()
    const out = hold(stuck, { side: 1 }, 60, 0.05, g)
    expect(out.x).toBeGreaterThan(1.2)
    expect(blockerAt(g, out.x, out.z)).toBeUndefined()
  })

  it('walks through anything with noclip on, but still stays in the plot', () => {
    const g = garden()
    g.items.push({ id: 'tank', thing: 'tank', x: 0, z: 0, rot: 0 })
    const through = hold(at(0, 2), { fwd: 1, noclip: true }, 120, 0.05, g)
    expect(through.z).toBeCloseTo(plotBounds(g).z0)
    expect(blockerAt(g, 0, 0)).toBeDefined() // the tank is still there, it just does not stop you
  })

  it('keeps the body out of a wall by its own width', () => {
    const g = garden()
    g.items.push({ id: 'tank', thing: 'tank', x: 0, z: 0, rot: 0 })
    expect(blockerAt(g, 0, 0.175)).toBeDefined() // inside the 0.35 m half-depth
    expect(blockerAt(g, 0, 0.175 + BODY_R + 0.02)).toBeUndefined()
  })
})

describe('looking at one thing', () => {
  it('puts the close-up in front of the thing, above it, and outside it', () => {
    const g = garden()
    g.items.push({ id: 'barrel', thing: 'rain-barrel', x: 0, z: 0, rot: 0 })
    const shot = focusShot(g, 'barrel')
    expect(shot).toBeDefined()
    const s = shot as NonNullable<typeof shot>
    // straight above the barrel, looking down at its rim
    expect(Math.hypot(s.eye.x - 0, s.eye.z - 0)).toBeLessThan(0.01)
    expect(s.eye.y).toBeGreaterThan(0.9 + 0.5)
    expect(s.look.y).toBeCloseTo(0.9, 1)
    const pose = poseToward(s.eye, s.look)
    expect(pose.pitch).toBeLessThan(-1.55)
    const d = lookDir(pose)
    expect(d.y).toBeLessThan(-0.99)
  })

  it('backs off until the whole footprint fits, wider for a narrow lens', () => {
    const g = garden()
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    const wide = focusShot(g, 'bed', { x: 0, z: 5 }, { fov: 45, aspect: 2 }) as NonNullable<ReturnType<typeof focusShot>>
    const tall = focusShot(g, 'bed', { x: 0, z: 5 }, { fov: 45, aspect: 0.5 }) as NonNullable<ReturnType<typeof focusShot>>
    expect(tall.eye.y).toBeGreaterThanOrEqual(wide.eye.y)
    const b = boundsOf(g, 'bed') as NonNullable<ReturnType<typeof boundsOf>>
    const t = Math.tan((45 * Math.PI) / 360)
    // from the south the screen's up is -z: depth fits the height, width fits the width
    expect((wide.eye.y - b.y1) * t).toBeGreaterThanOrEqual(b.d / 2 - 1e-6)
    expect((wide.eye.y - b.y1) * t * 2).toBeGreaterThanOrEqual(b.w / 2 - 1e-6)
  })

  it('takes the plants on a bed into the frame', () => {
    const g = garden()
    g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'tom', thing: 'plant', plantId: 'tomato-cherry', x: 0, z: 0, rot: 0, parent: 'bed' })
    const bed = boundsOf(g, 'bed')
    expect(bed).toBeDefined()
    expect((bed as NonNullable<typeof bed>).h).toBeGreaterThan(0.3) // the plant is on top of the 30 cm bed
    const shot = focusShot(g, 'bed') as NonNullable<ReturnType<typeof focusShot>>
    // from above the plants, looking down at the soil and everything on it
    expect(shot.eye.y).toBeGreaterThan((bed as NonNullable<typeof bed>).y1)
    expect(shot.look.y).toBeCloseTo((bed as NonNullable<typeof bed>).y1)
  })

  it('knows what you are aiming at, and nothing when you aim at the sky', () => {
    const g = garden()
    g.items.push({ id: 'barrel', thing: 'rain-barrel', x: 0, z: -2, rot: 0 })
    const down = at(0, 0, 0, -0.45)
    expect(pickAtEye(g, down)).toBe('barrel')
    expect(pickAtEye(g, { ...down, yaw: Math.PI })).toBeUndefined() // looking the other way
    expect(pickAtEye(g, at(0, 0, 0, 0.2))).toBeUndefined() // up at the sky
    expect(pickAtEye(g, { ...down, x: 3.5 })).toBeUndefined() // off to the side
  })

  it('reads the same height the renderer does for a plant on a bed', () => {
    const g = garden()
    g.items.push({ id: 'pot', thing: 'pot-m', x: 0, z: 0, rot: 0 })
    g.items.push({ id: 'basil', thing: 'plant', plantId: 'basil-sweet', x: 0, z: 0, rot: 0, parent: 'pot' })
    // the pot is 32 cm tall and plants sit at 92% of that
    expect(baseOf(g, item(g, 'pot'))).toBe(0)
    expect(baseOf(g, item(g, 'basil'))).toBeCloseTo(0.32 * 0.92)
  })
})

describe('the caption strip', () => {
  it('names a thing the way the catalogue does', () => {
    const g = garden()
    g.items.push({ id: 'barrel', thing: 'rain-barrel', x: 0, z: 0, rot: 0 })
    expect(labelFor(item(g, 'barrel'))).toBe('Rain barrel')
    item(g, 'barrel').label = 'The old oak one'
    expect(labelFor(item(g, 'barrel'))).toBe('The old oak one')
  })

  it('shows only what the snapshot actually carries', () => {
    const it = { id: 'barrel', thing: 'rain-barrel', x: 0, z: 0, rot: 0 }
    expect(readingsFor(it, undefined)).toEqual([])
    const r = readingsFor(it, { level: 0.62, volumeL: 124.4, tempC: 18.24, on: true })
    expect(r).toContainEqual({ label: 'Water level', value: '62%' })
    expect(r).toContainEqual({ label: 'In the tank', value: '124.4 L' })
    expect(r).toContainEqual({ label: 'Temp', value: '18.2 °C' })
    expect(r).toContainEqual({ label: 'Power', value: 'On' })
    expect(readingsFor(it, { moisture: 42.4 }).map((x) => x.value)).toEqual(['42%'])
  })
})

describe('the walk store', () => {
  beforeEach(() => useWalk.setState({ on: false, focus: undefined, back: undefined, restore: undefined, noclip: false }))

  it('enters with the camera it was given, and leaves cleanly', () => {
    const from = { pos: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 45 }
    useWalk.getState().enter(from)
    expect(useWalk.getState().on).toBe(true)
    expect(useWalk.getState().restore).toEqual(from)
    useWalk.getState().toggle()
    expect(useWalk.getState().on).toBe(false)
    useWalk.getState().toggle()
    expect(useWalk.getState().on).toBe(true)
  })

  it('opens the flat close-up panel for a part and closes it again', () => {
    useWalk.getState().focusOn('barrel')
    expect(useCloseUp.getState().id).toBe('barrel')
    useWalk.getState().focusOn(undefined)
    expect(useCloseUp.getState().id).toBeUndefined()
  })

  it('turns a held key into a pose over several frames', () => {
    useWalk.getState().enter()
    useWalk.getState().setPose(at(0, 2))
    const g = garden()
    for (let i = 0; i < 10; i++) useWalk.getState().step({ fwd: 1 }, 0.05, g)
    expect(useWalk.getState().pose.z).toBeLessThan(2)
  })

  it('wraps a turning angle into one lap', () => {
    expect(wrapAngle(0)).toBeCloseTo(0)
    expect(wrapAngle(Math.PI * 2)).toBeCloseTo(0)
    expect(wrapAngle(Math.PI * 2 + 0.3)).toBeCloseTo(0.3)
    expect(wrapAngle(-Math.PI * 2 - 0.3)).toBeCloseTo(-0.3)
    expect(Math.abs(wrapAngle(Math.PI * 3))).toBeCloseTo(Math.PI)
  })
})
