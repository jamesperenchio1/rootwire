'use client'
import { Environment, Html, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei'
import { ViewShift } from '@/components/blocks/ViewShift'
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { memo, Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { isDesignObject } from '@/catalog/design'
import { daylight, sunFor, useHouseView } from '@/lib/property/view'
import { DesignModel, LandscapeModel } from './property/DesignModel'
import { isLandscapePlant } from '@/catalog/design/landscape'
import PropertyModel from './property/PropertyModel'
import { HouseEffects } from './property/HouseEffects'
import { preloadDesignTextures } from './property/designMaterials'
import { growthOf, growthScale } from '@/lib/grow'
import { plantSurface, sizeOf, snap, worldPos } from '@/lib/layout'
import { isTreePlant } from '@/lib/plants'
import { isBoxItem, isFreePlaced, itemsFor, moveSmart, snapToSpot, spotWorld, validSpots } from '@/lib/mount'
import { moveTo, preview } from '@/lib/placement'
import { commitPlacing } from '@/lib/input/actions'
import { bus } from '@/lib/input/bus'
import { copyItems, pasteClip, rootsOf, withDescendants } from '@/lib/input/clipboard'
import { snapMove } from '@/lib/input/snapping'
import { moveItems } from '@/lib/input/transform'
import { useDragState, useHover } from '@/lib/input/ui'
import { InputLayer } from './InputLayer'
import { useGarden, usePointer } from '@/lib/store'
import { dayOfYear, sunPosition } from '@/lib/sun'
import type { Garden, Item } from '@/model/garden'
import { pickItem } from '@/lib/connect'
import { useLive } from '@/lib/play'
import { Cables } from './Cables'
import { Gauges } from './Gauges'
import { Ambient } from './Ambient'
import { PopIn, Puffs, useJustPlaced } from './Pop'
import { LivePlant, SimFx, SimSun, SmartLive, ThingFx } from './SimFx'
import { Ground } from './Ground'
import { preloadTextures } from './materials'
import { Pipes } from './Pipes'
import { SmartModel } from './PartModel'
import { plantGeometry, plantMaterial } from './plantGeo'
import { PlantField } from './PlantField'
import { itemIdOf } from './pick'
import { ThingModel } from './ThingModel'
import { TreeModel } from './TreeModel'
import PovRig from './PovRig'
import { focusDpr, QUALITY, useQuality } from '@/lib/quality'
import { useWalk } from '@/lib/walk'
import { getBlueprint } from '@/lib/blueprint'

preloadTextures()
preloadDesignTextures()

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

/** a plant: sized by the Now/Grown switch while planning, by the simulation while it plays */
function PlantNode({ it }: { it: Item }) {
  const growth = useGarden((s) => s.growth)
  const live = useLive()
  if (live)
    return (
      <LivePlant id={it.id} plantId={it.plantId ?? ''}>
        <PlantMesh plantId={it.plantId ?? ''} scale={1} />
      </LivePlant>
    )
  return <PlantMesh plantId={it.plantId ?? ''} scale={plantScale(it, growth)} />
}

/** a smart part's model, with its lights and hum while the simulation plays */
function SmartBody({ it, g, see }: { it: Item; g: Garden; see?: boolean }) {
  const live = useLive()
  const size = sizeOf(it)
  if (!live) return <SmartModel smartId={it.thing} h={it.h} size={size} see={see} />
  // only the first few grow lights cast real light (each one costs a lot to draw)
  const real = it.thing === 'light-bar' && g.items.filter((i) => i.thing === 'light-bar').slice(0, 4).some((i) => i.id === it.id)
  return (
    <SmartLive id={it.id} thing={it.thing} real={real}>
      <SmartModel smartId={it.thing} h={it.h} size={size} see={see} />
    </SmartLive>
  )
}

/* ------------------------------------------------------------------ items */

/** a smart part (and any smart parts inside it) at its place relative to its parent */
function SmartNode({ it, g, hidden }: { it: Item; g: Garden; hidden?: string }) {
  const kids = g.items.filter((c) => c.parent === it.id && getSmart(c.thing))
  const selected = useGarden((s) => s.selected)
  const focus = useWalk((s) => s.focus)
  if (it.id === hidden) return null
  // looking inside a box: it opens up (lid off, walls almost clear) so the parts show
  const opened = focus === it.id || kids.some((c) => c.id === focus)
  const see = isBoxItem(it) && (selected === it.id || kids.some((c) => c.id === selected) || opened)
  return (
    <group position={[it.x, it.y ?? 0, it.z]} rotation-y={it.rot} userData={{ itemId: it.id }}>
      <SmartBody it={it} g={g} see={see} />
      {kids.map((c) => (
        <SmartNode key={c.id} it={c} g={g} hidden={hidden} />
      ))}
    </group>
  )
}

const NO_KIDS: Item[] = []

/**
 * One top-level item and what sits in it. Memoised on the item, its children and `hidden`: immer keeps the
 * reference of every item an edit did not touch, so adding or moving one thing re-renders that thing only,
 * not the whole garden. `g` only matters to smart parts (a grow light asks which lights come first), so it
 * is part of the comparison only for a subtree that holds one.
 */
const ItemNode = memo(ItemNodeBody, (a, b) => {
  if (a.it !== b.it || a.hidden !== b.hidden || a.children.length !== b.children.length) return false
  for (let i = 0; i < a.children.length; i++) if (a.children[i] !== b.children[i]) return false
  if (a.g === b.g) return true
  return !getSmart(a.it.thing) && !a.children.some((c) => getSmart(c.thing))
})

function ItemNodeBody({ it, g, hidden, children }: { it: Item; g: Garden; hidden?: string; children: Item[] }) {
  const live = useLive()
  const selected = useGarden((s) => s.selected)
  const focus = useWalk((s) => s.focus)
  const pop = useRef<THREE.Group>(null)
  const fresh = useJustPlaced(it.id)
  const sz = sizeOf(it)
  if (it.id === hidden) return null
  const smart = !!getSmart(it.thing)
  const smartKids = children.filter((c) => getSmart(c.thing))
  const plantKids = children.filter((c) => !getSmart(c.thing))
  // a tank that holds parts turns see-through while it (or something in it) is selected
  // (while playing, tanks are see-through so you can watch the water level)
  const water = live && (it.thing === 'tank' || it.thing === 'rain-barrel' || it.thing === 'dwc-bucket')
  // looking closely at a tank, a barrel or a box opens it up: water level, float switch, boards and modules
  const looked = focus === it.id
  const see =
    water ||
    looked ||
    (focus ? children.some((c) => c.id === focus) : false) ||
    (smartKids.length > 0 && (selected === it.id || smartKids.some((c) => c.id === selected))) ||
    (isBoxItem(it) && selected === it.id)
  return (
    <group ref={pop} position={[it.x, it.y ?? 0, it.z]} rotation-y={it.rot} userData={{ itemId: it.id }}>
      {fresh && <PopIn target={pop} />}
      {it.thing === 'plant' ? (
        // plants are instanced by PlantField; only the trees are real models of their own
        isTreePlant(it.plantId) ? <PlantNode it={it} /> : null
      ) : isDesignObject(it.thing) ? (
        <DesignModel it={it} />
      ) : isLandscapePlant(it.thing) ? (
        <LandscapeModel it={it} />
      ) : smart ? (
        <SmartBody it={it} g={g} see={see} />
      ) : (
        <ThingModel thing={it.thing} w={sz.w} d={sz.d} h={sz.h} look={it.look} see={see} live={live} />
      )}
      {live && !smart && it.thing !== 'plant' && !isDesignObject(it.thing) && !isLandscapePlant(it.thing) && <ThingFx it={it} w={sz.w} d={sz.d} h={sz.h} />}
      {smartKids.map((c) => (
        <SmartNode key={c.id} it={c} g={g} hidden={hidden} />
      ))}
      {plantKids.some((c) => isTreePlant(c.plantId)) && (
        <group position-y={plantSurface(it)}>
          {plantKids.map((c) =>
            c.id === hidden || !isTreePlant(c.plantId) ? null : (
              <group key={c.id} position={[c.x, 0, c.z]} rotation-y={c.rot} userData={{ itemId: c.id }}>
                <PlantNode it={c} />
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

function OneOutline({ g, id, color, soft }: { g: Garden; id: string; color: string; soft?: boolean }) {
  const it = g.items.find((i) => i.id === id)
  if (!it) return null
  const w = worldPos(g, it)
  const sz = sizeOf(it)
  const parent = it.parent ? g.items.find((p) => p.id === it.parent) : undefined
  const y = parent ? (getSmart(it.thing) ? (it.y ?? 0) : plantSurface(parent)) + 0.01 : (it.y ?? 0) + (soft ? 0.015 : 0.02)
  const s = it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : 0
  return (
    <group position={[w.x, 0, w.z]} rotation-y={w.rot}>
      <Outline w={s || sz.w} d={s || sz.d} color={color} y={y} />
    </group>
  )
}

function Selection({ g }: { g: Garden }) {
  const selection = useGarden((s) => s.selection)
  const dragging = useGarden((s) => s.dragging)
  const hover = useHover((s) => s.id)
  const placing = useGarden((s) => s.placing)
  const connecting = useGarden((s) => s.connecting)
  if (dragging) return null
  return (
    <>
      {selection.map((id) => (
        <OneOutline key={id} g={g} id={id} color="#F2B33D" />
      ))}
      {hover && !selection.includes(hover) && !placing && !connecting && <OneOutline g={g} id={hover} color="#FFFFFF" soft />}
    </>
  )
}

/* ------------------------------------------------------------------ smart parts */

/** pulsing green discs where the part being placed or dragged can go */
function SpotMarkers({ g, smartId, ignore, near }: { g: Garden; smartId: string; ignore?: string; near?: { x: number; z: number } }) {
  const spots = useMemo(() => validSpots(g, smartId, ignore), [g, smartId, ignore])
  const part = getSmart(smartId)
  const group = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const k = 1 + Math.sin(clock.elapsedTime * 4) * 0.12
    group.current?.children.forEach((c) => c.scale.setScalar(k))
  })
  if (!part) return null
  const worlds = spots.map((s) => ({ s, w: spotWorld(g, s) }))
  let best = -1
  if (near) {
    let bd = Number.POSITIVE_INFINITY
    worlds.forEach(({ w }, i) => {
      const d = Math.hypot(w.x - near.x, w.z - near.z)
      if (d < bd) {
        bd = d
        best = i
      }
    })
  }
  const r = Math.max(0.1, Math.min(0.25, Math.max(part.size.w, part.size.d) * 0.55 + 0.02))
  return (
    <>
      <group ref={group}>
        {worlds.map(({ s, w }, i) => (
          <group key={`${s.parent ?? 'g'}:${s.x}:${s.z}:${s.y}`} position={[w.x, w.y + 0.012, w.z]}>
            <mesh rotation-x={-Math.PI / 2} raycast={noRay} renderOrder={20}>
              <ringGeometry args={[r * 0.8, r, 40]} />
              <meshBasicMaterial color={i === best ? '#C8FF8A' : '#4FE07A'} transparent opacity={i === best ? 1 : 0.85} depthTest={false} side={THREE.DoubleSide} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} raycast={noRay} renderOrder={19}>
              <circleGeometry args={[r * 0.8, 40]} />
              <meshBasicMaterial color="#4FE07A" transparent opacity={i === best ? 0.5 : 0.28} depthTest={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>
      {worlds.map(({ s, w }, i) =>
        i === best || (best < 0 && i === 0) ? (
          <Html key={`l${s.parent ?? 'g'}:${s.x}:${s.z}:${s.y}`} position={[w.x, w.y + 0.012 + r + 0.05, w.z]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <div className={`whitespace-nowrap rounded-full border-2 border-ink px-2 py-0.5 text-[10px] font-bold ${i === best ? 'bg-leaf text-ink' : 'bg-paper text-ink'}`}>{s.label}</div>
          </Html>
        ) : null,
      )}
    </>
  )
}

function SmartGhost({ g, smartId, x, z, ignore, rot = 0 }: { g: Garden; smartId: string; x: number; z: number; ignore?: string; rot?: number }) {
  const snapped = snapToSpot(g, smartId, x, z, { ...(ignore ? { ignore, maxDist: 1.6, strict: true } : {}), rot })
  const part = getSmart(smartId)
  if (!part) return null
  if (!snapped.ok) {
    return (
      <group position={[x, 0, z]}>
        <Outline w={Math.max(0.15, part.size.w)} d={Math.max(0.15, part.size.d)} color="#FF6B5B" />
        <Html center position={[0, 0.2, 0]} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
          <div className="w-52 rounded-xl border-2 border-ink bg-[#FFE1DC] px-2 py-1 text-center text-[11px] leading-snug font-bold whitespace-normal text-ink">{snapped.reason}</div>
        </Html>
      </group>
    )
  }
  const sp = snapped.spot
  const w = spotWorld(g, sp)
  return (
    <group position={[w.x, w.y, w.z]} rotation-y={w.rot}>
      <SmartModel smartId={smartId} h={sp.h} />
      {sp.box && <SmartModel smartId="enclosure" />}
      <Outline w={part.size.w} d={part.size.d} color="#7BD88F" y={0.015} />
    </group>
  )
}

/**
 * Small parts (a pump, a sensor) have tiny glowing spots from the default view.
 * When you start placing one, ease the camera toward the spots, only ever closer.
 * Any touch, click or scroll on the garden stops the move.
 */
function ZoomToSpots() {
  const key = useGarden((s) => (s.placing?.kind === 'smart' ? s.placing.id : undefined))
  const view = useGarden((s) => s.view)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null
  const el = useThree((s) => s.gl.domElement)
  const size = useThree((s) => s.size)
  const anim = useRef<{ t: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3 } | null>(null)

  useEffect(() => {
    anim.current = null
    const g = useGarden.getState().garden
    const part = key ? getSmart(key) : undefined
    // a box goes wherever you point: there are no spots to fly to
    if (!g || !part || !key || isFreePlaced(key) || !controls || view !== '3d' || !(camera instanceof THREE.PerspectiveCamera)) return
    const ws = validSpots(g, key).map((sp) => spotWorld(g, sp))
    if (!ws.length) return
    // the cluster of spots nearest to where the camera is looking
    const tgt = controls.target
    const first = ws.reduce((a, b) => (Math.hypot(a.x - tgt.x, a.z - tgt.z) < Math.hypot(b.x - tgt.x, b.z - tgt.z) ? a : b))
    const near = ws.filter((w) => Math.hypot(w.x - first.x, w.z - first.z) < 2.5)
    const x0 = Math.min(...near.map((w) => w.x))
    const x1 = Math.max(...near.map((w) => w.x))
    const z0 = Math.min(...near.map((w) => w.z))
    const z1 = Math.max(...near.map((w) => w.z))
    const y = near.reduce((a, w) => a + w.y, 0) / near.length
    const center = new THREE.Vector3((x0 + x1) / 2, y, (z0 + z1) / 2)
    const extent = Math.max(x1 - x0, z1 - z0, 0.3)
    const r = Math.max(0.1, Math.min(0.25, Math.max(part.size.w, part.size.d) * 0.55 + 0.02))
    const dir = camera.position.clone().sub(center)
    const dist = dir.length()
    const fov = (camera.fov * Math.PI) / 180
    const px = (r / (2 * dist * Math.tan(fov / 2))) * size.height // on-screen radius of one spot now
    if (px >= 16) return // big enough already
    // close enough that the spots fill about a third of the screen, never farther than now
    const want = Math.min(dist, Math.max(1.1, (extent * 2.2 + r * 8) / (2 * Math.tan(fov / 2))))
    if (want > dist * 0.85) return
    anim.current = { t: 0, fromT: tgt.clone(), toT: center, fromP: camera.position.clone(), toP: center.clone().add(dir.normalize().multiplyScalar(want)) }
  }, [key, view, camera, controls, size.height])

  useEffect(() => {
    const stop = () => {
      anim.current = null
    }
    el.addEventListener('pointerdown', stop)
    el.addEventListener('wheel', stop, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', stop)
      el.removeEventListener('wheel', stop)
    }
  }, [el])

  useFrame((_, dt) => {
    const a = anim.current
    if (!a || !controls) return
    a.t = Math.min(1, a.t + dt / 0.9)
    const k = 1 - (1 - a.t) ** 3
    controls.target.lerpVectors(a.fromT, a.toT, k)
    camera.position.lerpVectors(a.fromP, a.toP, k)
    controls.update()
    if (a.t >= 1) anim.current = null
  })
  return null
}

function PlaceSmart({ g }: { g: Garden }) {
  const placing = useGarden((s) => s.placing)
  const placeRot = useGarden((s) => s.placeRot)
  const { x, z, on } = usePointer()
  if (placing?.kind !== 'smart') return null
  return (
    <>
      {!isFreePlaced(placing.id) && <SpotMarkers g={g} smartId={placing.id} near={on ? { x, z } : undefined} />}
      {on && <SmartGhost g={g} smartId={placing.id} x={x} z={z} rot={placeRot} />}
    </>
  )
}

function DragSmart({ g }: { g: Garden }) {
  const id = useGarden((s) => s.dragging)
  const { x, z, on } = usePointer()
  const it = g.items.find((i) => i.id === id)
  if (!it || !getSmart(it.thing)) return null
  return (
    <>
      {!isFreePlaced(it.thing) && <SpotMarkers g={g} smartId={it.thing} ignore={it.id} near={on ? { x, z } : undefined} />}
      {on && <SmartGhost g={g} smartId={it.thing} x={x} z={z} ignore={it.id} rot={it.rot} />}
    </>
  )
}

/* ------------------------------------------------------------------ ghost */

function Ghost({ g }: { g: Garden }) {
  const placing = useGarden((s) => s.placing)
  const placeRot = useGarden((s) => s.placeRot)
  const { x, z, on } = usePointer()
  if (placing?.kind === 'build') return on ? <BuildGhost g={g} x={x} z={z} /> : null
  if (!placing || placing.kind === 'smart' || !on) return null
  const pv = preview(g, placing, x, z, undefined, placeRot)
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
    <group position={[pv.x, 0, pv.z]} rotation-y={parent ? worldPos(g, parent).rot : top.rot}>
      <group position-y={py}>
        {top.thing === 'plant' ? (
          <PlantMesh plantId={top.plantId ?? ''} scale={1} />
        ) : isDesignObject(top.thing) ? (
          <DesignModel it={top} />
        ) : isLandscapePlant(top.thing) ? (
          <LandscapeModel it={top} />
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

/** the ghost of a whole build (hydro system, tent): footprint outline, green when it fits, red when it does not */
function BuildGhost({ g, x, z }: { g: Garden; x: number; z: number }) {
  const bp = getBlueprint()
  // snap so the (not free) fit check only runs when the ghost moves a grid step
  const sx = snap(x)
  const sz = snap(z)
  const why = useMemo(() => bp?.check(g, sx, sz), [bp, g, sx, sz])
  const parts = useMemo(() => (bp && !why ? (bp.ghost?.(g, sx, sz) ?? []) : []), [bp, g, sx, sz, why])
  if (!bp) return null
  const color = why ? '#FF6B5B' : '#7BD88F'
  return (
    <group>
      <group position={[sx, 0, sz]}>
        <Outline w={bp.w} d={bp.d} color={color} />
        {why && (
          <Html center position={[0, 0.2, 0]} style={{ pointerEvents: 'none' }}>
            <div className="max-w-56 rounded-xl border-2 border-ink bg-bloom px-2 py-1 text-center text-[11px] font-semibold text-paper">{why}</div>
          </Html>
        )}
      </group>
      {parts.slice(0, 60).map((it) => {
        const size = sizeOf(it)
        return (
          <group key={it.id} position={[it.x, it.y ?? 0, it.z]} rotation-y={it.rot}>
            <ThingModel thing={it.thing} w={size.w} d={size.d} h={size.h} look={it.look} />
          </group>
        )
      })}
    </group>
  )
}

function DragGhost({ g }: { g: Garden }) {
  const id = useGarden((s) => s.dragging)
  const { x, z, on } = usePointer()
  const ds = useDragState()
  const it = g.items.find((i) => i.id === id)
  if (!it || !on || getSmart(it.thing)) return null
  const sz = sizeOf(it)
  const parent = it.parent ? g.items.find((p) => p.id === it.parent) : undefined
  const at = parent ? { x, z } : { x: ds.x, z: ds.z }
  const others = parent ? [] : ds.ids.filter((o) => o !== it.id)
  return (
    <>
      <group position={[at.x, parent ? plantSurface(parent) : 0, at.z]} rotation-y={it.rot}>
        {it.thing === 'plant' ? (
          <PlantMesh plantId={it.plantId ?? ''} scale={1} />
        ) : (
          <ThingModel thing={it.thing} w={sz.w} d={sz.d} h={sz.h} look={it.look} />
        )}
        <Outline w={it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.w} d={it.thing === 'plant' ? Math.max(0.15, sz.w * 0.8) : sz.d} color={ds.copy ? '#7BD88F' : '#F2B33D'} />
      </group>
      {others.map((oid) => {
        const o = g.items.find((i) => i.id === oid)
        if (!o || o.parent) return null
        const os = sizeOf(o)
        return (
          <group key={oid} position={[o.x + ds.dx, 0, o.z + ds.dz]} rotation-y={o.rot}>
            <Outline w={o.thing === 'plant' ? Math.max(0.15, os.w * 0.8) : os.w} d={o.thing === 'plant' ? Math.max(0.15, os.w * 0.8) : os.d} color={ds.copy ? '#7BD88F' : '#F2B33D'} />
          </group>
        )
      })}
    </>
  )
}

/* ------------------------------------------------------------------ light */

function Sun({ g }: { g: Garden }) {
  // a property can be looked at any hour of the day (the time slider); a garden always plans in daylight
  const hour = useHouseView((s) => (g.property ? s.hour : undefined))
  const pos = sunFor(g.place, hour)
  const day = daylight(pos.elevation)
  // below the horizon the light comes from the moon: low, cool, from where the sun would be
  if (pos.elevation < 8) pos.elevation = Math.max(8, pos.elevation)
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
        intensity={0.08 + 2.52 * day}
        color={day > 0.3 ? '#FFF4E0' : '#9FB4D8'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <hemisphereLight args={['#DDEBFF', '#5A4A3A', 0.06 + 0.29 * day]} />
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
      {/* left drag orbits, right (or middle) drag pans along the ground, wheel zooms into the pointer.
          Right-drag is safe: the context menu only opens on a press that barely moved (see DomInput). */}
      <OrbitControls
        makeDefault
        enabled={!dragging}
        target={[0, 0, 0]}
        maxPolarAngle={Math.PI / 2 - 0.08}
        minDistance={0.25}
        maxDistance={span * 4 + 10}
        enableDamping
        dampingFactor={0.12}
        screenSpacePanning
        zoomToCursor
        mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
    </>
  ) : (
    <>
      <OrthographicCamera makeDefault position={[0, 100, 0]} zoom={zoom} near={0.1} far={500} up={[0, 0, -1]} />
      <OrbitControls
        makeDefault
        enabled={!dragging}
        enableRotate={false}
        target={[0, 0, 0]}
        screenSpacePanning
        zoomToCursor
        mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
    </>
  )
}

/* ------------------------------------------------------------------ scene */

const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const tmp = new THREE.Vector3()

function Scene() {
  const g = useGarden((s) => s.garden)
  const placing = useGarden((s) => s.placing)
  const dragging = useGarden((s) => s.dragging)
  const view = useGarden((s) => s.view)
  const live = useLive()
  const press = useRef<{ id: string; x: number; z: number; moved: boolean; off: { x: number; z: number }; start: { x: number; z: number }; ids: string[]; collapse: boolean } | undefined>(undefined)
  const copyMode = useDragState((d) => d.copy)
  const placeRot = useGarden((s) => s.placeRot)
  // walking: the scene is a view, not a workbench — no outlines, handles or ghosts, and the pointer belongs to the eye
  const walking = useWalk((s) => s.on)
  useEffect(() => {
    // Esc while holding something puts it back
    bus.cancelDrag = () => {
      const s = useGarden.getState()
      if (!press.current && !s.dragging) return false
      press.current = undefined
      holdCamera(false)
      s.setDragging(undefined)
      useDragState.getState().reset()
      return true
    }
    return () => {
      bus.cancelDrag = () => false
    }
  }, [])
  // one pass over the items: who sits at the top, and what each of them holds. Plants on the ground are drawn
  // by PlantField (trees excepted), so they get no node of their own: a farm is thousands of them.
  const { top, kidsOf } = useMemo(() => {
    const kidsOf = new Map<string, Item[]>()
    const top: Item[] = []
    for (const i of g?.items ?? []) {
      if (i.parent) {
        const l = kidsOf.get(i.parent)
        if (l) l.push(i)
        else kidsOf.set(i.parent, [i])
      } else if (i.thing !== 'plant' || isTreePlant(i.plantId)) top.push(i)
    }
    return { top, kidsOf }
  }, [g?.items])
  if (!g) return null

  const groundPoint = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const hit = e.ray.intersectPlane(groundPlane, tmp)
    return hit ? { x: hit.x, z: hit.z } : { x: e.point.x, z: e.point.z }
  }
  /** things on the ground move by their snapped middle; plants and parts go to the spot under the pointer */
  const regular = (it?: Item) => !!it && !it.parent && !getSmart(it.thing)

  const updateDrag = (e: ThreeEvent<PointerEvent>, pt: { x: number; z: number }) => {
    const p = press.current
    const garden = useGarden.getState().garden
    const it = garden?.items.find((i) => i.id === p?.id)
    if (!p || !garden || !regular(it)) return
    const item = it as Item
    const sz = sizeOf(item)
    const cam = e.camera
    const tol = cam instanceof THREE.OrthographicCamera ? 10 / cam.zoom : Math.min(0.4, Math.max(0.06, cam.position.distanceTo(tmp.set(pt.x, 0, pt.z)) * 0.014))
    const ev = e.nativeEvent
    const r = snapMove(garden, { x: pt.x + p.off.x, z: pt.z + p.off.z, rot: item.rot, w: sz.w, d: sz.d }, withDescendants(garden, p.ids), { off: ev.ctrlKey || ev.metaKey, tol })
    useDragState.getState().set({ x: r.x, z: r.z, dx: r.x - p.start.x, dz: r.z - p.start.z, guides: r.guides, copy: ev.altKey })
  }

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    if (walking) return
    const s = useGarden.getState()
    // when placing a plant, aim at the surface under the pointer (bed tops), else the ground
    const pt = (s.placing?.kind === 'plant' || s.placing?.kind === 'smart') && !s.dragging ? { x: e.point.x, z: e.point.z } : groundPoint(e)
    usePointer.getState().set(pt.x, pt.z, true)
    const hid = itemIdOf(e.object, e.instanceId)
    const hv = useHover.getState()
    if (hv.id !== hid || hv.pipe || hv.handle) hv.set({ id: hid })
    const p = press.current
    if (p && !p.moved && Math.hypot(pt.x - p.x, pt.z - p.z) > 0.08) {
      p.moved = true
      useDragState.getState().set({ ids: p.ids, copy: e.nativeEvent.altKey })
      s.setDragging(p.id)
    }
    if (p?.moved) updateDrag(e, pt)
  }

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    if (walking) return
    const s = useGarden.getState()
    if (s.placing || s.connecting || e.button !== 0) return
    // while inspecting, dragging turns the view round the thing; it never picks things up
    if (useWalk.getState().focus) return
    const id = itemIdOf(e.object, e.instanceId)
    if (!id) return
    // Shift+click adds to or removes from the selection
    if (e.nativeEvent.shiftKey) return void s.toggleSelect(id)
    const pt = groundPoint(e)
    const it = g.items.find((i) => i.id === id)
    const inGroup = s.selection.length > 1 && s.selection.includes(id)
    if (!inGroup) s.select(id)
    const start = it && !it.parent ? { x: it.x, z: it.z } : pt
    press.current = { id, x: pt.x, z: pt.z, moved: false, off: { x: start.x - pt.x, z: start.z - pt.z }, start, ids: inGroup ? s.selection : [id], collapse: inGroup }
    // stop the camera from orbiting while an item is held
    holdCamera(true)
  }

  const onUp = (e: ThreeEvent<PointerEvent>) => {
    const p = press.current
    press.current = undefined
    holdCamera(false)
    if (!p || walking) return
    const s = useGarden.getState()
    if (!p.moved) {
      if (p.collapse && !e.nativeEvent.shiftKey) s.select(p.id)
      return
    }
    e.stopPropagation()
    const pt = usePointer.getState()
    const ds = useDragState.getState()
    const item = s.garden?.items.find((i) => i.id === p.id)
    let err: string | undefined
    if (regular(item)) {
      let made: string[] | undefined
      if (Math.abs(ds.dx) + Math.abs(ds.dz) > 1e-6)
        s.edit((d) => {
          if (ds.copy) {
            const clip = copyItems(d, p.ids)
            if (!clip) return
            const r = pasteClip(d, clip, clip.origin.x + ds.dx, clip.origin.z + ds.dz)
            made = r.roots
            err = r.error
          } else err = moveItems(d, p.ids, ds.dx, ds.dz).error
        })
      if (made?.length) s.selectMany(made)
    } else {
      s.edit((d) => {
        const moved = d.items.find((i) => i.id === p.id)
        err = moved && getSmart(moved.thing) ? moveSmart(d, p.id, pt.x, pt.z) : moveTo(d, p.id, pt.x, pt.z)
      })
    }
    s.setDragging(undefined)
    ds.reset()
    if (err) s.say(err, true)
  }

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (walking) return
    const s = useGarden.getState()
    if (e.delta > 6) return // was an orbit drag
    if (performance.now() - bus.lastBoxAt < 350) return // the click that ended a box selection
    if (s.connecting) {
      const cid = itemIdOf(e.object, e.instanceId)
      if (cid) pickItem(cid)
      return
    }
    if (s.placing?.kind === 'smart') {
      commitPlacing(s.placing, e.point.x, e.point.z, s.placeRot)
      return
    }
    if (s.placing) {
      const pt = usePointer.getState()
      commitPlacing(s.placing, pt.x, pt.z, s.placeRot)
      return
    }
    const id = itemIdOf(e.object, e.instanceId)
    if (useWalk.getState().focus) {
      // inspecting: a tap on another thing moves the inspection to it
      if (id) s.select(id)
      return
    }
    if (!id && !e.nativeEvent.shiftKey) s.select(undefined)
  }

  const hidden = copyMode ? undefined : dragging
  // the haze on the horizon darkens with the sky after sunset
  const hour = useHouseView((s) => (g.property ? s.hour : undefined))
  const fogColor = useMemo(() => new THREE.Color('#0d1320').lerp(new THREE.Color('#d4dde2'), daylight(sunFor(g.place, hour).elevation)).getStyle(), [g.place, hour])
  // pools and ponds are dug into the ground, so the ground has holes for them
  const features = g.property?.features
  const basins = useMemo(() => features?.filter((f) => (f.kind === 'pool' || f.kind === 'spa' || f.kind === 'pond') && f.points.length >= 3).map((f) => f.points), [features])
  return (
    <>
      <Cameras g={g} />
      <Ambient />
      <Puffs />
      {live ? <SimSun g={g} /> : <Sun g={g} />}
      {g.kind !== 'indoor' && view === '3d' && <fog attach="fog" args={[fogColor, Math.max(g.size.w, g.size.d) * 2 + 8, Math.max(g.size.w, g.size.d) * 7 + 40]} />}
      <group onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onClick={onClick} onPointerLeave={() => (usePointer.getState().set(0, 0, false), useHover.getState().set({}))}>
        <Ground kind={g.kind} w={g.size.w} d={g.size.d} holes={basins} />
        <PlantField g={g} />
        {g.property && <PropertyModel />}
        {top.map((it) => (
          <ItemNode key={it.id} it={it} g={g} hidden={hidden} children={kidsOf.get(it.id) ?? NO_KIDS} />
        ))}
        {/* catches the pointer beyond the plot so dragging never gets stuck */}
        <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
          <planeGeometry args={[2000, 2000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
      {g.kind === 'greenhouse' && <ThingModel thing="greenhouse" w={g.size.w + 0.2} d={g.size.d + 0.2} h={2.5} look="alu" />}
      {!walking && <Selection g={g} />}
      <Pipes g={g} />
      <Cables />
      {live && (
        <>
          <SimFx g={g} />
          <Gauges g={g} />
        </>
      )}
      <group>{!walking && (placing ? <Ghost g={g} /> : <DragGhost g={g} />)}</group>
      <ZoomToSpots />
      <InputLayer g={g} />
      {!walking && <PlaceSmart g={g} />}
      {!walking && <DragSmart g={g} />}
      <PovRig />
    </>
  )
}

let holdCamera: (on: boolean) => void = () => {}
function CameraHold() {
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null
  const get = useThree((s) => s.get)
  if (typeof window !== 'undefined') (window as unknown as { __three: unknown }).__three = get // dev/test helper
  holdCamera = (on) => {
    if (controls) controls.enabled = !on
  }
  return null
}

/**
 * A still garden in a fixed sun casts the same shadows every frame, so redrawing the shadow map is
 * wasted work — and on a big garden it is a second full pass over every plant. Draw it for a moment
 * after anything changes, and every frame while the garden plays (the sun moves, plants grow).
 */
function ShadowPacer() {
  const gl = useThree((s) => s.gl)
  const live = useLive()
  const garden = useGarden((s) => s.garden)
  const dragging = useGarden((s) => s.dragging)
  const selection = useGarden((s) => s.selection)
  const tier = useQuality((s) => s.tier)
  const settled = useRef(0)
  const age = useRef(-1)
  useEffect(() => {
    settled.current = 0
  }, [garden, dragging, selection, tier])
  useFrame((state) => {
    const map = gl.shadowMap
    if (!map) return
    if (age.current < 0) age.current = state.clock.elapsedTime
    // models that arrive late (the procedural trees) need their shadows drawn once they land
    const warming = state.clock.elapsedTime - age.current < 3
    if (live || warming) {
      map.autoUpdate = true
      return
    }
    map.autoUpdate = false
    if (settled.current < 3) {
      settled.current += 1
      map.needsUpdate = true
    }
  })
  return null
}

/**
 * Watches the frame rate and quietly steps the graphics down when the machine
 * can't keep up. Never steps back up, so it can't oscillate.
 */
function AutoQuality() {
  const auto = useQuality((s) => s.auto)
  const tier = useQuality((s) => s.tier)
  const meter = useRef({ n: 0, t: 0, warm: 0, done: false })
  useFrame((_, dt) => {
    const m = meter.current
    if (!auto || m.done) return
    m.warm += dt
    if (m.warm < 2) return // shaders and textures are still landing
    m.n += 1
    m.t += dt
    if (m.t < 3) return
    const fps = m.n / m.t
    m.n = 0
    m.t = 0
    if (fps >= 26 || tier === 'low') {
      m.done = true
      return
    }
    useQuality.getState().stepDown()
  })
  return null
}

export default function GardenCanvas() {
  const kind = useGarden((s) => s.garden?.kind)
  const placing = useGarden((s) => s.placing)
  const connecting = useGarden((s) => !!s.connecting)
  const dragging = useGarden((s) => !!s.dragging)
  const hover = useHover()
  const tier = useQuality((s) => s.tier)
  const focus = useWalk((s) => s.focus)
  const q = QUALITY[tier]
  // a close-up is the one moment the scene is asked for sharpness: more pixels, only while it lasts
  const dpr = focus ? focusDpr(tier) : q.dpr
  const place = useGarden((s) => s.garden?.place)
  const hour = useHouseView((s) => (kind === 'property' ? s.hour : undefined))
  const day = daylight(sunFor(place, hour).elevation)
  const cursor = placing ? 'copy' : connecting ? 'crosshair' : dragging ? 'grabbing' : hover.handle === 'rot' ? 'grab' : hover.handle === 'ew' ? 'ew-resize' : hover.handle === 'ns' ? 'ns-resize' : hover.id ? 'grab' : hover.pipe ? 'pointer' : 'default'
  return (
    <Canvas
      shadows={q.shadows}
      dpr={dpr}
      gl={{ antialias: tier !== 'low', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0, powerPreference: 'high-performance' }}
      style={{ cursor, touchAction: 'none' }}
    >
      <Suspense fallback={null}>
        <Environment files="/hdri/sky.hdr" background={kind !== 'indoor'} environmentIntensity={0.04 + 0.66 * day} backgroundIntensity={0.03 + 0.97 * day} resolution={q.envRes} />
        {kind === 'indoor' && <color attach="background" args={['#EDE7DC']} />}
        <Scene />
        {kind === 'property' && <HouseEffects />}
      </Suspense>
      <CameraHold />
      <ShadowPacer />
      <AutoQuality />
      <ViewShift />
    </Canvas>
  )
}
