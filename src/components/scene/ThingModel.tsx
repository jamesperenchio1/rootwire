'use client'
import { Edges, RoundedBox } from '@react-three/drei'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { usePbr } from './materials'
import { Roots } from './Roots'
import { usePlay } from '@/lib/play'

/** 0..1: how far root rot (or a pathogen in the water) has gone in this vessel, from the simulation */
function useSick(id?: string): number {
  return usePlay((s) => {
    const it = id ? s.snap?.items[id] : undefined
    if (!it) return 0
    const path = it.water?.pathogen ?? 0
    return Math.min(1, Math.max(path, /root rot|pythium|slim/i.test(it.problem ?? '') ? 0.8 : 0))
  })
}
import { AcUnit, CircFan, Dehumidifier, Heater, Humidifier, SeedTray } from './Appliances'

const D = THREE.DoubleSide

/** one 1 m box, scaled per instance: fences, greenhouse frames and towers are all rows of boxes */
const UNIT = new THREE.BoxGeometry(1, 1, 1)
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()

/** a row of boxes as one instanced draw instead of one per slat */
function Slats({ boxes, material, castShadow, receiveShadow }: { boxes: [number, number, number, number, number, number][]; material: THREE.Material; castShadow?: boolean; receiveShadow?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i] as [number, number, number, number, number, number]
      _p.set(b[0], b[1], b[2])
      _s.set(b[3], b[4], b[5])
      _m.compose(_p, _q.identity(), _s)
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [boxes])
  return <instancedMesh ref={ref} args={[UNIT, material, boxes.length]} castShadow={castShadow} receiveShadow={receiveShadow} />
}

function lookColor(look: string | undefined, fallback: string) {
  const m: Record<string, string> = {
    terracotta: '#B8603A',
    black: '#1E1E1E',
    ceramic: '#ECEAE4',
    concrete: '#9C9A95',
    felt: '#2C2C2C',
    tan: '#B09872',
    white: '#EEEDE8',
    green: '#3E6B3A',
    clear: '#BFE0F2',
    brass: '#B8913A',
    zinc: '#A9B0B5',
    alu: '#C9CED2',
  }
  return m[look ?? ''] ?? fallback
}

function Soil({ w, d, y, round }: { w: number; d: number; y: number; round?: boolean }) {
  const mat = usePbr('soil', [Math.max(1, w * 2), Math.max(1, d * 2)], { tint: '#9a8270' })
  return round ? (
    <mesh position={[0, y, 0]} rotation-x={-Math.PI / 2} receiveShadow material={mat}>
      <circleGeometry args={[w / 2, 24]} />
    </mesh>
  ) : (
    <mesh position={[0, y, 0]} rotation-x={-Math.PI / 2} receiveShadow material={mat}>
      <planeGeometry args={[w, d]} />
    </mesh>
  )
}

function Pot({ w, h, look, kind }: { w: number; h: number; look?: string; kind: string }) {
  const geo = useMemo(() => {
    const r = w / 2
    const bag = kind === 'grow-bag'
    const pts = bag
      ? [new THREE.Vector2(0, 0), new THREE.Vector2(r * 0.95, 0), new THREE.Vector2(r, h * 0.5), new THREE.Vector2(r * 0.97, h), new THREE.Vector2(r * 0.9, h)]
      : [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(r * 0.72, 0),
          new THREE.Vector2(r * 0.9, h * 0.86),
          new THREE.Vector2(r, h * 0.88),
          new THREE.Vector2(r, h),
          new THREE.Vector2(r * 0.9, h),
          new THREE.Vector2(r * 0.86, h * 0.92),
        ]
    return new THREE.LatheGeometry(pts, 32)
  }, [w, h, kind])
  const c = lookColor(look, kind === 'grow-bag' ? '#2C2C2C' : '#B8603A')
  const rough = look === 'ceramic' ? 0.25 : look === 'black' ? 0.55 : 0.9
  return (
    <group>
      <mesh geometry={geo} castShadow receiveShadow>
        <meshStandardMaterial color={c} roughness={rough} side={D} />
      </mesh>
      <Soil w={w * 0.86} d={w * 0.86} y={h * 0.9} round />
    </group>
  )
}

