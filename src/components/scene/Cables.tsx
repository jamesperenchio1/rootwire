'use client'
/**
 * Every wire in the garden, as a thin coloured cable between the two parts' pin areas.
 * Short runs sag, long runs drop to the ground and run along it (see lib/wiring/route.ts).
 */
import { useMemo } from 'react'
import { Html } from '@react-three/drei'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { create } from 'zustand'
import * as THREE from 'three'
import type { Garden } from '@/model/garden'
import { useGarden } from '@/lib/store'
import { cablePath, lanesOf } from '@/lib/wiring/route'

const R = 0.0032
const AMBER = '#FFC21A'
const noop = () => {} // a handler makes the mesh pickable; GardenCanvas's click reads it via e.intersections

/** which cable is picked for hand routing (3D only, not saved) */
export const useCableSel = create<{ id?: string; set: (id?: string) => void }>((set) => ({ id: undefined, set: (id) => set({ id }) }))
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const snap = (n: number) => Math.round(n * 40) / 40

/** a clip: drag it along the floor (or the height it sits at); right-click or double-click removes it */
function Clip({ wireId, i, at }: { wireId: string; i: number; at: { x: number; y: number; z: number } }) {
  const { camera, gl } = useThree()
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const s = useGarden.getState()
    s.setDragging(`wire:${wireId}`)
    const ray = new THREE.Raycaster()
    const v = new THREE.Vector2()
    const pt = new THREE.Vector3()
    let last: { x: number; z: number } | undefined
    const move = (ev: PointerEvent) => {
      const rect = gl.domElement.getBoundingClientRect()
      v.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1)
      ray.setFromCamera(v, camera)
      plane.constant = -at.y
      if (ray.ray.intersectPlane(plane, pt)) last = { x: snap(pt.x), z: snap(pt.z) }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      s.setDragging(undefined)
      if (!last) return
      const d = last
      s.edit((g) => {
        const w = g.wires.find((q) => q.id === wireId)
        if (w?.clips?.[i]) {
          w.clips[i].x = d.x
          w.clips[i].z = d.z
          w.auto = false
        }
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const remove = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    useGarden.getState().edit((g) => void g.wires.find((q) => q.id === wireId)?.clips?.splice(i, 1))
  }
  return (
    <mesh position={[at.x, at.y + 0.03, at.z]} onPointerDown={down} onDoubleClick={remove} onContextMenu={remove} renderOrder={10}>
      <sphereGeometry args={[0.045, 14, 10]} />
      <meshBasicMaterial color={AMBER} depthTest={false} transparent opacity={0.95} />
    </mesh>
  )
}

/** where along the cable (by index order of clips) a new clip at point p belongs */
function insertIndex(pts: [number, number, number][], clips: { x: number; z: number }[], p: THREE.Vector3): number {
  // distance along the path of each clip and of the click, projected on the nearest segment
  const along = (q: { x: number; z: number }) => {
    let best = 0
    let bd = Infinity
    pts.forEach((a, k) => {
      const d = Math.hypot(a[0] - q.x, a[2] - q.z)
      if (d < bd) {
        bd = d
        best = k
      }
    })
    return best
  }
  const at = along({ x: p.x, z: p.z })
  let idx = 0
  clips.forEach((c) => {
    if (along(c) <= at) idx++
  })
  return idx
}

function Cable({ id, pts, color, hot, picked }: { id: string; pts: [number, number, number][]; color: string; hot: boolean; picked: boolean }) {
  const { geo, hit } = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal')
    const len = curve.getLength()
    const segs = Math.max(12, Math.round(len / 0.04))
    // a fatter invisible tube to click on: the cable itself is only a few millimetres thick
    return { geo: new THREE.TubeGeometry(curve, segs, R, 6, false), hit: new THREE.TubeGeometry(curve, segs, 0.03, 5, false) }
  }, [pts])
  return (
    <mesh geometry={geo} castShadow={false} receiveShadow userData={{ cable: true }}>
      <mesh geometry={hit} userData={{ cableId: id }} onClick={noop}>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.05} emissive={hot || picked ? color : '#000'} emissiveIntensity={picked ? 0.9 : hot ? 0.5 : 0} />
    </mesh>
  )
}

