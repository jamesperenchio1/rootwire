'use client'
import { useMemo } from 'react'
import * as THREE from 'three'
import { usePlay } from '@/lib/play'

const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => <meshStandardMaterial color={color} roughness={0.6} {...o} />

/** floor-standing dehumidifier: a tall white case, a water tank window, a grille and a handle */
export function Dehumidifier({ w, d, h }: { w: number; d: number; h: number }) {
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        {mat('#ECEBE6')}
      </mesh>
      <mesh position={[0, h * 0.62, d / 2 + 0.002]}>
        <boxGeometry args={[w * 0.6, h * 0.22, 0.004]} />
        {mat('#9CC4D8', { transparent: true, opacity: 0.7, roughness: 0.1 })}
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[0, h * 0.9 - i * 0.012, d / 2 + 0.002]}>
          <boxGeometry args={[w * 0.7, 0.004, 0.004]} />
          {mat('#888')}
        </mesh>
      ))}
      <mesh position={[0, h + 0.01, 0]}>
        <boxGeometry args={[w * 0.5, 0.02, d * 0.2]} />
        {mat('#CFCDC6')}
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * w * 0.35, 0.015, d * 0.3]}>
          <cylinderGeometry args={[0.015, 0.015, 0.03, 10]} />
          {mat('#222')}
        </mesh>
      ))}
    </group>
  )
}

/** a small ultrasonic humidifier: a drum with a nozzle and a faint mist */
export function Humidifier({ w, h }: { w: number; h: number }) {
  return (
    <group>
      <mesh position={[0, h * 0.4, 0]} castShadow>
        <cylinderGeometry args={[w * 0.5, w * 0.42, h * 0.8, 24]} />
        {mat('#F1EFE8')}
      </mesh>
      <mesh position={[0, h * 0.85, 0]} castShadow>
        <cylinderGeometry args={[w * 0.12, w * 0.16, h * 0.3, 14]} />
        {mat('#D8D6CE')}
      </mesh>
      <mesh position={[0, h * 0.1, 0]}>
        <cylinderGeometry args={[w * 0.52, w * 0.52, h * 0.1, 24]} />
        {mat('#5B8FA8')}
      </mesh>
    </group>
  )
}

/** wall-style air conditioner: a long white box with louvres and a vent flap */
export function AcUnit({ w, d, h }: { w: number; d: number; h: number }) {
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        {mat('#F4F4F1')}
      </mesh>
      <mesh position={[0, h * 0.22, d / 2 + 0.004]}>
        <boxGeometry args={[w * 0.9, h * 0.22, 0.01]} />
        {mat('#D9D9D4')}
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[0, h * 0.72 - i * 0.012, d / 2 + 0.002]}>
          <boxGeometry args={[w * 0.85, 0.003, 0.004]} />
          {mat('#AAA')}
        </mesh>
      ))}
      <mesh position={[w * 0.4, h * 0.88, d / 2 + 0.003]}>
        <boxGeometry args={[0.012, 0.012, 0.004]} />
        <meshStandardMaterial color="#44D17A" emissive="#44D17A" emissiveIntensity={0.8} />
      </mesh>
    </group>
  )
}

/** an oil-filled style room heater: black body with fins and a glowing front */
export function Heater({ w, d, h }: { w: number; d: number; h: number }) {
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[w, h, d]} />
        {mat('#2A2A2A')}
      </mesh>
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[-w / 2 + (w * (i + 0.5)) / 9, h * 0.45, d / 2 + 0.004]}>
          <boxGeometry args={[w / 14, h * 0.7, 0.008]} />
          <meshStandardMaterial color="#C8501E" emissive="#E0521A" emissiveIntensity={0.35} roughness={0.5} />
        </mesh>
      ))}
    </group>
  )
}

/** a clip-on circulation fan: round cage, three blades and a stand */
export function CircFan({ w, h }: { w: number; h: number }) {
  const blades = useMemo(() => [0, 1, 2], [])
  const r = w * 0.5
  return (
    <group>
      <mesh position={[0, 0.015, 0]} castShadow>
        <cylinderGeometry args={[r * 0.5, r * 0.55, 0.03, 18]} />
        {mat('#2A2A2A')}
      </mesh>
      <mesh position={[0, h * 0.35, 0]}>
        <cylinderGeometry args={[0.012, 0.012, h * 0.6, 8]} />
        {mat('#2A2A2A')}
      </mesh>
      <group position={[0, h * 0.7, 0]}>
        <mesh rotation-x={Math.PI / 2}>
          <torusGeometry args={[r, 0.006, 6, 28]} />
          {mat('#777', { metalness: 0.6 })}
        </mesh>
        {blades.map((i) => (
          <mesh key={i} rotation-z={(i * Math.PI * 2) / 3} position={[0, 0, 0]}>
            <boxGeometry args={[r * 0.18, r * 0.9, 0.004]} />
            {mat('#555')}
          </mesh>
        ))}
        <mesh rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[r * 0.12, r * 0.12, 0.03, 12]} />
          {mat('#222')}
        </mesh>
      </group>
    </group>
  )
}

/** seed tray: a black tray of cells, and a clear dome that comes off when the sim says so */
export function SeedTray({ id, w, d, h }: { id?: string; w: number; d: number; h: number }) {
  const dome = usePlay((s) => (id ? s.snap?.items[id]?.dome : undefined)) ?? true
  const cells = useMemo(() => {
    const out: [number, number][] = []
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) out.push([-w / 2 + (w * (i + 0.5)) / 6, -d / 2 + (d * (j + 0.5)) / 3])
    return out
  }, [w, d])
  return (
    <group>
      <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.04, d]} />
        {mat('#1E1E1E')}
      </mesh>
      {cells.map(([x, z], i) => (
        <mesh key={i} position={[x, 0.041, z]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[(w / 6) * 0.8, (d / 3) * 0.8]} />
          {mat('#3B2C20', { roughness: 1 })}
        </mesh>
      ))}
      {dome && (
        <mesh position={[0, 0.04 + (h - 0.04) / 2, 0]}>
          <boxGeometry args={[w * 0.99, h - 0.04, d * 0.99]} />
          {mat('#CFE7EE', { transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false })}
        </mesh>
      )}
    </group>
  )
}
