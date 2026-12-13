'use client'
/**
 * A small interactive 3D view of a hydro build before it is placed: drag to orbit, scroll or pinch to zoom.
 *
 * It does not keep a preview model of its own. The scene is `hydroGardenItems` run on an empty scratch
 * garden, the very function the Place button commits, so what you orbit is exactly what you will get.
 */
import { Environment, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { memo, Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { getPipeType } from '@/catalog/pipes'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { plantGeometry, plantMaterial } from '@/components/scene/plantGeo'
import { SmartModel } from '@/components/scene/PartModel'
import { ThingModel } from '@/components/scene/ThingModel'
import { type HydroConfig, hydroGardenItems } from '@/lib/hydro'
import { plantSurface, sizeOf } from '@/lib/layout'
import { pipePoints } from '@/lib/pipes'
import { cablePath } from '@/lib/wiring/route'
import { type Garden, type Item, newGarden, type Pipe, type Wire } from '@/model/garden'

/** the scene the preview draws: the real build, placed at the origin of a roomy empty plot */
export function previewGarden(config: HydroConfig): Garden | undefined {
  const g = newGarden('farm', { w: 60, d: 60 })
  const placed = hydroGardenItems(g, config, { x: 0, z: 0 })
  if (!placed.ok) return undefined
  g.items = placed.items
  g.pipes = placed.pipes
  return g
}

function PipeTube({ pipe }: { pipe: Pipe }) {
  const geo = useMemo(() => {
    const pts = pipePoints(pipe).map((p) => new THREE.Vector3(p.x, Math.max(p.y, 0.02), p.z))
    if (pts.length < 2) return undefined
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05)
    const r = Math.max(0.008, Math.min(0.03, ((pipe.params?.pipeMm as number | undefined) ?? 16) / 2000))
    return new THREE.TubeGeometry(curve, Math.max(8, pts.length * 8), r, 8, false)
  }, [pipe])
  if (!geo) return null
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color={getPipeType(pipe.kind)?.color ?? '#3D9BD6'} roughness={0.5} />
    </mesh>
  )
}

function WireTube({ g, w }: { g: Garden; w: Wire }) {
  const geo = useMemo(() => {
    const path = cablePath(g, w)
    if (!path || path.length < 2) return undefined
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), path.length * 3, 0.004, 5, false)
  }, [g, w])
  if (!geo) return null
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color={w.color} roughness={0.6} />
    </mesh>
  )
}

function Node({ it, g }: { it: Item; g: Garden }) {
  const kids = g.items.filter((c) => c.parent === it.id)
  const sz = sizeOf(it)
  const smart = !!getSmart(it.thing)
  const plant = it.thing === 'plant' ? getPlant(it.plantId ?? '') : undefined
  return (
    <group position={[it.x, it.y ?? 0, it.z]} rotation-y={it.rot}>
      {plant ? (
        <mesh geometry={plantGeometry(plant)} material={plantMaterial()} castShadow />
      ) : smart ? (
        <SmartModel smartId={it.thing} h={it.h} size={sz} />
      ) : (
        <ThingModel thing={it.thing} w={sz.w} d={sz.d} h={sz.h} look={it.look} see />
      )}
      {kids.filter((c) => getSmart(c.thing)).map((c) => (
        <Node key={c.id} it={c} g={g} />
      ))}
      {kids.some((c) => !getSmart(c.thing)) && (
        <group position-y={plantSurface(it)}>
          {kids
            .filter((c) => !getSmart(c.thing))
            .map((c) => (
              <Node key={c.id} it={c} g={g} />
            ))}
        </group>
      )}
    </group>
  )
}

export const HydroPreview3D = memo(function HydroPreview3D({ config }: { config: HydroConfig }) {
  const g = useMemo(() => previewGarden(config), [config])
  return <GardenPreview3D garden={g} empty="This build does not fit a plot, so there is nothing to show." />
})

/** orbit view of any scratch garden: the one preview used by the hydro and tent builders */
export const GardenPreview3D = memo(function GardenPreview3D({ garden: g, empty }: { garden?: Garden; empty: string }) {
  const span = useMemo(() => {
    if (!g) return 2
    let m = 1
    for (const it of g.items) if (!it.parent) m = Math.max(m, Math.abs(it.x) + sizeOf(it).w / 2, Math.abs(it.z) + sizeOf(it).d / 2)
    return m
  }, [g])
  if (!g) return <div className="flex h-60 items-center justify-center rounded-xl border-2 border-ink bg-white text-xs opacity-70">{empty}</div>
  const dist = Math.max(2.2, span * 2.4)
  const tops = g.items.filter((i) => !i.parent)
  return (
    <div data-testid="hydro-preview-3d" className="h-60 overflow-hidden rounded-xl border-2 border-ink bg-[#DDE8D6] touch-none">
      <Canvas shadows camera={{ position: [dist * 0.8, dist * 0.7, dist * 0.9], fov: 40, near: 0.05, far: 200 }} dpr={[1, 1.5]}>
        <color attach="background" args={['#DDE8D6']} />
        <ambientLight intensity={0.7} />
        <directionalLight position={[3, 6, 2]} intensity={1.6} castShadow />
        <Suspense fallback={null}>
          <Environment preset="park" />
          <mesh rotation-x={-Math.PI / 2} receiveShadow>
            <planeGeometry args={[span * 4 + 4, span * 4 + 4]} />
            <meshStandardMaterial color="#B9C7A8" />
          </mesh>
          {tops.map((it) => (
            <Node key={it.id} it={it} g={g} />
          ))}
          {g.pipes.map((p) => (
            <PipeTube key={p.id} pipe={p} />
          ))}
          {g.wires.map((w) => (
            <WireTube key={w.id} g={g} w={w} />
          ))}
        </Suspense>
        <OrbitControls makeDefault enablePan={false} minDistance={0.8} maxDistance={dist * 3} maxPolarAngle={Math.PI / 2.05} target={[0, 0.3, 0]} />
      </Canvas>
    </div>
  )
})
