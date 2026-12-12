'use client'
import { Environment, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei'
import { Canvas, type ThreeEvent, useThree } from '@react-three/fiber'
import { memo, Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import { growthOf, growthScale } from '@/lib/grow'
import { plantSurface, sizeOf, worldPos } from '@/lib/layout'
import { moveTo, preview } from '@/lib/placement'
import { useGarden, usePointer } from '@/lib/store'
import { dayOfYear, sunPosition } from '@/lib/sun'
import type { Garden, Item } from '@/model/garden'
import { Ground } from './Ground'
import { preloadTextures } from './materials'
import { plantGeometry, plantMaterial } from './plantGeo'
import { ThingModel } from './ThingModel'
import { TreeModel } from './TreeModel'

preloadTextures()

const noRay = () => null

/* ------------------------------------------------------------------ plants */

const PlantMesh = memo(function PlantMesh({ plantId, scale }: { plantId: string; scale: number }) {
  const p = getPlant(plantId)
  if (!p) return null
  if (p.category === 'tree' || p.category === 'tree-fruit') return <TreeModel plant={p} scale={scale} />
  return <mesh geometry={plantGeometry(p)} material={plantMaterial()} scale={scale} castShadow receiveShadow />
})

function plantScale(it: Item, mode: 'now' | 'grown') {
  return mode === 'grown' ? 1 : growthScale(growthOf(it.plantId, it.plantedAt))
}

/* ------------------------------------------------------------------ items */

function ItemNode({ it, g, hidden }: { it: Item; g: Garden; hidden?: string }) {
  const growth = useGarden((s) => s.growth)
  const children = useMemo(() => g.items.filter((c) => c.parent === it.id), [g.items, it.id])
  const sz = sizeOf(it)
  if (it.id === hidden) return null
  return (
    <group position={[it.x, 0, it.z]} rotation-y={it.rot} userData={{ itemId: it.id }}>
      {it.thing === 'plant' ? (
        <PlantMesh plantId={it.plantId ?? ''} scale={plantScale(it, growth)} />
      ) : (
        <ThingModel thing={it.thing} w={sz.w} d={sz.d} h={sz.h} look={it.look} />
      )}
      {children.length > 0 && (
        <group position-y={plantSurface(it)}>
          {children.map((c) =>
            c.id === hidden ? null : (
              <group key={c.id} position={[c.x, 0, c.z]} rotation-y={c.rot} userData={{ itemId: c.id }}>
                <PlantMesh plantId={c.plantId ?? ''} scale={plantScale(c, growth)} />
              </group>
            ),
          )}
        </group>
      )}
    </group>
  )
}

function Outline({ w, d, color, y = 0.02 }: { w: number; d: number; color: string; y?: number }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape()
    const pad = 0.04
    const hw = w / 2 + pad
    const hd = d / 2 + pad
    const r = Math.min(0.08, hw, hd)
    s.moveTo(-hw + r, -hd)
    s.lineTo(hw - r, -hd)
    s.quadraticCurveTo(hw, -hd, hw, -hd + r)
    s.lineTo(hw, hd - r)
    s.quadraticCurveTo(hw, hd, hw - r, hd)
    s.lineTo(-hw + r, hd)
    s.quadraticCurveTo(-hw, hd, -hw, hd - r)
    s.lineTo(-hw, -hd + r)
    s.quadraticCurveTo(-hw, -hd, -hw + r, -hd)
    const hole = new THREE.Path()
    const t = Math.max(0.025, Math.min(w, d) * 0.03)
    hole.moveTo(-hw + t, -hd + t)
    hole.lineTo(hw - t, -hd + t)
    hole.lineTo(hw - t, hd - t)
    hole.lineTo(-hw + t, hd - t)
    s.holes.push(hole)
    return new THREE.ShapeGeometry(s, 4)
  }, [w, d])
  return (
    <mesh geometry={geo} rotation-x={-Math.PI / 2} position-y={y} raycast={noRay} renderOrder={5}>
      <meshBasicMaterial color={color} transparent opacity={0.95} depthTest={false} />
    </mesh>
  )
}

function Selection({ g }: { g: Garden }) {
  const id = useGarden((s) => s.selected)
  const dragging = useGarden((s) => s.dragging)
  const it = g.items.find((i) => i.id === id)
  if (!it || dragging) return null
  const w = worldPos(g, it)
  const sz = sizeOf(it)
  const parent = it.parent ? g.items.find((p) => p.id === it.parent) : undefined
  const y = parent ? plantSurface(parent) + 0.01 : 0.02
  const s = it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : 0
  return (
    <group position={[w.x, 0, w.z]} rotation-y={w.rot}>
      <Outline w={s || sz.w} d={s || sz.d} color="#F2B33D" y={y} />
    </group>
  )
}

/* ------------------------------------------------------------------ ghost */

