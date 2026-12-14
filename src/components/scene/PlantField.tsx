'use client'
/**
 * Every plant in the garden, drawn with one instanced mesh per species.
 *
 * A single row of lettuce can be hundreds of plants and a farm template is thousands: one mesh
 * each is one draw call each, which is what froze the canvas on a big garden. Here the whole
 * garden is a couple of dozen draw calls.
 *
 * Three meshes per species:
 *  - `near`  the real leaves, for plants big enough on screen to show them
 *  - `far`   a 20-triangle blob the size and colour of the plant, for everything smaller
 *  - `pick`  an invisible copy of the stand-in, so a ray costs almost nothing, hits the shape you
 *            can see, and still comes back with the real item id (`userData.itemIds[instanceId]`)
 *
 * "Big enough" is measured in pixels (camera distance × fov, or the 2D zoom) and re-checked a
 * few times a second while the view moves, so it follows the camera, the tier and the device.
 */
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { Plant } from '@/catalog'
import { growthScale } from '@/lib/grow'
import { type CameraLike, type PlantInstance, fullDetail, groupPlants, plantInstances } from '@/lib/plants'
import { usePlay } from '@/lib/play'
import { QUALITY, useQuality } from '@/lib/quality'
import { useGarden } from '@/lib/store'
import type { Garden } from '@/model/garden'
import { NO_SYMPTOMS, symptomsOf, useLook, type Symptoms } from '@/lib/look'
import { instancedShell, plantGeometry, plantMaterial, plantPickMaterial, plantStandIn, symptomAttributes } from './plantGeo'

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const frac = (x: number) => x - Math.floor(x)
const hash = (i: number, s = 0) => frac(Math.sin(i * 12.9898 + s * 78.233) * 43758.5453)
const hashStr = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const damp = (cur: number, to: number, rate: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-rate * dt))

/** how often the level of detail and the matrices are re-decided, in seconds */
const SYNC_EVERY = 0.2

const WHITE = new THREE.Color('#ffffff')
const WILT = new THREE.Color('#a39650')
const DEAD = new THREE.Color('#8a7050')
const tint = new THREE.Color()
const pos = new THREE.Vector3()
const scl = new THREE.Vector3()
const quat = new THREE.Quaternion()
const euler = new THREE.Euler()
const matrix = new THREE.Matrix4()

const SYM_KEYS = ['chlorosis', 'burn', 'spots', 'mould', 'pests', 'purple', 'bolt', 'wilt', 'rot', 'dead', 'young'] as const
const SYM_N = SYM_KEYS.length
const YELLOW = new THREE.Color('#e8de6a')
const BROWN = new THREE.Color('#8a6a3a')
const PALE = new THREE.Color('#dfe3d8')

/** the colour a far-away stand-in blob takes on: a sick field looks sick from the hill too */
function tintFromSymptoms(c: Float32Array, o: number): THREE.Color {
  tint.copy(WHITE)
  tint.lerp(YELLOW, Math.min(1, (c[o] as number) * 0.8))
  tint.lerp(BROWN, Math.min(1, (c[o + 1] as number) * 0.5 + (c[o + 8] as number) * 0.5))
  tint.lerp(PALE, (c[o + 3] as number) * 0.5)
  tint.lerp(WILT, (c[o + 7] as number) * 0.6)
  tint.lerp(DEAD, c[o + 9] as number)
  return tint
}

type Meshes = {
  group: THREE.Group
  near: THREE.InstancedMesh
  far: THREE.InstancedMesh
  pick: THREE.InstancedMesh
  nearIds: string[]
  farIds: string[]
  /** the shader's per-instance symptoms, for the near and the far mesh */
  nearSym: ReturnType<typeof symptomAttributes>
  farSym: ReturnType<typeof symptomAttributes>
}

