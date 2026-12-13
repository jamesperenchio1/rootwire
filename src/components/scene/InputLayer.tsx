'use client'
/**
 * The mouse, touch and camera side of the input layer, inside the canvas:
 * camera keys (WASD, zoom, frame, home), box selection, right-click / long-press menu, double-click,
 * the turn ring, resize handles, snap guides.
 */
import { Html, Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { type CameraApi, bus } from '@/lib/input/bus'
import { footprint, normAngle, snapAngle, rotateItems } from '@/lib/input/transform'
import { useDragState, useHover, useUi, type MenuTarget } from '@/lib/input/ui'
import { overlapping } from '@/lib/placement'
import { sizeOf, snap } from '@/lib/layout'
import { rootsOf } from '@/lib/input/clipboard'
import { useGarden } from '@/lib/store'
import { useWalk } from '@/lib/walk'
import { useSpaceTool } from '@/lib/spaceTool'
import type { Garden, Item } from '@/model/garden'
import { itemIdOf, pipeIdOf } from './pick'

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const v3 = new THREE.Vector3()
const ray = new THREE.Raycaster()
const AMBER = '#F2B33D'
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

type Controls = THREE.EventDispatcher & { target: THREE.Vector3; update: () => void; enabled: boolean; minDistance: number; maxDistance: number }

/** world size that looks `px` pixels big at a point (so handles stay easy to grab at any zoom) */
export function pxWorld(camera: THREE.Camera, height: number, at: THREE.Vector3, px: number) {
  if (camera instanceof THREE.OrthographicCamera) return px / camera.zoom
  const p = camera as THREE.PerspectiveCamera
  const dist = p.position.distanceTo(at)
  return (px * 2 * dist * Math.tan((p.fov * Math.PI) / 360)) / height
}

/* ------------------------------------------------------------------ camera */

function useHomeView() {
  const size = useThree((s) => s.size)
  return (g: Garden, view: '3d' | '2d') => {
    const span = Math.max(g.size.w, g.size.d)
    if (view === '2d') return { pos: new THREE.Vector3(0, 100, 0), target: new THREE.Vector3(), zoom: Math.min(size.width / (g.size.w * 1.25), size.height / (g.size.d * 1.25)) }
    const dist = (span * 1.05 + 2.2) * Math.max(1, 1.1 / (size.width / size.height))
    return { pos: new THREE.Vector3(dist * 0.4, dist * 0.42, dist * 0.95), target: new THREE.Vector3(), zoom: 1 }
  }
}

interface Anim {
  t: number
  dur: number
  fromT: THREE.Vector3
  toT: THREE.Vector3
  fromP: THREE.Vector3
  toP: THREE.Vector3
  fromZ: number
  toZ: number
}

function CameraRig() {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as Controls | null
  const home = useHomeView()
  const anim = useRef<Anim | null>(null)
  const keys = useRef(new Set<string>())
  const live = useRef({ camera, controls, size, home })
  live.current = { camera, controls, size, home }

  useEffect(() => {
    const api: CameraApi = {
      forward: () => {
        const { camera: cam } = live.current
        if (cam instanceof THREE.OrthographicCamera) return { x: 0, z: -1 }
        cam.getWorldDirection(v3)
        const l = Math.hypot(v3.x, v3.z)
        return l < 1e-4 ? { x: 0, z: -1 } : { x: v3.x / l, z: v3.z / l }
      },
      pan: (dx, dz) => {
        const { camera: cam, controls: c } = live.current
        if (!c) return
        c.target.x += dx
        c.target.z += dz
        cam.position.x += dx
        cam.position.z += dz
        c.update()
      },
      zoom: (f) => {
        const { camera: cam, controls: c } = live.current
        if (!c) return
        if (cam instanceof THREE.OrthographicCamera) {
          cam.zoom = clamp(cam.zoom * f, 4, 600)
          cam.updateProjectionMatrix()
        } else {
          const off = cam.position.clone().sub(c.target)
          const len = clamp(off.length() / f, c.minDistance || 0.3, c.maxDistance || 500)
          cam.position.copy(c.target).add(off.setLength(len))
        }
        c.update()
      },
      frame: (ids) => {
        const { camera: cam, controls: c, size: sz, home: homeOf } = live.current
        const g = useGarden.getState().garden
        if (!g || !c) return
        let x0 = -g.size.w / 2
        let x1 = g.size.w / 2
        let z0 = -g.size.d / 2
        let z1 = g.size.d / 2
        let h = 0.5
        if (ids?.length) {
          x0 = z0 = Number.POSITIVE_INFINITY
          x1 = z1 = Number.NEGATIVE_INFINITY
          h = 0
          for (const id of ids) {
            const it = g.items.find((i) => i.id === id)
            if (!it) continue
            const f = footprint(g, it)
            x0 = Math.min(x0, f.x0)
            x1 = Math.max(x1, f.x1)
            z0 = Math.min(z0, f.z0)
            z1 = Math.max(z1, f.z1)
            h = Math.max(h, Math.min(2, sizeOf(it).h))
          }
          if (!Number.isFinite(x0)) return
        }
        const w = Math.max(x1 - x0, 0.2)
        const d = Math.max(z1 - z0, 0.2)
        const center = new THREE.Vector3((x0 + x1) / 2, ids?.length ? h * 0.4 : 0, (z0 + z1) / 2)
        const a: Anim = { t: 0, dur: 0.65, fromT: c.target.clone(), toT: center, fromP: cam.position.clone(), toP: cam.position.clone(), fromZ: 1, toZ: 1 }
        if (cam instanceof THREE.OrthographicCamera) {
          a.fromZ = cam.zoom
          a.toZ = clamp(Math.min(sz.width / (w * 1.5 + 0.6), sz.height / (d * 1.5 + 0.6)), 8, 500)
          a.toP = new THREE.Vector3(center.x, cam.position.y, center.z)
        } else {
          const p = cam as THREE.PerspectiveCamera
          const r = Math.max(Math.hypot(w, d) / 2, h / 2, 0.25)
          const dist = clamp((r / Math.sin((p.fov * Math.PI) / 360)) * 1.15 + 0.3, ids?.length ? 1.0 : 3, c.maxDistance || 500)
          const dir = cam.position.clone().sub(c.target)
          if (dir.lengthSq() < 1e-6) dir.set(0.4, 0.6, 1)
          dir.normalize()
          dir.y = Math.max(dir.y, 0.35)
          dir.normalize()
          a.toP = center.clone().addScaledVector(dir, dist)
        }
        anim.current = a
      },
      home: () => {
        const g = useGarden.getState().garden
        const { camera: cam, controls: c, home: homeOf } = live.current
        if (!g || !c) return
        const h = homeOf(g, useGarden.getState().view)
        anim.current = { t: 0, dur: 0.7, fromT: c.target.clone(), toT: h.target, fromP: cam.position.clone(), toP: h.pos, fromZ: cam instanceof THREE.OrthographicCamera ? cam.zoom : 1, toZ: h.zoom }
      },
      ground: (cx, cy) => {
        const r = gl.domElement.getBoundingClientRect()
        const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ndc, live.current.camera)
        const hit = ray.ray.intersectPlane(plane, v3)
        return hit ? { x: hit.x, z: hit.z } : undefined
      },
      rect: () => gl.domElement.getBoundingClientRect(),
      toScreen: (x, y, z) => {
        const r = gl.domElement.getBoundingClientRect()
        const p = new THREE.Vector3(x, y, z).project(live.current.camera)
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
      },
    }
    bus.camera = api
    return () => {
      if (bus.camera === api) bus.camera = undefined
    }
  }, [gl])

  // held keys: WASD and arrows slide the view, + and - zoom
  useEffect(() => {
    const el = gl.domElement
    const stop = () => {
      anim.current = null
    }
    el.addEventListener('pointerdown', stop)
    el.addEventListener('wheel', stop, { passive: true })
    const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], .blocklyWidgetDiv, [data-keys="own"]')
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
      // the first-person rig owns the keys while you are walking
      if (useWalk.getState().on) return
      const k = e.key.toLowerCase()
      if ('wasd'.includes(k) && k.length === 1) keys.current.add(k)
      else if (k.startsWith('arrow') || '+=-_'.includes(k)) keys.current.add(k)
      else if (e.code === 'NumpadAdd') keys.current.add('+')
      else if (e.code === 'NumpadSubtract') keys.current.add('-')
    }
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      keys.current.delete(k)
      if (e.code === 'NumpadAdd') keys.current.delete('+')
      if (e.code === 'NumpadSubtract') keys.current.delete('-')
      if (k === 'shift') return
      for (const x of [...keys.current]) if (x.length === 1 && x === k) keys.current.delete(x)
    }
    const clear = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      el.removeEventListener('pointerdown', stop)
      el.removeEventListener('wheel', stop)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [gl])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const c = controls
    if (!c) return
    const a = anim.current
    if (a) {
      a.t = Math.min(1, a.t + dtRaw / a.dur)
      const k = 1 - (1 - a.t) ** 3
      c.target.lerpVectors(a.fromT, a.toT, k)
      camera.position.lerpVectors(a.fromP, a.toP, k)
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = a.fromZ + (a.toZ - a.fromZ) * k
        camera.updateProjectionMatrix()
      }
      c.update()
      if (a.t >= 1) anim.current = null
      return
    }
    if (!keys.current.size) return
    const s = useGarden.getState()
    const ui = useUi.getState()
    if (s.brain || s.bench || ui.help || ui.quick) return
    const hasSel = s.selection.length > 0 || !!s.selectedPipe
    let fwd = 0
    let rgt = 0
    let zoom = 0
    for (const k of keys.current) {
      if (k === 'w' || (k === 'arrowup' && !hasSel)) fwd += 1
      else if (k === 's' || (k === 'arrowdown' && !hasSel)) fwd -= 1
      else if (k === 'd' || (k === 'arrowright' && !hasSel)) rgt += 1
      else if (k === 'a' || (k === 'arrowleft' && !hasSel)) rgt -= 1
      else if (k === '+' || k === '=') zoom += 1
      else if (k === '-' || k === '_') zoom -= 1
    }
    if (zoom) bus.camera?.zoom(Math.exp(zoom * 1.4 * dt))
    if (fwd || rgt) {
      const f = bus.camera?.forward() ?? { x: 0, z: -1 }
      const speed = camera instanceof THREE.OrthographicCamera ? (size.width * 0.45) / camera.zoom : camera.position.distanceTo(c.target) * 0.75
      const l = Math.hypot(fwd, rgt) || 1
      const m = (speed * dt) / l
      bus.camera?.pan((f.x * fwd + -f.z * rgt) * m, (f.z * fwd + f.x * rgt) * m)
    }
  })
  return null
}

