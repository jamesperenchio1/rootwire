'use client'
import { ContactShadows, Environment, PerspectiveCamera } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useRef } from 'react'
import * as THREE from 'three'
import { getThing } from '@/catalog/things'
import { useThumbs } from '@/lib/thumbs'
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

function Shot({ id }: { id: string }) {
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
