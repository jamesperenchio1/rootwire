'use client'
/**
 * Everything you see react while the garden plays: water in the pipes, drips and sprays, wet soil, puddles, tank levels,
 * plants growing and wilting, pumps humming, lights glowing, the sun and the night, rain.
 *
 * All of it reads the latest snapshot from `usePlay` inside `useFrame` (never through React state), so a 10 Hz stream of
 * numbers costs no re-renders. Water is drawn with instanced meshes: one draw call per flowing pipe.
 */
import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getPlant } from '@/catalog'
import { getPipeType } from '@/catalog/pipes'
import { getSmart } from '@/catalog/smart'
import type { ItemState } from '@/engine/types'
import { growthScale } from '@/lib/grow'
import { plantSurface, sizeOf, worldPos } from '@/lib/layout'
import { usePlay } from '@/lib/play'
import { QUALITY, useQuality } from '@/lib/quality'
import { useGarden } from '@/lib/store'
import type { Garden, Item, Pipe } from '@/model/garden'
import { pipeCurve } from './Pipes'
import { addWind, plantMaterial } from './plantGeo'
import { makeWaterMaterial, waterTint, waterUniforms } from './water'

const noRay = () => null
/** how much water, rain and spray this tier can afford (1 = the full effect) */
const scaleOf = (particles: number) => particles / 160
const Y = new THREE.Vector3(0, 1, 0)
const dummy = new THREE.Object3D()
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const frac = (x: number) => x - Math.floor(x)
/** a stable random number 0..1 from two numbers */
const hash = (i: number, s = 0) => frac(Math.sin(i * 12.9898 + s * 78.233) * 43758.5453)
const hashStr = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
/** ease a number toward its target (frame-rate independent) */
const damp = (cur: number, to: number, rate: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-rate * dt))

/** the effects' own clock: it only moves while the simulation runs, so pausing freezes the water in mid-air */
const fx = { t: 0, dt: 0 }
function FxClock() {
  useFrame((_, dt) => {
    fx.dt = usePlay.getState().snap?.running ? Math.min(dt, 0.1) : 0
    fx.t += fx.dt
    waterUniforms.uWt.value = fx.t
  }, -100)
  return null
}

export const stateOf = (id: string): ItemState | undefined => usePlay.getState().snap?.items[id]

/* ------------------------------------------------------------------ water in the pipes */

/**
 * The water inside a pipe: a column that fills the bore, with streaks and bubbles sliding along it the way the water goes.
 * The pipe wall turns glassy while water moves (see PipeBody), so you see it. One tube and one shader per flowing pipe.
 */
