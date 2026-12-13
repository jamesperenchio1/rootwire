'use client'
import { useFrame } from '@react-three/fiber'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { bornAt, puffs } from '@/lib/fresh'

const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2

/** was this item put down a moment ago (decided once, when it mounts)? */
export const useJustPlaced = (id: string) => useState(() => {
  const t = bornAt(id)
  return t !== undefined && Date.now() - t < 800
})[0]

/** pops its target in: scale 0.5 to 1 with a little overshoot, then removes itself */
export function PopIn({ target }: { target: RefObject<THREE.Object3D | null> }) {
  const t = useRef(0)
  const [done, setDone] = useState(false)
  useLayoutEffect(() => {
    target.current?.scale.setScalar(0.5)
  }, [target])
  useFrame((_, dt) => {
    const o = target.current
    if (!o || done) return
    t.current = Math.min(1, t.current + dt / 0.42)
    o.scale.setScalar(0.5 + 0.5 * easeOutBack(t.current))
    if (t.current >= 1) {
      o.scale.setScalar(1)
      setDone(true)
    }
  })
  return null
}

const MAX = 24 * 40
/** soft dust that lifts off where something was put down */
export function Puffs() {
  const ref = useRef<THREE.Points>(null)
  const geo = useRef<THREE.BufferGeometry>(null)
  const seen = useRef(new Set<number>())
  const parts = useRef<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; at: number }[]>([])
  const pos = useRef(new Float32Array(MAX * 3))
  useFrame(() => {
    const now = Date.now()
    for (const p of puffs) {
      if (seen.current.has(p.at + p.x * 1000 + p.z)) continue
      seen.current.add(p.at + p.x * 1000 + p.z)
      for (let i = 0; i < 18 && parts.current.length < MAX; i++) {
        const a = Math.random() * Math.PI * 2
        const sp = (0.25 + Math.random() * 0.5) * (0.6 + p.r)
        parts.current.push({ x: p.x + Math.cos(a) * p.r * 0.6, y: p.y + 0.03, z: p.z + Math.sin(a) * p.r * 0.6, vx: Math.cos(a) * sp, vy: 0.25 + Math.random() * 0.35, vz: Math.sin(a) * sp, at: now })
      }
    }
    if (seen.current.size > 200) seen.current.clear()
    const g = geo.current
    if (!g) return
    parts.current = parts.current.filter((q) => now - q.at < 900)
    const arr = pos.current
    const n = parts.current.length
    for (let i = 0; i < n; i++) {
      const q = parts.current[i] as (typeof parts.current)[number]
      const t = (now - q.at) / 1000
      arr[i * 3] = q.x + q.vx * t
      arr[i * 3 + 1] = q.y + q.vy * t - 0.3 * t * t
      arr[i * 3 + 2] = q.z + q.vz * t
    }
    const attr = g.getAttribute('position') as THREE.BufferAttribute
    attr.needsUpdate = true
    g.setDrawRange(0, n)
    if (ref.current) ref.current.visible = n > 0
  })
  return (
    <points ref={ref} frustumCulled={false} raycast={() => null} visible={false}>
      <bufferGeometry ref={geo}>
        <bufferAttribute attach="attributes-position" args={[pos.current, 3]} count={MAX} itemSize={3} usage={THREE.DynamicDrawUsage} />
      </bufferGeometry>
      <pointsMaterial color="#efe6d2" size={0.11} sizeAttenuation transparent opacity={0.55} depthWrite={false} />
    </points>
  )
}
