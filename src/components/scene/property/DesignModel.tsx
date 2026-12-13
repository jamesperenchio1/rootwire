'use client'
/**
 * A catalogue object (sofa, bed, fridge, sun lounger…) drawn from its archetype's parts at its real size, in the
 * materials the item carries (or the catalogue defaults), standing on its floor of the house. Parts share one unit
 * geometry per shape, scaled, so a furnished house is many meshes but only four geometries.
 */
import { memo, useMemo } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { getObject } from '@/catalog/design'
import { getLandscapePlant } from '@/catalog/design/landscape'
import { landscapeParts } from '@/lib/property/plantForms'
import { TreeModel } from '../TreeModel'
import { archetypeParts, mountHeight, type Part } from '@/lib/property/archetypes'
import { findFloor } from '@/lib/property/build'
import { objectSize } from '@/lib/property/objects'
import { daylight, sunFor, useHouseView } from '@/lib/property/view'
import { useGarden } from '@/lib/store'
import type { Item } from '@/model/garden'
import { useDesignMaterials } from './designMaterials'

const UNIT = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 20),
  sph: new THREE.SphereGeometry(0.5, 18, 12),
  cone: new THREE.ConeGeometry(0.5, 1, 20, 1, true),
}

/** what a slot falls back to when neither the item nor the catalogue names a material */
const SLOT_DEFAULT: Record<string, string> = { fabric: 'linen-natural', frame: 'oak', metal: 'steel-black', counter: 'quartz-white' }

const glowCache = new Map<string, THREE.Material>()
function glowMaterial(base: THREE.Material, key: string, level: number): THREE.Material {
  const k = `${key}:${level.toFixed(1)}`
  let m = glowCache.get(k)
  if (!m) {
    const c = (base as THREE.MeshStandardMaterial).color ?? new THREE.Color('#ffffff')
    m = new THREE.MeshStandardMaterial({ color: c, emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: level, roughness: 0.8, side: THREE.DoubleSide })
    glowCache.set(k, m)
  }
  return m
}

function PartMesh({ p, m }: { p: Part; m: THREE.Material }) {
  return <mesh geometry={UNIT[p.k]} material={m} position={p.p} scale={p.s} rotation={p.r ?? [0, 0, 0]} castShadow receiveShadow />
}

export const DesignModel = memo(function DesignModel({ it }: { it: Item }) {
  const def = getObject(it.thing)
  const mat = useDesignMaterials()
  const property = useGarden((s) => s.garden?.property)
  const place = useGarden((s) => s.garden?.place)
  const hour = useHouseView((s) => s.hour)
  const level = useHouseView((s) => s.level)
  // lamps glow a little by day and properly after dark
  const night = 1 - daylight(sunFor(place, hour).elevation)
  const glowLevel = Math.round((0.15 + night * 1.6) * 10) / 10
  const s = objectSize(it, def)
  const parts = useMemo(() => (def ? archetypeParts(def.archetype, s.w, s.d, s.h) : []), [def, s.w, s.d, s.h])
  if (!def) return null
  const fl = it.floor ? findFloor(property, it.floor) : undefined
  // upper floors are hidden while you work below
  if (fl && level !== undefined && fl.floor.level > level) return null
  const y = (fl?.floor.elevation ?? 0) + mountHeight(def, s.h, fl?.floor.height ?? 2.7)
  const resolve = (slot: string) => it.mats?.[slot] ?? def.slots[slot] ?? SLOT_DEFAULT[slot] ?? slot
  return (
    <group position-y={y}>
      {parts.map((p, i) => {
        const id = it.color && p.m === 'frame' ? it.color : resolve(p.m)
        const base = mat(id)
        return <PartMesh key={i} p={p} m={p.glow ? glowMaterial(base, id, glowLevel * p.glow) : base} />
      })}
    </group>
  )
})

/** a landscape plant: a real procedural tree where the catalogue links one, a sculpted form otherwise */
export const LandscapeModel = memo(function LandscapeModel({ it }: { it: Item }) {
  const lp = getLandscapePlant(it.thing)
  const growth = useGarden((s) => s.growth)
  const mat = useDesignMaterials()
  const k = growth === 'grown' ? 1 : 0.55
  const linked = lp?.form === 'tree' && lp.cropId ? getPlant(lp.cropId) : undefined
  const crop = linked && (linked.category === 'tree' || linked.category === 'tree-fruit') ? linked : undefined
  const parts = useMemo(() => (lp && !crop ? landscapeParts(lp, it.id, k) : []), [lp, crop, it.id, k])
  if (!lp) return null
  if (crop) {
    // TreeModel draws the crop at min(12 m, its height); scale that to this plant's mature size
    const base = Math.min(12, crop.heightCm / 100)
    return <TreeModel plant={crop} scale={(lp.height * k) / base} />
  }
  return (
    <group>
      {parts.map((p, i) => (
        <PartMesh key={i} p={p} m={leafMaterial(mat, p.m)} />
      ))}
    </group>
  )
})

const leafCache = new Map<string, THREE.Material>()
/** foliage is matte and a touch translucent-looking: a plain colour with high roughness */
function leafMaterial(mat: (id: string) => THREE.Material, id: string): THREE.Material {
  if (!id.startsWith('#')) return mat(id)
  let m = leafCache.get(id)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: id, roughness: 0.92, metalness: 0, flatShading: false })
    leafCache.set(id, m)
  }
  return m
}
