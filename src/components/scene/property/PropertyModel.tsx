'use client'
/**
 * The property in 3D: every building (walls with real door and window holes, floors, ceilings, roof), its doors
 * and windows, stairs, the outdoor rooms and landscape features (paving, lawn, decks, paths, fences, hedges, the
 * pool with moving water), and, after dark, the light fittings lit.
 *
 * Geometry comes from lib/property/mesh (pure, tested) and is rebuilt only when the building or the view changes;
 * one mesh per material per building keeps the draw calls few. Furniture is drawn per item by DesignModel.
 */
import { useFrame } from '@react-three/fiber'
import { memo, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { getObject, getZoneType } from '@/catalog/design'
import { findFloor } from '@/lib/property/build'
import { nodeMap, openingFrame } from '@/lib/property/geom'
import { addBasin, addRibbon, addRun, addZones, buildingMesh, MeshBuilder } from '@/lib/property/mesh'
import { objectSize } from '@/lib/property/objects'
import { mountHeight } from '@/lib/property/archetypes'
import { daylight, sunFor, useHouseView, viewSpec } from '@/lib/property/view'
import { useQuality } from '@/lib/quality'
import { useGarden } from '@/lib/store'
import { useWalk } from '@/lib/walk'
import type { Garden } from '@/model/garden'
import type { Building, Feature, Floor, Opening, Property, Stair, Zone } from '@/model/property'
import { wallThickness } from '@/model/property'
import { rippleTexture, useDesignMaterials } from './designMaterials'

type Built = Record<string, { pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint32Array }>
type MatFn = (id: string) => THREE.Material

/** one mesh per material bucket */
function Buckets({ built, mat, shadows = true }: { built: Built; mat: MatFn; shadows?: boolean }) {
  const geos = useMemo(
    () =>
      Object.entries(built).map(([id, b]) => {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3))
        g.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3))
        g.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2))
        g.setIndex(new THREE.BufferAttribute(b.idx, 1))
        g.computeBoundingSphere()
        return { id, g }
      }),
    [built],
  )
  useEffect(() => () => geos.forEach((x) => x.g.dispose()), [geos])
  return (
    <>
      {geos.map(({ id, g }) => {
        const m = mat(id)
        const see = (m as THREE.MeshStandardMaterial).transparent
        return <mesh key={id} geometry={g} material={m} castShadow={shadows && !see} receiveShadow={!see} />
      })}
    </>
  )
}

/* ------------------------------------------------------------------ doors and windows */

const FRAME = 'steel-black'

function WindowFit({ o, w, t, mat }: { o: Opening; w: number; t: number; mat: MatFn }) {
  const f = 0.05
  const fm = mat(o.mat ?? FRAME)
  const depth = Math.min(t, 0.09)
  const glass = mat('glass')
  const mull = w > 1.3 ? Math.max(1, Math.round(w / 1.1) - 1) : 0
  return (
    <group position-y={o.sill}>
      {/* frame */}
      <mesh material={fm} position={[0, f / 2, 0]} castShadow>
        <boxGeometry args={[w, f, depth]} />
      </mesh>
      <mesh material={fm} position={[0, o.h - f / 2, 0]} castShadow>
        <boxGeometry args={[w, f, depth]} />
      </mesh>
      <mesh material={fm} position={[-w / 2 + f / 2, o.h / 2, 0]} castShadow>
        <boxGeometry args={[f, o.h, depth]} />
      </mesh>
      <mesh material={fm} position={[w / 2 - f / 2, o.h / 2, 0]} castShadow>
        <boxGeometry args={[f, o.h, depth]} />
      </mesh>
      {Array.from({ length: mull }, (_, i) => (
        <mesh key={i} material={fm} position={[-w / 2 + (w / (mull + 1)) * (i + 1), o.h / 2, 0]}>
          <boxGeometry args={[f * 0.8, o.h - f, depth * 0.8]} />
        </mesh>
      ))}
      <mesh material={glass} position={[0, o.h / 2, 0]}>
        <boxGeometry args={[w - f, o.h - f, 0.012]} />
      </mesh>
      {/* sill outside */}
      {o.sill > 0.05 && (
        <mesh material={mat('limestone')} position={[0, -0.02, -t / 2 - 0.03]} castShadow receiveShadow>
          <boxGeometry args={[w + 0.1, 0.04, 0.1]} />
        </mesh>
      )}
    </group>
  )
}

