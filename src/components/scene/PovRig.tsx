'use client'
/**
 * First person walking, and looking closely at one thing, from inside the canvas.
 *
 * The rig owns the camera while `useWalk.on`: it disables OrbitControls, writes the eye pose every frame, and puts the
 * orbit camera back exactly where it was on the way out. Desktop looks with pointer lock (or a drag where the browser
 * refuses it); a phone gets a thumb stick on the left and a look drag on the right. Nothing here touches the
 * simulation — the scene keeps drawing itself from `usePlay` the whole time, so water, plants and gauges carry on at
 * eye level.
 *
 * `FocusRig` is the same close-up for the normal orbit view: "Look closer" in the Inspector flies the camera to a
 * framed shot of the selected thing, and Esc (or Back) returns to exactly where the camera was.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useCloseUp } from '@/lib/closeup'
import { useUi } from '@/lib/input/ui'
import { useGarden } from '@/lib/store'
import {
  clamp,
  entryPose,
  focusShot,
  inspectShot,
  pickAtEye,
  poseToward,
  stepPose,
  useWalk,
  LOW,
  HIGH,
  wrapAngle,
  type CameraRestore,
  type Pose,
} from '@/lib/walk'
import { pickAt } from './InputLayer'

type Controls = { enabled: boolean; target: THREE.Vector3; update: () => void } | null

/** radians of turn per pixel of mouse (or finger) travel */
const SENS = 0.0026
/** how far the thumb stick has to travel for full speed, page pixels */
/** radians a second the on-screen turn and look buttons rotate the head */
const PAD_TURN = 1.8
const STICK_R = 56
/** the eye-level lens; the planning camera uses 45 */
const WALK_FOV = 58
/** how long a close-up takes to settle, seconds */
const SHOT_S = 0.55
const BACK_S = 0.35

/** how far the eye drops when you crouch, metres */
const CROUCH_M = 0.6
const controlsOf = (c: unknown) => c as Controls
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), yaw: a.yaw + wrapAngle(b.yaw - a.yaw) * t, pitch: lerp(a.pitch, b.pitch, t) }
}

type Tween = { t: number; dur: number; from: Pose; to: Pose; at?: Pose }

/* ------------------------------------------------------------------ walking */

function WalkRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = controlsOf(useThree((s) => s.controls))
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const on = useWalk((s) => s.on)
  const focus = useWalk((s) => s.focus)

  const keys = useRef(new Set<string>())
  const crouched = useRef(false)
  const look = useRef({ x: 0, y: 0 })
  const stick = useRef({ id: -1, x0: 0, y0: 0, dx: 0, dy: 0, moved: 0 })
  const drag = useRef<{ id: number; x: number; y: number; moved: number } | null>(null)
  const tween = useRef<Tween | null>(null)
  const held = useRef<Pose | null>(null)
  const saved = useRef<{ restore: CameraRestore; fov: number } | null>(null)
  const aimAt = useRef(0)

  /* ---- in and out ---- */
  useEffect(() => {
    if (!on) return
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const st = useWalk.getState()
    const g = useGarden.getState().garden
    const fresh = !st.restore
    const restore: CameraRestore = st.restore ?? {
      pos: [camera.position.x, camera.position.y, camera.position.z],
      target: controls ? [controls.target.x, controls.target.y, controls.target.z] : [0, 0, 0],
      fov: camera.fov,
    }
    saved.current = { restore, fov: restore.fov ?? camera.fov }
    if (!st.restore) useWalk.setState({ restore })
    // only a fresh walk starts at the edge of the plot: if this effect re-runs mid-walk, the eye stays where it is
    if (g && fresh) useWalk.getState().setPose(entryPose(g, { x: camera.position.x, z: camera.position.z }))
    // eye level wants a wider lens than the planning view
    camera.fov = WALK_FOV
    camera.updateProjectionMatrix()
    if (controls) controls.enabled = false
    return () => {
      const back = saved.current
      saved.current = null
      tween.current = null
      held.current = null
      keys.current.clear()
      look.current.x = 0
      look.current.y = 0
      useWalk.getState().setStick(undefined)
      camera.fov = back?.fov ?? 45
      camera.updateProjectionMatrix()
      if (back) {
        camera.position.set(back.restore.pos[0], back.restore.pos[1], back.restore.pos[2])
        if (controls) controls.target.set(back.restore.target[0], back.restore.target[1], back.restore.target[2])
      }
      if (controls) {
        controls.enabled = true
        controls.update()
      }
      if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock()
    }
  }, [on, camera, controls])

  /* ---- the close-up tween ---- */
  useEffect(() => {
    if (!on) return
    const g = useGarden.getState().garden
    const st = useWalk.getState()
    if (!focus || !g) {
      // stepping back: ease from where the camera actually was to the feet it came from
      const from = held.current
      held.current = null
      tween.current = from ? { t: 0, dur: BACK_S, from, to: st.pose } : null
      return
    }
    const shot = focusShot(g, focus, { x: st.pose.x, z: st.pose.z }, { fov: WALK_FOV, aspect: camera.aspect })
    if (!shot) return
    tween.current = { t: 0, dur: SHOT_S, from: st.pose, to: poseToward(shot.eye, shot.look) }
  }, [focus, on])

  /* ---- keys ---- */
  useEffect(() => {
    if (!on) return
    const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], .blocklyWidgetDiv, [data-keys="own"]')
    const aim = () => {
      const s = useWalk.getState()
      if (s.focus) return
      const g = useGarden.getState().garden
      if (!g) return
      const id = s.hover ?? pickAtEye(g, s.pose)
      if (id) s.focusOn(id)
    }
    const back = () => {
      const s = useWalk.getState()
      if (s.focus) s.focusOn(undefined)
    }
    // capture phase, so Space plays no part here: it climbs instead
    const down = (e: KeyboardEvent) => {
      if (typing(e.target)) return
      // a flat close-up is open: it owns the keys (Esc closes it, the walk stays where it was)
      if (useCloseUp.getState().id) return
      const k = e.key.toLowerCase()
      if (k === 'escape') {
        const ui = useUi.getState()
        if (ui.menu || ui.help || ui.quick) return // those sheets close themselves
        e.preventDefault()
        e.stopPropagation()
        const s = useWalk.getState()
        if (s.focus) s.focusOn(undefined)
        else s.leave()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (k === 'e') {
        e.preventDefault()
        e.stopPropagation()
        aim()
        return
      }
      if (k === 'b' || k === 'backspace') {
        if (!useWalk.getState().focus) return
        e.preventDefault()
        e.stopPropagation()
        back()
        return
      }
      // moving away from a close-up cancels it: the camera goes back to your feet and keeps walking
      const move = !!(k === 'w' || k === 'a' || k === 's' || k === 'd' || k.startsWith('arrow'))
      if (move && useWalk.getState().focus) useWalk.getState().focusOn(undefined)
      keys.current.add(k === 'spacebar' ? ' ' : k)
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault()
      if (e.shiftKey) keys.current.add('shift')
    }
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      keys.current.delete(k === 'spacebar' ? ' ' : k)
      if (k === 'shift') keys.current.delete('shift')
    }
    const clear = () => keys.current.clear()
    window.addEventListener('keydown', down, { capture: true })
    window.addEventListener('keyup', up, { capture: true })
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', clear)
    }
  }, [on])

  /* ---- mouse, pen and fingers ---- */
  useEffect(() => {
    if (!on) return
    const el = gl.domElement
    const holder = () => (el.parentElement as HTMLElement | null) ?? el
    /** a tap on a thing is the phone's way of asking to look closely at it */
    const tapFocus = (clientX: number, clientY: number) => {
      const r = el.getBoundingClientRect()
      const hit = pickAt(scene, camera, r, clientX, clientY)
      if (hit.kind === 'item') useWalk.getState().focusOn(hit.id)
    }

    const lockable = (e: PointerEvent) => e.pointerType !== 'touch'
    const pdown = (e: PointerEvent) => {
      if ((e.target as HTMLElement) !== el && (e.target as HTMLElement) !== holder()) return
      const r = el.getBoundingClientRect()
      if (e.pointerType === 'touch' && e.clientX - r.left < r.width * 0.42) {
        stick.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: 0 }
        useWalk.getState().setStick({ x: e.clientX - r.left, y: e.clientY - r.top, dx: 0, dy: 0 })
      } else {
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 }
        if (lockable(e) && document.pointerLockElement !== el) {
          try {
            const req = el.requestPointerLock?.() as unknown as Promise<void> | undefined
            if (req && typeof req.catch === 'function') req.catch(() => {})
          } catch {
            // a browser that will not lock: the drag below still looks around
          }
        }
      }
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* not every element can */
      }
    }
    const pmove = (e: PointerEvent) => {
      if (document.pointerLockElement === el) {
        look.current.x += e.movementX
        look.current.y += e.movementY
        return
      }
      const s = stick.current
      if (s.id === e.pointerId) {
        const dx = clamp(e.clientX - s.x0, -STICK_R, STICK_R)
        const dy = clamp(e.clientY - s.y0, -STICK_R, STICK_R)
        s.moved += Math.abs(dx - s.dx) + Math.abs(dy - s.dy)
        s.dx = dx
        s.dy = dy
        const r = el.getBoundingClientRect()
        useWalk.getState().setStick({ x: s.x0 - r.left, y: s.y0 - r.top, dx: s.dx, dy: s.dy })
        return
      }
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      look.current.x += e.clientX - d.x
      look.current.y += e.clientY - d.y
      d.moved += Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y)
      d.x = e.clientX
      d.y = e.clientY
    }
    const pup = (e: PointerEvent) => {
      const s = stick.current
      if (s.id === e.pointerId) {
        stick.current = { id: -1, x0: 0, y0: 0, dx: 0, dy: 0, moved: 0 }
        useWalk.getState().setStick(undefined)
        if (e.pointerType === 'touch' && s.moved < 10) tapFocus(e.clientX, e.clientY)
      }
      const d = drag.current
      if (d && d.id === e.pointerId) {
        drag.current = null
        if (e.pointerType === 'touch' && d.moved < 10) tapFocus(e.clientX, e.clientY)
      }
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* already gone */
      }
    }
    const lock = () => useWalk.getState().setLocked(document.pointerLockElement === el)

    el.addEventListener('pointerdown', pdown)
    el.addEventListener('pointermove', pmove)
    el.addEventListener('pointerup', pup)
    el.addEventListener('pointercancel', pup)
    document.addEventListener('pointerlockchange', lock)
    return () => {
      el.removeEventListener('pointerdown', pdown)
      el.removeEventListener('pointermove', pmove)
      el.removeEventListener('pointerup', pup)
      el.removeEventListener('pointercancel', pup)
      document.removeEventListener('pointerlockchange', lock)
      if (document.pointerLockElement === el) document.exitPointerLock()
    }
  }, [on, gl, scene, camera])

  /* ---- every frame: move, or hold the shot ---- */
  useFrame((_, dtRaw) => {
    const st = useWalk.getState()
    if (!st.on) return
    const dt = Math.min(dtRaw, 0.1)
    const live = { ...st.pose }
    // somebody else moved the eye (a test, a jump, another view): the easing gives way
    const a0 = tween.current
    if (a0?.at && (a0.at.x !== live.x || a0.at.y !== live.y || a0.at.z !== live.z)) tween.current = null

    if (useCloseUp.getState().id) {
      held.current = live // a close-up panel is open: the eye stays put
    } else if (st.focus) {
      const a = tween.current
      if (a) {
        a.t = Math.min(1, a.t + dt / a.dur)
        const p = lerpPose(a.from, a.to, ease(a.t))
        a.at = p
        held.current = p
        st.setPose(p)
        if (a.t >= 1) tween.current = null
      } else held.current = live
    } else {
      const s = stick.current
      const stickX = s.id >= 0 ? s.dx / STICK_R : 0
      const stickY = s.id >= 0 ? s.dy / STICK_R : 0
      const k = keys.current
      const keyX = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0)
      const keyY = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0)
      const up = (k.has(' ') || k.has('q') ? 1 : 0) - (k.has('control') || k.has('z') ? 1 : 0)
      const input = {
        fwd: clamp(keyY + -stickY + st.pad.fwd, -1, 1),
        side: clamp(keyX + stickX + st.pad.side, -1, 1),
        up,
        lookX: look.current.x * SENS + st.pad.turn * PAD_TURN * dt,
        lookY: look.current.y * SENS + st.pad.tilt * PAD_TURN * 0.6 * dt,
        run: k.has('shift'),
        noclip: st.noclip,
      }
      look.current.x = 0
      look.current.y = 0
      const a = tween.current
      if (a) {
        // easing back from a close-up: the shot is the pose, the sticks wait their turn
        a.t = Math.min(1, a.t + dt / a.dur)
        const p = lerpPose(a.from, a.to, ease(a.t))
        a.at = p
        st.setPose(p)
        if (a.t >= 1) tween.current = null
      } else {
        // crouch (hold C): the eye drops to get under a bench or look into a low tray, and comes back up on release
        const want = k.has('c')
        let pose = st.pose
        if (want !== crouched.current) {
          crouched.current = want
          pose = { ...pose, y: clamp(pose.y + (want ? -CROUCH_M : CROUCH_M), LOW, HIGH) }
        }
        st.setPose(stepPose(pose, input, dt, useGarden.getState().garden))
      }
      // what the crosshair is on, a few times a second (cheap, and only while walking)
      const now = performance.now()
      if (now - aimAt.current > 220) {
        aimAt.current = now
        const g = useGarden.getState().garden
        useWalk.getState().setHover(g ? pickAtEye(g, useWalk.getState().pose) : undefined)
      }
    }

    const p = useWalk.getState().pose
    camera.position.set(p.x, p.y, p.z)
    camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ')
    camera.updateMatrixWorld()
  }, -50)

  return null
}

