'use client'
/**
 * The walls, doors, windows and roof of the space the garden is in (see lib/space.ts for the model).
 *
 * Seen from outside, the walls between the camera and the room are cut away so you can always see in, the way a dolls' house
 * does; walk inside and every wall is there. Walls are built from boxes around their openings, so a window really is a hole.
 */
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { roomCentre, sideOf, wallLength, wallPieces } from '@/lib/space'
import { spaceOf } from '@/lib/space'
import { useWalk } from '@/lib/walk'
import type { Garden, Opening, Space as SpaceModel, Wall } from '@/model/garden'

const PLASTER = '#d6cdbd'
const TRIM = '#f6f2ea'
const ALU = '#c4ccd2'
const GLASS_OPACITY = 0.16

/** corrugated sheet metal: vertical ribs from world position, so the same material fits any wall */
function useCorrugated(color: string) {
  return useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.25 })
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat lkRib = sin((vWp.x + vWp.z) * 52.0);\ndiffuseColor.rgb *= 0.86 + 0.14 * lkRib;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = 0.4 + 0.2 * (0.5 + 0.5 * lkRib);')
    }
    m.customProgramCacheKey = () => 'corrugated1'
    return m
  }, [color])
}

function useMat<T extends THREE.Material>(make: () => T, deps: unknown[]): T {
  // biome-ignore lint/correctness/useExhaustiveDependencies: the caller lists what the material depends on
  return useMemo(make, deps)
}

const glassMat = () => new THREE.MeshPhysicalMaterial({ color: '#cfe6ee', transparent: true, opacity: GLASS_OPACITY, roughness: 0.03, metalness: 0, depthWrite: false, side: THREE.DoubleSide })

function Box({ x0, x1, y0, y1, t, z = 0, mat, cast = true }: { x0: number; x1: number; y0: number; y1: number; t: number; z?: number; mat: THREE.Material; cast?: boolean }) {
  return (
    <mesh position={[(x0 + x1) / 2, (y0 + y1) / 2, z]} material={mat} castShadow={cast} receiveShadow>
      <boxGeometry args={[x1 - x0, y1 - y0, t]} />
    </mesh>
  )
}

function Door({ o, t, mats }: { o: Opening; t: number; mats: Mats }) {
  const f = 0.05
  const y1 = o.sill + o.h
  const hinge = o.at - o.w / 2 + f
  const leafW = o.w - 2 * f
  return (
    <group>
      <Box x0={o.at - o.w / 2} x1={o.at - o.w / 2 + f} y0={o.sill} y1={y1} t={t + 0.02} mat={mats.trim} />
      <Box x0={o.at + o.w / 2 - f} x1={o.at + o.w / 2} y0={o.sill} y1={y1} t={t + 0.02} mat={mats.trim} />
      <Box x0={o.at - o.w / 2} x1={o.at + o.w / 2} y0={y1 - f} y1={y1} t={t + 0.02} mat={mats.trim} />
      {/* the door itself, ajar */}
      <group position={[hinge, 0, 0]} rotation-y={-1.1}>
        <mesh position={[leafW / 2, o.sill + (o.h - f) / 2, 0]} material={mats.door} castShadow receiveShadow>
          <boxGeometry args={[leafW, o.h - f, 0.04]} />
        </mesh>
        <mesh position={[leafW - 0.07, o.sill + 1.0, 0.035]} material={mats.metal}>
          <boxGeometry args={[0.12, 0.025, 0.03]} />
        </mesh>
      </group>
    </group>
  )
}