/** a door leaf on its hinge, opened `open` radians toward the swing side */
function Leaf({ w, h, hinge, toLeft, open, m, glassy }: { w: number; h: number; hinge: 'a' | 'b'; toLeft: boolean; open: number; m: THREE.Material; glassy?: THREE.Material }) {
  const sx = hinge === 'a' ? -1 : 1
  // rotating about the hinge: a hinge on −x opens toward +z with a negative turn, and the other way round
  const rot = (toLeft ? -1 : 1) * (hinge === 'a' ? 1 : -1) * open
  return (
    <group position={[(sx * w) / 2, 0, 0]} rotation-y={rot}>
      <mesh material={glassy ?? m} position={[(-sx * w) / 2, h / 2, 0]} castShadow>
        <boxGeometry args={[w - 0.01, h - 0.01, 0.04]} />
      </mesh>
      <mesh material={m} position={[-sx * (w - 0.08), 1.0, 0.04]}>
        <boxGeometry args={[0.12, 0.02, 0.02]} />
      </mesh>
    </group>
  )
}

function DoorFit({ o, w, t, mat, outside }: { o: Opening; w: number; t: number; mat: MatFn; outside: boolean }) {
  const fm = mat(o.mat ?? (outside ? FRAME : 'paint-warm-white'))
  const leaf = mat(o.mat ?? (outside ? 'walnut' : 'oak'))
  const f = 0.05
  const toLeft = o.side === 'left'
  const casing = (
    <>
      <mesh material={fm} position={[-w / 2 + f / 2, o.h / 2, 0]}>
        <boxGeometry args={[f, o.h, t + 0.02]} />
      </mesh>
      <mesh material={fm} position={[w / 2 - f / 2, o.h / 2, 0]}>
        <boxGeometry args={[f, o.h, t + 0.02]} />
      </mesh>
      <mesh material={fm} position={[0, o.h - f / 2, 0]}>
        <boxGeometry args={[w, f, t + 0.02]} />
      </mesh>
    </>
  )
  if (o.kind === 'opening') return null
  if (o.kind === 'garage')
    return (
      <group>
        {casing}
        <mesh material={mat('aluminium')} position={[0, o.h / 2, -t / 2 + 0.03]} castShadow>
          <boxGeometry args={[w - f * 2, o.h - f, 0.04]} />
        </mesh>
        {Array.from({ length: 4 }, (_, i) => (
          <mesh key={i} material={mat('steel-black')} position={[0, ((i + 1) * o.h) / 5, -t / 2 + 0.005]}>
            <boxGeometry args={[w - f * 2, 0.015, 0.01]} />
          </mesh>
        ))}
      </group>
    )
  if (o.kind === 'sliding') {
    const pw = (w - f * 2) / 2 + 0.03
    const glass = mat('glass')
    return (
      <group>
        {casing}
        {[0, 1].map((i) => (
          <group key={i} position={[i === 0 ? -pw / 2 + 0.02 : pw / 2 - 0.02 - (i === 1 ? pw * 0.7 : 0), 0, (i ? 1 : -1) * 0.025]}>
            <mesh material={fm} position={[0, o.h / 2, 0]}>
              <boxGeometry args={[pw, o.h - f, 0.035]} />
            </mesh>
            <mesh material={glass} position={[0, o.h / 2, 0.02]}>
              <boxGeometry args={[pw - 0.08, o.h - f - 0.08, 0.01]} />
            </mesh>
          </group>
        ))}
      </group>
    )
  }
  // hinged: interior doors stand open, the front door ajar
  const open = outside ? 0.35 : 1.25
  if (o.kind === 'double-door') {
    const lw = (w - f * 2) / 2
    return (
      <group>
        {casing}
        <group position-x={-lw / 2}>
          <Leaf w={lw} h={o.h - f} hinge="a" toLeft={toLeft} open={open} m={leaf} />
        </group>
        <group position-x={lw / 2}>
          <Leaf w={lw} h={o.h - f} hinge="b" toLeft={toLeft} open={open} m={leaf} />
        </group>
      </group>
    )
  }
  return (
    <group>
      {casing}
      <Leaf w={w - f * 2} h={o.h - f} hinge={o.hinge} toLeft={toLeft} open={open} m={leaf} />
    </group>
  )
}

