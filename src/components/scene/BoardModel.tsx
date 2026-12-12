'use client'
/**
 * Realistic microcontroller boards, to real dimensions (millimetres inside, metres outside).
 * An extruded PCB in the right colour, headers with pins, USB and jacks and chips as geometry,
 * and, where @wokwi/elements has it, the real top-side artwork rendered onto the PCB face.
 */
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { type WokwiArt, type WokwiTag, wokwiArt } from './wokwiTexture'

type V2 = [number, number]
interface Box {
  /** centre on the board, art space (u across, v down), millimetres */
  c: V2
  /** size u × v × height */
  s: [number, number, number]
  /** height of its bottom above the PCB top */
  y?: number
  color: string
  metal?: boolean
  rough?: number
}
interface Pins {
  c: V2
  n: number
  rows?: number
  /** pins run along u (default) or v */
  along?: 'u' | 'v'
  /** black plastic base height; 0 for bare pins */
  base?: number
  /** pin length above the base */
  up?: number
  /** pin length below the PCB */
  down?: number
  holes?: boolean
  baseColor?: string
}
interface Spec {
  /** PCB rectangle in art space */
  pcb: { x: number; y: number; w: number; d: number; r: number; color: string }
  art?: { tag: WokwiTag }
  /** rotate the whole board so its length runs along the model's x axis */
  turn?: number
  boxes: Box[]
  pins: Pins[]
  /** chips drawn only when there is no artwork */
  bare?: Box[]
}

const T = 1.6 // PCB thickness, mm
const PITCH = 2.54
const mm = 0.001

const SPECS: Record<string, Spec> = {
  'board-uno': {
    pcb: { x: 0, y: 0, w: 68.6, d: 53.4, r: 3, color: '#00979D' },
    art: { tag: 'wokwi-arduino-uno' },
    boxes: [
      { c: [4, 12.5], s: [16, 12, 10.8], color: '#B8BEC4', metal: true },
      { c: [4, 41], s: [14.5, 9, 11], color: '#1B1B1B', rough: 0.6 },
    ],
    pins: [
      { c: [30.4, 2.4], n: 10, base: 8.5, holes: true },
      { c: [55.3, 2.4], n: 8, base: 8.5, holes: true },
      { c: [38.3, 50.7], n: 8, base: 8.5, holes: true },
      { c: [57.4, 50.7], n: 6, base: 8.5, holes: true },
    ],
    bare: [
      { c: [43, 28], s: [35, 7.5, 4.4], color: '#161616' },
      { c: [22, 22], s: [12, 4, 3], color: '#C8C8C8', metal: true },
    ],
  },
  'board-esp32': {
    pcb: { x: 0, y: 0, w: 28.2, d: 54, r: 1.6, color: '#101010' },
    art: { tag: 'wokwi-esp32-devkit-v1' },
    turn: -Math.PI / 2,
    boxes: [
      { c: [14.1, 51.6], s: [7.6, 5.6, 2.7], color: '#B8BEC4', metal: true },
      { c: [14.1, 14], s: [18, 25.5, 3.1], color: '#C9CDD1', metal: true },
    ],
    pins: [
      { c: [1.3, 24.2], n: 15, along: 'v', base: 0, down: 8 },
      { c: [26.7, 24.2], n: 15, along: 'v', base: 0, down: 8 },
    ],
    bare: [{ c: [14.1, 14], s: [18, 6, 0.4], color: '#101010' }],
  },
  'board-pico': {
    pcb: { x: 0, y: 0, w: 51, d: 21, r: 1.5, color: '#1E7E34' },
    boxes: [
      { c: [3.2, 10.5], s: [7.6, 7.6, 2.6], color: '#B8BEC4', metal: true },
      { c: [30, 10.5], s: [7, 7, 0.9], color: '#161616' },
      { c: [43.5, 10.5], s: [11.5, 9, 1.8], color: '#B8BEC4', metal: true },
      { c: [17.2, 14.8], s: [4.2, 3, 1.4], color: '#EDEDED' },
      { c: [37.2, 3.4], s: [2.2, 1.2, 0.4], color: '#161616' },
    ],
    pins: [
      { c: [25.5, 1.27], n: 20, base: 0, up: 0, down: 6 },
      { c: [25.5, 19.73], n: 20, base: 0, up: 0, down: 6 },
    ],
  },
  'board-pi5': piSpec('#0B7A3B'),
  'board-pi4': piSpec('#14803E'),
}

function piSpec(color: string): Spec {
  return {
    pcb: { x: 0, y: 0, w: 85, d: 56, r: 3, color },
    boxes: [
      { c: [29, 28], s: [15, 15, 2.6], color: '#C4C8CC', metal: true },
      { c: [53, 16], s: [10, 10, 1.2], color: '#161616' },
      { c: [75.2, 9.2], s: [21, 15.6, 13.7], color: '#C4C8CC', metal: true },
      { c: [75.2, 28.6], s: [17.5, 13.2, 15.5], color: '#B7BCC1', metal: true },
      { c: [75.2, 46.6], s: [17.5, 13.2, 15.5], color: '#B7BCC1', metal: true },
      { c: [11.2, 53.5], s: [9, 7.5, 3.4], color: '#B8BEC4', metal: true },
      { c: [25.8, 53.7], s: [6.6, 6.1, 3], color: '#B8BEC4', metal: true },
      { c: [39, 53.7], s: [6.6, 6.1, 3], color: '#B8BEC4', metal: true },
      { c: [53, 53.7], s: [6.6, 6.1, 3], color: '#B8BEC4', metal: true },
      { c: [3.6, 24.8], s: [3.2, 22, 2.5], color: '#F2F2EE' },
    ],
    pins: [{ c: [32.5, 3.5], n: 20, rows: 2, base: 2.5, up: 6, baseColor: '#181818' }],
  }
}

