'use client'
/**
 * Every wire in the garden, as a thin coloured cable between the two parts' pin areas.
 * Short runs sag, long runs drop to the ground and run along it (see lib/wiring/route.ts).
 */
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Garden } from '@/model/garden'
import { useGarden } from '@/lib/store'
import { cablePath, lanesOf } from '@/lib/wiring/route'

const R = 0.0032

function Cable({ pts, color, hot }: { pts: [number, number, number][]; color: string; hot: boolean }) {
  const geo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal')
    const len = curve.getLength()
    return new THREE.TubeGeometry(curve, Math.max(12, Math.round(len / 0.04)), R, 6, false)
  }, [pts])
  return (
    <mesh geometry={geo} castShadow={false} receiveShadow userData={{ cable: true }}>
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.05} emissive={hot ? color : '#000'} emissiveIntensity={hot ? 0.5 : 0} />
    </mesh>
  )
}

export function Cables({ g: gProp }: { g?: Garden }) {
  const stored = useGarden((s) => s.garden)
  const selected = useGarden((s) => s.selected)
  const g = gProp ?? stored
  const paths = useMemo(() => {
    if (!g || !g.wires.length) return []
    const lanes = lanesOf(g.wires)
    return g.wires.flatMap((w) => {
      const l = lanes.get(w.id)
      const pts = cablePath(g, w, l?.lane, l?.lanes)
      return pts ? [{ id: w.id, pts, color: w.color, from: w.from.item, to: w.to.item }] : []
    })
  }, [g])
  if (!paths.length) return null
  return (
    <group name="cables">
      {paths.map((p) => (
        <Cable key={p.id} pts={p.pts} color={p.color} hot={!!selected && (selected === p.from || selected === p.to)} />
      ))}
    </group>
  )
}