function Ghost({ g }: { g: Garden }) {
  const placing = useGarden((s) => s.placing)
  const { x, z, on } = usePointer()
  if (!placing || !on) return null
  const pv = preview(g, placing, x, z)
  const color = pv.ok ? '#7BD88F' : '#FF6B5B'
  const top = pv.adds.find((a) => !a.parent) ?? pv.adds[0]
  if (!top) {
    return (
      <group position={[x, 0, z]}>
        <Outline w={0.3} d={0.3} color={color} />
      </group>
    )
  }
  const sz = sizeOf(top)
  const parent = top.parent ? g.items.find((p) => p.id === top.parent) : undefined
  const py = parent ? plantSurface(parent) : 0
  const child = pv.adds.find((a) => a.parent === top.id)
  return (
    <group position={[pv.x, 0, pv.z]} rotation-y={parent ? worldPos(g, parent).rot : 0}>
      <group position-y={py}>
        {top.thing === 'plant' ? (
          <PlantMesh plantId={top.plantId ?? ''} scale={1} />
        ) : (
          <group>
            <ThingModel thing={top.thing} w={sz.w} d={sz.d} h={sz.h} look={top.look} />
            {child && (
              <group position-y={plantSurface(top)}>
                <PlantMesh plantId={child.plantId ?? ''} scale={1} />
              </group>
            )}
          </group>
        )}
      </group>
      <Outline w={top.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.w} d={top.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.d} color={color} y={py + 0.015} />
    </group>
  )
}

function DragGhost({ g }: { g: Garden }) {
  const id = useGarden((s) => s.dragging)
  const { x, z, on } = usePointer()
  const it = g.items.find((i) => i.id === id)
  if (!it || !on) return null
  const sz = sizeOf(it)
  const parent = it.parent ? g.items.find((p) => p.id === it.parent) : undefined
  return (
    <group position={[x, parent ? plantSurface(parent) : 0, z]} rotation-y={it.rot}>
      {it.thing === 'plant' ? (
        <PlantMesh plantId={it.plantId ?? ''} scale={1} />
      ) : (
        <ThingModel thing={it.thing} w={sz.w} d={sz.d} h={sz.h} look={it.look} />
      )}
      <Outline w={it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.w} d={it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.d} color="#F2B33D" />
    </group>
  )
}

/* ------------------------------------------------------------------ light */

function Sun({ g }: { g: Garden }) {
  const lat = g.place?.lat ?? 40
  const now = new Date()
  const doy = dayOfYear(now.toISOString().slice(0, 10))
  const solarHour = (now.getUTCHours() + now.getUTCMinutes() / 60 + (g.place?.lon ?? 0) / 15 + 24) % 24
  let pos = sunPosition(lat, doy, solarHour)
  // planning is nicer in daylight: at night show the mid-morning sun
  if (pos.elevation < 15) pos = sunPosition(lat, doy, 10)
  if (pos.elevation < 15) pos = { elevation: 25, azimuth: lat >= 0 ? 160 : 20 }
  const el = (pos.elevation * Math.PI) / 180
  const az = (pos.azimuth * Math.PI) / 180
  const R = Math.max(g.size.w, g.size.d) * 1.5 + 10
  // scene: -z is north, +x is east
  const p: [number, number, number] = [Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, -Math.cos(az) * Math.cos(el) * R]
  const half = Math.max(g.size.w, g.size.d) * 0.75 + 3
  const ref = useRef<THREE.DirectionalLight>(null)
  useEffect(() => {
    const l = ref.current
    if (!l) return
    l.shadow.camera.left = -half
    l.shadow.camera.right = half
    l.shadow.camera.top = half
    l.shadow.camera.bottom = -half
    l.shadow.camera.near = 0.5
    l.shadow.camera.far = R * 3
    l.shadow.camera.updateProjectionMatrix()
  }, [half, R])
  return (
    <>
      <directionalLight
        ref={ref}
        position={p}
        intensity={2.6}
        color="#FFF4E0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <hemisphereLight args={['#DDEBFF', '#5A4A3A', 0.35]} />
    </>
  )
}

/* ------------------------------------------------------------------ camera */

function Cameras({ g }: { g: Garden }) {
  const view = useGarden((s) => s.view)
  const dragging = useGarden((s) => s.dragging)
  const span = Math.max(g.size.w, g.size.d)
  const { size } = useThree()
  // portrait screens need to stand further back to see the whole plot
  const dist = (span * 1.05 + 2.2) * Math.max(1, 1.1 / (size.width / size.height))
  const zoom = Math.min(size.width / (g.size.w * 1.25), size.height / (g.size.d * 1.25))
  return view === '3d' ? (
    <>
      <PerspectiveCamera makeDefault position={[dist * 0.4, dist * 0.42, dist * 0.95]} fov={45} near={0.05} far={2000} />
      <OrbitControls
        makeDefault
        enabled={!dragging}
        target={[0, 0, 0]}
        maxPolarAngle={Math.PI / 2 - 0.08}
        minDistance={0.6}
        maxDistance={span * 4 + 10}
        enableDamping
        dampingFactor={0.12}
      />
    </>
  ) : (
    <>
      <OrthographicCamera makeDefault position={[0, 100, 0]} zoom={zoom} near={0.1} far={500} up={[0, 0, -1]} />
      <OrbitControls makeDefault enabled={!dragging} enableRotate={false} target={[0, 0, 0]} screenSpacePanning />
    </>
  )
}