function Bed({ w, d, h, look, wall = 0.04 }: { w: number; d: number; h: number; look?: string; wall?: number }) {
  const wood = usePbr('wood', [Math.max(1, w), 1], { tint: look === 'cedar' ? '#B07850' : '#ffffff' })
  const stone = usePbr('concrete', [Math.max(1, w * 1.5), 1], { tint: '#C8C0B2' })
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#B4BBC0', metalness: 0.8, roughness: 0.35 }), [])
  const mat = look === 'steel' ? steel : look === 'stone' ? stone : wood
  const t = look === 'steel' ? 0.01 : look === 'stone' ? 0.08 : wall
  return (
    <group>
      {[
        [0, d / 2 - t / 2, w, t],
        [0, -d / 2 + t / 2, w, t],
        [w / 2 - t / 2, 0, t, d - 2 * t],
        [-w / 2 + t / 2, 0, t, d - 2 * t],
      ].map(([x, z, bw, bd], i) => (
        <mesh key={i} position={[x, h / 2, z]} castShadow receiveShadow material={mat}>
          <boxGeometry args={[bw, h, bd]} />
        </mesh>
      ))}
      <Soil w={w - 2 * t} d={d - 2 * t} y={h * 0.9} />
    </group>
  )
}

function Row({ w, d, look }: { w: number; d: number; look?: string }) {
  const geo = useMemo(() => {
    const g = new THREE.BoxGeometry(w, 0.1, d, 24, 1, 6)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      if (y > 0) {
        const z = p.getZ(i) / (d / 2)
        const x = p.getX(i) / (w / 2)
        p.setY(i, 0.05 * (1 - z * z * 0.8) * (1 - Math.pow(Math.abs(x), 8)))
      } else p.setY(i, -0.02)
    }
    g.computeVertexNormals()
    return g
  }, [w, d])
  const mat = usePbr('soil', [w * 2, d * 2], { tint: look === 'mulch' ? '#8a6648' : '#a08772' })
  return <mesh geometry={geo} material={mat} receiveShadow castShadow />
}

function Tank({ w, d, h, look, see, live }: { w: number; d: number; h: number; look?: string; see?: boolean; live?: boolean }) {
  const clear = look === 'clear' || !!see
  if (!clear) {
    return (
      <group>
        <RoundedBox args={[w, h, d]} radius={0.03} position={[0, h / 2, 0]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#1E1E1E" roughness={0.6} />
        </RoundedBox>
        <mesh position={[0, h + 0.005, 0]}>
          <cylinderGeometry args={[w * 0.15, w * 0.15, 0.02, 20]} />
          <meshStandardMaterial color="#333" />
        </mesh>
      </group>
    )
  }
  // A 35%-opaque box with no edges and no shadow reads as a hole in the garden, not as
  // a tank. Glass keeps its outline (dark edges), its lid and its water, and casts a shadow.
  const wall = Math.max(0.004, Math.min(w, d) * 0.02)
  return (
    <group>
      <RoundedBox args={[w, h, d]} radius={0.03} position={[0, h / 2, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color="#DCEFF8" roughness={0.05} metalness={0} transparent opacity={0.4} depthWrite={false} side={D} />
        <Edges color="#22313A" threshold={30} />
      </RoundedBox>
      {!live && (
        <mesh position={[0, wall + (h - wall * 2) * 0.3, 0]}>
          <boxGeometry args={[w - wall * 3, (h - wall * 2) * 0.6, d - wall * 3]} />
          <meshStandardMaterial color="#2F86B8" transparent opacity={0.55} roughness={0.12} />
        </mesh>
      )}
      <mesh position={[0, h + 0.005, 0]}>
        <cylinderGeometry args={[w * 0.15, w * 0.15, 0.02, 20]} />
        <meshStandardMaterial color="#333" />
      </mesh>
    </group>
  )
}

function Barrel({ w, h, look, see, live }: { w: number; h: number; look?: string; see?: boolean; live?: boolean }) {
  const oak = look === 'oak'
  const wood = usePbr('wood', [3, 1], { tint: '#A06C44' })
  const geo = useMemo(() => {
    const r = w / 2
    const pts: THREE.Vector2[] = []
    for (let i = 0; i <= 10; i++) {
      const t = i / 10
      pts.push(new THREE.Vector2(r * (0.88 + 0.12 * Math.sin(Math.PI * t)), t * h))
    }
    return new THREE.LatheGeometry(pts, 28)
  }, [w, h])
  return (
    <group>
      <mesh geometry={geo} castShadow={!see} receiveShadow material={oak && !see ? wood : undefined}>
        {see ? <meshStandardMaterial color="#CFE6EE" roughness={0.15} transparent opacity={0.32} depthWrite={false} side={D} /> : !oak && <meshStandardMaterial color="#3E6B3A" roughness={0.6} />}
      </mesh>
      {see && !live && (
        <mesh position={[0, h * 0.33, 0]}>
          <cylinderGeometry args={[w * 0.45, w * 0.45, h * 0.66, 24]} />
          <meshStandardMaterial color="#3E8FC4" transparent opacity={0.45} roughness={0.1} />
        </mesh>
      )}
      {oak &&
        [0.15, 0.85].map((t) => (
          <mesh key={t} position={[0, t * h, 0]}>
            <torusGeometry args={[(w / 2) * (0.88 + 0.12 * Math.sin(Math.PI * t)) + 0.005, 0.008, 6, 32]} />
            <meshStandardMaterial color="#444" metalness={0.7} roughness={0.4} />
          </mesh>
        ))}
      {/* looking inside: the lid comes off, so you can see the water line and the float from above */}
      {see ? (
        <mesh position={[0, h, 0]} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[w * 0.42, w * 0.47, 28]} />
          <meshStandardMaterial color={oak ? '#2E5A7A' : '#2F5530'} roughness={0.25} side={D} />
        </mesh>
      ) : (
        <mesh position={[0, h, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[w * 0.44, 28]} />
          <meshStandardMaterial color={oak ? '#2E5A7A' : '#2F5530'} roughness={0.2} />
        </mesh>
      )}
      <mesh position={[w * 0.45, 0.12, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.015, 0.015, 0.08, 8]} />
        <meshStandardMaterial color="#B8913A" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  )
}

function Tap({ h }: { h: number }) {
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[0.08, h, 0.08]} />
        <meshStandardMaterial color="#7A6A58" roughness={0.9} />
      </mesh>
      <mesh position={[0.06, h * 0.8, 0]} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.015, 0.015, 0.08, 10]} />
        <meshStandardMaterial color="#B8913A" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0.1, h * 0.77, 0]} castShadow>
        <cylinderGeometry args={[0.012, 0.012, 0.06, 10]} />
        <meshStandardMaterial color="#B8913A" metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0.06, h * 0.86, 0]}>
        <cylinderGeometry args={[0.025, 0.025, 0.01, 6]} />
        <meshStandardMaterial color="#B83A2A" />
      </mesh>
    </group>
  )
}