/* ------------------------------------------------------------------ picking, box select, menu, double-click */

/** the item or pipe under a screen point */
export function pickAt(scene: THREE.Object3D, camera: THREE.Camera, rect: DOMRect, cx: number, cy: number): MenuTarget {
  const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const hits = ray.intersectObjects(scene.children, true)
  for (const h of hits) {
    if (h.object.type === 'Line2' || !(h.object as THREE.Mesh).isMesh) continue
    // instanced plants: the hit carries the instance, the mesh carries the id per instance
    const id = itemIdOf(h.object, h.instanceId)
    if (id) return { kind: 'item', id }
    const pipe = pipeIdOf(h.object)
    if (pipe) return { kind: 'pipe', id: pipe }
    return { kind: 'ground' }
  }
  return { kind: 'ground' }
}

function DomInput() {
  const { gl, scene, camera, controls } = useThree()
  const live = useRef({ scene, camera, controls: controls as Controls | null })
  live.current = { scene, camera, controls: controls as Controls | null }

  useEffect(() => {
    const el = gl.domElement
    const host = el.parentElement as HTMLElement
    const pick = (cx: number, cy: number) => pickAt(live.current.scene, live.current.camera, el.getBoundingClientRect(), cx, cy)
    const groundAt = (cx: number, cy: number) => bus.camera?.ground(cx, cy) ?? { x: 0, z: 0 }

    const idle = () => {
      const s = useGarden.getState()
      return !s.placing && !s.connecting && !s.brain && !s.bench && useSpaceTool.getState().mode === 'off'
    }

    /** project an item's footprint to the screen and test it against a pixel box */
    const inBox = (g: Garden, it: Item, b: { x0: number; y0: number; x1: number; y1: number }) => {
      const f = footprint(g, it)
      const h = Math.min(sizeOf(it).h, 1)
      let minX = Number.POSITIVE_INFINITY
      let maxX = Number.NEGATIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let maxY = Number.NEGATIVE_INFINITY
      for (const [x, z] of [
        [f.x0, f.z0],
        [f.x1, f.z0],
        [f.x0, f.z1],
        [f.x1, f.z1],
      ] as const)
        for (const y of [0, h]) {
          const p = bus.camera?.toScreen(x, y, z)
          if (!p) continue
          minX = Math.min(minX, p.x)
          maxX = Math.max(maxX, p.x)
          minY = Math.min(minY, p.y)
          maxY = Math.max(maxY, p.y)
        }
      return minX <= b.x1 && maxX >= b.x0 && minY <= b.y1 && maxY >= b.y0
    }

    // ---- box select: left-drag on bare ground in 2D, Shift-drag in 3D (mouse and pen; one finger pans) ----
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch' || !idle() || useWalk.getState().on) return
      if ((e.target as HTMLElement) !== el) return
      const view = useGarden.getState().view
      if (view === '3d' && !e.shiftKey) return
      if (view === '2d' && (e.ctrlKey || e.metaKey)) return
      if (pick(e.clientX, e.clientY).kind !== 'ground') return
      e.stopPropagation()
      const additive = e.shiftKey
      const base = additive ? useGarden.getState().selection : []
      const sx = e.clientX
      const sy = e.clientY
      let dragged = false
      const move = (ev: PointerEvent) => {
        if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return
        dragged = true
        useUi.getState().setBox({ x0: Math.min(sx, ev.clientX), y0: Math.min(sy, ev.clientY), x1: Math.max(sx, ev.clientX), y1: Math.max(sy, ev.clientY) })
      }
      const end = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        const box = useUi.getState().box
        useUi.getState().setBox(undefined)
        bus.lastBoxAt = performance.now()
        const s = useGarden.getState()
        if (!dragged || !box) {
          if (!additive) s.select(undefined)
          return
        }
        const g = s.garden
        if (!g) return
        const hit = g.items.filter((i) => !i.parent && inBox(g, i, box)).map((i) => i.id)
        const next = additive ? [...new Set([...base, ...hit])] : hit
        s.selectMany(next)
        if (hit.length) s.say(`Selected ${next.length} ${next.length === 1 ? 'thing' : 'things'}. Drag one to move them all.`)
        void ev
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }

    // ---- menu: right-click (no drag) and long-press ----
    const openMenuAt = (cx: number, cy: number) => {
      const target = pick(cx, cy)
      const at = groundAt(cx, cy)
      const s = useGarden.getState()
      if (target.kind === 'item') {
        if (!s.selection.includes(target.id)) s.select(target.id)
      } else if (target.kind === 'pipe') s.selectPipe(target.id)
      useUi.getState().openMenu({ x: cx, y: cy, target, at })
    }
    let rd: { x: number; y: number; t: number } | undefined
    let lp: ReturnType<typeof setTimeout> | undefined
    let lpStart: { x: number; y: number } | undefined
    const pdown = (e: PointerEvent) => {
      if (useWalk.getState().on) return
      if (e.button === 2) rd = { x: e.clientX, y: e.clientY, t: performance.now() }
      if (e.pointerType === 'touch' && e.isPrimary && (e.target as HTMLElement) === el) {
        lpStart = { x: e.clientX, y: e.clientY }
        clearTimeout(lp)
        lp = setTimeout(() => {
          if (!lpStart || useGarden.getState().dragging) return
          navigator.vibrate?.(15)
          openMenuAt(lpStart.x, lpStart.y)
          lpStart = undefined
        }, 520)
      } else if (e.pointerType === 'touch') {
        clearTimeout(lp)
        lpStart = undefined
      }
    }
    const pmove = (e: PointerEvent) => {
      if (lpStart && Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 9) {
        clearTimeout(lp)
        lpStart = undefined
      }
    }
    const pup = (e: PointerEvent) => {
      clearTimeout(lp)
      lpStart = undefined
      if (e.button === 2 && rd) {
        const moved = Math.hypot(e.clientX - rd.x, e.clientY - rd.y)
        const quick = performance.now() - rd.t < 700
        rd = undefined
        if (moved < 6 && quick && !useGarden.getState().bench) openMenuAt(e.clientX, e.clientY)
      }
    }
    const ctx = (e: Event) => e.preventDefault()

    // ---- double-click: zoom to it, plants open their card ----
    const dbl = (e: MouseEvent) => {
      const s = useGarden.getState()
      if (s.placing || s.connecting || useWalk.getState().on) return
      const t = pick(e.clientX, e.clientY)
      if (t.kind === 'item') {
        const it = s.garden?.items.find((i) => i.id === t.id)
        bus.camera?.frame([t.id])
        if (it?.thing === 'plant' && it.plantId) useUi.getState().setInfo(it.plantId)
      } else if (t.kind === 'ground') bus.camera?.frame(undefined)
    }

    host.addEventListener('pointerdown', down, true)
    el.addEventListener('pointerdown', pdown)
    window.addEventListener('pointermove', pmove)
    window.addEventListener('pointerup', pup)
    window.addEventListener('pointercancel', pup)
    el.addEventListener('contextmenu', ctx)
    el.addEventListener('dblclick', dbl)
    return () => {
      host.removeEventListener('pointerdown', down, true)
      el.removeEventListener('pointerdown', pdown)
      window.removeEventListener('pointermove', pmove)
      window.removeEventListener('pointerup', pup)
      window.removeEventListener('pointercancel', pup)
      el.removeEventListener('contextmenu', ctx)
      el.removeEventListener('dblclick', dbl)
      clearTimeout(lp)
    }
  }, [gl])
  return null
}

