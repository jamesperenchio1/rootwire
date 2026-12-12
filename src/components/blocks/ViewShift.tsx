'use client'
/**
 * While the brain editor covers the right side of the screen (desktop), slide the 3D view left so the
 * garden's middle sits in the part that is still visible. Eases in and out with a camera view offset.
 */
import { useFrame, useThree } from '@react-three/fiber'
import type * as THREE from 'three'
import { useRef } from 'react'
import { useGarden } from '@/lib/store'

/** width of the editor panel in px (matches `md:w-[min(840px,66vw)]` in BrainEditor) */
export const brainPanelPx = (screenW: number) => (screenW >= 768 ? Math.min(840, screenW * 0.66) : 0)

export function ViewShift() {
  const open = useGarden((s) => !!s.brain)
  const cur = useRef(0)
  useFrame(({ camera, size, invalidate }) => {
    const target = open ? brainPanelPx(size.width) / 2 : 0
    if (Math.abs(cur.current - target) < 0.5) {
      if (cur.current === target) return
      cur.current = target
    } else cur.current += (target - cur.current) * 0.18
    const c = camera as THREE.PerspectiveCamera
    if (cur.current === 0) c.clearViewOffset()
    else c.setViewOffset(size.width, size.height, cur.current, 0, size.width, size.height)
    invalidate()
  })
  useThree() // keep the component subscribed to canvas size changes
  return null
}
