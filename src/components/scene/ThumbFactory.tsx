'use client'
import { ContactShadows, Environment, PerspectiveCamera } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { useThumbs } from '@/lib/thumbs'
import { SmartModel } from './PartModel'
import { wokwiArt } from './wokwiTexture'
import { ThingModel } from './ThingModel'

/** Grabs the frame once the model (and its textures) are on screen. */
function Capture({ id }: { id: string }) {
  const n = useRef(0)
  const gl = useThree((s) => s.gl)
  useFrame(() => {
    n.current++
    if (n.current === 4) useThumbs.getState().done(id, gl.domElement.toDataURL('image/webp', 0.85))
  })
  return null
}

/** smart parts are tiny: frame them tight and look from above */
function SmartShot({ id }: { id: string }) {
  const p = getSmart(id)
  const [ready, setReady] = useState(false)
  void p
  // boards load their artwork asynchronously: give it a moment before the shot
  useEffect(() => {
    let live = true
    const tag = id === 'board-uno' ? 'wokwi-arduino-uno' : id === 'board-esp32' ? 'wokwi-esp32-devkit-v1' : id === 'sensor-dht22' ? 'wokwi-dht22' : undefined
    const go = () => setTimeout(() => live && setReady(true), 400)
    if (tag) void wokwiArt(tag).then(go)
    else go()
    return () => {
      live = false
    }
  }, [id])
  if (!p) return null
  const { w, d } = p.size
  const h = id === 'sensor-rain' ? 0.25 : p.isBoard ? 0.03 : id === 'sensor-ph' ? 0.26 : Math.min(p.size.h, 0.2)
  const span = Math.max(w, d, h * 1.1)
  const dist = span * 2.6 + 0.01
  const tall = h > Math.max(w, d) * 1.2
  const lookY = h * 0.45
  return (
    <>
      <PerspectiveCamera makeDefault position={tall ? [dist * 0.5, dist * 0.5 + lookY, dist * 0.9] : [dist * 0.35, dist * 0.78, dist * 0.7]} fov={30} near={0.005} far={20} onUpdate={(c) => c.lookAt(0, lookY, 0)} />
      <SmartModel smartId={id} h={id === 'sensor-dht22' || id === 'sensor-light' || id === 'sensor-sht45' ? 0.05 : undefined} />
      <ContactShadows position={[0, 0.0005, 0]} scale={span * 3} blur={2.4} opacity={0.4} far={h + 0.2} />
      {ready && <Capture id={id} />}
    </>
  )
}

function Shot({ id }: { id: string }) {
  if (getSmart(id)) return <SmartShot id={id} />
  const t = getThing(id)
  if (!t) return null
  const { w, d, h } = t.size
  const span = Math.max(w, d, h * 0.9)
  const dist = span * 2.1 + 0.2
  return (
    <>
      <PerspectiveCamera makeDefault position={[dist * 0.62, dist * 0.55 + h * 0.5, dist * 0.8]} fov={30} onUpdate={(c) => c.lookAt(0, h * 0.42, 0)} />
      <ThingModel thing={id} w={w} d={d} h={h} look={t.looks[0]?.id} />
      <ContactShadows position={[0, 0.001, 0]} scale={span * 3} blur={2.4} opacity={0.45} far={h + 1} />
      <Capture id={id} />
    </>
  )
}

/** A small hidden canvas that renders sidebar pictures of catalog things, one at a time. */
export default function ThumbFactory() {
  const id = useThumbs((s) => s.queue[0])
  if (!id) return null
  return (
    <div aria-hidden style={{ position: 'fixed', left: -10000, top: 0, width: 256, height: 256, pointerEvents: 'none' }}>
      <Canvas dpr={1} gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <directionalLight position={[3, 6, 4]} intensity={2.2} />
        <Suspense fallback={null}>
          <Environment files="/hdri/sky.hdr" environmentIntensity={0.9} />
          <Suspense key={id} fallback={null}>
            <Shot id={id} />
          </Suspense>
        </Suspense>
      </Canvas>
    </div>
  )
}