function WindowOpening({ o, t, mats, glass }: { o: Opening; t: number; mats: Mats; glass: boolean }) {
  const f = 0.05
  const x0 = o.at - o.w / 2
  const x1 = o.at + o.w / 2
  const y0 = o.sill
  const y1 = o.sill + o.h
  return (
    <group>
      <Box x0={x0} x1={x1} y0={y0} y1={y0 + f} t={t + 0.04} mat={mats.trim} />
      <Box x0={x0} x1={x1} y0={y1 - f} y1={y1} t={t + 0.02} mat={mats.trim} />
      <Box x0={x0} x1={x0 + f} y0={y0} y1={y1} t={t + 0.02} mat={mats.trim} />
      <Box x0={x1 - f} x1={x1} y0={y0} y1={y1} t={t + 0.02} mat={mats.trim} />
      {glass && (
        <>
          <Box x0={o.at - 0.015} x1={o.at + 0.015} y0={y0} y1={y1} t={0.04} mat={mats.trim} />
          <Box x0={x0} x1={x1} y0={(y0 + y1) / 2 - 0.015} y1={(y0 + y1) / 2 + 0.015} t={0.04} mat={mats.trim} />
        </>
      )}
      <mesh position={[o.at, (y0 + y1) / 2, 0]} material={mats.glass} renderOrder={4}>
        <planeGeometry args={[o.w - 2 * f, o.h - 2 * f]} />
      </mesh>
      {/* a sill that sticks out */}
      <Box x0={x0 - 0.04} x1={x1 + 0.04} y0={y0 - 0.025} y1={y0} t={t + 0.1} mat={mats.trim} />
    </group>
  )
}

function Roller({ o, t, mats }: { o: Opening; t: number; mats: Mats }) {
  const x0 = o.at - o.w / 2
  const x1 = o.at + o.w / 2
  const y1 = o.sill + o.h
  return (
    <group>
      <Box x0={x0 - 0.1} x1={x0} y0={0} y1={y1 + 0.3} t={t + 0.06} mat={mats.metal} />
      <Box x0={x1} x1={x1 + 0.1} y0={0} y1={y1 + 0.3} t={t + 0.06} mat={mats.metal} />
      <Box x0={x0 - 0.1} x1={x1 + 0.1} y0={y1} y1={y1 + 0.3} t={t + 0.18} mat={mats.metal} />
      {/* the shutter, rolled most of the way down */}
      <mesh position={[o.at, o.sill + o.h * 0.35, 0]} material={mats.corrugated} castShadow receiveShadow>
        <boxGeometry args={[o.w, o.h * 0.7, 0.04]} />
      </mesh>
    </group>
  )
}

function Vent({ o, t, mats }: { o: Opening; t: number; mats: Mats }) {
  return (
    <group position={[o.at, o.sill + o.h / 2, 0]}>
      <mesh material={mats.metal}>
        <boxGeometry args={[o.w, o.h, t * 0.6]} />
      </mesh>
      {[-0.15, -0.05, 0.05, 0.15].map((k) => (
        <mesh key={k} position={[0, k * o.h * 2, t * 0.32]} material={mats.dark}>
          <boxGeometry args={[o.w * 0.9, 0.02, 0.02]} />
        </mesh>
      ))}
    </group>
  )
}

type Mats = { wall: THREE.Material; trim: THREE.Material; door: THREE.Material; metal: THREE.Material; dark: THREE.Material; glass: THREE.Material; corrugated: THREE.Material; frame: THREE.Material }