/* ------------------------------------------------------------------ the close-up in the normal view */

function FocusRig() {
  const focus = useWalk((s) => s.focus)
  const angle = useWalk((s) => s.angle)
  const on = useWalk((s) => s.on)
  const camera = useThree((s) => s.camera)
  const controls = controlsOf(useThree((s) => s.controls)) as (Controls & { minDistance: number; maxDistance: number; enablePan: boolean; maxPolarAngle: number }) | null
  const pre = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; min: number; max: number; pan: boolean; polar: number; near: number } | null>(null)
  const anim = useRef<{ t: number; dur: number; fromP: THREE.Vector3; toP: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3 } | null>(null)

  const restore = () => {
    const back = pre.current
    pre.current = null
    if (!back || !controls || !(camera instanceof THREE.PerspectiveCamera)) {
      anim.current = null
      return
    }
    controls.minDistance = back.min
    controls.maxDistance = back.max
    controls.enablePan = back.pan
    controls.maxPolarAngle = back.polar
    camera.near = back.near
    camera.updateProjectionMatrix()
    // step back to where the camera was before
    anim.current = { t: 0, dur: BACK_S, fromP: camera.position.clone(), toP: back.pos, fromT: controls.target.clone(), toT: back.target }
  }

  useEffect(() => {
    if (on) {
      anim.current = null
      pre.current = null
      return
    }
    const g = useGarden.getState().garden
    if (!controls || !(camera instanceof THREE.PerspectiveCamera)) return
    if (focus && g) {
      // the viewer's bearing is the direction the camera is already in, so the item keeps its bearings
      const shot = inspectShot(g, focus, { x: camera.position.x, z: camera.position.z }, { fov: camera.fov, aspect: camera.aspect }, angle)
      if (!shot) return
      if (!pre.current) {
        pre.current = { pos: camera.position.clone(), target: controls.target.clone(), min: controls.minDistance, max: controls.maxDistance, pan: controls.enablePan, polar: controls.maxPolarAngle, near: camera.near }
      }
      // orbit around the thing: turn and zoom freely, close enough to see leaves and wires, never lose it
      controls.minDistance = 0.08
      controls.maxDistance = shot.reach
      controls.enablePan = false
      controls.maxPolarAngle = Math.PI / 2 - 0.02
      camera.near = shot.near
      camera.updateProjectionMatrix()
      anim.current = {
        t: 0,
        dur: SHOT_S,
        fromP: camera.position.clone(),
        toP: new THREE.Vector3(shot.eye.x, shot.eye.y, shot.eye.z),
        fromT: controls.target.clone(),
        toT: new THREE.Vector3(shot.look.x, shot.look.y, shot.look.z),
      }
      return
    }
    restore()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, angle, on, camera, controls])

  // selecting something else in the scene while inspecting moves the inspection to it
  useEffect(() => {
    return useGarden.subscribe((s, p) => {
      const w = useWalk.getState()
      if (w.on || !w.focus) return
      if (s.selected && s.selected !== p.selected && s.selected !== w.focus) w.focusOn(s.selected)
    })
  }, [])

  useFrame((_, dt) => {
    const a = anim.current
    if (!a || !controls) return
    a.t = Math.min(1, a.t + dt / a.dur)
    const k = ease(a.t)
    camera.position.lerpVectors(a.fromP, a.toP, k)
    controls.target.lerpVectors(a.fromT, a.toT, k)
    controls.update()
    if (a.t >= 1) anim.current = null
  })
  return null
}

/* ------------------------------------------------------------------ the pair */

/** Mounted once inside the canvas: walks while asked to, and frames close-ups either way. */
export default function PovRig() {
  const view = useGarden((s) => s.view)
  const focus = useWalk((s) => s.focus)
  const on = useWalk((s) => s.on)
  useEffect(() => {
    // there is no first person in the plan view
    if (view !== '3d' && useWalk.getState().on) useWalk.getState().leave()
  }, [view])
  // a close-up in the normal view steps back on Esc (the walking rig handles its own keys)
  useEffect(() => {
    if (!focus || on) return
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const k = e.key.toLowerCase()
      if (k !== 'escape' && k !== 'backspace' && k !== 'b') return
      e.preventDefault()
      e.stopPropagation()
      useWalk.getState().focusOn(undefined)
    }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [focus, on])
  return (
    <>
      <WalkRig />
      <FocusRig />
    </>
  )
}
