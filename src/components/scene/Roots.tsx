'use client'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** small seeded random so the same plant always grows the same roots */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}

/**
 * A mass of roots hanging from y=0 down to -length: many thin curved tubes that fan out, with finer ones branching off.
 * `sick` (0..1) turns them from white to slimy brown. `flat` lays them along +x instead of hanging (an NFT channel).
 */
export function Roots({ length = 0.25, spread = 0.06, count = 26, sick = 0, flat = false, seed = 1 }: { length?: number; spread?: number; count?: number; sick?: number; flat?: boolean; seed?: number }) {
  const geo = useMemo(() => {
    const r = rng(seed * 7919)
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2
      const len = length * (0.55 + r() * 0.45)
      const sp = spread * (0.4 + r())
      const pts: THREE.Vector3[] = []
      for (let k = 0; k <= 5; k++) {
        const t = k / 5
        const wob = (r() - 0.5) * sp * 0.5
        const out = sp * Math.sin(t * 1.4) * 1.3
        const x = Math.cos(a) * out + wob
        const z = Math.sin(a) * out + wob
        pts.push(flat ? new THREE.Vector3(t * len * 2, -0.004 + Math.sin(a) * out * 0.3, Math.cos(a) * out) : new THREE.Vector3(x, -t * len, z))
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.0026 + r() * 0.0016, 4, false)
      parts.push(g)
      // a few fine side roots
      for (let b = 0; b < 2; b++) {
        const at = pts[2 + b]!
        const dir = new THREE.Vector3((r() - 0.5) * 0.06, flat ? (r() - 0.5) * 0.01 : -0.03 - r() * 0.04, (r() - 0.5) * 0.06)
        const c = new THREE.CatmullRomCurve3([at, at.clone().addScaledVector(dir, 0.5), at.clone().add(dir)])
        parts.push(new THREE.TubeGeometry(c, 4, 0.0009, 3, false))
      }
    }
    const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()))
    parts.forEach((p) => p.dispose())
    return merged
  }, [length, spread, count, flat, seed])
  const color = useMemo(() => new THREE.Color('#EFE9D8').lerp(new THREE.Color('#5A3A22'), Math.min(1, sick)), [sick])
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color={color} roughness={0.55 + sick * 0.35} />
    </mesh>
  )
}