function makeMeshes(plant: Plant, n: number): Meshes {
  const mat = plantMaterial()
  const nearSym = symptomAttributes(n)
  const farSym = symptomAttributes(n)
  const near = new THREE.InstancedMesh(instancedShell(plantGeometry(plant), nearSym), mat, n)
  const farGeo = plantStandIn(plant)
  const far = new THREE.InstancedMesh(instancedShell(farGeo, farSym), mat, n)
  // picking uses the same stand-in shape that is drawn far away: what you see is what you tap
  const pick = new THREE.InstancedMesh(farGeo, plantPickMaterial(), n)
  for (const m of [near, far]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    m.castShadow = true
    m.receiveShadow = true
    m.frustumCulled = false
    m.raycast = () => {} // the pick proxy answers for plants
  }
  // never drawn (its material is invisible) but always raycastable
  pick.frustumCulled = false
  pick.castShadow = false
  pick.receiveShadow = false
  near.count = 0
  far.count = 0
  pick.count = n
  const nearIds: string[] = []
  const farIds: string[] = []
  const ids = new Array<string>(n)
  near.userData.itemIds = nearIds
  far.userData.itemIds = farIds
  pick.userData.itemIds = ids
  const group = new THREE.Group()
  group.add(near, far, pick)
  return { group, near, far, pick, nearIds, farIds, nearSym, farSym }
}

/** room for `n` plants, in steps: planting or pulling one plant must not rebuild the instanced meshes and their buffers */
const room = (n: number) => Math.max(32, 2 ** Math.ceil(Math.log2(Math.max(1, n))))