function Can({ look }: { look?: string }) {
  const c = lookColor(look, '#3C8F4A')
  const metal = look === 'zinc'
  return (
    <group>
      <mesh position={[0, 0.12, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.1, 0.24, 20]} />
        <meshStandardMaterial color={c} metalness={metal ? 0.7 : 0} roughness={0.4} />
      </mesh>
      <mesh position={[0.17, 0.2, 0]} rotation-z={-1} castShadow>
        <cylinderGeometry args={[0.012, 0.02, 0.26, 10]} />
        <meshStandardMaterial color={c} metalness={metal ? 0.7 : 0} roughness={0.4} />
      </mesh>
      <mesh position={[-0.02, 0.28, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.06, 0.01, 6, 16, Math.PI]} />
        <meshStandardMaterial color={c} metalness={metal ? 0.7 : 0} roughness={0.4} />
      </mesh>
    </group>
  )
}

function Greenhouse({ w, d, h, look }: { w: number; d: number; h: number; look?: string }) {
  const frame = lookColor(look, '#C9CED2')
  const wallH = h * 0.7
  const bars = useMemo(() => {
    const out: [number, number, number, number, number, number][] = []
    const nx = Math.max(2, Math.round(w / 0.6))
    const nz = Math.max(2, Math.round(d / 0.6))
    for (let i = 0; i <= nx; i++) {
      const x = -w / 2 + (i / nx) * w
      out.push([x, wallH / 2, d / 2, 0.03, wallH, 0.03], [x, wallH / 2, -d / 2, 0.03, wallH, 0.03])
    }
    for (let i = 1; i < nz; i++) {
      const z = -d / 2 + (i / nz) * d
      out.push([w / 2, wallH / 2, z, 0.03, wallH, 0.03], [-w / 2, wallH / 2, z, 0.03, wallH, 0.03])
    }
    out.push([0, wallH, d / 2, w, 0.04, 0.04], [0, wallH, -d / 2, w, 0.04, 0.04], [w / 2, wallH, 0, 0.04, 0.04, d], [-w / 2, wallH, 0, 0.04, 0.04, d], [0, h, 0, w, 0.04, 0.04])
    return out
  }, [w, d, h, wallH])
  const frameMat = useMemo(() => new THREE.MeshStandardMaterial({ color: frame, metalness: 0.6, roughness: 0.4 }), [frame])
  const glassMat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#DDEFF5', transparent: true, opacity: 0.16, roughness: 0.05, side: D, depthWrite: false }), [])
  useEffect(() => () => {
    frameMat.dispose()
    glassMat.dispose()
  }, [frameMat, glassMat])
  const roofLen = Math.hypot(d / 2, h - wallH)
  const roofAng = Math.atan2(h - wallH, d / 2)
  return (
    <group>
      <Slats boxes={bars} material={frameMat} castShadow />
      {[d / 2, -d / 2].map((z) => (
        <mesh key={z} position={[0, wallH / 2, z]} material={glassMat}>
          <planeGeometry args={[w, wallH]} />
        </mesh>
      ))}
      {[w / 2, -w / 2].map((x) => (
        <mesh key={x} position={[x, wallH / 2, 0]} rotation-y={Math.PI / 2} material={glassMat}>
          <planeGeometry args={[d, wallH]} />
        </mesh>
      ))}
      {[1, -1].map((s) => (
        <mesh key={s} position={[0, wallH + (h - wallH) / 2, (s * d) / 4]} rotation-x={s > 0 ? -(Math.PI / 2 - roofAng) : Math.PI / 2 - roofAng} material={glassMat}>
          <planeGeometry args={[w, roofLen]} />
        </mesh>
      ))}
    </group>
  )
}

