'use client'
/**
 * Recognisable 3D models of the smart parts (sensors, pumps, valves, lights, power, boxes).
 * Every model sits on y = 0 (its bottom) and is centred on x/z, in metres, at real size.
 * Boards are in BoardModel.tsx.
 */
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { getSmart } from '@/catalog/smart'
import { BoardModel } from './BoardModel'
import { type WokwiArt, wokwiArt } from './wokwiTexture'

interface MProps {
  color: string
  metal?: boolean
  rough?: number
  emissive?: string
  ei?: number
  opacity?: number
}
const M = ({ color, metal, rough, emissive, ei, opacity }: MProps) => (
  <meshStandardMaterial color={color} metalness={metal ? 0.85 : 0.05} roughness={rough ?? (metal ? 0.3 : 0.55)} emissive={emissive} emissiveIntensity={ei ?? 1} transparent={opacity !== undefined} opacity={opacity ?? 1} />
)

type P3 = [number, number, number]
function Box({ p, s, ...m }: { p: P3; s: P3 } & MProps) {
  return (
    <mesh position={p} castShadow receiveShadow>
      <boxGeometry args={s} />
      <M {...m} />
    </mesh>
  )
}
function Cyl({ p, r, h, r2, rot, seg = 20, ...m }: { p: P3; r: number; h: number; r2?: number; rot?: P3; seg?: number } & MProps) {
  return (
    <mesh position={p} rotation={rot} castShadow receiveShadow>
      <cylinderGeometry args={[r2 ?? r, r, h, seg]} />
      <M {...m} />
    </mesh>
  )
}

/** a curved cable or tube */
function Cable({ pts, r = 0.0018, color = '#111' }: { pts: P3[]; r?: number; color?: string }) {
  const geo = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 24, r, 6), [pts, r])
  return (
    <mesh geometry={geo} castShadow>
      <meshStandardMaterial color={color} roughness={0.7} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ sensors */

function SoilProbe() {
  const geo = useMemo(() => {
    // a fork: two tines below, a solid head above (23 × 98 mm)
    const w = 0.023
    const h = 0.098
    const gap = 0.0055
    const s = new THREE.Shape()
    s.moveTo(-w / 2, 0.012)
    s.lineTo(-w / 2, 0.062 - 0)
    s.lineTo(-w / 2, h)
    s.lineTo(w / 2, h)
    s.lineTo(w / 2, 0.012)
    s.lineTo(w / 2 - 0.0035, 0)
    s.lineTo(gap / 2, 0.0)
    s.lineTo(gap / 2, 0.062)
    s.lineTo(-gap / 2, 0.062)
    s.lineTo(-gap / 2, 0)
    s.lineTo(-w / 2 + 0.0035, 0)
    s.closePath()
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.0016, bevelEnabled: false })
    g.translate(0, 0, -0.0008)
    return g
  }, [])
  return (
    <group>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color="#1B2B23" roughness={0.35} metalness={0.1} />
      </mesh>
      {/* silver sensing pads */}
      <Box p={[0, 0.032, 0.0009]} s={[0.019, 0.05, 0.0002]} color="#C9CDD1" metal />
      {/* white connector and the little chip */}
      <Box p={[0, 0.091, 0.004]} s={[0.012, 0.007, 0.0065]} color="#F2F2EE" />
      <Box p={[-0.0045, 0.078, 0.0012]} s={[0.006, 0.006, 0.0014]} color="#161616" />
      <Box p={[0.004, 0.0775, 0.0012]} s={[0.004, 0.004, 0.0014]} color="#C8A24A" metal />
      {/* the line you must not bury past */}
      <Box p={[0, 0.0645, 0.0009]} s={[0.023, 0.0008, 0.0002]} color="#F2F2EE" />
    </group>
  )
}

function Stake({ h, top }: { h: number; top: number }) {
  return <Box p={[0, (h - top) / 2, 0]} s={[0.012, h - top, 0.004]} color="#B79266" rough={0.9} />
}