const coreMat = {
  vert: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  frag: `varying vec2 vUv; uniform float uPhase; uniform float uLen; uniform float uSpeed; uniform vec3 uCol;
    void main() {
      float a = vUv.x * uLen;
      float ang = vUv.y * 6.2831853;
      float shade = 0.72 + 0.28 * cos(ang - 1.2);
      float streak = smoothstep(0.55, 1.0, sin(a * 16.0 - uPhase * 7.0 + sin(ang * 2.0) * 1.4) * 0.5 + 0.5);
      float cell = floor(a * 26.0 - uPhase * 5.0);
      float bubble = step(0.975, fract(sin(cell * 12.9898 + floor(ang * 1.0) * 78.233) * 43758.5453));
      vec3 c = uCol * shade;
      c = mix(c, vec3(0.9, 0.97, 1.0), streak * 0.22 * uSpeed + bubble * 0.55);
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

function Flow({ pipe, curve, len, r }: { pipe: Pipe; curve: THREE.CatmullRomCurve3; len: number; r: number }) {
  const geo = useMemo(() => new THREE.TubeGeometry(curve, Math.max(8, Math.ceil(len / 0.06)), Math.max(0.004, r * 0.84), 8, false), [curve, len, r])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: coreMat.vert,
        fragmentShader: coreMat.frag,
        uniforms: { uPhase: { value: hash(hashStr(pipe.id)) * 10 }, uLen: { value: len }, uSpeed: { value: 1 }, uCol: { value: new THREE.Color('#4fb4e8') } },
      }),
    [pipe.id, len],
  )
  useEffect(
    () => () => {
      geo.dispose()
      mat.dispose()
    },
    [geo, mat],
  )
  const ref = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const flow = usePlay.getState().snap?.flows[pipe.id] ?? 0
    m.visible = flow > 1e-4
    if (!m.visible) return
    // metres per second: slow trickle to a brisk run, never so fast the eye can't follow
    const v = clamp(0.12 + 0.55 * Math.sqrt(flow), 0.15, 1.9)
    mat.uniforms.uPhase.value += (v * fx.dt) / 0.45
    mat.uniforms.uSpeed.value = clamp(v / 0.8, 0.3, 1)
  })
  return <mesh ref={ref} geometry={geo} material={mat} raycast={noRay} frustumCulled={false} />
}

/** a drop forming and falling at every dripper, with a little splash where it lands */
function Drips({ curve, len, pipeId, spacing, r }: { curve: THREE.CatmullRomCurve3; len: number; pipeId: string; spacing: number; r: number }) {
  const drops = useRef<THREE.InstancedMesh>(null)
  const rings = useRef<THREE.InstancedMesh>(null)
  const pts = useMemo(() => {
    const n = Math.min(400, Math.max(1, Math.floor(len / spacing)))
    return Array.from({ length: n }, (_, i) => curve.getPointAt((i + 0.5) / n))
  }, [curve, len, spacing])
  const H = 0.07
  useFrame(() => {
    const d = drops.current
    const g = rings.current
    if (!d || !g) return
    const flow = usePlay.getState().snap?.flows[pipeId] ?? 0
    d.visible = g.visible = flow > 1e-4
    if (!d.visible) return
    const rate = clamp(0.7 + Math.sqrt(flow) * 1.5, 0.7, 3)
    const t = fx.t
    pts.forEach((p, i) => {
      const ph = frac(t * rate * (0.8 + 0.4 * hash(i)) + hash(i, 3))
      // a drop swells at the emitter for the first half, then falls
      const fall = smooth(0.5, 1, ph)
      const y = p.y - r * 0.2 - fall * fall * (H + p.y - r * 0.2)
      const s = ph < 0.5 ? smooth(0, 0.5, ph) * 0.9 + 0.1 : 1 - fall * 0.3
      dummy.position.set(p.x, Math.max(0.004, y), p.z)
      dummy.scale.set(s, s * (ph < 0.5 ? 1 : 1.5), s)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      d.setMatrixAt(i, dummy.matrix)
      // splash ring after landing
      const sp = clamp((ph - 0.93) / 0.07)
      dummy.position.set(p.x, 0.006, p.z)
      dummy.scale.setScalar(sp > 0 ? 0.3 + sp * 1.4 : 0.0001)
      dummy.rotation.set(-Math.PI / 2, 0, 0)
      dummy.updateMatrix()
      g.setMatrixAt(i, dummy.matrix)
    })
    d.instanceMatrix.needsUpdate = true
    g.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <instancedMesh ref={drops} args={[undefined, undefined, pts.length]} frustumCulled={false} raycast={noRay}>
        <sphereGeometry args={[0.0075, 8, 6]} />
        <meshBasicMaterial color="#7fd6ff" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[undefined, undefined, pts.length]} frustumCulled={false} raycast={noRay}>
        <ringGeometry args={[0.012, 0.016, 14]} />
        <meshBasicMaterial color="#bfeaff" toneMapped={false} transparent opacity={0.8} depthWrite={false} />
      </instancedMesh>
    </>
  )
}

/** water thrown out of an open end: a hose sputtering, or a sprinkler spraying round */
function Spout({ at, dir, kind, pipeId }: { at: THREE.Vector3; dir: THREE.Vector3; kind: 'hose' | 'sprinkler'; pipeId: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const particles = useQuality((s) => QUALITY[s.tier].particles)
  const N = Math.max(8, Math.round((kind === 'sprinkler' ? 90 : 46) * scaleOf(particles)))
  const base = useMemo(() => Math.atan2(dir.x, dir.z), [dir])
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const flow = usePlay.getState().snap?.flows[pipeId] ?? 0
    m.visible = flow > 1e-4
    if (!m.visible) return
    const t = fx.t
    const q = Math.sqrt(flow)
    for (let i = 0; i < N; i++) {
      const sprinkler = kind === 'sprinkler'
      const life = sprinkler ? 0.85 : 0.6
      const ph = frac(t / life + hash(i, 1))
      const tt = ph * life
      const az = sprinkler ? hash(i, 2) * Math.PI * 2 + t * 0.6 : base + (hash(i, 2) - 0.5) * 0.5
      const el = sprinkler ? 0.75 + hash(i, 4) * 0.35 : 0.28 + hash(i, 4) * 0.3
      const sp = sprinkler ? 2.3 + hash(i, 5) * 0.7 : 1.3 + Math.min(1.2, q * 0.5) * (0.7 + 0.6 * hash(i, 5))
      const g = sprinkler ? 5 : 6
      const x = Math.sin(az) * Math.cos(el) * sp * tt
      const z = Math.cos(az) * Math.cos(el) * sp * tt
      const y = Math.sin(el) * sp * tt - 0.5 * g * tt * tt
      const s = sprinkler || Math.sin(t * 14 + i) > -0.6 ? 1 : 0.0001
      dummy.position.set(at.x + x, Math.max(0.004, at.y + (sprinkler ? 0.11 : 0) + y), at.z + z)
      dummy.scale.setScalar(s)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} frustumCulled={false} raycast={noRay}>
      <sphereGeometry args={[0.009, 6, 5]} />
      <meshBasicMaterial color="#a8e4ff" toneMapped={false} />
    </instancedMesh>
  )
}

function FlowingPipe({ pipe }: { pipe: Pipe }) {
  const type = getPipeType(pipe.kind)
  const c = useMemo(() => (type ? pipeCurve(pipe, type) : undefined), [pipe, type])
  if (!type || !c) return null
  const end = c.curve.getPointAt(1)
  const tan = c.curve.getTangentAt(1).normalize()
  return (
    <group>
      <Flow pipe={pipe} curve={c.curve} len={c.len} r={c.r} />
      {type.kind === 'drip' && type.emitterSpacingM && <Drips curve={c.curve} len={c.len} pipeId={pipe.id} spacing={type.emitterSpacingM} r={c.r} />}
      {type.kind === 'drip' && !type.emitterSpacingM && <Drips curve={new THREE.CatmullRomCurve3([end.clone().add(new THREE.Vector3(0, 0.03, 0)), end.clone().add(new THREE.Vector3(0.001, 0.03, 0))])} len={0.001} pipeId={pipe.id} spacing={0.0005} r={c.r} />}
      {type.kind === 'hose' && <Spout at={end} dir={tan} kind="hose" pipeId={pipe.id} />}
      {type.kind === 'sprinkler' && <Spout at={end} dir={tan} kind="sprinkler" pipeId={pipe.id} />}
    </group>
  )
}

/** water moving in every pipe that carries some */
export function PipeFx({ g }: { g: Garden }) {
  // only the list of flowing pipes is React state; the motion itself is in useFrame
  const key = usePlay((s) => (s.snap ? g.pipes.filter((p) => (s.snap?.flows[p.id] ?? 0) > 1e-4).map((p) => p.id).join(',') : ''))
  const ids = key ? key.split(',') : []
  return (
    <group>
      {ids.map((id) => {
        const p = g.pipes.find((x) => x.id === id)
        return p ? <FlowingPipe key={id} pipe={p} /> : null
      })}
    </group>
  )
}

/* ------------------------------------------------------------------ soil, puddles, tanks */

const PALE = new THREE.Color('#e3d2b1')
const DARK = new THREE.Color('#2f1e12')
const tmpC = new THREE.Color()

/** a skin over the soil that goes from dry, pale and dusty to wet, dark and glossy as it takes water */
export function SoilFx({ id, w, d, y, round }: { id: string; w: number; d: number; y: number; round?: boolean }) {
  const mat = useRef<THREE.MeshStandardMaterial>(null)
  const cur = useRef(-1)
  useFrame((_, dt) => {
    const m = mat.current
    const s = stateOf(id)
    if (!m) return
    if (!s || s.moisture === undefined) {
      m.opacity = 0
      return
    }
    cur.current = cur.current < 0 ? s.moisture : damp(cur.current, s.moisture, 3, dt)
    const k = smooth(8, 70, cur.current)
    m.color.copy(tmpC.copy(PALE).lerp(DARK, k))
    m.opacity = lerp(0.3, 0.68, k)
    m.roughness = lerp(0.95, 0.22, k)
  })
  return (
    <mesh position={[0, y, 0]} rotation-x={-Math.PI / 2} raycast={noRay} renderOrder={1}>
      {round ? <circleGeometry args={[w / 2, 28]} /> : <planeGeometry args={[w, d]} />}
      <meshStandardMaterial ref={mat} transparent opacity={0} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} envMapIntensity={1.4} />
    </mesh>
  )
}

/** a shallow puddle on the ground that grows when a bed or tank overflows */
export function PuddleFx({ id, w, d, lift }: { id: string; w: number; d: number; lift: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useRef<THREE.MeshPhysicalMaterial>(null)
  const puddleMat = useMemo(() => {
    const m = makeWaterMaterial({ color: '#4d6f86', opacity: 0.5, ripple: 0.5 })
    m.polygonOffset = true
    m.polygonOffsetFactor = -3
    m.polygonOffsetUnits = -3
    return m
  }, [])
  useEffect(() => () => puddleMat.dispose(), [puddleMat])
  const cur = useRef(0)
  const base = Math.max(w, d) / 2
  useFrame((_, dt) => {
    const m = ref.current
    if (!m || !mat.current) return
    const l = stateOf(id)?.puddleL ?? 0
    cur.current = damp(cur.current, l, 2, dt)
    const show = cur.current > 0.05
    m.visible = show
    if (!show) return
    const r = base + 0.05 + 0.11 * Math.sqrt(cur.current)
    m.scale.set(r, r, 1)
    mat.current.opacity = clamp(0.25 + cur.current * 0.2, 0, 0.7)
  })
  return (
    <mesh ref={ref} position-y={0.007 - lift} rotation-x={-Math.PI / 2} raycast={noRay} renderOrder={1} visible={false}>
      <circleGeometry args={[1, 36]} />
      <primitive object={puddleMat} ref={mat} attach="material" />
    </mesh>
  )
}

/** the water inside a tank, barrel or bucket, rising and falling with `level`, tinted by what is dissolved in it */
export function TankWater({ id, thing, w, d, h }: { id: string; thing: string; w: number; d: number; h: number }) {
  const ref = useRef<THREE.Group>(null)
  const cur = useRef(-1)
  const H = h * 0.94
  const y0 = h * 0.02
  const mat = useMemo(() => makeWaterMaterial({ opacity: 0.66 }), [])
  const ec = useRef(0)
  useEffect(() => () => mat.dispose(), [mat])
  useFrame((_, dt) => {
    const m = ref.current
    if (!m) return
    const st = stateOf(id)
    const lv = st?.level
    if (lv === undefined) {
      m.visible = false
      return
    }
    cur.current = cur.current < 0 ? lv : damp(cur.current, lv, 4, dt)
    m.visible = cur.current > 0.004
    m.scale.y = Math.max(0.001, cur.current)
    ec.current = damp(ec.current, st?.ec ?? 0, 1.5, dt)
    const murk = /algae|slime|rot|murk|green/i.test(st?.problem ?? st?.note ?? '') ? 0.7 : 0
    waterTint(mat.color, ec.current, murk)
  })
  const round = thing !== 'tank'
  const rt = w * (thing === 'dwc-bucket' ? 0.42 : 0.45)
  const rb = w * (thing === 'dwc-bucket' ? 0.38 : 0.45)
  return (
    <group ref={ref} position-y={y0}>
      <mesh position-y={H / 2} raycast={noRay} renderOrder={2} material={mat}>
        {round ? <cylinderGeometry args={[rt, rb, H, 32]} /> : <boxGeometry args={[w * 0.94, H, d * 0.94]} />}
      </mesh>
      {/* the bright rim where the surface meets the wall */}
      <mesh position-y={H + 0.001} rotation-x={-Math.PI / 2} raycast={noRay} renderOrder={3}>
        {round ? <ringGeometry args={[rt * 0.97, rt, 32]} /> : <ringGeometry args={[Math.min(w, d) * 0.45, Math.min(w, d) * 0.47, 4, 1, Math.PI / 4, Math.PI * 2]} />}
        <meshBasicMaterial color="#e8f6ff" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

/* ------------------------------------------------------------------ plants */

const tinted: THREE.MeshStandardMaterial[] = []
/** shared plant materials: 0 = healthy ... 6 = wilted, 7 = dead (so a whole farm uses eight) */
function plantMat(bucket: number): THREE.MeshStandardMaterial {
  let m = tinted[bucket]
  if (!m) {
    m = addWind(plantMaterial().clone())
    const t = bucket / 6
    if (bucket >= 7) {
      m.color.set('#5a4630')
      m.emissive.set('#241608')
      m.emissiveIntensity = 0.6
      m.roughness = 1
    } else {
      m.color.copy(new THREE.Color('#ffffff').lerp(new THREE.Color('#a39650'), t))
      m.emissive.set('#6a4a14')
      m.emissiveIntensity = t * 0.55
    }
    tinted[bucket] = m
  }
  return m
}

/** a plant that follows the simulation: grows, droops, turns brown */
export function LivePlant({ id, plantId, children }: { id: string; plantId: string; children: ReactNode }) {
  const grp = useRef<THREE.Group>(null)
  const cur = useRef({ g: -1, w: 0, dead: 0 })
  const bucket = useRef(-1)
  const tree = (() => {
    const c = getPlant(plantId)?.category
    return c === 'tree' || c === 'tree-fruit'
  })()
  const sign = hash(hashStr(id)) < 0.5 ? -1 : 1
  const turn = hash(hashStr(id), 2) * 0.8 - 0.4
  useFrame((_, dt) => {
    const o = grp.current
    const s = stateOf(id)
    if (!o || !s) return
    const c = cur.current
    const gt = s.growth ?? 1
    c.g = c.g < 0 ? gt : damp(c.g, gt, 2.5, dt)
    c.w = damp(c.w, s.dead ? 1 : (s.wilt ?? 0), 2.5, dt)
    c.dead = damp(c.dead, s.dead ? 1 : 0, 2, dt)
    const sc = growthScale(c.g)
    const droop = tree ? 0.15 : 1
    o.scale.set(sc * (1 + 0.06 * c.w * droop), sc * (1 - (0.3 * c.w + 0.15 * c.dead) * droop), sc * (1 + 0.06 * c.w * droop))
    o.rotation.set(sign * c.w * 0.22 * droop + c.dead * 0.2 * sign * droop, turn, -sign * c.w * 0.3 * droop)
    if (!tree) {
      const b = s.dead ? 7 : Math.round(clamp(c.w) * 6)
      if (b !== bucket.current) {
        const mesh = o.children[0] as THREE.Mesh | undefined
        if (mesh?.isMesh) {
          mesh.material = b === 0 ? plantMaterial() : plantMat(b)
          bucket.current = b
        }
      }
    }
  })
  return <group ref={grp}>{children}</group>
}

/* ------------------------------------------------------------------ smart parts: LEDs, hum, glow */

let glowTex: THREE.Texture | undefined
function glow() {
  if (!glowTex && typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const x = c.getContext('2d') as CanvasRenderingContext2D
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    gr.addColorStop(0, 'rgba(255,255,255,1)')
    gr.addColorStop(0.25, 'rgba(255,255,255,0.65)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = gr
    x.fillRect(0, 0, 64, 64)
    glowTex = new THREE.CanvasTexture(c)
  }
  return glowTex
}

/** a status light: a tiny LED plus a soft halo that keeps its size on screen so it shows from far away */
function Beacon({ at, mat, halo = 0.014, color }: { at: [number, number, number]; mat: React.RefObject<THREE.MeshBasicMaterial | null>; halo?: number; color: string }) {
  const sprite = useRef<THREE.Sprite>(null)
  return (
    <group position={at}>
      <mesh raycast={noRay}>
        <sphereGeometry args={[0.0035, 10, 8]} />
        <meshBasicMaterial ref={mat} color={color} toneMapped={false} />
      </mesh>
      <sprite ref={sprite} scale={[halo, halo, 1]} raycast={noRay} renderOrder={30}>
        <spriteMaterial map={glow()} color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation={false} toneMapped={false} opacity={0} />
      </sprite>
    </group>
  )
}

const GREEN = new THREE.Color('#41ff72')
const OFF = new THREE.Color('#1c2a20')
const RED = new THREE.Color('#ff3b2f')
const WARM = new THREE.Color('#fff0c4')

type FxKind = 'pump' | 'valve' | 'relay' | 'psu' | 'light' | 'board' | undefined
function fxKind(thing: string): FxKind {
  switch (thing) {
    case 'pump-submersible':
    case 'pump-inline':
    case 'pump-air':
      return 'pump'
    case 'valve-solenoid':
      return 'valve'
    case 'relay-1ch':
    case 'mosfet-driver':
      return 'relay'
    case 'psu-12v':
    case 'buck-5v':
      return 'psu'
    case 'light-bar':
      return 'light'
  }
  return getSmart(thing)?.isBoard ? 'board' : undefined
}

function LightRig({ id, w, real }: { id: string; w: number; real: boolean }) {
  const spot = useRef<THREE.SpotLight>(null)
  const target = useRef<THREE.Object3D>(null)
  const face = useRef<THREE.MeshBasicMaterial>(null)
  const cone = useRef<THREE.MeshBasicMaterial>(null)
  const on = useRef(0)
  useLayoutEffect(() => {
    if (spot.current && target.current) spot.current.target = target.current
  }, [real])
  const L = 1.1
  const ang = 0.95
  useFrame((_, dt) => {
    const s = stateOf(id)
    const want = s?.on && !s.burnt ? clamp(s.duty ?? 1) : 0
    on.current = damp(on.current, want, 12, dt)
    const k = on.current
    const pp = clamp((s?.ppfd ?? 300) / 450, 0.35, 1.6)
    if (face.current) face.current.color.copy(tmpC.set('#272a2d').lerp(WARM, k))
    if (cone.current) cone.current.opacity = 0.09 * k * Math.min(1, pp)
    if (spot.current) {
      spot.current.visible = k > 0.02
      spot.current.intensity = 7 * pp * k
    }
  })
  return (
    <group>
      {/* the LED face: dark until it is on, then bright */}
      <mesh position-y={-0.0004} rotation-x={Math.PI / 2} raycast={noRay}>
        <planeGeometry args={[w - 0.012, 0.046]} />
        <meshBasicMaterial ref={face} color="#272a2d" toneMapped={false} />
      </mesh>
      {/* a soft cone of light you can see in the air */}
      <mesh position-y={-L / 2} raycast={noRay} renderOrder={3}>
        <coneGeometry args={[Math.tan(ang) * L, L, 28, 1, true]} />
        <meshBasicMaterial ref={cone} color="#ffe9b0" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {real && (
        <>
          <spotLight ref={spot} position={[0, -0.01, 0]} angle={ang} penumbra={0.9} distance={5} decay={1.6} color="#ffe6c0" intensity={0} />
          <object3D ref={target} position={[0, -1, 0]} />
        </>
      )}
    </group>
  )
}

/** wraps a smart part's model: it hums when it runs, and its lights show what it is doing */
export function SmartLive({ id, thing, real, children }: { id: string; thing: string; real?: boolean; children: ReactNode }) {
  const sm = getSmart(thing)
  const kind = fxKind(thing)
  const grp = useRef<THREE.Group>(null)
  const led = useRef<THREE.MeshBasicMaterial>(null)
  const led2 = useRef<THREE.MeshBasicMaterial>(null)
  const on = useRef(0)
  const halo = useRef<THREE.Group>(null)
  const size = sm?.size ?? { w: 0.05, d: 0.03, h: 0.03 }
  useFrame(({ clock }, dt) => {
    const s = stateOf(id)
    if (!kind) return
    const burnt = !!s?.burnt
    const lit = kind === 'board' ? !!s?.powered : kind === 'psu' ? (s?.amps ?? 0) > 0 || !!s?.on : !!s?.on
    on.current = damp(on.current, lit && !burnt ? 1 : 0, 14, dt)
    const t = clock.elapsedTime
    const o = grp.current
    if (o && kind === 'pump') {
      const a = on.current * (s?.duty ?? 1) * 0.0007
      o.position.set(Math.sin(t * 97) * a, Math.sin(t * 131) * a * 0.6, Math.cos(t * 83) * a)
    }
    let base = on.current
    let col: THREE.Color = GREEN
    if (burnt) {
      col = RED
      base = 0.5 + 0.5 * Math.sin(t * 8)
    } else if (kind === 'board') base = on.current * (0.55 + 0.45 * (Math.sin(t * 6.3) > 0 ? 1 : 0.2))
    if (led.current) led.current.color.copy(tmpC.copy(OFF).lerp(col, base))
    const sprite = halo.current?.children[0]?.children[1] as THREE.Sprite | undefined
    if (sprite) (sprite.material as THREE.SpriteMaterial).opacity = base * 0.9
    if (led2.current && kind === 'board') {
      // pin LEDs: one amber light per pin the board is driving; they blink while it is switching them
      const pins = Object.values(s?.pins ?? {}).filter((v) => v > 0.01).length
      const blink = pins > 0 && Math.sin(t * 5) > -0.2 ? 1 : pins > 0 ? 0.35 : 0
      led2.current.color.copy(tmpC.set('#2a2314').lerp(new THREE.Color('#ffb52e'), blink * on.current))
    }
  })
  if (!kind) return <>{children}</>
  const top = size.h + 0.004
  const pos: [number, number, number] =
    kind === 'pump' ? [size.w * 0.12, top, 0] : kind === 'valve' ? [0, 0.09, 0] : kind === 'light' ? [0, 0.04, 0] : kind === 'board' ? [-size.w * 0.38, Math.max(0.006, size.h * 0.4), size.d * 0.3] : [size.w * 0.3, top, size.d * 0.3]
  return (
    <group>
      <group ref={grp}>{children}</group>
      {kind === 'light' ? (
        <LightRig id={id} w={size.w} real={!!real} />
      ) : (
        <group ref={halo}>
          <Beacon at={pos} mat={led} color="#41ff72" halo={kind === 'board' ? 0.012 : 0.016} />
        </group>
      )}
      {kind === 'board' && (
        <mesh position={[size.w * 0.38, Math.max(0.006, size.h * 0.4), size.d * 0.3]} raycast={noRay}>
          <sphereGeometry args={[0.0028, 8, 6]} />
          <meshBasicMaterial ref={led2} color="#2a2314" toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

/* ------------------------------------------------------------------ sun, sky, rain */

const SUN_LOW = new THREE.Color('#ff9a55')
const SUN_HIGH = new THREE.Color('#FFF4E0')
const DAY_FOG = new THREE.Color('#d4dde2')
const NIGHT_FOG = new THREE.Color('#16223a')

/** the real sun for the simulated moment, a moon at night, a darker sky and fog */
export function SimSun({ g }: { g: Garden }) {
  const scene = useThree((s) => s.scene)
  const sun = useRef<THREE.DirectionalLight>(null)
  const moon = useRef<THREE.DirectionalLight>(null)
  const hemi = useRef<THREE.HemisphereLight>(null)
  const R = Math.max(g.size.w, g.size.d) * 1.5 + 10
  const half = Math.max(g.size.w, g.size.d) * 0.75 + 3
  const cur = useRef({ day: -1, cloud: 0 })
  useEffect(() => {
    const l = sun.current
    if (!l) return
    l.shadow.camera.left = -half
    l.shadow.camera.right = half
    l.shadow.camera.top = half
    l.shadow.camera.bottom = -half
    l.shadow.camera.near = 0.5
    l.shadow.camera.far = R * 3
    l.shadow.camera.updateProjectionMatrix()
  }, [half, R])
  useEffect(
    () => () => {
      scene.environmentIntensity = 0.7
      scene.backgroundIntensity = 1
      if (scene.fog) (scene.fog as THREE.Fog).color.copy(DAY_FOG)
    },
    [scene],
  )
  useFrame((_, dt) => {
    const snap = usePlay.getState().snap
    const w = snap?.weather
    if (!w || !sun.current) return
    const c = cur.current
    // at several game hours a second the sun would strobe: hold a bright afternoon instead
    const fast = (snap?.speed ?? 0) >= 21600
    const elev = fast ? 50 : w.sunElevation
    const day = smooth(-3, 14, elev)
    c.day = c.day < 0 ? day : damp(c.day, day, 6, dt)
    c.cloud = damp(c.cloud, w.cloud, 2, dt)
    const el = (Math.max(elev, 3) * Math.PI) / 180
    const az = ((fast ? 150 : w.sunAzimuth) * Math.PI) / 180
    sun.current.position.set(Math.sin(az) * Math.cos(el) * R, Math.sin(el) * R, -Math.cos(az) * Math.cos(el) * R)
    sun.current.intensity = 2.6 * c.day * (1 - 0.7 * c.cloud)
    sun.current.color.copy(SUN_LOW).lerp(SUN_HIGH, smooth(2, 18, elev))
    const dim = 0.2 + 0.8 * c.day * (1 - 0.4 * c.cloud)
    scene.environmentIntensity = 0.7 * dim
    scene.backgroundIntensity = 0.12 + 0.88 * dim
    if (scene.fog) (scene.fog as THREE.Fog).color.copy(tmpC.copy(NIGHT_FOG).lerp(DAY_FOG, dim))
    if (moon.current) {
      moon.current.intensity = 1.2 * (1 - c.day)
      moon.current.position.set(-R * 0.4, R * 0.8, R * 0.3)
    }
    if (hemi.current) hemi.current.intensity = 0.3 + 0.2 * c.day
  })
  return (
    <>
      <directionalLight ref={sun} intensity={2.6} color="#FFF4E0" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02} />
      <directionalLight ref={moon} intensity={0} color="#8fa8ff" />
      <hemisphereLight ref={hemi} args={['#DDEBFF', '#5A4A3A', 0.35]} />
    </>
  )
}

/** rain falling over the plot while it rains */
export function Rain({ g }: { g: Garden }) {
  const particles = useQuality((s) => QUALITY[s.tier].particles)
  const MAX = Math.max(120, Math.round((typeof window !== 'undefined' && window.innerWidth < 768 ? 700 : 1800) * scaleOf(particles)))
  const cam = useThree((s) => s.camera)
  const lines = useRef<THREE.LineSegments>(null)
  const geo = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 6), 3))
    return geo
  }, [MAX])
  const drops = useMemo(() => Array.from({ length: MAX }, (_, i) => ({ x: hash(i, 1), z: hash(i, 2), y: hash(i, 3), v: 9 + hash(i, 4) * 4 })), [MAX])
  const W = g.size.w + 8
  const D = g.size.d + 8
  const cur = useRef(0)
  useFrame((_, dt) => {
    const l = lines.current
    const w = usePlay.getState().snap?.weather
    if (!l) return
    const rate = w ? clamp(w.rainMmH / 6) : 0
    cur.current = damp(cur.current, rate, 3, dt)
    const n = Math.floor(MAX * (0.12 + 0.88 * cur.current))
    l.visible = cur.current > 0.01 && !!w && w.rainMmH > 0.02
    if (!l.visible) return
    const p = geo.attributes.position as THREE.BufferAttribute
    const wind = ((w?.windKmh ?? 0) / 40) * 0.12
    const top = 7
    for (let i = 0; i < n; i++) {
      const d = drops[i] as (typeof drops)[number]
      d.y -= (d.v * Math.min(fx.dt, 0.05)) / top
      if (d.y < 0) d.y += 1
      const x = (d.x - 0.5) * W
      const y = d.y * top
      const z = (d.z - 0.5) * D
      p.setXYZ(i * 2, x, y, z)
      p.setXYZ(i * 2 + 1, x + wind * 0.4, y + 0.4, z)
    }
    geo.setDrawRange(0, n * 2)
    p.needsUpdate = true
  })
  void cam
  return (
    <lineSegments ref={lines} geometry={geo} frustumCulled={false} raycast={noRay} visible={false}>
      <lineBasicMaterial color="#cfe4ff" transparent opacity={0.5} depthWrite={false} />
    </lineSegments>
  )
}

/* ------------------------------------------------------------------ camera: fly to an item */

/** when someone taps an event in the feed, glide the camera over to the item it is about */
export function FlyTo({ g }: { g: Garden }) {
  const fly = usePlay((s) => s.fly)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null
  const el = useThree((s) => s.gl.domElement)
  const anim = useRef<{ t: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3 } | null>(null)
  useEffect(() => {
    if (!fly || !controls || !(camera instanceof THREE.PerspectiveCamera)) return
    const garden = useGarden.getState().garden ?? g
    const it = garden.items.find((i) => i.id === fly.id)
    if (!it) return
    const w = worldPos(garden, it)
    const parent = it.parent ? garden.items.find((p) => p.id === it.parent) : undefined
    const sz = sizeOf(parent ?? it)
    const small = !!getSmart(it.thing) || it.thing === 'plant'
    const y = (it.y ?? 0) + (parent ? plantSurface(parent) * 0.7 : sz.h * 0.5)
    const center = new THREE.Vector3(w.x, y, w.z)
    const dist = small ? clamp(Math.max(sz.w, sz.d) * 1.8 + 0.9, 1.1, 3.2) : clamp(Math.max(sz.w, sz.d) * 1.7 + 1.8, 2.4, 7)
    const dir = camera.position.clone().sub(controls.target)
    if (dir.lengthSq() < 1e-6) dir.set(0.4, 0.6, 1)
    dir.normalize()
    dir.y = Math.max(dir.y, 0.35)
    dir.normalize()
    anim.current = { t: 0, fromT: controls.target.clone(), toT: center, fromP: camera.position.clone(), toP: center.clone().addScaledVector(dir, dist) }
  }, [fly, g, camera, controls])
  useEffect(() => {
    const stop = () => {
      anim.current = null
    }
    el.addEventListener('pointerdown', stop)
    el.addEventListener('wheel', stop, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', stop)
      el.removeEventListener('wheel', stop)
    }
  }, [el])
  useFrame((_, dt) => {
    const a = anim.current
    if (!a || !controls) return
    a.t = Math.min(1, a.t + dt / 0.9)
    const k = 1 - (1 - a.t) ** 3
    controls.target.lerpVectors(a.fromT, a.toT, k)
    camera.position.lerpVectors(a.fromP, a.toP, k)
    controls.update()
    if (a.t >= 1) anim.current = null
  })
  return null
}

/** the scene-wide effects (everything that is not attached to one item) */
export function SimFx({ g }: { g: Garden }) {
  return (
    <>
      <FxClock />
      <PipeFx g={g} />
      <Rain g={g} />
      <FlyTo g={g} />
    </>
  )
}

/** does this thing hold soil that can get wet? */
export const SOIL_THINGS = new Set(['pot-s', 'pot-m', 'pot-l', 'grow-bag', 'planter', 'raised-bed', 'raised-bed-xl', 'row'])
export const WATER_THINGS = new Set(['tank', 'rain-barrel', 'dwc-bucket'])

/** the per-item layers for one catalog thing (soil skin, puddle, tank water) */
export function ThingFx({ it, w, d, h }: { it: Item; w: number; d: number; h: number }) {
  const round = ['pot-s', 'pot-m', 'pot-l', 'grow-bag'].includes(it.thing)
  const soilY = it.thing === 'row' ? 0.047 : it.thing === 'planter' || it.thing.startsWith('raised') ? h * 0.9 + 0.002 : h * 0.9 + 0.002
  return (
    <>
      {SOIL_THINGS.has(it.thing) && <SoilFx id={it.id} w={round ? w * 0.86 : it.thing === 'row' ? w * 0.92 : w * 0.94} d={it.thing === 'row' ? d * 0.5 : d * 0.94} y={soilY} round={round} />}
      {(SOIL_THINGS.has(it.thing) || WATER_THINGS.has(it.thing)) && !it.parent && <PuddleFx id={it.id} w={w} d={d} lift={it.y ?? 0} />}
      {WATER_THINGS.has(it.thing) && <TankWater id={it.id} thing={it.thing} w={w} d={d} h={h} />}
    </>
  )
}