/* ------------------------------------------------------------------ scene */

const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const tmp = new THREE.Vector3()

function itemIdOf(o: THREE.Object3D | null): string | undefined {
  while (o) {
    if (o.userData?.itemId) return o.userData.itemId as string
    o = o.parent
  }
  return undefined
}

function Scene() {
  const g = useGarden((s) => s.garden)
  const placing = useGarden((s) => s.placing)
  const dragging = useGarden((s) => s.dragging)
  const press = useRef<{ id: string; x: number; z: number; moved: boolean } | undefined>(undefined)
  if (!g) return null

  const groundPoint = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const hit = e.ray.intersectPlane(groundPlane, tmp)
    return hit ? { x: hit.x, z: hit.z } : { x: e.point.x, z: e.point.z }
  }

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const s = useGarden.getState()
    // when placing a plant, aim at the surface under the pointer (bed tops), else the ground
    const pt = s.placing?.kind === 'plant' && !s.dragging ? { x: e.point.x, z: e.point.z } : groundPoint(e)
    usePointer.getState().set(pt.x, pt.z, true)
    const p = press.current
    if (p && !p.moved && Math.hypot(pt.x - p.x, pt.z - p.z) > 0.08) {
      p.moved = true
      s.setDragging(p.id)
    }
  }

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const s = useGarden.getState()
    if (s.placing || e.button !== 0) return
    const id = itemIdOf(e.object)
    if (!id) return
    const pt = groundPoint(e)
    press.current = { id, x: pt.x, z: pt.z, moved: false }
    s.select(id)
    // stop the camera from orbiting while an item is held
    holdCamera(true)
  }

  const onUp = (e: ThreeEvent<PointerEvent>) => {
    const p = press.current
    press.current = undefined
    holdCamera(false)
    if (!p?.moved) return
    e.stopPropagation()
    const s = useGarden.getState()
    const pt = usePointer.getState()
    let err: string | undefined
    s.edit((d) => {
      err = moveTo(d, p.id, pt.x, pt.z)
    })
    s.setDragging(undefined)
    if (err) s.say(err, true)
  }

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    const s = useGarden.getState()
    if (e.delta > 6) return // was an orbit drag
    if (s.placing) {
      const pt = usePointer.getState()
      const pv = preview(s.garden as Garden, s.placing, pt.x, pt.z)
      if (!pv.ok) {
        s.say(pv.say ?? 'Can’t go there', true)
        return
      }
      s.edit((d) => {
        d.items.push(...pv.adds)
      })
      if (s.placing.kind === 'thing') {
        const id = pv.adds[0]?.id
        useGarden.setState({ placing: undefined, selected: id })
      } else if (pv.say) s.say(`${getPlant(s.placing.id)?.common}: ${pv.say.toLowerCase()}`)
      return
    }
    const id = itemIdOf(e.object)
    if (!id) s.select(undefined)
  }

  const hidden = dragging
  const top = g.items.filter((i) => !i.parent)
  return (
    <>
      <Cameras g={g} />
      <Sun g={g} />
      {g.kind !== 'indoor' && <fog attach="fog" args={['#d4dde2', Math.max(g.size.w, g.size.d) * 2 + 8, Math.max(g.size.w, g.size.d) * 7 + 40]} />}
      <group onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onClick={onClick} onPointerLeave={() => usePointer.getState().set(0, 0, false)}>
        <Ground kind={g.kind} w={g.size.w} d={g.size.d} />
        {top.map((it) => (
          <ItemNode key={it.id} it={it} g={g} hidden={hidden} />
        ))}
        {/* catches the pointer beyond the plot so dragging never gets stuck */}
        <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
          <planeGeometry args={[2000, 2000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
      {g.kind === 'greenhouse' && <ThingModel thing="greenhouse" w={g.size.w + 0.2} d={g.size.d + 0.2} h={2.5} look="alu" />}
      <Selection g={g} />
      <group>{placing ? <Ghost g={g} /> : <DragGhost g={g} />}</group>
    </>
  )
}

let holdCamera: (on: boolean) => void = () => {}
function CameraHold() {
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null
  holdCamera = (on) => {
    if (controls) controls.enabled = !on
  }
  return null
}

export default function GardenCanvas() {
  const kind = useGarden((s) => s.garden?.kind)
  const placing = useGarden((s) => s.placing)
  return (
    <Canvas
      shadows="soft"
      dpr={[1, 2]}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}
      style={{ cursor: placing ? 'copy' : 'default', touchAction: 'none' }}
    >
      <Suspense fallback={null}>
        <Environment files="/hdri/sky.hdr" background={kind !== 'indoor'} environmentIntensity={0.7} />
        {kind === 'indoor' && <color attach="background" args={['#EDE7DC']} />}
        <Scene />
      </Suspense>
      <CameraHold />
    </Canvas>
  )
}
