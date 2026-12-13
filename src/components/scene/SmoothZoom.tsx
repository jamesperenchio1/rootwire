'use client'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'

/**
 * Wheel and trackpad zoom that feels direct: the amount follows how far the wheel actually turned (so a mouse notch and a
 * trackpad swipe both feel right), it glides in over a few frames instead of crawling, and the point under the cursor
 * stays under the cursor. OrbitControls' own wheel zoom is swallowed; its touch pinch is left alone.
 */
type Ctl = THREE.EventDispatcher & { target: THREE.Vector3; minDistance: number; maxDistance: number; update: () => boolean }

const PER_PIXEL = 0.0016 // log-zoom per wheel pixel: a 100px notch is about 17 %
const RATE = 16 // how quickly the glide catches up, per second
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

export function SmoothZoom() {
  const { gl, camera, size } = useThree()
  const controls = useThree((s) => s.controls) as Ctl | null
  const st = useRef({ pending: 0, ndcX: 0, ndcY: 0 })
  const live = useRef({ camera, controls, size })
  live.current = { camera, controls, size }

  useEffect(() => {
    const el = gl.domElement
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1
      // a pinch on a trackpad arrives as ctrl + wheel with small deltas: boost it
      const px = Math.max(-300, Math.min(300, e.deltaY * unit)) * (e.ctrlKey ? 4 : 1)
      const r = el.getBoundingClientRect()
      st.current.ndcX = ((e.clientX - r.left) / r.width) * 2 - 1
      st.current.ndcY = -(((e.clientY - r.top) / r.height) * 2 - 1)
      st.current.pending += -px * PER_PIXEL
    }
    el.addEventListener('wheel', onWheel, { passive: false, capture: true })
    return () => el.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions)
  }, [gl])

  const ray = useRef(new THREE.Raycaster())
  const v = useRef({ pivot: new THREE.Vector3(), tmp: new THREE.Vector3() })
  useFrame((_, dt) => {
    const s = st.current
    const { camera: cam, controls: c } = live.current
    if (Math.abs(s.pending) < 1e-4 || !c) {
      s.pending = 0
      return
    }
    const take = s.pending * (1 - Math.exp(-RATE * Math.min(dt, 0.05)))
    s.pending -= take
    const f = Math.exp(take) // > 1 zooms in
    const { pivot, tmp } = v.current
    if (cam instanceof THREE.OrthographicCamera) {
      const z = THREE.MathUtils.clamp(cam.zoom * f, 4, 600)
      const k = z / cam.zoom
      // the ground point under the cursor, before the zoom
      tmp.set(s.ndcX, s.ndcY, 0).unproject(cam)
      pivot.set(tmp.x, 0, tmp.z)
      cam.zoom = z
      cam.updateProjectionMatrix()
      for (const p of [cam.position, c.target]) {
        p.x = pivot.x + (p.x - pivot.x) / k
        p.z = pivot.z + (p.z - pivot.z) / k
      }
    } else {
      ray.current.setFromCamera(new THREE.Vector2(s.ndcX, s.ndcY), cam)
      if (!ray.current.ray.intersectPlane(ground, pivot)) pivot.copy(c.target)
      const dist = cam.position.distanceTo(c.target)
      const nd = THREE.MathUtils.clamp(dist / f, c.minDistance || 0.25, c.maxDistance || 500)
      const k = dist / nd // the scale actually applied after clamping
      if (Math.abs(k - 1) > 1e-6) {
        // scale the whole rig toward the cursor point, so it stays put on screen
        cam.position.sub(pivot).multiplyScalar(1 / k).add(pivot)
        c.target.sub(pivot).multiplyScalar(1 / k).add(pivot)
        if (c.target.y < 0) c.target.y = 0
      }
    }
    c.update()
  })
  return null
}