/* ------------------------------------------------------------------ dragging a handle */

/** run a handle drag: the camera holds still and the whole drag is one undo step */
function trackDrag(e: { nativeEvent?: PointerEvent }, controls: Controls | null, move: (pt: { x: number; z: number }, ev: PointerEvent) => void, onEnd?: () => void) {
  const s = useGarden.getState()
  s.beginGesture()
  if (controls) controls.enabled = false
  const mv = (ev: PointerEvent) => {
    const p = bus.camera?.ground(ev.clientX, ev.clientY)
    if (p) move(p, ev)
  }
  const up = () => {
    window.removeEventListener('pointermove', mv)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    useGarden.getState().endGesture()
    if (controls) controls.enabled = true
    useHover.getState().set({})
    onEnd?.()
  }
  window.addEventListener('pointermove', mv)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  void e
}

const deg = (r: number) => `${Math.round(((r * 180) / Math.PI + 360) % 360)}°`

function RotateGizmo({ g }: { g: Garden }) {
  const selection = useGarden((s) => s.selection)
  const dragging = useGarden((s) => s.dragging)
  const walking = useWalk((s) => s.on)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as Controls | null
  const knob = useRef<THREE.Mesh>(null)
  // where the handle was grabbed: it stays put while you turn instead of orbiting with the selection
  const held = useRef<{ x: number; z: number } | undefined>(undefined)
  const [turning, setTurning] = useState(false)
  const [label, setLabel] = useState('')
  const roots = useMemo(() => rootsOf(g, selection).filter((r) => !r.parent), [g, selection])
  const info = useMemo(() => {
    if (!roots.length) return undefined
    let x0 = Number.POSITIVE_INFINITY
    let x1 = Number.NEGATIVE_INFINITY
    let z0 = Number.POSITIVE_INFINITY
    let z1 = Number.NEGATIVE_INFINITY
    for (const r of roots) {
      const f = footprint(g, r)
      x0 = Math.min(x0, f.x0)
      x1 = Math.max(x1, f.x1)
      z0 = Math.min(z0, f.z0)
      z1 = Math.max(z1, f.z1)
    }
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 }
  }, [g, roots])
  const single = roots.length === 1
  const rot = single ? (roots[0] as Item).rot : 0
  const at = useMemo(() => new THREE.Vector3(info?.cx ?? 0, 0, info?.cz ?? 0), [info])
  useFrame(() => {
    if (!knob.current || !info) return
    knob.current.scale.setScalar(pxWorld(camera, size.height, at, 11) / 0.1)
  })
  if (!info || dragging || walking) return null
  // the handle sits just past the corner of the selection (the amber outline already shows what is picked):
  // a ring the size of the whole footprint used to cover the garden and swallow taps
  const pad = Math.max(0.2, pxWorld(camera, size.height, at, 18))
  const cos = Math.cos(rot)
  const sin = Math.sin(rot)
  const ox = (info.hx + pad) * cos + (info.hz + pad) * sin
  const oz = -(info.hx + pad) * sin + (info.hz + pad) * cos
  const kx = held.current?.x ?? info.cx + ox
  const kz = held.current?.z ?? info.cz + oz

  const start = (e: { stopPropagation: () => void; nativeEvent: PointerEvent }) => {
    e.stopPropagation()
    const s = useGarden.getState()
    const ids = roots.map((r) => r.id)
    const base = new Map(roots.map((r) => [r.id, { x: r.x, z: r.z, rot: r.rot }]))
    const a0 = Math.atan2(kx - info.cx, kz - info.cz)
    held.current = { x: kx, z: kz }
    setTurning(true)
    trackDrag(
      e,
      controls,
      (pt, ev) => {
        const a = Math.atan2(pt.x - info.cx, pt.z - info.cz)
        let delta = a - a0
        const free = ev.ctrlKey || ev.metaKey
        if (single) {
          const from = (base.get(ids[0] as string) as { rot: number }).rot
          const target = free ? normAngle(from + delta) : snapAngle(from + delta, ev.shiftKey ? 45 : 15)
          delta = target - from
        } else if (!free) {
          delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12)
        }
        s.edit((d) => {
          for (const id of ids) {
            const it = d.items.find((i) => i.id === id)
            const b = base.get(id)
            if (it && b) (it.x = b.x), (it.z = b.z), (it.rot = b.rot)
          }
          rotateItems(d, ids, delta)
        })
        useHover.getState().set({ handle: 'rot' })
        setLabel(
          single
            ? deg(normAngle((base.get(ids[0] as string) as { rot: number }).rot + delta))
            : `${Math.round((delta * 180) / Math.PI)}°`,
        )
      },
      () => {
        held.current = undefined
        setTurning(false)
      },
    )
  }
  return (
    <group>
      <mesh ref={knob} position={[kx, 0.06, kz]} renderOrder={31} onPointerDown={start} onPointerOver={() => useHover.getState().set({ handle: 'rot' })} onPointerOut={() => !turning && useHover.getState().set({})}>
        <sphereGeometry args={[0.1, 20, 14]} />
        <meshBasicMaterial color="#FFFFFF" depthTest={false} transparent />
      </mesh>
      <mesh position={[kx, 0.06, kz]} raycast={() => null} renderOrder={30} scale={pxWorld(camera, size.height, at, 15) / 0.1}>
        <sphereGeometry args={[0.1, 20, 14]} />
        <meshBasicMaterial color={AMBER} depthTest={false} transparent />
      </mesh>
      {turning && (
        <Html position={[kx, 0.06, kz]} center zIndexRange={[6, 0]} style={{ pointerEvents: 'none', transform: 'translate(0,-26px)' }}>
          <div className="rounded-full border-2 border-ink bg-paper px-1.5 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap text-ink">
            {label}
          </div>
        </Html>
      )}
    </group>
  )
}

