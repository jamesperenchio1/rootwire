'use client'
import { Html } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useRef, useState } from 'react'
import { nearestWall, snapWallPoint, spaceOf } from '@/lib/space'
import { spaceClick, useSpaceTool } from '@/lib/spaceTool'
import { useGarden } from '@/lib/store'
import type { Garden } from '@/model/garden'

/**
 * Draws and edits walls, doors and windows on the floor. A big invisible plane takes the clicks while a tool is picked;
 * dragging still turns the camera (a click is a press and release that hardly moved).
 */
export function SpaceTool({ g }: { g: Garden }) {
  const mode = useSpaceTool((s) => s.mode)
  const from = useSpaceTool((s) => s.from)
  const [hover, setHover] = useState<{ x: number; z: number }>()
  const down = useRef<{ x: number; y: number } | undefined>(undefined)
  if (mode === 'off') return null
  const p = hover && mode === 'wall' ? snapWallPoint(hover.x, hover.z, from) : hover
  const space = spaceOf(g)
  const near = hover && mode !== 'wall' && space ? nearestWall(space, hover.x, hover.z, 0.5) : undefined
  const len = from && p ? Math.hypot(p.x - from.x, p.z - from.z) : 0
  return (
    <group>
      <mesh
        rotation-x={-Math.PI / 2}
        position-y={0.03}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => setHover({ x: e.point.x, z: e.point.z })}
        onPointerLeave={() => setHover(undefined)}
        onPointerDown={(e: ThreeEvent<PointerEvent>) => {
          down.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY }
        }}
        onPointerUp={(e: ThreeEvent<PointerEvent>) => {
          const d = down.current
          down.current = undefined
          if (!d || Math.hypot(e.nativeEvent.clientX - d.x, e.nativeEvent.clientY - d.y) > 5) return
          const say = spaceClick(e.point.x, e.point.z)
          if (say) useGarden.getState().say(say, say.startsWith('No room') || say === 'Click on a wall.')
          e.stopPropagation()
        }}
      >
        <planeGeometry args={[400, 400]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* the wall being drawn, with its length */}
      {from && p && len > 0.01 && (
        <group>
          <Line a={from} b={p} color="#F2B33D" />
          <Html position={[(from.x + p.x) / 2, 0.2, (from.z + p.z) / 2]} center style={{ pointerEvents: 'none' }}>
            <div className="rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-bold shadow">{len.toFixed(2)} m</div>
          </Html>
        </group>
      )}
      {mode === 'wall' && p && (
        <mesh position={[p.x, 0.05, p.z]}>
          <sphereGeometry args={[0.07, 12, 8]} />
          <meshBasicMaterial color="#F2B33D" />
        </mesh>
      )}
      {near && (
        <>
          <Line a={near.wall.a} b={near.wall.b} color={mode === 'erase' ? '#E5484D' : '#5DC47A'} />
          {(() => {
            const t = near.t / Math.hypot(near.wall.b.x - near.wall.a.x, near.wall.b.z - near.wall.a.z)
            return (
              <mesh position={[near.wall.a.x + (near.wall.b.x - near.wall.a.x) * t, 0.06, near.wall.a.z + (near.wall.b.z - near.wall.a.z) * t]}>
                <sphereGeometry args={[0.08, 12, 8]} />
                <meshBasicMaterial color={mode === 'erase' ? '#E5484D' : '#5DC47A'} />
              </mesh>
            )
          })()}
        </>
      )}
    </group>
  )
}

function Line({ a, b, color }: { a: { x: number; z: number }; b: { x: number; z: number }; color: string }) {
  const len = Math.hypot(b.x - a.x, b.z - a.z)
  return (
    <mesh position={[(a.x + b.x) / 2, 0.05, (a.z + b.z) / 2]} rotation-y={-Math.atan2(b.z - a.z, b.x - a.x)}>
      <boxGeometry args={[Math.max(0.01, len), 0.04, 0.06]} />
      <meshBasicMaterial color={color} toneMapped={false} depthTest={false} transparent opacity={0.9} />
    </mesh>
  )
}

