'use client'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getPipeType, type PipeType } from '@/catalog/pipes'
import { getThing } from '@/catalog/things'
import { dripperLph, fittingOpen } from '@/lib/fittings'
import { pickItem, pickPipe } from '@/lib/connect'
import { plantSurface, sizeOf, worldPos } from '@/lib/layout'
import { insertBend, isSource, isTarget, moveBend, pipePoints, setEnd, targetAt, worldPorts } from '@/lib/pipes'
import { useHover } from '@/lib/input/ui'
import { usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'
import type { Garden, Pipe } from '@/model/garden'
import { create } from 'zustand'

const AMBER = '#F2B33D'
const LEAF = '#5DC47A'
const Y = new THREE.Vector3(0, 1, 0)
/** the grey a pipe takes when the last step pushed no water through it */
const DRY_TO = new THREE.Color('#8f8a80')
const DRY_CACHE = new Map<string, THREE.Color>()
const dryOf = (hex: string) => {
  const hit = DRY_CACHE.get(hex)
  if (hit) return hit
  const c = new THREE.Color(hex).lerp(DRY_TO, 0.7)
  DRY_CACHE.set(hex, c)
  return c
}

/** while a bend or end handle is being dragged: where it is now (committed on release) */
export const usePipeDrag = create<{ drag?: { pipeId: string; which: number | 'from' | 'to'; x: number; z: number }; set: (d?: { pipeId: string; which: number | 'from' | 'to'; x: number; z: number }) => void }>((set) => ({
  set: (drag) => set({ drag }),
}))

/* ------------------------------------------------------------------ geometry */

function sampled(pipe: Pick<Pipe, 'from' | 'to' | 'bends'>, r: number, hose: boolean): THREE.Vector3[] {
  const raw = pipePoints(pipe).map((p) => new THREE.Vector3(p.x, Math.max(p.y, r), p.z))
  // drop repeated points
  const pts = raw.filter((p, i) => i === 0 || p.distanceTo(raw[i - 1] as THREE.Vector3) > 1e-3)
  if (pts.length < 2) return pts.length ? [pts[0] as THREE.Vector3, (pts[0] as THREE.Vector3).clone().add(new THREE.Vector3(0.01, 0, 0))] : []
  const cr = hose ? 0.16 : 0.1
  const out: THREE.Vector3[] = [pts[0] as THREE.Vector3]
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1] as THREE.Vector3
    const v = pts[i] as THREE.Vector3
    const b = pts[i + 1] as THREE.Vector3
    const ra = Math.min(cr, a.distanceTo(v) / 2)
    const rb = Math.min(cr, b.distanceTo(v) / 2)
    const p1 = v.clone().add(a.clone().sub(v).normalize().multiplyScalar(ra))
    const p2 = v.clone().add(b.clone().sub(v).normalize().multiplyScalar(rb))
    for (let k = 0; k <= 6; k++) {
      const t = k / 6
      out.push(
        new THREE.Vector3()
          .addScaledVector(p1, (1 - t) * (1 - t))
          .addScaledVector(v, 2 * (1 - t) * t)
          .addScaledVector(p2, t * t),
      )
    }
  }
  out.push(pts[pts.length - 1] as THREE.Vector3)
  // resample so tubes and arrows are evenly spread, then give hoses a gentle wobble
  const poly = new THREE.CatmullRomCurve3(out, false, 'catmullrom', 0)
  const len = poly.getLength()
  const n = Math.max(8, Math.ceil(len / 0.12))
  const res: THREE.Vector3[] = []
  for (let i = 0; i <= n; i++) res.push(poly.getPointAt(i / n))
  if (hose) {
    for (let i = 1; i < res.length - 1; i++) {
      const tan = (res[i + 1] as THREE.Vector3).clone().sub(res[i - 1] as THREE.Vector3)
      const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize()
      const s = i / n
      const fade = Math.min(1, s * len * 2, (1 - s) * len * 2)
      const w = Math.sin(s * len * 4.2) * 0.022 * fade
      ;(res[i] as THREE.Vector3).addScaledVector(side, w)
      // lies in lazy loops: lifts a little off the ground between the bends
      if ((res[i] as THREE.Vector3).y < r * 1.6) (res[i] as THREE.Vector3).y += Math.max(0, Math.sin(s * len * 4.2 + 1.2)) * 0.01 * fade
    }
  }
  return res
}