function Dht22({ h }: { h: number }) {
  const [art, setArt] = useState<WokwiArt | undefined>()
  useEffect(() => {
    let live = true
    void wokwiArt('wokwi-dht22').then((a) => live && setArt(a))
    return () => {
      live = false
    }
  }, [])
  const bh = 0.0239
  const base = h - bh
  return (
    <group>
      <Stake h={h} top={bh + 0.002} />
      <group position={[0, Math.max(base, 0.02), 0]}>
        <Box p={[0, bh / 2, 0]} s={[0.0151, bh, 0.0077]} color="#F1F1EE" rough={0.6} />
        {art ? (
          <mesh position={[0, bh - art.mmH * 0.0005, 0.00388]}>
            <planeGeometry args={[art.mmW * 0.001, art.mmH * 0.001]} />
            <meshStandardMaterial map={art.texture} transparent alphaTest={0.02} roughness={0.5} />
          </mesh>
        ) : (
          [0.006, 0.0105, 0.015].map((y) => <Box key={y} p={[0, bh - y - 0.0015, 0.0039]} s={[0.011, 0.0007, 0.0004]} color="#C9C9C4" />)
        )}
      </group>
    </group>
  )
}

function Breakout({ h, color, chip }: { h: number; color: string; chip: string }) {
  const bh = 0.016
  return (
    <group>
      <Stake h={h} top={bh} />
      <group position={[0, h - bh, 0]}>
        <Box p={[0, bh / 2, 0]} s={[0.019, bh, 0.0016]} color={color} rough={0.4} />
        <Box p={[0, bh * 0.62, 0.0014]} s={[0.004, 0.004, 0.0013]} color={chip} />
        <Box p={[0, 0.0015, 0.0014]} s={[0.0165, 0.0025, 0.0025]} color="#1B1B1B" />
      </group>
    </group>
  )
}

function FloatSwitch() {
  return (
    <group>
      {/* bracket against the wall (+z), stem and the white float that rides up and down */}
      <Box p={[0, 0.03, 0.0075]} s={[0.011, 0.06, 0.005]} color="#E8EAEC" />
      <Cyl p={[0, 0.03, -0.0005]} r={0.0025} h={0.06} color="#C9CDD1" metal />
      <Cyl p={[0, 0.02, -0.0005]} r={0.0105} h={0.016} color="#F4F4F0" rough={0.4} />
      <Cyl p={[0, 0.012, -0.0005]} r={0.0108} h={0.003} color="#2A8FD0" />
      <Cyl p={[0, 0.057, -0.0005]} r={0.0045} h={0.006} color="#2A2A2A" />
      <Cable pts={[[0, 0.06, -0.0005], [0.006, 0.09, 0.0], [0.004, 0.14, 0.006]]} />
    </group>
  )
}

function LevelSensor() {
  // the transducer points down through the lid
  return (
    <group>
      <Cyl p={[0, 0.002, 0]} r={0.0205} h={0.004} color="#2E2E2E" />
      <Cyl p={[0, -0.0075, 0]} r={0.0125} h={0.019} color="#161616" />
      <Cyl p={[0, -0.016, 0]} r={0.0105} h={0.002} color="#2B2B2B" metal rough={0.2} />
      <Cyl p={[0, 0.0135, 0]} r={0.0135} h={0.019} color="#1B1B1B" />
      <Cyl p={[0, 0.026, 0]} r={0.0075} h={0.006} color="#333" />
      <Cable pts={[[0, 0.028, 0], [0.012, 0.045, 0.004], [0.04, 0.03, 0.01], [0.09, 0.012, 0.012]]} />
    </group>
  )
}