function Openings({ f, mat }: { f: Floor; mat: MatFn }) {
  const nodes = useMemo(() => nodeMap(f), [f])
  return (
    <group position-y={f.elevation}>
      {f.openings.map((o) => {
        const fr = openingFrame(f, o, nodes)
        if (!fr) return null
        const t = wallThickness(fr.wall)
        const outside = fr.wall.kind === 'exterior'
        return (
          // the wall's frame: local x along the wall, local z along its left normal
          <group key={o.id} position={[fr.center.x, 0, fr.center.z]} rotation-y={-fr.angle}>
            {o.kind === 'window' ? <WindowFit o={o} w={o.w} t={t} mat={mat} /> : <DoorFit o={o} w={o.w} t={t} mat={mat} outside={outside} />}
          </group>
        )
      })}
    </group>
  )
}

/* ------------------------------------------------------------------ stairs */

function Stairs({ f, rise, mat }: { f: Floor; rise: number; mat: MatFn }) {
  return (
    <group position-y={f.elevation}>
      {f.stairs.map((s: Stair) => {
        const steps = Math.max(3, Math.round(rise / 0.18))
        const h = rise / steps
        const run = s.run / steps
        const m = mat(s.mat ?? 'oak')
        return (
          <group key={s.id} position={[s.x, 0, s.z]} rotation-y={s.rot}>
            {Array.from({ length: steps }, (_, i) => (
              <mesh key={i} material={m} position={[0, h * (i + 0.5), -s.run / 2 + run * (i + 0.5)]} castShadow receiveShadow>
                <boxGeometry args={[s.w, h, run + 0.02]} />
              </mesh>
            ))}
          </group>
        )
      })}
    </group>
  )
}

/* ------------------------------------------------------------------ buildings */

const BuildingModel = memo(function BuildingModel({ b, mat }: { b: Building; mat: MatFn }) {
  const house = useHouseView((s) => s.house)
  const level = useHouseView((s) => s.level)
  const walking = useWalk((s) => s.on)
  const spec = viewSpec(house, walking)
  const built = useMemo(() => buildingMesh(b, { ...spec, level: walking ? undefined : level }).build(), [b, spec.roof, spec.cut, spec.ceilings, level, walking])
  const floors = useMemo(() => [...b.floors].sort((x, y) => x.level - y.level), [b])
  const shown = floors.filter((f) => walking || level === undefined || f.level <= level)
  return (
    <group userData={{ buildingId: b.id }}>
      <Buckets built={built} mat={mat} />
      {spec.cut === undefined && shown.map((f) => <Openings key={f.id} f={f} mat={mat} />)}
      {shown.map((f) => {
        const next = floors[floors.indexOf(f) + 1]
        return f.stairs.length ? <Stairs key={`s${f.id}`} f={f} rise={next ? next.elevation - f.elevation : f.height + f.slab} mat={mat} /> : null
      })}
    </group>
  )
})

/* ------------------------------------------------------------------ outdoors */

const surfaceOf = (z: Zone) => z.surface ?? getZoneType(z.type)?.surface ?? 'lawn'

function featureMat(f: Feature): string {
  if (f.mat) return f.mat
  switch (f.kind) {
    case 'path':
      return 'pavers-sandstone'
    case 'driveway':
      return 'asphalt'
    case 'fence':
      return 'cedar-cladding'
    case 'wall':
      return 'render-white'
    case 'hedge':
      return 'foliage'
    case 'deck':
      return 'deck-ipe'
    case 'edging':
      return 'steel-black'
    case 'steps':
      return 'limestone'
    default:
      return 'pool-tile'
  }
}