/** the centre line of a pipe as drawn (for the water particles in SimFx) */
export function pipeCurve(pipe: Pipe, type: PipeType) {
  const r = type.drawM / 2
  const pts = sampled(pipe, r, type.kind === 'hose')
  const curve = new THREE.CatmullRomCurve3(pts.length >= 2 ? pts : [new THREE.Vector3(), new THREE.Vector3(0.01, 0, 0)], false, 'centripetal')
  return { curve, len: curve.getLength(), r }
}

function PipeBody({ pipe, type, selected, glow, onClick }: { pipe: Pipe; type: PipeType; selected: boolean; glow: boolean; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const r = type.drawM / 2
  const hose = type.kind === 'hose'
  const { curve, geo, len } = useMemo(() => {
    const pts = sampled(pipe, r, hose)
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const L = c.getLength()
    return { curve: c, len: L, geo: new THREE.TubeGeometry(c, Math.max(8, Math.ceil(L / 0.06)), r, 8, false) }
  }, [pipe, r, hose])
  const halo = useMemo(() => (selected ? new THREE.TubeGeometry(curve, Math.max(8, Math.ceil(len / 0.06)), r * 1.5 + 0.008, 8, false) : undefined), [selected, curve, len, r])
  // thin pipes are hard to hit with a finger or mouse: an invisible fatter tube takes the clicks
  const hit = useMemo(() => new THREE.TubeGeometry(curve, Math.max(8, Math.ceil(len / 0.1)), Math.max(r * 1.5, 0.06), 6, false), [curve, len, r])
  useEffect(() => () => geo.dispose(), [geo])
  useEffect(() => () => hit.dispose(), [hit])
  useEffect(() => () => halo?.dispose(), [halo])

  // arrows and emitter dots, along the curve
  const arrows = useMemo(() => {
    const n = Math.max(1, Math.round(len / 1.0))
    return Array.from({ length: n }, (_, i) => (i + 0.5) / n)
  }, [len])
  const dots = useMemo(() => {
    if (type.kind === 'drip' && type.emitterSpacingM) {
      const n = Math.min(400, Math.floor(len / type.emitterSpacingM))
      return Array.from({ length: n }, (_, i) => (i + 0.5) / n)
    }
    if (type.kind === 'soaker') {
      const n = Math.min(600, Math.floor(len / 0.08))
      return Array.from({ length: n }, (_, i) => (i + 0.5) / n)
    }
    return []
  }, [type, len])
  const arrowRef = useRef<THREE.InstancedMesh>(null)
  const dotRef = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = arrowRef.current
    if (!m) return
    const o = new THREE.Object3D()
    arrows.forEach((u, i) => {
      const p = curve.getPointAt(u)
      const t = curve.getTangentAt(u).normalize()
      // lie the arrow on top of the pipe, pointing along the flow
      o.position.copy(p).add(new THREE.Vector3(0, r + 0.012, 0))
      o.quaternion.setFromUnitVectors(Y, t)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [arrows, curve, r])
  useLayoutEffect(() => {
    const m = dotRef.current
    if (!m) return
    const o = new THREE.Object3D()
    dots.forEach((u, i) => {
      const p = curve.getPointAt(u)
      o.position.copy(p).add(new THREE.Vector3(0, type.kind === 'soaker' ? r * 0.6 : -r * 0.2, 0))
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  }, [dots, curve, r, type])

  const pulse = useRef<THREE.MeshStandardMaterial>(null)
  const base = useMemo(() => new THREE.Color(type.color), [type.color])
  // while the garden is playing: grey the pipe when the last step moved nothing through it, a damp
  // sheen when it did. Read straight from the store in useFrame so no component re-renders per snap.
  const seen = useRef('')
  useFrame(({ clock }) => {
    const m = pulse.current
    if (!m) return
    const snap = usePlay.getState().snap
    const q = snap ? (snap.flows[pipe.id] ?? 0) : undefined
    const state = q === undefined ? 'off' : q > 0.005 ? 'flow' : 'dry'
    const mark = `${state}|${glow}|${selected}`
    if (mark !== seen.current) {
      seen.current = mark
      m.color.copy(state === 'dry' ? dryOf(type.color) : base)
      m.emissive.set(state === 'flow' ? '#0b4a68' : glow ? AMBER : selected ? '#6b4a00' : type.kind === 'hose' ? '#1f7a33' : '#000000')
      m.emissiveIntensity = state === 'flow' ? 0.35 : glow ? 0.8 : selected ? 0.5 : type.kind === 'hose' ? 0.35 : 0
      // while water runs the wall goes glassy so the water inside shows (hoses and drip lines are too narrow to bother)
      const glassy = state === 'flow' && type.kind === 'pipe'
      if (m.transparent !== glassy) {
        m.transparent = glassy
        m.depthWrite = !glassy
        m.needsUpdate = true
      }
      m.opacity = glassy ? 0.38 : 1
    }
    if (glow && state === 'off') m.emissiveIntensity = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5)
  })
  const endPt = curve.getPointAt(1)
  const endTan = curve.getTangentAt(1).normalize()
  return (
    <group>
      <mesh geometry={hit} onClick={onClick}>
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh geometry={geo} castShadow onClick={onClick}>
        <meshStandardMaterial ref={pulse} color={type.color} roughness={type.kind === 'pipe' ? 0.35 : 0.7} metalness={0} emissive={glow ? AMBER : selected ? '#6b4a00' : type.kind === 'hose' ? '#1f7a33' : '#000000'} emissiveIntensity={glow ? 0.8 : selected ? 0.5 : type.kind === 'hose' ? 0.35 : 0} />
      </mesh>
      {halo && (
        <mesh geometry={halo} raycast={() => null} renderOrder={2}>
          <meshBasicMaterial color={AMBER} transparent opacity={0.35} side={THREE.BackSide} depthWrite={false} />
        </mesh>
      )}
      {arrows.length > 0 && (
        <instancedMesh ref={arrowRef} args={[undefined, undefined, arrows.length]} raycast={() => null}>
          <coneGeometry args={[Math.max(0.016, r * 0.9), 0.07, 6]} />
          <meshBasicMaterial color={type.color === '#EDEBE6' ? '#2E7D4F' : '#FFD66B'} />
        </instancedMesh>
      )}
      {dots.length > 0 && (
        <instancedMesh ref={dotRef} args={[undefined, undefined, dots.length]} raycast={() => null}>
          <sphereGeometry args={[type.kind === 'soaker' ? 0.007 : 0.02, 8, 6]} />
          <meshStandardMaterial color={type.kind === 'soaker' ? '#3a2616' : '#4FC3F7'} emissive={type.kind === 'soaker' ? '#000' : '#1b6f95'} emissiveIntensity={0.6} />
        </instancedMesh>
      )}
      {/* micro-tube: a dripper at the end */}
      {type.kind === 'drip' && !type.emitterSpacingM && (
        <mesh position={[endPt.x, endPt.y, endPt.z]} quaternion={new THREE.Quaternion().setFromUnitVectors(Y, endTan)} raycast={() => null}>
          <cylinderGeometry args={[0.014, 0.01, 0.045, 8]} />
          <meshStandardMaterial color="#4FC3F7" />
        </mesh>
      )}
      {type.kind === 'sprinkler' && <SprinklerHead at={endPt} />}
    </group>
  )
}

function SprinklerHead({ at }: { at: THREE.Vector3 }) {
  return (
    <group position={[at.x, at.y, at.z]} raycast={() => null}>
      <mesh position-y={0.05}>
        <cylinderGeometry args={[0.012, 0.012, 0.1, 8]} />
        <meshStandardMaterial color="#3B82C4" />
      </mesh>
      <mesh position-y={0.11}>
        <sphereGeometry args={[0.03, 10, 8]} />
        <meshStandardMaterial color="#2B6AA8" />
      </mesh>
      <mesh position-y={0.2} raycast={() => null}>
        <coneGeometry args={[0.22, 0.2, 14, 1, true]} />
        <meshBasicMaterial color="#9AD7F5" transparent opacity={0.28} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

function Fittings({ pipe, type }: { pipe: Pipe; type: PipeType }) {
  const r = type.drawM / 2
  const items = useMemo(() => {
    const pts = sampled(pipe, r, false)
    if (pts.length < 2) return []
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    return pipe.fittings.map((f) => ({ f, p: c.getPointAt(Math.max(0, Math.min(1, f.t))), t: c.getTangentAt(Math.max(0, Math.min(1, f.t))).normalize() }))
  }, [pipe, r])
  return (
    <group>
      {items.map(({ f, p, t }) => {
        const q = new THREE.Quaternion().setFromUnitVectors(Y, t)
        if (f.kind === 'tee')
          return (
            <group key={f.id} position={p} raycast={() => null}>
              <mesh quaternion={q}>
                <cylinderGeometry args={[r * 1.5, r * 1.5, 0.07, 10]} />
                <meshStandardMaterial color="#D8D2C4" roughness={0.4} />
              </mesh>
              <mesh position-y={0.03}>
                <sphereGeometry args={[r * 1.6, 10, 8]} />
                <meshStandardMaterial color="#D8D2C4" roughness={0.4} />
              </mesh>
            </group>
          )
        if (f.kind === 'valve') {
          // green and lying flat when open, red with the handle across it when shut: readable from across the garden
          const open = fittingOpen(pipe, f)
          const body = open ? '#3FB562' : '#D93A33'
          const shine = open ? '#0f4a24' : '#500d0a'
          return (
            <group key={f.id} position={p} quaternion={q} raycast={() => null}>
              <mesh>
                <cylinderGeometry args={[r * 2.3, r * 2.3, 0.075, 12]} />
                <meshStandardMaterial color={body} metalness={0.2} roughness={0.45} emissive={shine} emissiveIntensity={0.55} />
              </mesh>
              {/* the stem and handle: along the pipe when open, across it when shut */}
              <mesh position={[0, 0.045, 0]}>
                <cylinderGeometry args={[0.009, 0.011, 0.05, 8]} />
                <meshStandardMaterial color={open ? '#2E7D4F' : '#8C1F1B'} metalness={0.4} roughness={0.4} />
              </mesh>
              <mesh position={[0, 0.072, 0]} rotation-z={open ? Math.PI / 2 : 0}>
                <boxGeometry args={[0.1, 0.014, 0.016]} />
                <meshStandardMaterial color={open ? '#1FBF5B' : '#FF4D6D'} emissive={shine} emissiveIntensity={0.5} />
              </mesh>
            </group>
          )
        }
        if (f.kind === 'dripper') {
          // bigger and bluer the more it gives: 2 L/h is a dot, 16 L/h is a fat blue bead
          const lph = dripperLph(pipe, f, type.emitterLph)
          const size = Math.min(0.032, 0.009 + lph * 0.0014)
          const glow = Math.min(1, 0.25 + lph / 14)
          return (
            <group key={f.id} position={[p.x, Math.max(0.012, p.y - r), p.z]} raycast={() => null}>
              <mesh position-y={-0.014}>
                <cylinderGeometry args={[size * 0.75, size * 0.45, 0.028, 8]} />
                <meshStandardMaterial color="#3AA6D0" emissive="#0b4a68" emissiveIntensity={glow} />
              </mesh>
              <mesh position-y={-0.032}>
                <sphereGeometry args={[size, 10, 8]} />
                <meshStandardMaterial color="#8ADCF5" emissive="#1b6f95" emissiveIntensity={glow} transparent opacity={0.9} />
              </mesh>
            </group>
          )
        }
        if (f.kind === 'end-cap')
          return (
            <group key={f.id} position={p} quaternion={q} raycast={() => null}>
              <mesh>
                <cylinderGeometry args={[r * 1.9, r * 1.9, 0.022, 12]} />
                <meshStandardMaterial color="#C9C4B8" roughness={0.5} />
              </mesh>
              <mesh position-y={0.012}>
                <cylinderGeometry args={[r * 1.35, r * 1.35, 0.012, 12]} />
                <meshStandardMaterial color="#8E887C" roughness={0.6} />
              </mesh>
            </group>
          )
        return (
          <mesh key={f.id} position={p} raycast={() => null}>
            <sphereGeometry args={[r * 1.4, 8, 6]} />
            <meshStandardMaterial color="#D8D2C4" />
          </mesh>
        )
      })}
    </group>
  )
}

/* ------------------------------------------------------------------ handles */

const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

function Handle({ pipe, which, at, color, size = 0.07 }: { pipe: Pipe; which: number | 'from' | 'to'; at: { x: number; y: number; z: number }; color: string; size?: number }) {
  const { camera, gl } = useThree()
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const s = useGarden.getState()
    s.setDragging(`pipe:${pipe.id}`)
    const ray = new THREE.Raycaster()
    const v = new THREE.Vector2()
    const pt = new THREE.Vector3()
    const place = (ev: PointerEvent) => {
      const rect = gl.domElement.getBoundingClientRect()
      v.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1)
      ray.setFromCamera(v, camera)
      plane.constant = -Math.max(0, at.y)
      if (!ray.ray.intersectPlane(plane, pt)) return undefined
      return { x: Math.round(pt.x * 20) / 20, z: Math.round(pt.z * 20) / 20 }
    }
    usePipeDrag.getState().set({ pipeId: pipe.id, which, x: at.x, z: at.z })
    const move = (ev: PointerEvent) => {
      const p = place(ev)
      if (p) usePipeDrag.getState().set({ pipeId: pipe.id, which, ...p })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const d = usePipeDrag.getState().drag
      usePipeDrag.getState().set(undefined)
      s.setDragging(undefined)
      if (!d) return
      if (Math.hypot(d.x - at.x, d.z - at.z) < 0.02) return
      s.edit((g) => {
        const p = g.pipes.find((q) => q.id === d.pipeId)
        if (!p) return
        if (typeof d.which === 'number') moveBend(p, d.which, d.x, d.z)
        else {
          const tgt = targetAt(g, d.x, d.z)
          if (d.which === 'to' && tgt) setEnd(g, p, 'to', { item: tgt.id, x: d.x, z: d.z })
          else {
            p[d.which] = { x: d.x, z: d.z, y: 0 }
            p.auto = false
          }
        }
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <mesh position={[at.x, Math.max(at.y, 0.07), at.z]} onPointerDown={down} renderOrder={10}>
      <sphereGeometry args={[size, 14, 10]} />
      <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ connect glow */

function Frame({ w, d, color, round }: { w: number; d: number; color: string; round?: boolean }) {
  const geo = useMemo(() => {
    const pad = 0.05
    const t = Math.max(0.035, Math.min(w, d) * 0.04)
    if (round) return new THREE.RingGeometry(w / 2 + pad - t, w / 2 + pad, 40)
    const s = new THREE.Shape()
    const hw = w / 2 + pad
    const hd = d / 2 + pad
    s.moveTo(-hw, -hd)
    s.lineTo(hw, -hd)
    s.lineTo(hw, hd)
    s.lineTo(-hw, hd)
    const h = new THREE.Path()
    h.moveTo(-hw + t, -hd + t)
    h.lineTo(-hw + t, hd - t)
    h.lineTo(hw - t, hd - t)
    h.lineTo(hw - t, -hd + t)
    s.holes.push(h)
    return new THREE.ShapeGeometry(s)
  }, [w, d, round])
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    if (mat.current) mat.current.opacity = 0.55 + 0.4 * Math.sin(clock.elapsedTime * 5)
  })
  return (
    <mesh geometry={geo} rotation-x={-Math.PI / 2} position-y={0.025} raycast={() => null} renderOrder={6}>
      <meshBasicMaterial ref={mat} color={color} transparent depthTest={false} />
    </mesh>
  )
}

function Marker({ at, color, onPick }: { at: { x: number; y: number; z: number }; color: string; onPick: () => void }) {
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + 0.25 * Math.sin(clock.elapsedTime * 5))
  })
  return (
    <mesh
      ref={ref}
      position={[at.x, Math.max(at.y, 0.08) + 0.04, at.z]}
      onClick={(e) => {
        e.stopPropagation()
        if (e.delta > 6) return
        onPick()
      }}
      renderOrder={9}
    >
      <sphereGeometry args={[0.085, 16, 12]} />
      <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} />
    </mesh>
  )
}

/** the glowing dots and outlines for the Connect water tool */
function ConnectGlow({ g }: { g: Garden }) {
  const c = useGarden((s) => s.connecting)
  const items = useMemo(() => {
    if (!c) return []
    const wantSource = !c.from
    return g.items.filter((it) => {
      if (wantSource) return isSource(g, it)
      if (!isTarget(g, it) || it.id === c.from?.item) return false
      // plants in a crowded bed are still tappable, but only sparse ones get their own glowing dot
      if (it.thing === 'plant' && it.parent) return g.items.filter((o) => o.parent === it.parent).length <= 4
      return true
    })
  }, [g, c])
  if (!c) return null
  const color = c.from ? LEAF : AMBER
  return (
    <>
      {items.map((it) => {
        const wp = worldPos(g, it)
        const sz = sizeOf(it)
        const ports = worldPorts(g, it).filter((p) => (c.from ? p.role === 'in' : p.role === 'out'))
        const port = ports.find((p) => p.name === 'in') ?? ports[0]
        const top = !it.parent
        const round = !!getThing(it.thing)?.round
        const fw = Math.max(0.16, it.thing === 'plant' ? 0.25 : sz.w)
        const fd = Math.max(0.16, it.thing === 'plant' ? 0.25 : sz.d)
        return (
          <group key={it.id}>
            {top && (
              <group position={[wp.x, 0, wp.z]} rotation-y={wp.rot}>
                <Frame w={fw} d={fd} color={color} round={round} />
              </group>
            )}
            {port && <Marker at={port} color={color} onPick={() => pickItem(it.id)} />}
            {it.thing === 'plant' && !port && (
              <Marker at={{ x: wp.x, y: plantSurface(g.items.find((p) => p.id === it.parent) ?? it), z: wp.z }} color={color} onPick={() => pickItem(it.id)} />
            )}
          </group>
        )
      })}
    </>
  )
}

/* ------------------------------------------------------------------ all pipes */

const PipeNode = memo(function PipeNode({ pipe, selected, glow }: { pipe: Pipe; selected: boolean; glow: boolean }) {
  const type = getPipeType(pipe.kind)
  if (!type) return null
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > 6) return
    const s = useGarden.getState()
    if (s.connecting) return pickPipe(pipe.id, e.point.x, e.point.z)
    if (s.placing) return
    if (s.selectedPipe === pipe.id) {
      s.edit((g) => {
        const p = g.pipes.find((q) => q.id === pipe.id)
        if (p) insertBend(p, Math.round(e.point.x * 20) / 20, Math.round(e.point.z * 20) / 20)
      })
      s.say('Bend added. Drag the yellow dot to move it.')
    } else s.selectPipe(pipe.id)
  }
  return (
    <group
      userData={{ pipeId: pipe.id }}
      onPointerOver={(e) => {
        e.stopPropagation()
        useHover.getState().set({ pipe: pipe.id })
      }}
      onPointerOut={() => useHover.getState().set({})}
    >
      <PipeBody pipe={pipe} type={type} selected={selected} glow={glow} onClick={click} />
      <Fittings pipe={pipe} type={type} />
    </group>
  )
})

