'use client'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { GardenKind } from '@/model/garden'
import { usePbr } from './materials'

/**
 * A flat rectangle (centred, lying on the ground) with holes cut where pools and ponds go down into it. Texture
 * coordinates run 0..1 across the rectangle, like a plane's, so the same tiling material fits either.
 */
function groundWithHoles(w: number, d: number, holes: { x: number; z: number }[][]) {
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2, -d / 2), new THREE.Vector2(w / 2, -d / 2), new THREE.Vector2(w / 2, d / 2), new THREE.Vector2(-w / 2, d / 2)])
  // the shape is laid flat by turning it −90° about x, which sends its y to −z
  for (const h of holes) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))))
  const g = new THREE.ShapeGeometry(shape)
  const pos = g.getAttribute('position')
  const uv = g.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + d / 2) / d)
  uv.needsUpdate = true
  return g
}

/** The plot surface, its surroundings, and walls/railings for balconies and rooms. */
export function Ground({ kind, w, d, holes }: { kind: GardenKind; w: number; d: number; holes?: { x: number; z: number }[][] }) {
  const big = Math.max(60, Math.max(w, d) * 4)
  const surround = usePbr(kind === 'indoor' ? 'concrete' : 'grass', [big / 2.5, big / 2.5], {
    tint: kind === 'indoor' ? '#b8b4ac' : '#c4cfa8',
  })
  const plotTex = kind === 'backyard' || kind === 'property' ? 'grass' : kind === 'balcony' ? 'paving' : kind === 'indoor' ? 'wood' : kind === 'greenhouse' ? 'gravel' : 'soil'
  const tile = plotTex === 'grass' ? 2 : plotTex === 'paving' ? 1.2 : plotTex === 'wood' ? 1.5 : plotTex === 'gravel' ? 1 : 2.5
  const plot = usePbr(plotTex, [w / tile, d / tile], { tint: plotTex === 'grass' ? '#e6f0d0' : undefined })
  const wall = usePbr('concrete', [w / 2, 1.5], { tint: '#e8e2d6' })
  const holeKey = JSON.stringify(holes ?? [])
  const cut = useMemo(() => (holes?.length ? { plot: groundWithHoles(w, d, holes), around: groundWithHoles(big, big, holes) } : undefined), [holeKey, w, d, big])
  useEffect(() => () => {
    cut?.plot.dispose()
    cut?.around.dispose()
  }, [cut])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, kind === 'balcony' ? -9 : -0.01, 0]} receiveShadow material={surround} geometry={cut?.around}>
        {!cut && <planeGeometry args={[big, big]} />}
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow material={plot} geometry={cut?.plot}>
        {!cut && <planeGeometry args={[w, d]} />}
      </mesh>
      {/* plot edge */}
      {kind === 'backyard' || kind === 'farm' ? (
        <group>
          {[
            [0, d / 2, w + 0.06, 0.06],
            [0, -d / 2, w + 0.06, 0.06],
            [w / 2, 0, 0.06, d],
            [-w / 2, 0, 0.06, d],
          ].map(([x, z, bw, bd], i) => (
            <mesh key={i} position={[x, 0.015, z]} receiveShadow>
              <boxGeometry args={[bw, 0.03, bd]} />
              <meshStandardMaterial color={kind === 'farm' ? '#7A6A52' : '#B9B2A6'} roughness={0.9} />
            </mesh>
          ))}
        </group>
      ) : null}
      {kind === 'balcony' && (
        <group>
          {/* slab edge */}
          <mesh position={[0, -0.1, 0]} receiveShadow castShadow>
            <boxGeometry args={[w + 0.1, 0.2, d + 0.1]} />
            <meshStandardMaterial color="#D8D2C6" roughness={0.9} />
          </mesh>
          {/* house wall at the back */}
          <mesh position={[0, -3.1, -d / 2 - 0.1]} receiveShadow material={wall}>
            <boxGeometry args={[w + 6, 11.8, 0.2]} />
          </mesh>
          {/* glass railing at the front and sides */}
          {[
            [0, d / 2, w, 0],
            [w / 2, 0, d, Math.PI / 2],
            [-w / 2, 0, d, Math.PI / 2],
          ].map(([x, z, len, rot], i) => (
            <group key={i} position={[x, 0, z]} rotation-y={rot}>
              <mesh position={[0, 0.5, 0]}>
                <boxGeometry args={[len, 0.9, 0.01]} />
                <meshPhysicalMaterial color="#D8ECF2" transparent opacity={0.2} roughness={0.05} depthWrite={false} />
              </mesh>
              <mesh position={[0, 1.0, 0]} castShadow>
                <boxGeometry args={[len, 0.04, 0.05]} />
                <meshStandardMaterial color="#555" metalness={0.7} roughness={0.35} />
              </mesh>
            </group>
          ))}
        </group>
      )}
      {kind === 'indoor' && (
        <group>
          <mesh position={[0, 1.3, -d / 2 - 0.05]} receiveShadow material={wall}>
            <boxGeometry args={[w + 0.2, 2.6, 0.1]} />
          </mesh>
          <mesh position={[-w / 2 - 0.05, 1.3, 0]} receiveShadow material={wall}>
            <boxGeometry args={[0.1, 2.6, d]} />
          </mesh>
        </group>
      )}
    </group>
  )
}