function WallView({ wall, space, centre, mats, registry }: { wall: Wall; space: SpaceModel; centre: { x: number; z: number }; mats: Mats; registry: Map<string, THREE.Object3D> }) {
  const L = wallLength(wall)
  const style = space.style
  const H = space.height
  const dx = wall.b.x - wall.a.x
  const dz = wall.b.z - wall.a.z
  const mid = { x: (wall.a.x + wall.b.x) / 2, z: (wall.a.z + wall.b.z) / 2 }
  const inward = sideOf(wall, centre.x, centre.z) || 1
  const pieces = useMemo(() => wallPieces(L, H, wall.openings), [L, H, wall.openings])
  const t = wall.thick
  const body = style === 'greenhouse' ? mats.glass : style === 'warehouse' ? mats.corrugated : mats.wall
  // posts every ~metre on a glass wall
  const posts = useMemo(() => (style === 'greenhouse' ? Array.from({ length: Math.max(2, Math.round(L / 0.9) + 1) }, (_, i) => (i / Math.max(1, Math.round(L / 0.9))) * L) : []), [style, L])
  return (
    <group
      position={[mid.x, 0, mid.z]}
      rotation-y={-Math.atan2(dz, dx)}
      ref={(g) => {
        if (g) registry.set(wall.id, g)
        else registry.delete(wall.id)
      }}
    >
      <group position={[-L / 2, 0, 0]}>
        {pieces.map((p, i) => (
          <mesh key={i} position={[(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, 0]} material={body} castShadow={style !== 'greenhouse'} receiveShadow renderOrder={style === 'greenhouse' ? 3 : 0}>
            <boxGeometry args={[p.x1 - p.x0, p.y1 - p.y0, style === 'greenhouse' ? 0.02 : t]} />
          </mesh>
        ))}
        {style === 'greenhouse' && (
          <>
            {posts.map((x, i) => (
              <Box key={i} x0={x - 0.02} x1={x + 0.02} y0={0} y1={H} t={0.05} mat={mats.frame} />
            ))}
            <Box x0={0} x1={L} y0={0} y1={0.25} t={0.08} mat={mats.frame} />
            <Box x0={0} x1={L} y0={H - 0.04} y1={H} t={0.06} mat={mats.frame} />
          </>
        )}
        {/* a skirting board along the room side */}
        {style === 'room' && pieces.filter((p) => p.y0 === 0).map((p, i) => <Box key={i} x0={p.x0} x1={p.x1} y0={0} y1={0.09} t={0.02} z={inward * (t / 2 + 0.01)} mat={mats.trim} cast={false} />)}
        {style === 'warehouse' && <Box x0={0} x1={L} y0={0} y1={0.2} t={t + 0.06} mat={mats.dark} />}
        {wall.openings.map((o) => (
          <group key={o.id}>
            {o.kind === 'door' &&
              (style === 'greenhouse' ? <WindowOpening o={o} t={0.04} mats={mats} glass /> : <Door o={o} t={t} mats={mats} />)}
            {o.kind === 'window' && <WindowOpening o={o} t={style === 'greenhouse' ? 0.04 : t} mats={mats} glass={style !== 'warehouse'} />}
            {o.kind === 'roller' && <Roller o={o} t={t} mats={mats} />}
            {o.kind === 'vent' && <Vent o={o} t={t} mats={mats} />}
          </group>
        ))}
      </group>
    </group>
  )
}

/** steel columns and trusses of a warehouse, a gable roof of glass for a greenhouse */
function Structure({ space, w, d, mats }: { space: SpaceModel; w: number; d: number; mats: Mats }) {
  const H = space.height
  if (space.style === 'warehouse') {
    const bays = Math.max(2, Math.round(w / 5))
    const xs = Array.from({ length: bays + 1 }, (_, i) => -w / 2 + (i / bays) * w)
    return (
      <group>
        {xs.map((x, i) => (
          <group key={i}>
            {i > 0 && i < bays && [-d / 2 + 0.2, d / 2 - 0.2].map((z) => (
              <mesh key={z} position={[x, H / 2, z]} material={mats.metal} castShadow>
                <boxGeometry args={[0.25, H, 0.25]} />
              </mesh>
            ))}
            {/* the truss: a beam across, with a rafter pair */}
            <mesh position={[x, H - 0.15, 0]} material={mats.metal} castShadow>
              <boxGeometry args={[0.15, 0.3, d]} />
            </mesh>
          </group>
        ))}
        {[-d / 4, d / 4, 0].map((z) => (
          <mesh key={z} position={[0, H - 0.05, z]} material={mats.metal}>
            <boxGeometry args={[w, 0.1, 0.1]} />
          </mesh>
        ))}
      </group>
    )
  }
  if (space.style === 'greenhouse') {
    const rise = Math.min(1.2, d * 0.3)
    const half = Math.hypot(d / 2, rise)
    const tilt = Math.atan2(rise, d / 2)
    const rafters = Math.max(2, Math.round(w / 0.9) + 1)
    return (
      <group position={[0, H, 0]}>
        {[-1, 1].map((s) => (
          <group key={s} position={[0, rise / 2, (s * d) / 4]} rotation-x={s * tilt}>
            <mesh material={mats.glass} renderOrder={3}>
              <boxGeometry args={[w + 0.1, 0.02, half]} />
            </mesh>
            {Array.from({ length: rafters }, (_, i) => -w / 2 + (i / (rafters - 1)) * w).map((x) => (
              <mesh key={x} position={[x, 0.02, 0]} material={mats.frame}>
                <boxGeometry args={[0.04, 0.04, half]} />
              </mesh>
            ))}
          </group>
        ))}
        {[-w / 2, w / 2].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation-y={Math.PI / 2} material={mats.glass} renderOrder={3}>
            <shapeGeometry args={[triangle(d, rise)]} />
          </mesh>
        ))}
        <mesh position={[0, rise, 0]} material={mats.frame}>
          <boxGeometry args={[w + 0.1, 0.06, 0.06]} />
        </mesh>
      </group>
    )
  }
  return null
}