function Tent({ w, d, h, see }: { w: number; d: number; h: number; see?: boolean }) {
  const fabric = see ? { transparent: true, opacity: 0.22, depthWrite: false } : {}
  return (
    <group>
      {/* back + sides; front left open so you can see in */}
      <mesh position={[0, h / 2, -d / 2]} receiveShadow castShadow>
        <boxGeometry args={[w, h, 0.01]} />
        <meshStandardMaterial color="#1B1B1B" roughness={0.9} {...fabric} />
      </mesh>
      {[w / 2, -w / 2].map((x) => (
        <mesh key={x} position={[x, h / 2, 0]} receiveShadow castShadow>
          <boxGeometry args={[0.01, h, d]} />
          <meshStandardMaterial color="#1B1B1B" roughness={0.9} {...fabric} />
        </mesh>
      ))}
      <mesh position={[0, h, 0]} castShadow>
        <boxGeometry args={[w, 0.01, d]} />
        <meshStandardMaterial color="#1B1B1B" roughness={0.9} {...fabric} />
      </mesh>
      {/* silver lining */}
      <mesh position={[0, h / 2, -d / 2 + 0.008]}>
        <planeGeometry args={[w - 0.02, h - 0.02]} />
        <meshStandardMaterial color="#D9DCDE" metalness={0.6} roughness={0.35} />
      </mesh>
      {/* rolled-up front flap */}
      <mesh position={[0, h - 0.06, d / 2]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.05, 0.05, w, 12]} />
        <meshStandardMaterial color="#1B1B1B" roughness={0.9} {...fabric} />
      </mesh>
      {/* grow light */}
      <mesh position={[0, h - 0.25, 0]}>
        <boxGeometry args={[w * 0.6, 0.03, d * 0.6]} />
        <meshStandardMaterial color="#333" emissive="#FFE9C8" emissiveIntensity={0.4} />
      </mesh>
    </group>
  )
}

function Path({ w, d, look }: { w: number; d: number; look?: string }) {
  const tex = look === 'gravel' ? 'gravel' : look === 'bark' ? 'bark' : 'paving'
  const mat = usePbr(tex, [Math.max(1, w / (tex === 'paving' ? 1.2 : 0.6)), Math.max(1, d / (tex === 'paving' ? 1.2 : 0.6))])
  return (
    <mesh position={[0, 0.012, 0]} material={mat} receiveShadow>
      <boxGeometry args={[w, 0.024, d]} />
    </mesh>
  )
}