/** upright bars every 11 cm along a run (gates left open) */
function addBars(mb: MeshBuilder, m: string, f: Feature, h: number) {
  const pts = f.closed ? [...f.points, f.points[0]] : f.points
  let total = 0
  for (let i = 0; i < pts.length - 1; i++) total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z)
  let at = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const L = Math.hypot(b.x - a.x, b.z - a.z)
    if (L < 1e-6) continue
    const dir = { x: (b.x - a.x) / L, z: (b.z - a.z) / L }
    const n = Math.floor(L / 0.11)
    for (let k = 1; k < n; k++) {
      const s = (k * L) / n
      const inGate = f.gates.some((g) => Math.abs(at + s - g.t * total) < g.w / 2)
      if (inGate) continue
      mb.box(m, [a.x + dir.x * s, (0.12 + h - 0.05) / 2, a.z + dir.z * s], dir, [0.018, h - 0.17, 0.018])
    }
    at += L
  }
}

function outdoorMesh(p: Property) {
  const mb = new MeshBuilder()
  addZones(mb, p.zones, surfaceOf, p.features.filter((f) => (f.kind === 'pool' || f.kind === 'spa' || f.kind === 'pond') && f.points.length >= 3).map((f) => f.points))
  for (const f of p.features) {
    const m = featureMat(f)
    switch (f.kind) {
      case 'path':
      case 'driveway':
        addRibbon(mb, m, f.points, f.width, 0.03, f.closed)
        break
      case 'deck':
        if (f.closed && f.points.length >= 3) mb.flat(m, f.points, Math.max(0.15, f.height), true)
        else addRibbon(mb, m, f.points, f.width, Math.max(0.15, f.height), f.closed)
        break
      case 'fence': {
        const h = f.height || 1.8
        // slatted fences (pool barriers) read as bars; timber fences as boards on posts
        if (f.width <= 0.06) {
          // a pool barrier: top and bottom rails with upright bars between them
          addRun(mb, m, f.points, 0.03, h - 0.05, h, f.closed, f.gates)
          addRun(mb, m, f.points, 0.03, 0.08, 0.12, f.closed, f.gates)
          addBars(mb, m, f, h)
        } else addRun(mb, { side: m, top: m }, f.points, 0.04, 0.06, h, f.closed, f.gates)
        break
      }
      case 'wall':
        addRun(mb, { side: m, top: 'limestone' }, f.points, Math.max(0.15, f.width), 0, f.height || 1.2, f.closed, f.gates)
        break
      case 'hedge':
        addRun(mb, m, f.points, Math.max(0.4, f.width), 0, f.height || 1.2, f.closed, f.gates)
        break
      case 'edging':
        addRun(mb, m, f.points, 0.01, 0, Math.max(0.06, f.height), f.closed)
        break
      case 'steps': {
        const n = Math.max(2, Math.round((f.height || 0.5) / 0.16))
        for (let i = 0; i < n; i++) addRibbon(mb, m, f.points, f.width * (1 - i / (n + 1)), ((i + 1) * (f.height || 0.5)) / n, f.closed)
        break
      }
      case 'pool':
      case 'spa':
      case 'pond':
        if (f.points.length >= 3) addBasin(mb, f, { tile: m, coping: f.kind === 'pond' ? 'limestone' : 'travertine' })
        break
    }
  }
  return mb.build()
}

/** posts along timber fences, so they read as fences and not as walls */
function FencePosts({ p, mat }: { p: Property; mat: MatFn }) {
  const posts = useMemo(() => {
    const out: { x: number; z: number; h: number; m: string }[] = []
    for (const f of p.features) {
      if (f.kind !== 'fence') continue
      const h = (f.height || 1.8) + 0.05
      const pts = f.closed ? [...f.points, f.points[0]] : f.points
      const step = f.width <= 0.06 ? 1.2 : 2.4
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]
        const b = pts[i + 1]
        const L = Math.hypot(b.x - a.x, b.z - a.z)
        const n = Math.max(1, Math.round(L / step))
        for (let k = 0; k <= n; k++) if (k < n || i === pts.length - 2) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, h, m: f.width <= 0.06 ? (f.mat ?? 'aluminium') : 'steel-black' })
      }
    }
    return out
  }, [p.features])
  const geo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
  return (
    <>
      {posts.map((q, i) => (
        <mesh key={i} geometry={geo} material={mat(q.m)} position={[q.x, q.h / 2, q.z]} scale={[0.07, q.h, 0.07]} castShadow />
      ))}
    </>
  )
}