function PhProbe() {
  return (
    <group>
      <Cyl p={[0, 0.006, 0]} r={0.006} h={0.012} color="#F2F6F8" rough={0.15} />
      <Cyl p={[0, 0.095, 0]} r={0.006} h={0.16} color="#CFE3EA" rough={0.1} opacity={0.9} />
      <mesh position={[0, 0.008, 0]}>
        <sphereGeometry args={[0.0075, 14, 12]} />
        <meshStandardMaterial color="#DFF0F6" transparent opacity={0.8} roughness={0.1} />
      </mesh>
      <Cyl p={[0, 0.18, 0]} r={0.0105} h={0.04} color="#1E6FD0" />
      <Cyl p={[0, 0.2, 0]} r={0.008} h={0.01} color="#C9CDD1" metal />
      <Cable pts={[[0, 0.205, 0], [0.01, 0.23, 0], [0.04, 0.26, 0.01]]} />
    </group>
  )
}

function EcProbe() {
  return (
    <group>
      <Cyl p={[0, 0.05, 0]} r={0.0065} h={0.1} color="#1B1B1B" />
      <Cyl p={[0, 0.0045, 0.0]} r={0.0045} h={0.009} color="#C9CDD1" metal />
      <Box p={[0, 0.012, 0]} s={[0.012, 0.006, 0.0025]} color="#C9CDD1" metal />
      <Cyl p={[0, 0.12, 0]} r={0.0105} h={0.05} color="#E8761A" />
      <Cyl p={[0, 0.147, 0]} r={0.008} h={0.01} color="#C9CDD1" metal />
      <Cable pts={[[0, 0.15, 0], [0.01, 0.17, 0], [0.04, 0.2, 0.01]]} />
    </group>
  )
}

function WaterTemp() {
  return (
    <group>
      <Cyl p={[0, 0.025, 0]} r={0.003} h={0.05} color="#D5D9DD" metal rough={0.2} />
      <Cyl p={[0, 0.054, 0]} r={0.0035} h={0.008} color="#222" />
      <Cable pts={[[0, 0.058, 0], [0.004, 0.085, 0.002], [0.02, 0.12, 0.006]]} r={0.0016} />
    </group>
  )
}

function RainSensor({ h }: { h: number }) {
  return (
    <group>
      <Cyl p={[0, h * 0.4, 0]} r={0.007} h={h * 0.8} color="#6C7378" metal />
      <Cyl p={[0, 0.008, 0]} r={0.05} h={0.016} color="#50565A" />
      <group position={[0, h * 0.82, 0.005]} rotation-x={-0.35}>
        <Box p={[0, 0, 0]} s={[0.054, 0.04, 0.0016]} color="#161616" rough={0.3} />
        {[-0.016, -0.008, 0, 0.008, 0.016].map((x) => (
          <Box key={x} p={[x, 0, 0.001]} s={[0.003, 0.034, 0.0003]} color="#C9CDD1" metal />
        ))}
        <Box p={[0.019, -0.016, 0.0016]} s={[0.012, 0.006, 0.002]} color="#2E2E2E" />
      </group>
      <Box p={[0.03, h * 0.78, -0.006]} s={[0.03, 0.016, 0.0016]} color="#1E3A8A" />
    </group>
  )
}

/* ------------------------------------------------------------------ water */

function SubPump() {
  return (
    <group>
      {/* black impeller housing, ridged body, strainer base, outlet barb sideways */}
      <Cyl p={[0, 0.026, 0]} r={0.025} h={0.05} color="#151719" rough={0.5} seg={28} />
      {[0.012, 0.024, 0.036].map((y) => (
        <Cyl key={y} p={[0, y + 0.004, 0]} r={0.0262} h={0.0035} color="#1F2326" seg={28} />
      ))}
      <Cyl p={[0, 0.0045, 0]} r={0.0285} h={0.009} color="#2A2F33" seg={28} />
      <Cyl p={[0, 0.056, 0]} r={0.019} h={0.012} color="#0E0F10" seg={24} />
      <Cyl p={[0.032, 0.05, 0]} r={0.0065} h={0.028} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cyl p={[0.043, 0.05, 0]} r={0.0085} h={0.004} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cable pts={[[-0.01, 0.062, 0], [-0.03, 0.1, 0.01], [-0.06, 0.12, 0.03]]} r={0.0022} color="#1B1B1B" />
    </group>
  )
}