export function Pipes({ g }: { g: Garden }) {
  const selectedPipe = useGarden((s) => s.selectedPipe)
  const connecting = useGarden((s) => s.connecting)
  const drag = usePipeDrag((s) => s.drag)
  const shown = useMemo(
    () =>
      g.pipes.map((p) => {
        if (!drag || drag.pipeId !== p.id) return p
        const q: Pipe = { ...p, bends: p.bends.map((b) => ({ ...b })), from: { ...p.from }, to: { ...p.to } }
        if (typeof drag.which === 'number') {
          const b = q.bends[drag.which]
          if (b) {
            b.x = drag.x
            b.z = drag.z
          }
        } else q[drag.which] = { ...q[drag.which], x: drag.x, z: drag.z }
        return q
      }),
    [g.pipes, drag],
  )
  const sel = shown.find((p) => p.id === selectedPipe)
  return (
    <group>
      {shown.map((p) => (
        <PipeNode key={p.id} pipe={p} selected={p.id === selectedPipe} glow={!!connecting && !connecting.from} />
      ))}
      {sel && (
        <group>
          {sel.bends.map((b, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: bends have no ids
            <Handle key={`${sel.id}-${i}`} pipe={sel} which={i} at={{ x: b.x, y: b.y ?? 0, z: b.z }} color={AMBER} />
          ))}
          {!sel.from.item && <Handle pipe={sel} which="from" at={{ x: sel.from.x, y: sel.from.y ?? 0, z: sel.from.z }} color="#FFFFFF" size={0.08} />}
          <Handle pipe={sel} which="to" at={{ x: sel.to.x, y: sel.to.y ?? 0, z: sel.to.z }} color="#FFFFFF" size={0.08} />
        </group>
      )}
      <ConnectGlow g={g} />
    </group>
  )
}

if (typeof window !== 'undefined') Object.assign(window, { __connect: { pickItem, pickPipe } })