/** edge handles for beds, rows, paths, fences... (drag to size) */
function ResizeHandles({ g }: { g: Garden }) {
  const id = useGarden((s) => s.selected)
  const dragging = useGarden((s) => s.dragging)
  const walking = useWalk((s) => s.on)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as Controls | null
  const labelRef = useRef<HTMLDivElement>(null)
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const it = g.items.find((i) => i.id === id)
  const t = it && !it.parent ? getThing(it.thing) : undefined
  useFrame(() => {
    if (!it) return
    const at = new THREE.Vector3(it.x, 0, it.z)
    const s = pxWorld(camera, size.height, at, 7) / 0.1
    for (const m of refs.current) m?.scale.setScalar(s)
  })
  if (!it || !t?.resizable || dragging || getSmart(it.thing) || walking) return null
  const sz = sizeOf(it)
  const c = Math.cos(it.rot)
  const s = Math.sin(it.rot)
  const thin = it.thing === 'fence' || it.thing === 'nft-channel'
  const handles: { axis: 'w' | 'd'; sign: 1 | -1 }[] = [
    { axis: 'w', sign: 1 },
    { axis: 'w', sign: -1 },
    ...(thin ? [] : ([{ axis: 'd', sign: 1 }, { axis: 'd', sign: -1 }] as const)),
  ]
  const minOf = (axis: 'w' | 'd') => (axis === 'd' && it.thing === 'nft-channel' ? 0.1 : it.thing === 'path' && axis === 'd' ? 0.2 : 0.3)
  const maxOf = t.group === 'structures' ? 20 : it.thing === 'row' ? 50 : 5
  const wpos = (lx: number, lz: number) => ({ x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c })

  const start = (axis: 'w' | 'd', sign: 1 | -1) => (e: { stopPropagation: () => void; nativeEvent: PointerEvent }) => {
    e.stopPropagation()
    const st = useGarden.getState()
    const base = JSON.parse(JSON.stringify(g.items)) as Item[]
    const b0 = base.find((x) => x.id === it.id) as Item
    const sz0 = sizeOf(b0)
    const rot = b0.rot
    const cc = Math.cos(rot)
    const ss = Math.sin(rot)
    trackDrag(e, controls, (pt, ev) => {
      const dx = pt.x - b0.x
      const dz = pt.z - b0.z
      // pointer in the item's own frame
      const lx = dx * cc - dz * ss
      const lz = dx * ss + dz * cc
      const edge = (axis === 'w' ? lx : lz) * sign
      const half0 = (axis === 'w' ? sz0.w : sz0.d) / 2
      const step = ev.ctrlKey || ev.metaKey ? 0.01 : 0.05
      const newSize = clamp(snap(edge + half0, step), minOf(axis), maxOf)
      const shift = ((newSize - (axis === 'w' ? sz0.w : sz0.d)) / 2) * sign
      const nx = b0.x + (axis === 'w' ? shift * cc : shift * ss)
      const nz = b0.z + (axis === 'w' ? -shift * ss : shift * cc)
      const next = { ...b0, x: nx, z: nz, [axis]: newSize }
      const cand = { thing: b0.thing, x: nx, z: nz, rot, w: next.w ?? sz0.w, d: next.d ?? sz0.d }
      const rest = { ...g, items: base.filter((q) => q.id !== b0.id) }
      if (overlapping(rest, cand) && !overlapping(rest, { thing: b0.thing, x: b0.x, z: b0.z, rot, w: sz0.w, d: sz0.d })) return
      st.edit((d) => {
        d.items = JSON.parse(JSON.stringify(base)) as Item[]
        const x = d.items.find((q) => q.id === b0.id)
        if (!x) return
        x.x = Math.round(nx * 1000) / 1000
        x.z = Math.round(nz * 1000) / 1000
        x[axis] = newSize
        const half = newSize / 2
        // plants that would fall outside are left out only while it stays small: the base is restored on every move
        d.items = d.items.filter((q) => q.parent !== x.id || Math.abs(axis === 'w' ? q.x : q.z) <= half + 1e-6)
      })
      if (labelRef.current) labelRef.current.textContent = `${(axis === 'w' ? newSize : (next.w ?? sz0.w)).toFixed(2)} × ${(axis === 'd' ? newSize : (next.d ?? sz0.d)).toFixed(2)} m`
    })
  }
  return (
    <group>
      {handles.map((h, i) => {
        const p = wpos(h.axis === 'w' ? (h.sign * sz.w) / 2 : 0, h.axis === 'd' ? (h.sign * sz.d) / 2 : 0)
        return (
          <mesh
            key={`${h.axis}${h.sign}`}
            ref={(m) => void (refs.current[i] = m)}
            position={[p.x, 0.05, p.z]}
            rotation-y={it.rot + (h.axis === 'd' ? Math.PI / 2 : 0)}
            renderOrder={31}
            onPointerDown={start(h.axis, h.sign)}
            onPointerOver={() => useHover.getState().set({ handle: h.axis === 'w' ? 'ew' : 'ns' })}
            onPointerOut={() => useHover.getState().set({})}
          >
            <boxGeometry args={[0.1, 0.1, 0.16]} />
            <meshBasicMaterial color="#FFFFFF" depthTest={false} transparent />
          </mesh>
        )
      })}
      <Html position={[it.x, 0.05, it.z]} center zIndexRange={[6, 0]} style={{ pointerEvents: 'none', transform: 'translate(0,28px)' }}>
        <div ref={labelRef} className="rounded-full border-2 border-ink bg-paper px-2 py-0.5 font-mono text-[10px] font-bold whitespace-nowrap text-ink">
          {sz.w.toFixed(2)} × {sz.d.toFixed(2)} m
        </div>
      </Html>
    </group>
  )
}