function triangle(base: number, rise: number) {
  const s = new THREE.Shape()
  s.moveTo(-base / 2, 0)
  s.lineTo(base / 2, 0)
  s.lineTo(0, rise)
  s.closePath()
  return s
}

export function SpaceView({ g }: { g: Garden }) {
  const space = spaceOf(g)
  if (!space || !space.walls.length) return null
  return <SpaceInner g={g} space={space} />
}

function SpaceInner({ g, space }: { g: Garden; space: SpaceModel }) {
  const registry = useMemo(() => new Map<string, THREE.Object3D>(), [])
  const centre = useMemo(() => roomCentre(space), [space])
  const ceiling = useRef<THREE.Mesh>(null)
  // only the outer walls are cut away; a partition inside stays whichever side you look from
  const outer = useMemo(() => {
    const xs = space.walls.flatMap((w) => [w.a.x, w.b.x])
    const zs = space.walls.flatMap((w) => [w.a.z, w.b.z])
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    const near = (v: number, a: number, b: number) => Math.min(Math.abs(v - a), Math.abs(v - b)) < 0.6
    return new Set(space.walls.filter((w) => near((w.a.x + w.b.x) / 2, x0, x1) || near((w.a.z + w.b.z) / 2, z0, z1)).map((w) => w.id))
  }, [space])
  const corrugated = useCorrugated('#9aa1a4')
  const mats = useMemo<Mats>(
    () => ({
      wall: new THREE.MeshStandardMaterial({ color: PLASTER, roughness: 0.95 }),
      trim: new THREE.MeshStandardMaterial({ color: TRIM, roughness: 0.6 }),
      door: new THREE.MeshStandardMaterial({ color: '#8a5a35', roughness: 0.65 }),
      metal: new THREE.MeshStandardMaterial({ color: '#7d878f', roughness: 0.4, metalness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: '#4a4f55', roughness: 0.8 }),
      glass: glassMat(),
      corrugated,
      frame: new THREE.MeshStandardMaterial({ color: ALU, roughness: 0.35, metalness: 0.8 }),
    }),
    [corrugated],
  )
  // cut away the walls between the camera and the room; walking inside shows them all
  useFrame(({ camera }) => {
    const walking = useWalk.getState().on
    for (const w of space.walls) {
      const o = registry.get(w.id)
      if (!o) continue
      const cam = sideOf(w, camera.position.x, camera.position.z)
      const inside = sideOf(w, centre.x, centre.z)
      o.visible = walking || !outer.has(w.id) || cam === 0 || cam === inside
    }
    if (ceiling.current) ceiling.current.visible = walking && space.style === 'room'
  })
  return (
    <group>
      {space.walls.map((w) => (
        <WallView key={w.id} wall={w} space={space} centre={centre} mats={mats} registry={registry} />
      ))}
      <Structure space={space} w={g.size.w} d={g.size.d} mats={mats} />
      <mesh ref={ceiling} position={[centre.x, space.height + 0.05, centre.z]} rotation-x={Math.PI / 2} material={mats.wall} visible={false}>
        <planeGeometry args={[g.size.w + 0.3, g.size.d + 0.3]} />
      </mesh>
    </group>
  )
}