/* ------------------------------------------------------------------ pieces */

function BoxMesh({ b, ox, oz }: { b: Box; ox: number; oz: number }) {
  return (
    <mesh position={[b.c[0] - ox, T + (b.y ?? 0) + b.s[2] / 2, b.c[1] - oz]} castShadow receiveShadow>
      <boxGeometry args={[b.s[0], b.s[2], b.s[1]]} />
      <meshStandardMaterial color={b.color} metalness={b.metal ? 0.85 : 0.1} roughness={b.rough ?? (b.metal ? 0.3 : 0.55)} />
    </mesh>
  )
}

const goldMat = new THREE.MeshStandardMaterial({ color: '#D9B44A', metalness: 1, roughness: 0.28 })
const pinGeo = new THREE.BoxGeometry(0.64, 1, 0.64)

function PinRow({ p, ox, oz }: { p: Pins; ox: number; oz: number }) {
  const rows = p.rows ?? 1
  const along = p.along ?? 'u'
  const base = p.base ?? 0
  const up = p.up ?? 0
  const down = p.down ?? 0
  const spots = useMemo(() => {
    const a: V2[] = []
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < p.n; i++) {
        const along0 = (i - (p.n - 1) / 2) * PITCH
        const across0 = (r - (rows - 1) / 2) * PITCH
        a.push(along === 'u' ? [along0, across0] : [across0, along0])
      }
    return a
  }, [p.n, rows, along])
  const len = p.n * PITCH
  const wid = rows * PITCH
  const [bu, bv] = along === 'u' ? [len, wid] : [wid, len]
  const cx = p.c[0] - ox
  const cz = p.c[1] - oz
  const pins = useMemo(() => {
    const total = up + down
    const m = new THREE.Matrix4()
    return spots.map(([u, v]) => m.clone().compose(new THREE.Vector3(u, T + up - total / 2 + (base ? 0 : 0), v), new THREE.Quaternion(), new THREE.Vector3(1, Math.max(0.01, total || 0.01), 1)))
  }, [spots, up, down, base])
  return (
    <group position={[cx, 0, cz]}>
      {base > 0 && (
        <mesh position={[0, T + base / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[bu, base, bv]} />
          <meshStandardMaterial color={p.baseColor ?? '#232323'} roughness={0.5} />
        </mesh>
      )}
      {p.holes &&
        spots.map(([u, v]) => (
          <mesh key={`${u}-${v}`} position={[u, T + base + 0.02, v]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[1.5, 1.5]} />
            <meshBasicMaterial color="#030303" />
          </mesh>
        ))}
      {up + down > 0 && (
        <instancedMesh
          args={[pinGeo, goldMat, pins.length]}
          ref={(m) => {
            if (!m) return
            pins.forEach((mat, i) => m.setMatrixAt(i, mat))
            m.instanceMatrix.needsUpdate = true
          }}
          castShadow
        />
      )}
    </group>
  )
}

function roundedRect(w: number, d: number, r: number) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -d / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + d - r)
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  s.lineTo(x + r, y + d)
  s.quadraticCurveTo(x, y + d, x, y + d - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

/* ------------------------------------------------------------------ the board */

export function BoardModel({ smartId }: { smartId: string }) {
  const spec = SPECS[smartId]
  const [art, setArt] = useState<WokwiArt | undefined>()
  const tag = spec?.art?.tag
  useEffect(() => {
    let live = true
    if (tag) void wokwiArt(tag).then((a) => live && setArt(a))
    return () => {
      live = false
    }
  }, [tag])
  const pcbGeo = useMemo(() => {
    if (!spec) return undefined
    const { w, d, r } = spec.pcb
    const g = new THREE.ExtrudeGeometry(roundedRect(w, d, r), { depth: T, bevelEnabled: false })
    g.rotateX(-Math.PI / 2)
    return g
  }, [spec])
  if (!spec || !pcbGeo) return null
  const ox = spec.pcb.x + spec.pcb.w / 2
  const oz = spec.pcb.y + spec.pcb.d / 2

  // the artwork covers the whole svg; place its centre in board space
  let artNode: React.ReactNode = null
  if (art) {
    const scale = art.mmW / (art.vbW || art.mmW)
    const cu = art.vbX * scale + art.mmW / 2
    const cv = art.vbY * scale + art.mmH / 2
    artNode = (
      <mesh position={[cu - ox, T + 0.06, cv - oz]} rotation-x={-Math.PI / 2} renderOrder={1}>
        <planeGeometry args={[art.mmW, art.mmH]} />
        <meshStandardMaterial map={art.texture} transparent alphaTest={0.02} roughness={0.55} metalness={0.05} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
    )
  }

  return (
    <group scale={mm} rotation-y={spec.turn ?? 0}>
      <group scale={1}>
        <mesh geometry={pcbGeo} position={[0, 0, 0]} castShadow receiveShadow>
          <meshStandardMaterial color={spec.pcb.color} roughness={0.45} metalness={0.1} />
        </mesh>
        {artNode}
        {spec.boxes.map((b, i) => (
          <BoxMesh key={`b${i}`} b={b} ox={ox} oz={oz} />
        ))}
        {!art && spec.bare?.map((b, i) => <BoxMesh key={`c${i}`} b={b} ox={ox} oz={oz} />)}
        {spec.pins.map((p, i) => (
          <PinRow key={`p${i}`} p={p} ox={ox} oz={oz} />
        ))}
      </group>
    </group>
  )
}

export const hasBoardModel = (id: string) => id in SPECS