function Fence({ w, h, look }: { w: number; h: number; look?: string }) {
  const mat = usePbr('wood', [1, 2], { tint: look === 'dark' ? '#5A4030' : '#ffffff' })
  const n = Math.max(4, Math.round(w / 0.12))
  const boxes = useMemo(() => {
    const out: [number, number, number, number, number, number][] = []
    for (let i = 0; i < n; i++) out.push([-w / 2 + (i + 0.5) * (w / n), h / 2, 0, w / n - 0.012, h, 0.02])
    for (const y of [0.2, h - 0.2]) out.push([0, y, -0.025, w, 0.07, 0.03])
    for (const x of [-w / 2, w / 2]) out.push([x, h / 2 + 0.05, -0.03, 0.08, h + 0.1, 0.08])
    return out
  }, [w, h, n])
  return <Slats boxes={boxes} material={mat} castShadow receiveShadow />
}

function Bench({ w, d, h, look }: { w: number; d: number; h: number; look?: string }) {
  const mat = usePbr('wood', [Math.max(1, w), 1], { tint: look === 'cedar' ? '#B07850' : '#ffffff' })
  return (
    <group>
      <mesh position={[0, h - 0.02, 0]} castShadow receiveShadow material={mat}>
        <boxGeometry args={[w, 0.04, d]} />
      </mesh>
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow material={mat}>
        <boxGeometry args={[w * 0.95, 0.025, d * 0.9]} />
      </mesh>
      {[
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[(sx * (w - 0.08)) / 2, h / 2, (sz * (d - 0.08)) / 2]} castShadow material={mat}>
          <boxGeometry args={[0.05, h, 0.05]} />
        </mesh>
      ))}
    </group>
  )
}

function Bucket({ w, h, look, see, live, sick = 0 }: { w: number; h: number; look?: string; see?: boolean; live?: boolean; sick?: number }) {
  const c = see ? '#CFE6EE' : lookColor(look, '#1E1E1E')
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[w / 2, w * 0.42, h, 28]} />
        <meshStandardMaterial color={c} roughness={see ? 0.15 : 0.5} transparent={see} opacity={see ? 0.32 : 1} depthWrite={!see} side={see ? D : THREE.FrontSide} />
      </mesh>
      {see && !live && (
        <mesh position={[0, h * 0.33, 0]}>
          <cylinderGeometry args={[w * 0.44, w * 0.4, h * 0.66, 24]} />
          <meshStandardMaterial color="#3E8FC4" transparent opacity={0.45} roughness={0.1} />
        </mesh>
      )}
      {see && (
        <group position={[0, h * 0.92, 0]}>
          <Roots length={h * 0.8} spread={w * 0.22} count={64} sick={sick} seed={w * 100} />
        </group>
      )}
      <mesh position={[0, h + 0.01, 0]}>
        <cylinderGeometry args={[w / 2 + 0.01, w / 2 + 0.01, 0.02, 28]} />
        <meshStandardMaterial color={c} roughness={0.5} />
      </mesh>
      <mesh position={[0, h + 0.025, 0]}>
        <cylinderGeometry args={[0.06, 0.05, 0.03, 16]} />
        <meshStandardMaterial color="#222" />
      </mesh>
    </group>
  )
}

/** a Dutch (Bato) bucket: a bucket of medium on a drip, with the elbow drain that sends the runoff home */
function BatoBucket({ w, h, look }: { w: number; h: number; look?: string }) {
  const c = lookColor(look, '#1E1E1E')
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[w / 2, w * 0.42, h, 28]} />
        <meshStandardMaterial color={c} roughness={0.5} />
      </mesh>
      <mesh position={[0, h + 0.008, 0]}>
        <cylinderGeometry args={[w / 2 + 0.012, w / 2 + 0.012, 0.016, 28]} />
        <meshStandardMaterial color={c} roughness={0.5} />
      </mesh>
      <Soil w={w * 0.86} d={w * 0.86} y={h * 0.94} round />
      {/* the elbow drain: out through the wall near the base, then down */}
      <mesh position={[w * 0.5 + 0.02, h * 0.14, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.014, 0.014, 0.06, 12]} />
        <meshStandardMaterial color="#E9E6DE" roughness={0.4} />
      </mesh>
      <mesh position={[w * 0.5 + 0.05, h * 0.07, 0]}>
        <cylinderGeometry args={[0.014, 0.014, 0.1, 12]} />
        <meshStandardMaterial color="#E9E6DE" roughness={0.4} />
      </mesh>
    </group>
  )
}