function InlinePump() {
  return (
    <group>
      <Box p={[0, 0.022, 0]} s={[0.07, 0.044, 0.05]} color="#1B1D1F" rough={0.5} />
      <Cyl p={[-0.05, 0.025, 0]} r={0.0075} h={0.03} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cyl p={[0.05, 0.025, 0]} r={0.0075} h={0.03} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cyl p={[-0.0645, 0.025, 0]} r={0.0095} h={0.004} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cyl p={[0.0645, 0.025, 0]} r={0.0095} h={0.004} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cyl p={[0, 0.044, 0]} r={0.0185} h={0.0225} rot={[0, 0, Math.PI / 2]} color="#B9BEC3" metal rough={0.35} />
      <Box p={[0.036, 0.044, 0.022]} s={[0.006, 0.01, 0.004]} color="#2A2A2A" />
      {[-0.026, 0.026].map((z) => (
        <Box key={z} p={[0, 0.003, z]} s={[0.08, 0.006, 0.006]} color="#101214" />
      ))}
    </group>
  )
}

function Solenoid() {
  return (
    <group>
      {/* grey valve body along x, a stem and the black coil on top */}
      <Cyl p={[0, 0.03, 0]} r={0.019} h={0.056} rot={[0, 0, Math.PI / 2]} color="#8A8F94" metal rough={0.4} seg={28} />
      <Cyl p={[-0.0395, 0.03, 0]} r={0.012} h={0.03} rot={[0, 0, Math.PI / 2]} color="#7B8085" metal rough={0.4} />
      <Cyl p={[0.0395, 0.03, 0]} r={0.012} h={0.03} rot={[0, 0, Math.PI / 2]} color="#7B8085" metal rough={0.4} />
      <Cyl p={[0, 0.0575, 0]} r={0.01} h={0.014} color="#C9CDD1" metal />
      <Cyl p={[0, 0.065, 0]} r={0.0195} h={0.04} color="#151516" rough={0.6} />
      <Cyl p={[0, 0.0855, 0]} r={0.0105} h={0.003} color="#C9CDD1" metal />
      <Cable pts={[[0.012, 0.07, 0.012], [0.03, 0.06, 0.03], [0.05, 0.03, 0.04]]} r={0.0018} color="#B3261E" />
    </group>
  )
}

function AirPump() {
  return (
    <group>
      <Box p={[-0.006, 0.02, 0]} s={[0.052, 0.04, 0.045]} color="#232628" />
      {[-0.02, -0.01, 0, 0.01].map((x) => (
        <Box key={x} p={[x - 0.006, 0.043, 0]} s={[0.003, 0.005, 0.04]} color="#2E3235" />
      ))}
      <Cyl p={[0.026, 0.028, 0]} r={0.004} h={0.014} rot={[0, 0, Math.PI / 2]} color="#101214" />
      <Cable pts={[[0.033, 0.028, 0], [0.05, 0.03, 0.01], [0.062, 0.015, 0.02], [0.07, 0.01, 0.03]]} r={0.0022} color="#BFD9E6" />
      <Cyl p={[0.074, 0.009, 0.032]} r={0.0095} h={0.018} color="#8FA3AD" rot={[0, 0, Math.PI / 2]} rough={0.95} />
    </group>
  )
}

/* ------------------------------------------------------------------ lights */

