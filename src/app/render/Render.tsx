'use client'
import { ContactShadows, Environment, PerspectiveCamera } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useState } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { getThing } from '@/catalog/things'
import { plantGeometry, plantMaterial } from '@/components/scene/plantGeo'
import { ThingModel } from '@/components/scene/ThingModel'
import { TreeModel } from '@/components/scene/TreeModel'

/** Renders one catalog thing or plant on a transparent background, for sidebar pictures. */
export function Render() {
  const [q, setQ] = useState<URLSearchParams>()
  useEffect(() => setQ(new URLSearchParams(location.search)), [])
  if (!q) return null
  const thingId = q.get('thing')
  const plantId = q.get('plant')
  const t = thingId ? getThing(thingId) : undefined
  const p = plantId ? getPlant(plantId) : undefined
  const size = t ? t.size : p ? { w: p.spacingCm / 100, d: p.spacingCm / 100, h: Math.min(p.heightCm / 100, 12) } : { w: 1, d: 1, h: 1 }
  const span = Math.max(size.w, size.d, size.h * 0.9)
  const dist = span * 2.1 + 0.2
  return (
    <div id="shot" style={{ width: 512, height: 512 }}>
      <style>{'html,body{background:transparent!important}nextjs-portal{display:none!important}'}</style>
      <Canvas shadows gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }} dpr={1}>
        <PerspectiveCamera makeDefault position={[dist * 0.62, dist * 0.55 + size.h * 0.5, dist * 0.8]} fov={30} onUpdate={(c) => c.lookAt(0, size.h * 0.42, 0)} />
        <Suspense fallback={null}>
          <Environment files="/hdri/sky.hdr" environmentIntensity={0.9} />
          <directionalLight position={[3, 6, 4]} intensity={2.2} castShadow />
          {t && <ThingModel thing={t.id} w={t.size.w} d={t.size.d} h={t.size.h} look={q.get('look') ?? t.looks[0]?.id} />}
          {p && (p.category === 'tree' || p.category === 'tree-fruit' ? <TreeModel plant={p} scale={1} /> : <mesh geometry={plantGeometry(p)} material={plantMaterial()} castShadow />)}
          <ContactShadows position={[0, 0.001, 0]} scale={span * 3} blur={2.4} opacity={0.45} far={size.h + 1} />
        </Suspense>
      </Canvas>
    </div>
  )
}
