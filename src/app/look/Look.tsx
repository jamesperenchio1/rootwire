'use client'
import { Environment, OrthographicCamera } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { instancedShell, plantGeometry, plantMaterial, symptomAttributes } from '@/components/scene/plantGeo'
import { NO_SYMPTOMS, type Symptoms } from '@/lib/look'

/** Every symptom, one plant each, to look at how a plant should read: /look?plant=lettuce-romaine&cols=... */
const STATES: [string, Partial<Symptoms> & { train?: number; prune?: number }, number?][] = [
  ['seedling', {}, 0.18],
  ['young', {}, 0.5],
  ['healthy', {}],
  ['yellowing', { chlorosis: 0.8 }],
  ['tip burn', { burn: 0.8 }],
  ['new-leaf burn', { burn: 0.8, young: 1 }],
  ['new-leaf yellow', { chlorosis: 0.8, young: 1 }],
  ['leaf spot', { spots: 0.9 }],
  ['mildew', { mould: 0.7 }],
  ['pests', { pests: 0.8 }],
  ['purple', { purple: 0.8 }],
  ['bolting', { bolt: 1 }],
  ['wilting', { wilt: 0.8 }],
  ['root rot', { rot: 0.9, wilt: 0.5 }],
  ['dead', { dead: 1 }],
  ['tied up', { train: 1 }],
  ['scrog', { train: 2 }],
  ['low-stress', { train: 3 }],
  ['topped', { train: 4 }],
  ['pruned', { prune: 1 }],
]

function One({ plantId, x, sym, growth }: { plantId: string; x: number; sym: Partial<Symptoms> & { train?: number; prune?: number }; growth: number }) {
  const mesh = useMemo(() => {
    const plant = getPlant(plantId)
    if (!plant) return null
    const attrs = symptomAttributes(1)
    const m = new THREE.InstancedMesh(instancedShell(plantGeometry(plant), attrs), plantMaterial(), 1)
    const s = { ...NO_SYMPTOMS, ...sym }
    attrs.a.setXYZW(0, s.chlorosis, s.burn, s.spots, s.mould)
    attrs.b.setXYZW(0, s.pests, s.purple, s.bolt, Math.max(s.wilt, s.dead))
    attrs.c.setXYZW(0, s.dead, s.rot, growth, 0.37)
    attrs.d.setXYZW(0, s.young, sym.train ?? 0, sym.prune ?? 0, 0)
    m.setMatrixAt(0, new THREE.Matrix4().makeTranslation(x, 0, 0))
    m.frustumCulled = false
    m.castShadow = m.receiveShadow = true
    return m
  }, [plantId, x, sym, growth])
  return mesh ? <primitive object={mesh} /> : null
}

export function Look() {
  const [q, setQ] = useState<URLSearchParams>()
  useEffect(() => setQ(new URLSearchParams(location.search)), [])
  if (!q) return null
  const plantId = q.get('plant') ?? 'lettuce-romaine'
  const plant = getPlant(plantId)
  const only = q.get('only')?.split(',')
  const states = STATES.filter(([n]) => !only || only.includes(n))
  const gap = Math.max(0.2, ((plant?.spacingCm ?? 30) / 100) * 1.4)
  const total = states.length * gap
  const h = Math.min(2, (plant?.heightCm ?? 40) / 100)
  return (
    <div id="shot" style={{ width: +(q.get('w') ?? 1600), height: +(q.get('h') ?? 520), background: '#cfd8c9' }}>
      <style>{'nextjs-portal{display:none!important}'}</style>
      <Canvas shadows gl={{ preserveDrawingBuffer: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping }} dpr={1}>
        <OrthographicCamera makeDefault position={[0, h * 0.5 + 3.2, 5]} zoom={(+(q.get("w") ?? 1600) / total) * 1.25} onUpdate={(c) => c.lookAt(0, h * 0.5, 0)} />
        <Suspense fallback={null}>
          <Environment files="/hdri/sky.hdr" environmentIntensity={0.8} />
          <directionalLight position={[2, 5, 4]} intensity={2.4} castShadow />
          {states.map(([n, s, gr], i) => (
            <One key={n} plantId={plantId} x={(i - (states.length - 1) / 2) * gap} sym={s} growth={gr ?? 1} />
          ))}
        </Suspense>
      </Canvas>
    </div>
  )
}