function LightBar() {
  const w = 0.6
  const cord = 0.22
  return (
    <group>
      <Box p={[0, 0.0165, 0]} s={[w, 0.027, 0.056]} color="#B7BDC2" metal rough={0.35} />
      {[-0.02, -0.01, 0.0, 0.01, 0.02].map((z) => (
        <Box key={z} p={[0, 0.0305, z]} s={[w - 0.01, 0.007, 0.0016]} color="#9EA5AB" metal />
      ))}
      <Box p={[0, 0.0015, 0]} s={[w - 0.012, 0.003, 0.046]} color="#FFF6DC" emissive="#FFE9A6" ei={2.4} rough={0.3} />
      {[-w / 2, w / 2].map((x) => (
        <Box key={x} p={[x, 0.0155, 0]} s={[0.006, 0.031, 0.06]} color="#1B1D1F" />
      ))}
      {[-0.22, 0.22].map((x) => (
        <group key={x}>
          <Cyl p={[x, 0.03 + cord / 2, 0]} r={0.0012} h={cord} color="#2A2A2A" />
          <Box p={[x, 0.03 + cord, 0]} s={[0.02, 0.003, 0.012]} color="#5A5F63" metal />
        </group>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ power */

function Relay() {
  return (
    <group>
      <Box p={[0, 0.0015, 0]} s={[0.051, 0.0016, 0.026]} color="#1D4FB3" rough={0.4} />
      <Box p={[0.003, 0.0105, 0]} s={[0.019, 0.017, 0.0155]} color="#2347C4" rough={0.35} />
      <Box p={[0.003, 0.0192, 0]} s={[0.0125, 0.0004, 0.01]} color="#EEF1F5" />
      <Box p={[-0.0185, 0.0075, 0]} s={[0.0125, 0.0125, 0.022]} color="#1E8A44" />
      {[-0.0065, 0.0065].map((z) => (
        <Cyl key={z} p={[-0.0185, 0.0145, z]} r={0.0032} h={0.0016} color="#C9CDD1" metal />
      ))}
      <Box p={[0.021, 0.004, 0]} s={[0.006, 0.005, 0.016]} color="#161616" />
      <Box p={[0.017, 0.0034, 0.0105]} s={[0.003, 0.0018, 0.003]} color="#E53935" emissive="#FF3B30" ei={1.2} />
    </group>
  )
}

function Mosfet() {
  return (
    <group>
      <Box p={[0, 0.0015, 0]} s={[0.032, 0.0016, 0.022]} color="#1E7A46" rough={0.4} />
      <Box p={[0.002, 0.0085, 0.001]} s={[0.01, 0.012, 0.0045]} color="#161616" />
      <Box p={[0.002, 0.0095, -0.0032]} s={[0.01, 0.014, 0.0012]} color="#B7BCC1" metal />
      {[-0.0035, 0, 0.0035].map((x) => (
        <Box key={x} p={[0.002 + x, 0.0035, 0.0035]} s={[0.0008, 0.005, 0.0008]} color="#D9B44A" metal />
      ))}
      <Box p={[-0.0105, 0.0075, 0]} s={[0.0095, 0.012, 0.018]} color="#2E9E57" />
      <Box p={[0.0125, 0.003, -0.008]} s={[0.003, 0.002, 0.003]} color="#E53935" />
    </group>
  )
}

function Psu() {
  return (
    <group>
      <Box p={[0, 0.015, 0]} s={[0.099, 0.03, 0.082]} color="#C3C7CB" metal rough={0.4} />
      {[-0.03, -0.015, 0, 0.015, 0.03].map((x) => (
        <Box key={x} p={[x, 0.0301, 0]} s={[0.0045, 0.0004, 0.06]} color="#4B5055" />
      ))}
      <Box p={[-0.0505, 0.015, 0]} s={[0.002, 0.016, 0.07]} color="#1E8A3E" />
      {Array.from({ length: 5 }).map((_, i) => (
        <Cyl key={i} p={[-0.0512, 0.0205, -0.026 + i * 0.013]} r={0.0035} h={0.002} rot={[0, 0, Math.PI / 2]} color="#C9CDD1" metal />
      ))}
      <Box p={[0.012, 0.0302, 0.02]} s={[0.034, 0.0004, 0.014]} color="#E9ECEF" />
      <Cyl p={[0.03, 0.0302, -0.027]} r={0.0016} h={0.0006} color="#F2B33D" emissive="#F2B33D" ei={1} />
    </group>
  )
}

function Buck() {
  return (
    <group>
      <Box p={[0, 0.0012, 0]} s={[0.043, 0.0016, 0.021]} color="#1B3F9A" rough={0.4} />
      <Box p={[0.008, 0.0066, -0.002]} s={[0.012, 0.01, 0.012]} color="#1E3A8A" />
      <Cyl p={[-0.007, 0.0073, 0.0]} r={0.0065} h={0.011} color="#22272B" />
      <Cyl p={[-0.007, 0.0132, 0.0]} r={0.0066} h={0.001} color="#B7BCC1" metal />
      <Box p={[0.0165, 0.0036, 0.005]} s={[0.006, 0.0055, 0.006]} color="#161616" />
      <Box p={[-0.0205, 0.0055, 0.0]} s={[0.003, 0.0085, 0.017]} color="#2E9E57" />
      <Box p={[0.0205, 0.0055, 0.0]} s={[0.003, 0.0085, 0.017]} color="#2E9E57" />
      <Cyl p={[0.0155, 0.0098, -0.005]} r={0.0028} h={0.0035} color="#C8A24A" metal />
    </group>
  )
}

function Enclosure({ w, d, h, see }: { w: number; d: number; h: number; see?: boolean }) {
  const t = 0.006
  const grey = '#A8AEB4'
  // looking inside: the walls go see-through and the lid comes off, but the rim stays so it still reads as a box
  const wallOpacity = see ? 0.28 : 0.38
  const glands = w >= 0.2 ? [-w * 0.19, 0, w * 0.19] : [-w * 0.18, w * 0.18]
  return (
    <group>
      <Box p={[0, t / 2, 0]} s={[w, t, d]} color={grey} rough={0.5} />
      {/* tinted walls so you can see the boards inside from any angle */}
      {(
        [
          [[0, h / 2, -d / 2 + t / 2], [w, h, t]],
          [[0, h / 2, d / 2 - t / 2], [w, h, t]],
          [[-w / 2 + t / 2, h / 2, 0], [t, h, d]],
          [[w / 2 - t / 2, h / 2, 0], [t, h, d]],
        ] as [P3, P3][]
      ).map(([p, s], i) => (
        <mesh key={i} position={p} castShadow>
          <boxGeometry args={s} />
          <meshPhysicalMaterial color="#B9C0C6" transparent opacity={wallOpacity} roughness={0.25} depthWrite={false} />
        </mesh>
      ))}
      {/* the floor inside: where the parts stand */}
      <Box p={[0, t + 0.0015, 0]} s={[w - 2 * t - 0.01, 0.003, d - 2 * t - 0.01]} color="#E4E0D6" rough={0.8} />
      {/* the rim around the opening */}
      <Box p={[0, h + 0.001, d / 2 + 0.002]} s={[w + 0.006, 0.006, 0.004]} color="#8E959B" />
      <Box p={[0, h + 0.001, -d / 2 - 0.002]} s={[w + 0.006, 0.006, 0.004]} color="#8E959B" />
      <Box p={[w / 2 + 0.002, h + 0.001, 0]} s={[0.004, 0.006, d + 0.008]} color="#8E959B" />
      <Box p={[-w / 2 - 0.002, h + 0.001, 0]} s={[0.004, 0.006, d + 0.008]} color="#8E959B" />
      {!see && (
        <>
          {/* clear lid */}
          <mesh position={[0, h + 0.004, 0]}>
            <boxGeometry args={[w + 0.004, 0.008, d + 0.004]} />
            <meshPhysicalMaterial color="#DDEBF2" transparent opacity={0.1} roughness={0.05} depthWrite={false} />
          </mesh>
          {[
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ].map(([sx, sz]) => (
            <Cyl key={`${sx}${sz}`} p={[sx * (w / 2 - 0.011), h + 0.0095, sz * (d / 2 - 0.011)]} r={0.004} h={0.003} color="#C9CDD1" metal />
          ))}
        </>
      )}
      {/* cable glands on the front */}
      {glands.map((x) => (
        <Cyl key={x} p={[x, 0.03, d / 2 + 0.006]} r={0.009} h={0.016} rot={[Math.PI / 2, 0, 0]} color="#2A2D30" />
      ))}
      {/* feet */}
      {[-1, 1].map((sx) => (
        <Box key={sx} p={[sx * (w / 2 - 0.02), 0.006, d / 2 + 0.008]} s={[0.026, 0.026, 0.004]} color="#8E959B" />
      ))}
    </group>
  )
}

/** a 120 mm case fan on a bracket: square frame, round opening, hub and blades */
function TentFan() {
  return (
    <group position={[0, 0.06, 0]} rotation-x={Math.PI / 2}>
      <mesh castShadow>
        <boxGeometry args={[0.12, 0.12, 0.03]} />
        <meshStandardMaterial color="#5D4037" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0, 0.016]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.052, 0.052, 0.004, 24]} />
        <meshStandardMaterial color="#111" />
      </mesh>
      <mesh position={[0, 0, 0.019]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.018, 0.018, 0.012, 16]} />
        <meshStandardMaterial color="#222" />
      </mesh>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <mesh key={i} position={[Math.cos((i * 2 * Math.PI) / 7) * 0.03, Math.sin((i * 2 * Math.PI) / 7) * 0.03, 0.019]} rotation-z={(i * 2 * Math.PI) / 7}>
          <boxGeometry args={[0.04, 0.012, 0.003]} />
          <meshStandardMaterial color="#EFEFEF" />
        </mesh>
      ))}
    </group>
  )
}