/** the water in pools, spas and ponds, gently moving */
function Water({ p, mat }: { p: Property; mat: MatFn }) {
  const basins = p.features.filter((f) => (f.kind === 'pool' || f.kind === 'spa' || f.kind === 'pond') && f.points.length >= 3)
  const geos = useMemo(
    () =>
      basins.map((f) => {
        const mb = new MeshBuilder()
        mb.flat('water', f.points, -0.12, true)
        const b = mb.build().water
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3))
        g.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3))
        g.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2))
        g.setIndex(new THREE.BufferAttribute(b.idx, 1))
        return { id: f.id, g }
      }),
    [basins.map((f) => f.id + JSON.stringify(f.points)).join('|')],
  )
  useEffect(() => () => geos.forEach((x) => x.g.dispose()), [geos])
  useFrame((_, dt) => {
    const t = rippleTexture()
    t.offset.x = (t.offset.x + dt * 0.012) % 1
    t.offset.y = (t.offset.y + dt * 0.007) % 1
  })
  return (
    <>
      {geos.map(({ id, g }) => (
        <mesh key={id} geometry={g} material={mat('water')} receiveShadow />
      ))}
    </>
  )
}

const Outdoors = memo(function Outdoors({ p, mat }: { p: Property; mat: MatFn }) {
  const built = useMemo(() => outdoorMesh(p), [p.zones, p.features])
  return (
    <group>
      <Buckets built={built} mat={mat} />
      <FencePosts p={p} mat={mat} />
      <Water p={p} mat={mat} />
    </group>
  )
})

/* ------------------------------------------------------------------ lights after dark */

function kelvinColor(k: number): THREE.Color {
  // a warm-to-cool ramp good enough for 2200–6500 K
  const t = Math.min(1, Math.max(0, (k - 2200) / 4300))
  return new THREE.Color().setRGB(1, 0.72 + 0.24 * t, 0.42 + 0.53 * t)
}

/** the brightest light fittings become real lights at night (as many as the quality setting allows) */
function NightLights({ g }: { g: Garden }) {
  const hour = useHouseView((s) => s.hour)
  const tier = useQuality((s) => s.tier)
  const night = 1 - daylight(sunFor(g.place, hour).elevation)
  const budget = tier === 'high' ? 12 : tier === 'balanced' ? 6 : 0
  const level = useHouseView((s) => s.level)
  const lights = useMemo(() => {
    if (night < 0.2 || !budget || !g.property) return []
    const out: { id: string; x: number; y: number; z: number; lm: number; c: THREE.Color }[] = []
    for (const it of g.items) {
      const def = getObject(it.thing)
      if (!def?.light) continue
      const fl = it.floor ? findFloor(g.property, it.floor) : undefined
      if (fl && level !== undefined && fl.floor.level > level) continue
      const s = objectSize(it, def)
      const y = (fl?.floor.elevation ?? 0) + mountHeight(def, s.h, fl?.floor.height ?? 2.7) + s.h * 0.6
      out.push({ id: it.id, x: it.x, y, z: it.z, lm: def.light.lumens, c: kelvinColor(def.light.kelvin) })
    }
    return out.sort((a, b) => b.lm - a.lm).slice(0, budget)
  }, [g.items, g.property, night >= 0.2, budget, level])
  return (
    <>
      {lights.map((l) => (
        <pointLight key={l.id} position={[l.x, l.y, l.z]} color={l.c} intensity={(l.lm / (4 * Math.PI)) * night * 0.9} distance={9} decay={2} />
      ))}
    </>
  )
}

/* ------------------------------------------------------------------ the property */

export default function PropertyModel() {
  const p = useGarden((s) => s.garden?.property)
  const g = useGarden((s) => s.garden)
  const mat = useDesignMaterials()
  if (!p || !g) return null
  return (
    <group>
      <Outdoors p={p} mat={mat} />
      {p.buildings.map((b) => (
        <BuildingModel key={b.id} b={b} mat={mat} />
      ))}
      <NightLights g={g} />
    </group>
  )
}