/* ------------------------------------------------------------------ guides while dragging */

function Guides() {
  const guides = useDragState((s) => s.guides)
  const copy = useDragState((s) => s.copy)
  const dragging = useGarden((s) => s.dragging)
  const walking = useWalk((s) => s.on)
  const x = useDragState((s) => s.x)
  const z = useDragState((s) => s.z)
  if (!dragging || walking) return null
  return (
    <group>
      {guides.map((q, i) => (
        <Line
          key={`${q.axis}${q.at}${i}`}
          points={q.axis === 'x' ? [[q.at, 0.05, q.a - 0.3], [q.at, 0.05, q.b + 0.3]] : [[q.a - 0.3, 0.05, q.at], [q.b + 0.3, 0.05, q.at]]}
          color={q.plot ? '#2E9BFF' : '#FF2D95'}
          lineWidth={1.6}
          dashed
          dashSize={0.12}
          gapSize={0.07}
          depthTest={false}
          renderOrder={40}
        />
      ))}
      {copy && (
        <Html position={[x, 0.3, z]} center zIndexRange={[7, 0]} style={{ pointerEvents: 'none', transform: 'translate(0,-34px)' }}>
          <div className="rounded-full border-2 border-ink bg-sprout px-2 py-0.5 text-[11px] font-bold text-ink">+ Copy</div>
        </Html>
      )}
    </group>
  )
}

export function InputLayer({ g }: { g: Garden }) {
  // while an item is held, Alt turns the drop into a copy
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (useGarden.getState().dragging && e.key === 'Alt') {
        e.preventDefault()
        useDragState.getState().set({ copy: e.type === 'keydown' })
      }
    }
    window.addEventListener('keydown', on)
    window.addEventListener('keyup', on)
    return () => {
      window.removeEventListener('keydown', on)
      window.removeEventListener('keyup', on)
    }
  }, [])
  return (
    <>
      <CameraRig />
      <DomInput />
      <RotateGizmo g={g} />
      <ResizeHandles g={g} />
      <Guides />
    </>
  )
}