/**
 * A click that passed through a cable: pick it, or (when it is already picked) clip it there.
 * Called from the ground's click handler, because see-through shells above the cable would
 * otherwise swallow the event. Returns true when it used the click.
 */
export function clickCable(hits: { object: THREE.Object3D; point: THREE.Vector3 }[]): boolean {
  const h = hits.find((x) => x.object.userData?.cableId)
  if (!h) return false
  const id = h.object.userData.cableId as string
  const s = useGarden.getState()
  if (s.placing || s.connecting) return false
  if (useCableSel.getState().id !== id) {
    useCableSel.getState().set(id)
    return true
  }
  const w = s.garden?.wires.find((q) => q.id === id)
  if (!s.garden || !w) return true
  const pts = cablePath(s.garden, w) ?? []
  const idx = insertIndex(pts, w.clips ?? [], h.point)
  const at = { x: snap(h.point.x), y: Math.max(0.012, h.point.y), z: snap(h.point.z) }
  s.edit((g) => {
    const q = g.wires.find((x) => x.id === id)
    if (!q) return
    q.clips = q.clips ?? []
    q.clips.splice(idx, 0, at)
    q.auto = false
  })
  s.say('Clip added. Drag the amber dot to move it, double-click to remove it.')
  return true
}

export function Cables({ g: gProp }: { g?: Garden }) {
  const stored = useGarden((s) => s.garden)
  const selected = useGarden((s) => s.selected)
  const pickedId = useCableSel((s) => s.id)
  const g = gProp ?? stored
  const paths = useMemo(() => {
    if (!g || !g.wires.length) return []
    const lanes = lanesOf(g.wires)
    return g.wires.flatMap((w) => {
      const l = lanes.get(w.id)
      const pts = cablePath(g, w, l?.lane, l?.lanes)
      return pts ? [{ id: w.id, pts, color: w.color, from: w.from.item, to: w.to.item, clips: w.clips ?? [] }] : []
    })
  }, [g])
  if (!paths.length) return null
  const picked = paths.find((p) => p.id === pickedId)
  const mid = picked?.pts[Math.floor(picked.pts.length / 2)]
  return (
    <group name="cables">
      {paths.map((p) => (
        <Cable key={p.id} id={p.id} pts={p.pts} color={p.color} picked={p.id === pickedId} hot={!!selected && (selected === p.from || selected === p.to)} />
      ))}
      {picked?.clips.map((c, i) => (
        <Clip key={`${picked.id}-${i}-${c.x}-${c.z}`} wireId={picked.id} i={i} at={c} />
      ))}
      {picked && mid && (
        <Html position={[mid[0], mid[1] + 0.6, mid[2]]} center zIndexRange={[20, 0]}>
          <div className="flex gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-[#14181c]/95 p-1 text-[11px] text-white shadow-lg" onPointerDown={(e) => e.stopPropagation()}>
            <span className="px-1.5 py-1 text-white/60">{picked.clips.length ? `${picked.clips.length} clip${picked.clips.length > 1 ? 's' : ''}` : 'Click the cable to clip it'}</span>
            {picked.clips.length > 0 && (
              <button
                type="button"
                className="rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                onClick={() => useGarden.getState().edit((g) => void delete g.wires.find((q) => q.id === picked.id)!.clips)}
              >
                Tidy (auto route)
              </button>
            )}
            <button type="button" className="rounded bg-white/10 px-2 py-1 hover:bg-white/20" onClick={() => useCableSel.getState().set(undefined)}>
              Done
            </button>
          </div>
        </Html>
      )}
    </group>
  )
}