function PlantGroup({ plant, plants, live, minPx, cap }: { plant: Plant; plants: PlantInstance[]; live: boolean; minPx: number; cap: number }) {
  const n = plants.length
  const space = room(n)
  const meshes = useMemo(() => makeMeshes(plant, space), [plant, space])

  /** live-simulation state per plant, in draw order */
  const sim = useMemo(
    () => ({ g: new Float32Array(space), w: new Float32Array(space), d: new Float32Array(space), s: new Float32Array(space * SYM_N), init: false, gInit: false, at: -1, key: '', plants: undefined as PlantInstance[] | undefined }),
    [space],
  )
  /** the droop direction and the twist of each plant, so a farm does not wilt in lockstep */
  const quirks = useMemo(
    () =>
      plants.map((p) => {
        const h = hashStr(p.id)
        return { sign: hash(h) < 0.5 ? -1 : 1, turn: hash(h, 2) * 0.8 - 0.4, seed: hash(h, 5) }
      }),
    [plants],
  )

  useEffect(() => {
    // what a ray hits: the pick proxy, whose instance order is the item order
    const ids = meshes.pick.userData.itemIds as string[]
    for (let i = 0; i < n; i++) ids[i] = (plants[i] as PlantInstance).id
    ids.length = n
    meshes.pick.count = n
  }, [meshes, plants, n])

  useEffect(() => {
    // drop the instanced buffers when the group goes (only those: the geometry, materials and the
    // group itself are shared or still referenced, and React may re-run this effect in dev)
    const m = meshes
    return () => {
      m.near.dispose()
      m.far.dispose()
      m.pick.dispose()
    }
  }, [meshes])

  useFrame((state) => {
    const now = state.clock.elapsedTime
    if (now - sim.at < SYNC_EVERY) return
    const dt = sim.at < 0 ? 1 : Math.min(0.5, now - sim.at)
    sim.at = now
    const cam = state.camera
    // the tier's thresholds are in the key too, so a step-down takes effect without moving the camera
    const look = useLook.getState()
    const snapT = live ? Math.floor((usePlay.getState().snap?.time ?? 0) / 20000) : 0
    const key = `${look.rev}|${snapT}|${cam.uuid}|${Math.round(cam.position.x * 8)},${Math.round(cam.position.y * 8)},${Math.round(cam.position.z * 8)}|${Math.round((cam.zoom ?? 1) * 64)}|${Math.round(state.size.height)}|${n}|${live ? 1 : 0}|${minPx}:${cap}`
    // the plants themselves count too: moving or re-planting one changes no count and no camera
    if (key === sim.key && plants === sim.plants) return
    sim.key = key
    sim.plants = plants

    // 1. how many pixels tall is each plant from here (never more than the tier allows)
    const want = fullDetail(plants, cam as unknown as CameraLike, state.size.height, minPx, cap)

    // 2. the instance transforms: fixed while planning, following the simulation while playing
    const snap = live ? usePlay.getState().snap : undefined
    if (!meshes.far.instanceColor) meshes.far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(space * 3).fill(1), 3)
    const nearMatrix = meshes.near.instanceMatrix.array as Float32Array
    const farMatrix = meshes.far.instanceMatrix.array as Float32Array
    const pickMatrix = meshes.pick.instanceMatrix.array as Float32Array
    const farColor = (meshes.far.instanceColor?.array as Float32Array | undefined) ?? undefined
    let nc = 0
    let fc = 0
    let color: THREE.Color

    const nA = meshes.nearSym.a.array as Float32Array
    const nB = meshes.nearSym.b.array as Float32Array
    const nC = meshes.nearSym.c.array as Float32Array
    const nD = meshes.nearSym.d.array as Float32Array
    const over = look.over
    const everyone = over['*']

    for (let i = 0; i < n; i++) {
      const p = plants[i] as PlantInstance
      const qk = quirks[i] as { sign: number; turn: number; seed: number }
      let sc = p.scale
      let growth = 1
      const cur = sim.s
      const o = i * SYM_N
      // what this plant should look like now: from the simulation, or an override (the gallery, the console)
      const patch = over[p.id] ?? everyone
      let target: Symptoms = NO_SYMPTOMS
      if (live || patch) {
        const st = live ? snap?.items[p.id] : undefined
        target = symptomsOf(st, patch)
        if (live) {
          const gt = st?.growth ?? 1
          sim.g[i] = sim.gInit ? damp(sim.g[i] as number, gt, 2.5, dt) : gt
          growth = sim.g[i] as number
          sc = growthScale(growth)
        }
      }
      for (let k = 0; k < SYM_N; k++) {
        const to = target[SYM_KEYS[k] as keyof Symptoms]
        cur[o + k] = sim.init ? damp(cur[o + k] as number, to, 2.5, dt) : to
      }
      color = tintFromSymptoms(cur, o)
      pos.set(p.x, p.y, p.z)
      euler.set(0, p.rot + qk.turn, 0, 'YXZ')
      quat.setFromEuler(euler)
      scl.set(sc, sc, sc)
      matrix.compose(pos, quat, scl)
      // the pick proxy keeps every plant, in item order, so a hit maps straight back to an id
      matrix.toArray(pickMatrix, i * 16)
      if (want.has(i)) {
        matrix.toArray(nearMatrix, nc * 16)
        const q = nc * 4
        nA[q] = cur[o] as number
        nA[q + 1] = cur[o + 1] as number
        nA[q + 2] = cur[o + 2] as number
        nA[q + 3] = cur[o + 3] as number
        nB[q] = cur[o + 4] as number
        nB[q + 1] = cur[o + 5] as number
        nB[q + 2] = cur[o + 6] as number
        nB[q + 3] = Math.max(cur[o + 7] as number, cur[o + 9] as number)
        nC[q] = cur[o + 9] as number
        nC[q + 1] = cur[o + 8] as number
        nC[q + 2] = growth
        nC[q + 3] = qk.seed
        nD[q] = cur[o + 10] as number
        nD[q + 1] = p.train ?? 0
        nD[q + 2] = p.prune ?? 0
        meshes.nearIds[nc] = p.id
        nc++
      } else {
        matrix.toArray(farMatrix, fc * 16)
        if (farColor) color.toArray(farColor, fc * 3)
        meshes.farIds[fc] = p.id
        fc++
      }
    }
    sim.init = true
    if (live) sim.gInit = true
    meshes.nearSym.a.needsUpdate = true
    meshes.nearSym.b.needsUpdate = true
    meshes.nearSym.c.needsUpdate = true
    meshes.nearSym.d.needsUpdate = true
    meshes.nearIds.length = nc
    meshes.farIds.length = fc
    meshes.near.count = nc
    meshes.far.count = fc
    meshes.near.instanceMatrix.needsUpdate = true
    meshes.far.instanceMatrix.needsUpdate = true
    meshes.pick.instanceMatrix.needsUpdate = true
    meshes.pick.computeBoundingSphere()
    if (meshes.far.instanceColor) meshes.far.instanceColor.needsUpdate = true
  })

  return <primitive object={meshes.group} />
}

/** every plant in the garden, instanced. Kept out of `ItemNode` so planting never mounts a component per plant. */
export function PlantField({ g }: { g: Garden }) {
  const mode = useGarden((s) => s.growth)
  const dragging = useGarden((s) => s.dragging)
  const live = usePlay((s) => !!s.snap)
  const q = QUALITY[useQuality((s) => s.tier)]
  const skip = useMemo(() => (dragging ? new Set([dragging]) : undefined), [dragging])
  const groups = useMemo(() => groupPlants(plantInstances(g, { mode, skip })), [g, mode, skip])
  return (
    <>
      {groups.map((gr) => (
        <PlantGroup key={gr.plantId} plant={gr.plant} plants={gr.plants} live={live} minPx={q.detailPx} cap={q.detail} />
      ))}
    </>
  )
}