/** a surface mains socket: white plate with two round sockets */
function MainsSocket() {
  return (
    <group>
      <mesh position={[0, 0.045, 0]} castShadow>
        <boxGeometry args={[0.09, 0.09, 0.03]} />
        <meshStandardMaterial color="#FAFAFA" roughness={0.5} />
      </mesh>
      {[-0.02, 0.02].map((x) => (
        <mesh key={x} position={[x, 0.045, 0.016]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.012, 0.012, 0.004, 16]} />
          <meshStandardMaterial color="#222" />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ picker */

/**
 * Renders a smart part at the origin, bottom on y = 0. `h` overrides the height of stake-mounted parts.
 * `size` is the placed item's real size (a box can be resized); `see` opens a box up to show what is inside.
 */
export function SmartModel({ smartId, h, size, see }: { smartId: string; h?: number; size?: { w: number; d: number; h: number }; see?: boolean }) {
  const s = getSmart(smartId)
  if (!s) return null
  if (s.isBoard) return <BoardModel smartId={smartId} />
  const hh = h ?? s.size.h
  switch (smartId) {
    case 'sensor-soil':
      return <SoilProbe />
    case 'sensor-dht22':
      return <Dht22 h={hh} />
    case 'sensor-sht45':
      return <Breakout h={hh} color="#2E7D32" chip="#161616" />
    case 'sensor-light':
      return <Breakout h={hh} color="#6A2C91" chip="#C8A24A" />
    case 'sensor-float':
      return <FloatSwitch />
    case 'sensor-level':
      return <LevelSensor />
    case 'sensor-ph':
      return <PhProbe />
    case 'sensor-ec':
      return <EcProbe />
    case 'sensor-watertemp':
      return <WaterTemp />
    case 'sensor-rain':
      return <RainSensor h={hh} />
    case 'pump-submersible':
      return <SubPump />
    case 'pump-inline':
      return <InlinePump />
    case 'valve-solenoid':
      return <Solenoid />
    case 'pump-air':
      return <AirPump />
    case 'light-bar':
      return <LightBar />
    case 'fan-tent':
      return <TentFan />
    case 'outlet-mains':
      return <MainsSocket />
    case 'relay-1ch':
      return <Relay />
    case 'mosfet-driver':
      return <Mosfet />
    case 'psu-12v':
      return <Psu />
    case 'buck-5v':
      return <Buck />
    case 'enclosure':
      return <Enclosure w={size?.w ?? s.size.w} d={size?.d ?? s.size.d} h={size?.h ?? s.size.h} see={see} />
  }
  return (
    <mesh position={[0, (size?.h ?? s.size.h) / 2, 0]}>
      <boxGeometry args={[size?.w ?? s.size.w, size?.h ?? s.size.h, size?.d ?? s.size.d]} />
      <meshStandardMaterial color={s.color} />
    </mesh>
  )
}