/** a ladder: two rails and a rung every 28 cm, leaning on nothing (it stands on its own in the sim) */
function Ladder({ w, d, h, look }: { w: number; d: number; h: number; look?: string }) {
  const c = look === 'pine' ? '#B58A55' : '#B9C0C5'
  const rungs = Math.max(2, Math.floor(h / 0.28))
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * (w - 0.04)) / 2, h / 2, 0]} castShadow>
          <boxGeometry args={[0.04, h, Math.max(d, 0.05)]} />
          <meshStandardMaterial color={c} roughness={0.5} metalness={look === 'pine' ? 0 : 0.5} />
        </mesh>
      ))}
      {Array.from({ length: rungs }, (_, i) => (
        <mesh key={i} position={[0, 0.2 + i * 0.28, 0]} castShadow>
          <boxGeometry args={[w - 0.04, 0.03, 0.03]} />
          <meshStandardMaterial color={c} roughness={0.5} metalness={look === 'pine' ? 0 : 0.5} />
        </mesh>
      ))}
    </group>
  )
}

/** a trellis: two posts and cross rails; the net version has a mesh of string between the posts */
function Trellis({ w, d, h, look, net }: { w: number; d: number; h: number; look?: string; net?: boolean }) {
  const c = look === 'steel' || net ? '#8E979C' : '#B58A55'
  const rails = net ? 0 : Math.max(2, Math.round(h / 0.3))
  const cols = Math.max(2, Math.round(w / 0.15))
  const rows = Math.max(2, Math.round(h / 0.15))
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * w) / 2, h / 2, 0]} castShadow>
          <boxGeometry args={[0.04, h, Math.max(d, 0.04)]} />
          <meshStandardMaterial color={c} roughness={0.7} />
        </mesh>
      ))}
      {Array.from({ length: rails }, (_, i) => (
        <mesh key={i} position={[0, 0.2 + (i * (h - 0.25)) / Math.max(1, rails - 1), 0]} castShadow>
          <boxGeometry args={[w, 0.02, 0.02]} />
          <meshStandardMaterial color={c} roughness={0.7} />
        </mesh>
      ))}
      {net &&
        Array.from({ length: cols }, (_, i) => (
          <mesh key={`v${i}`} position={[-w / 2 + (i * w) / (cols - 1), h / 2, 0]}>
            <boxGeometry args={[0.004, h, 0.004]} />
            <meshStandardMaterial color="#E9E6DE" />
          </mesh>
        ))}
      {net &&
        Array.from({ length: rows }, (_, i) => (
          <mesh key={`h${i}`} position={[0, 0.05 + (i * (h - 0.1)) / (rows - 1), 0]}>
            <boxGeometry args={[w, 0.004, 0.004]} />
            <meshStandardMaterial color="#E9E6DE" />
          </mesh>
        ))}
    </group>
  )
}

function Nft({ w, d, h, see, live, sick = 0 }: { w: number; d: number; h: number; see?: boolean; live?: boolean; sick?: number }) {
  return (
    <group>
      <mesh position={[0, h - 0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.07, d]} />
        <meshStandardMaterial color="#F2F0EA" roughness={0.4} />
      </mesh>
      {/* looking closely: the shallow film of nutrient running down the channel, and the pots sitting in it */}
      {(see || live) && (
        <>
          <mesh position={[0, h - 0.02, 0]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[w - 0.04, Math.max(0.02, d * 0.6)]} />
            <meshPhysicalMaterial color="#3D9BD6" transparent opacity={0.5} roughness={0.04} clearcoat={1} depthWrite={false} />
          </mesh>
          {Array.from({ length: Math.max(2, Math.round(w / 0.25)) }, (_, i) => i).map((i, _, a) => {
            const x = -w / 2 + 0.12 + (i / Math.max(1, a.length - 1)) * (w - 0.24)
            return (
              <group key={`pot${i}`} position={[x, 0, 0]}>
                <mesh position={[0, h + 0.005, 0]}>
                  <cylinderGeometry args={[0.035, 0.028, 0.06, 12]} />
                  <meshStandardMaterial color="#2C2C2C" roughness={0.7} />
                </mesh>
                <group position={[0, h - 0.012, 0]}>
                  <Roots flat length={Math.min(0.12, 0.05 + w * 0.02)} spread={d * 0.14} count={12} sick={sick} seed={i + 3} />
                </group>
              </group>
            )
          })}
        </>
      )}
      {Array.from({ length: Math.max(2, Math.round(w / 1)) + 1 }, (_, i) => i).map((i, _, a) => (
        <group key={i} position={[-w / 2 + 0.05 + (i / (a.length - 1)) * (w - 0.1), 0, 0]}>
          <mesh position={[0, (h - 0.08) / 2, 0]} castShadow>
            <boxGeometry args={[0.03, h - 0.08, 0.03]} />
            <meshStandardMaterial color="#9AA2A8" metalness={0.7} roughness={0.4} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Tower({ w, h }: { w: number; h: number }) {
  const pockets = useMemo(() => {
    const out: [number, number, number][] = []
    for (let lvl = 0; lvl < 6; lvl++)
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + (lvl % 2) * (Math.PI / 4)
        out.push([Math.cos(a) * w * 0.2, 0.45 + lvl * ((h - 0.6) / 6), Math.sin(a) * w * 0.2])
      }
    return out
  }, [w, h])
  return (
    <group>
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[w / 2, w / 2, 0.4, 28]} />
        <meshStandardMaterial color="#F2F0EA" roughness={0.4} />
      </mesh>
      <mesh position={[0, h / 2, 0]} castShadow>
        <cylinderGeometry args={[w * 0.18, w * 0.18, h, 20]} />
        <meshStandardMaterial color="#F2F0EA" roughness={0.4} />
      </mesh>
      {pockets.map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[0, -Math.atan2(z, x), Math.PI / 5]}>
          <cylinderGeometry args={[0.035, 0.03, 0.06, 10]} />
          <meshStandardMaterial color="#E8E6E0" roughness={0.4} />
        </mesh>
      ))}
    </group>
  )
}

