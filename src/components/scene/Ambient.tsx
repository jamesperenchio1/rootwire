'use client'
import { useFrame } from '@react-three/fiber'
import { usePlay } from '@/lib/play'
import { windUniforms } from './plantGeo'

/** keeps the plants swaying: the clock always runs, the strength follows the simulated wind (a light breeze when nothing plays) */
export function Ambient() {
  useFrame((_, dt) => {
    windUniforms.uTime.value += Math.min(dt, 0.1)
    const kmh = usePlay.getState().snap?.weather.windKmh ?? 9
    const target = Math.min(1, kmh / 45)
    const cur = windUniforms.uWind.value
    windUniforms.uWind.value = cur + (target - cur) * Math.min(1, dt * 1.5)
  })
  return null
}