/** Renders a catalog thing at the origin, sitting on y=0 */
/** `see`: show the inside of a tank or bucket (it holds smart parts and is selected) */
/** `live`: the simulation draws the water inside (the fixed blue block is left out) */
export function ThingModel({ thing, w, d, h, look, see, live, id }: { id?: string; thing: string; w: number; d: number; h: number; look?: string; see?: boolean; live?: boolean }) {
  const sick = useSick(id)
  switch (thing) {
    case 'pot-s':
    case 'pot-m':
    case 'pot-l':
    case 'grow-bag':
      return <Pot w={w} h={h} look={look} kind={thing} />
    case 'planter':
    case 'raised-bed':
    case 'raised-bed-xl':
      return <Bed w={w} d={d} h={h} look={look} wall={thing === 'planter' ? 0.025 : 0.045} />
    case 'row':
      return <Row w={w} d={d} look={look} />
    case 'bato-bucket':
      return <BatoBucket w={w} h={h} look={look} />
    case 'dwc-bucket':
      return <Bucket w={w} h={h} look={look} see={see} live={live} sick={sick} />
    case 'nft-channel':
      return <Nft w={w} d={d} h={h} see={see} live={live} sick={sick} />
    case 'tower':
      return <Tower w={w} h={h} />
    case 'tank':
      return <Tank w={w} d={d} h={h} look={look} see={see} live={live} />
    case 'rain-barrel':
      return <Barrel w={w} h={h} look={look} see={see} live={live} />
    case 'tap':
      return <Tap h={h} />
    case 'watering-can':
      return <Can look={look} />
    case 'greenhouse':
      return <Greenhouse w={w} d={d} h={h} look={look} />
    case 'tent':
      return <Tent w={w} d={d} h={h} see={see} />
    case 'ladder':
      return <Ladder w={w} d={d} h={h} look={look} />
    case 'trellis':
    case 'net-trellis':
      return <Trellis w={w} d={d} h={h} look={look} net={thing === 'net-trellis'} />
    case 'path':
      return <Path w={w} d={d} look={look} />
    case 'fence':
      return <Fence w={w} h={h} look={look} />
    case 'bench':
      return <Bench w={w} d={d} h={h} look={look} />
    case 'dehumidifier':
      return <Dehumidifier w={w} d={d} h={h} />
    case 'humidifier':
      return <Humidifier w={w} h={h} />
    case 'ac-unit':
      return <AcUnit w={w} d={d} h={h} />
    case 'heater':
      return <Heater w={w} d={d} h={h} />
    case 'circ-fan':
      return <CircFan w={w} h={h} />
    case 'seed-tray':
      return <SeedTray id={id} w={w} d={d} h={h} />
  }
  return (
    <mesh position={[0, h / 2, 0]}>
      <boxGeometry args={[w, h, d]} />
      <meshStandardMaterial color="#888" />
    </mesh>
  )
}
