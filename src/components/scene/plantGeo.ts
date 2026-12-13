/**
 * Procedural plant models. Each plant species gets one merged geometry with vertex
 * colours (one draw call per plant), built from a handful of archetypes by category.
 * Sizes are in metres for a fully grown plant; the renderer scales by growth.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Plant } from '@/catalog'

/** tiny seeded RNG so the same plant always looks the same */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 100000) / 100000
  }
}
const hash = (str: string) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)

/** what a piece of the plant is, so the shader knows how to dress it */
export const PART = { leaf: 0, stem: 1, fruit: 2, bolt: 3 } as const

function paint(g: THREE.BufferGeometry, color: THREE.Color, jitter = 0, r?: () => number) {
  const n = g.attributes.position.count
  const arr = new Float32Array(n * 3)
  const c = color.clone()
  if (jitter && r) c.offsetHSL((r() - 0.5) * jitter * 0.1, (r() - 0.5) * jitter * 0.2, (r() - 0.5) * jitter * 0.2)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return g
}

/** per-vertex facts for the shader: what it is, how old, when it appears while growing, and what it hangs from */
function tag(g: THREE.BufferGeometry, part: number, age: number, order: number, pivot: THREE.Vector3) {
  const n = g.attributes.position.count
  const a = new Float32Array(n * 3)
  const pv = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    a[i * 3] = part
    a[i * 3 + 1] = age
    a[i * 3 + 2] = order
    pv[i * 3] = pivot.x
    pv[i * 3 + 1] = pivot.y
    pv[i * 3 + 2] = pivot.z
  }
  g.setAttribute('aTag', new THREE.BufferAttribute(a, 3))
  g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3))
  return g
}

const KEEP = ['position', 'normal', 'color', 'uv', 'aTag', 'aPivot']
/** keep only the attributes every part shares so merging never fails */
function clean(g: THREE.BufferGeometry) {
  const out = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(out.attributes)) if (!KEEP.includes(k)) out.deleteAttribute(k)
  const n = out.attributes.position.count
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
  if (!out.attributes.aTag) tag(out, PART.stem, 0.5, 0, new THREE.Vector3())
  return out
}

/** smooth pseudo-noise from a few sines, so a seeded plant is always the same shape */
const wob = (a: number, b: number, s: number) => Math.sin(a * 5.1 + s) * Math.cos(b * 4.3 - s * 1.7) * 0.6 + Math.sin(a * 11.7 - b * 7.3 + s * 2.3) * 0.4

/** how the leaf style of the plant being built differs: set by `buildPlant` */
const style = { ruffle: 0, teeth: 0, bubble: 0, seed: 1 }

/** half-width (0..1) along a leaf (t = 0 at the stalk, 1 at the tip) */
function outline(shape: 'oval' | 'blade' | 'round' | 'lobed', t: number): number {
  switch (shape) {
    case 'blade':
      return Math.min(1, t / 0.04 + 0.35) * Math.pow(Math.max(0, 1 - Math.pow(t, 1.7)), 0.6)
    case 'round':
      return Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.85)))) * (t < 0.1 ? 0.7 + t * 3 : 1)
    case 'lobed':
      return Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.8))), 0.75) * (1 + 0.3 * Math.sin(t * Math.PI * 5.5))
    default:
      return Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(t, 0.7))), 0.6)
  }
}

/**
 * A leaf blade: width w, length l, curling down by `curl` along its length. A grid of 6 × 9 points so it can fold along the
 * midrib, arch, ruffle and carry teeth; `uv` is (across -1..1, along 0..1) which is what the shader draws veins and damage from.
 */
function leaf(w: number, l: number, curl: number, shape: 'oval' | 'blade' | 'round' | 'lobed' = 'oval') {
  const NU = 6
  const NV = 9
  const pos: number[] = []
  const uvs: number[] = []
  const seed = style.seed + w * 37 + l * 19
  for (let j = 0; j <= NV; j++) {
    const t = j / NV
    const half = (w / 2) * outline(shape, t)
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * 2 - 1
      let x = u * half
      const edge = Math.abs(u)
      // teeth along the margin
      if (style.teeth && edge > 0.8) x *= 1 + style.teeth * Math.max(0, Math.sin(t * Math.PI * 14 + seed)) * (edge - 0.8) * 5
      const along = t * l
      let up = -curl * t * t * l
      // fold along the midrib, cupping the blade
      up += Math.abs(x) * 0.28
      // frilly margin and puckered blade
      up += style.ruffle * wob(t * 3, u * 3, seed) * edge * edge * w * 0.1
      up += style.bubble * wob(t * 5, u * 4, seed + 3) * (1 - edge) * w * 0.05
      pos.push(x, up, along)
      uvs.push(u, t)
    }
  }
  const idx: number[] = []
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i
      const b = a + 1
      const c = a + NU + 1
      const d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  g.userData.part = PART.leaf
  return g
}

/** place a part: tilt up by `pitch` (rad from horizontal), turn by `yaw`, move to (x,y,z) */
function put(g: THREE.BufferGeometry, x: number, y: number, z: number, yaw: number, pitch: number, scale = 1) {
  const m = new THREE.Matrix4()
    .makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw))
    .multiply(new THREE.Matrix4().makeRotationX(-pitch))
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
  g.applyMatrix4(m)
  g.userData.pivot = [x, y, z]
  return g
}

/** a stem that tapers and bows a little, 6 sides */
function stem(h: number, r: number, from = new THREE.Vector3(), lean = 0, yaw = 0) {
  const g = new THREE.CylinderGeometry(r * 0.7, r, h, 6, 4)
  g.translate(0, h / 2, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h
    p.setX(i, p.getX(i) + Math.sin(t * Math.PI) * h * 0.03)
  }
  g.computeVertexNormals()
  g.applyMatrix4(new THREE.Matrix4().makeRotationZ(lean))
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw))
  g.translate(from.x, from.y, from.z)
  g.userData.part = PART.stem
  g.userData.pivot = [from.x, from.y, from.z]
  return g
}

/** fruit, berry, bulb, flower head: slightly lumpy so no two look machined */
function ball(r: number, x: number, y: number, z: number, squash = 1) {
  const g = new THREE.SphereGeometry(r, 12, 9)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.05 * wob(p.getX(i) / r, p.getZ(i) / r, x * 9 + z * 7)
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k)
  }
  g.scale(1, squash, 1)
  g.computeVertexNormals()
  g.translate(x, y, z)
  g.userData.part = PART.fruit
  g.userData.pivot = [x, y, z]
  return g
}

const GREEN = new THREE.Color('#4E8A3A')
const DARK = new THREE.Color('#2F6A2A')
const STEM = new THREE.Color('#5C7A34')
const WOOD = new THREE.Color('#6B4E36')

/** the flower stalk a bolting plant throws up: lettuce, herbs, brassicas, onions. Hidden by the shader until the plant bolts. */
function addBolt(p: Plant, shape: Shape, add: (g: THREE.BufferGeometry, c: THREE.Color, j?: number) => void, H: number, W: number, r: () => number) {
  if (!['rosette', 'head', 'herb', 'leafy-top', 'spiky', 'carpet'].includes(shape)) return
  const h = Math.max(0.25, H * 1.8)
  const st = stem(h, 0.008)
  st.userData.part = PART.bolt
  add(st, new THREE.Color('#7FA04A'), 0.2)
  const flower = /lettuce|arugula|kale|cabbage|broccoli|cauliflower|bok|mustard/.test(p.id) ? '#F2D24B' : /basil|mint|oregano|thyme|sage|rosemary/.test(p.id) ? '#C9B6E8' : '#F4F0E0'
  for (let k = 0; k < 9; k++) {
    const t = 0.55 + (k / 9) * 0.45
    const a = r() * Math.PI * 2
    const sprig = ball(0.012, Math.cos(a) * 0.025, h * t, Math.sin(a) * 0.025, 0.8)
    sprig.userData.part = PART.bolt
    add(sprig, new THREE.Color(flower), 0.2)
  }
}

/** which archetype a plant uses */
export type Shape =
  | 'rosette'
  | 'head'
  | 'herb'
  | 'spiky'
  | 'staked'
  | 'sprawl'
  | 'tall-grass'
  | 'leafy-top'
  | 'bush'
  | 'flower'
  | 'big-leaf'
  | 'carpet'
  | 'mushroom'
  | 'vine'
  | 'tree'
  | 'palm'

export function shapeOf(p: Plant): Shape {
  const id = p.id
  if (/cabbage|cauliflower|broccoli|lettuce-butterhead/.test(id)) return 'head'
  if (/onion|garlic|leek|chive|rosemary|lavender/.test(id)) return 'spiky'
  if (/banana|pineapple/.test(id)) return 'palm'
  if (/grape|hops|pea-snap/.test(id)) return 'vine'
  switch (p.category) {
    case 'leafy':
    case 'brassica':
      return 'rosette'
    case 'herb':
      return 'herb'
    case 'allium':
      return 'spiky'
    case 'fruiting-veg':
      return 'staked'
    case 'cucurbit':
      return 'sprawl'
    case 'grain':
      return 'tall-grass'
    case 'root':
      return 'leafy-top'
    case 'legume':
    case 'berry':
      return 'bush'
    case 'flower':
      return 'flower'
    case 'houseplant':
    case 'tropical':
      return 'big-leaf'
    case 'microgreen':
      return 'carpet'
    case 'fungus':
      return 'mushroom'
    case 'vine-fruit':
      return 'vine'
    case 'tree-fruit':
    case 'tree':
      return 'tree'
  }
  return 'herb'
}

/** fruit colour per plant (falls back to the catalog colour) */
function fruitColor(p: Plant) {
  const m: Record<string, string> = {
    'tomato-indeterminate': '#D2331F',
    'tomato-cherry': '#E0401F',
    'pepper-sweet': '#E5A11A',
    'chili-pepper': '#C8201A',
    eggplant: '#4A2459',
    okra: '#7DAF3E',
    cucumber: '#3F7D2F',
    zucchini: '#2F6B2A',
    pumpkin: '#E07B22',
    'melon-cantaloupe': '#D9C27A',
    watermelon: '#2E6B2E',
    strawberry: '#D3242B',
    blueberry: '#3B4E9A',
    raspberry: '#C2224B',
    sunflower: '#F2C21B',
    marigold: '#F08A12',
    lavender: '#8E6CC9',
    'corn-sweet': '#E9CF5B',
  }
  for (const k of Object.keys(m)) if (p.id.startsWith(k)) return new THREE.Color(m[k])
  return new THREE.Color(p.color)
}

/**
 * Build the mature plant. Height and spread come from the catalog (heightCm, spacingCm).
 */
export function buildPlant(p: Plant): THREE.BufferGeometry {
  const r = rng(hash(p.id))
  const H = Math.min(3, p.heightCm / 100)
  const W = Math.min(1.6, (p.spacingCm / 100) * 0.9)
  const parts: THREE.BufferGeometry[] = []
  style.seed = hash(p.id) % 97
  style.ruffle = /lettuce|kale|chard|arugula/.test(p.id) ? 0.9 : 0
  style.teeth = /mint|strawberry|tomato|basil|oregano|raspberry|nettle|arugula|spinach/.test(p.id) ? 0.35 : 0
  style.bubble = /basil|spinach|kale|cabbage|tomato|cucumber|squash|zucchini|pumpkin|melon/.test(p.id) ? 0.8 : 0
  let leaves = 0
  const raw: { g: THREE.BufferGeometry; part: number; order: number; py: number }[] = []
  const add = (g: THREE.BufferGeometry, c: THREE.Color, j = 1) => {
    const part = (g.userData.part as number | undefined) ?? PART.stem
    const piv = (g.userData.pivot as number[] | undefined) ?? [0, 0, 0]
    const gg = clean(paint(g, c, j, r))
    // order and age are normalised once every part is known (see below)
    raw.push({ g: gg, part, order: part === PART.leaf ? leaves++ : 0, py: piv[1] as number })
    tag(gg, part, 0, 0, new THREE.Vector3(piv[0], piv[1], piv[2]))
    parts.push(gg)
  }
  const leafC = new THREE.Color(p.category === 'leafy' && /romaine|butterhead|arugula/.test(p.id) ? '#7DB54A' : '#4E8A3A')
  if (/kale|cabbage|broccoli|cauliflower/.test(p.id)) leafC.set('#5E8E7A')
  if (/chard/.test(p.id)) leafC.set('#3E7A30')
  const shape = shapeOf(p)

  switch (shape) {
    case 'rosette':
    case 'head': {
      const n = shape === 'head' ? 20 : 24
      for (let i = 0; i < n; i++) {
        const yaw = (i / n) * Math.PI * 2 + r() * 0.4
        const outer = i % 2 === 0
        const l = W * (outer ? 0.55 : 0.42) * (0.85 + r() * 0.3)
        const pitch = outer ? 0.55 + r() * 0.2 : 0.95 + r() * 0.2
        add(put(leaf(l * 0.7, l, 0.25, /kale/.test(p.id) ? 'lobed' : 'oval'), 0, 0.01, 0, yaw, pitch), leafC)
        if (/chard/.test(p.id)) add(put(stem(l * 0.5, 0.006), 0, 0, 0, yaw, pitch), new THREE.Color('#C8302A'))
      }
      if (shape === 'head') {
        const hc = p.id.includes('cauliflower') ? '#EFE8D2' : p.id.includes('broccoli') ? '#3C6B34' : '#9CC07A'
        add(ball(W * 0.2, 0, H * 0.45, 0, 0.8), new THREE.Color(hc), 0.3)
      }
      break
    }
    case 'herb': {
      const stems = 7
      for (let s = 0; s < stems; s++) {
        const yaw = r() * Math.PI * 2
        const lean = 0.15 + r() * 0.35
        const h = H * (0.7 + r() * 0.3)
        add(stem(h * 0.9, 0.003, undefined, lean, yaw), STEM)
        for (let k = 1; k <= 6; k++) {
          const t = 0.2 + (k / 6) * 0.7
          const x = -Math.sin(lean) * h * t * Math.cos(yaw)
          const z = Math.sin(lean) * h * t * Math.sin(yaw)
          const y = Math.cos(lean) * h * t
          const ls = Math.max(0.04, W * 0.34) * (1.15 - t * 0.55)
          const ya = r() * 6.28
          for (const side of [0, Math.PI]) add(put(leaf(ls * 0.7, ls, 0.2, /basil|mint|oregano/.test(p.id) ? 'oval' : 'blade'), x, y, z, ya + side, 0.3), leafC.clone().offsetHSL(0, 0, (r() - 0.5) * 0.08))
        }
      }
      break
    }
    case 'spiky': {
      const n = /rosemary|lavender/.test(p.id) ? 26 : 10
      for (let i = 0; i < n; i++) {
        const yaw = r() * Math.PI * 2
        const pitch = Math.PI / 2 - (0.05 + r() * 0.3)
        const l = H * (0.6 + r() * 0.4)
        const c = /onion|garlic|leek|chive/.test(p.id) ? new THREE.Color('#5E9A4A') : new THREE.Color('#6E8C64')
        add(put(leaf(/leek/.test(p.id) ? 0.04 : 0.012, l, -0.05, 'blade'), 0, 0, 0, yaw, pitch), c)
        if (/lavender/.test(p.id) && i % 2 === 0) add(ball(0.012, Math.cos(yaw) * 0.05, l * 1.02, Math.sin(yaw) * 0.05, 3), fruitColor(p), 0.3)
      }
      if (/onion|garlic/.test(p.id)) add(ball(W * 0.35, 0, 0.02, 0, 0.8), new THREE.Color(p.id === 'onion' ? '#C9A46A' : '#EDE6D6'), 0.2)
      break
    }
    case 'staked': {
      const pepper = /pepper|chili|eggplant|okra/.test(p.id)
      const nodes = pepper ? 10 : 16
      add(stem(H * 1.05, 0.009, new THREE.Vector3(0.06, 0, 0)), new THREE.Color('#A8865A'), 0)
      add(stem(H, 0.012), STEM)
      for (let k = 0; k < nodes; k++) {
        const t = (k + 1) / (nodes + 1)
        const y = H * (0.08 + t * 0.88)
        const yaw = k * 2.4 + r() * 0.5
        const L = (pepper ? 0.16 : 0.26) * (1.15 - t * 0.5) * Math.max(0.6, W / 0.45)
        // compound leaf: a petiole with leaflets along it
        const pitch = 0.35 - t * 0.2
        add(put(stem(L, 0.003, undefined, Math.PI / 2 - pitch, 0).rotateY(Math.PI / 2), 0, y, 0, yaw, 0), STEM)
        const lf = pepper ? 3 : 5
        for (let j = 0; j < lf; j++) {
          const u = (j + 1) / lf
          const ls = L * (pepper ? 0.6 : 0.5) * (1 - u * 0.25)
          const px = Math.sin(yaw) * L * u
          const pz = Math.cos(yaw) * L * u
          const py = y + Math.sin(pitch) * L * u - u * u * 0.03
          const side = j % 2 === 0 ? 1 : -1
          add(put(leaf(ls * 0.62, ls, 0.2, pepper ? 'oval' : 'lobed'), px, py, pz, yaw + (j === lf - 1 ? 0 : side * 1.1), 0.15 + r() * 0.2), leafC.clone().offsetHSL(0, 0, (r() - 0.5) * 0.08))
        }
        if (k > 2 && k < nodes - 1 && k % 3 === 1) {
          const fr = /tomato-cherry/.test(p.id) ? 0.016 : /chili/.test(p.id) ? 0.012 : /eggplant/.test(p.id) ? 0.04 : /pepper-sweet/.test(p.id) ? 0.035 : 0.032
          const sq = /eggplant|chili|okra/.test(p.id) ? 2.2 : 0.9
          const n = /cherry/.test(p.id) ? 6 : /chili/.test(p.id) ? 4 : 2
          const fy = yaw + Math.PI * 0.8
          for (let f = 0; f < n; f++) {
            const ripe = t < 0.55 ? fruitColor(p) : fruitColor(p).clone().lerp(new THREE.Color('#5E9A3A'), 0.7)
            add(ball(fr, Math.sin(fy) * (0.06 + f * 0.012), y - 0.03 - f * fr * 1.2, Math.cos(fy) * (0.06 + f * 0.012) + (f % 2) * 0.02, sq), ripe, 0.4)
          }
        }
      }
      break
    }
    case 'sprawl': {
      for (let i = 0; i < 9; i++) {
        const yaw = r() * Math.PI * 2
        const d = W * (0.1 + r() * 0.4)
        const l = W * 0.3
        add(put(leaf(l, l, 0.15, 'round'), Math.cos(yaw) * d, 0.08 + r() * 0.1, Math.sin(yaw) * d, yaw, 0.15 + r() * 0.3), DARK)
      }
      const big = /pumpkin|watermelon|melon/.test(p.id)
      for (let f = 0; f < 2; f++) {
        const yaw = r() * Math.PI * 2
        const rr = big ? W * 0.14 : 0.03
        add(ball(rr, Math.cos(yaw) * W * 0.3, rr * 0.8, Math.sin(yaw) * W * 0.3, big ? 0.85 : 1), fruitColor(p), 0.3)
        if (!big) add(put(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8).rotateZ(Math.PI / 2), Math.cos(yaw) * W * 0.25, 0.04, Math.sin(yaw) * W * 0.25, yaw, 0), fruitColor(p), 0.3)
      }
      break
    }
    case 'tall-grass': {
      const n = p.id.includes('corn') ? 10 : 30
      const stalks = p.id.includes('corn') ? 1 : 9
      for (let s = 0; s < stalks; s++) {
        const ox = (r() - 0.5) * W * 0.5
        const oz = (r() - 0.5) * W * 0.5
        if (p.id.includes('corn')) add(stem(H, 0.012, new THREE.Vector3(ox, 0, oz)), STEM)
        for (let i = 0; i < n / stalks + 2; i++) {
          const yaw = r() * Math.PI * 2
          const y = p.id.includes('corn') ? H * (0.1 + r() * 0.7) : 0
          add(put(leaf(p.id.includes('corn') ? 0.05 : 0.01, H * (p.id.includes('corn') ? 0.5 : 0.9), 0.3, 'blade'), ox, y, oz, yaw, p.id.includes('corn') ? 0.6 : 1.2 + r() * 0.3), new THREE.Color(p.id.includes('wheat') || p.id.includes('rice') ? '#B9B152' : '#5E9A3A'))
        }
        if (!p.id.includes('corn')) add(ball(0.008, ox, H * 0.95, oz, 6), new THREE.Color('#D8C26A'), 0.2)
      }
      if (p.id.includes('corn')) add(ball(0.03, 0.03, H * 0.55, 0, 3.5), fruitColor(p), 0.2)
      break
    }
    case 'leafy-top': {
      const n = /carrot/.test(p.id) ? 9 : 7
      for (let i = 0; i < n; i++) {
        const yaw = (i / n) * Math.PI * 2 + r()
        const l = H * (0.7 + r() * 0.3)
        const fern = /carrot/.test(p.id)
        add(put(leaf(fern ? l * 0.35 : l * 0.5, l, 0.25, fern ? 'lobed' : 'oval'), 0, 0, 0, yaw, 0.9 + r() * 0.3), fern ? new THREE.Color('#5C9A3E') : leafC)
        if (/beet/.test(p.id)) add(put(stem(l * 0.4, 0.004), 0, 0, 0, yaw, 0.9), new THREE.Color('#A02848'))
      }
      const rootC = /carrot/.test(p.id) ? '#E07A1F' : /beet/.test(p.id) ? '#7A1F3A' : /radish/.test(p.id) ? '#D2385A' : /sweet-potato/.test(p.id) ? '#B05A3A' : '#C9A46A'
      add(ball(0.025, 0, 0.005, 0, 0.6), new THREE.Color(rootC), 0.2)
      break
    }
    case 'bush': {
      const n = 22
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2
        const rad = W * 0.45 * Math.sqrt(r())
        const y = H * (0.15 + r() * 0.8) * (1 - (rad / W) * 0.6)
        add(put(leaf(W * 0.12, W * 0.18, 0.2, /strawberry/.test(p.id) ? 'round' : 'oval'), Math.cos(a) * rad, y, Math.sin(a) * rad, a, 0.3 + r() * 0.4), leafC.clone().offsetHSL(0, 0, (r() - 0.5) * 0.1))
      }
      if (/blue|rasp|straw/.test(p.id) || p.category === 'legume') {
        for (let f = 0; f < 10; f++) {
          const a = r() * Math.PI * 2
          const rad = W * 0.35 * r()
          if (p.category === 'legume') add(ball(0.006, Math.cos(a) * rad, H * (0.2 + r() * 0.5), Math.sin(a) * rad, 8), new THREE.Color('#5E9A3A'), 0.2)
          else add(ball(/straw/.test(p.id) ? 0.014 : 0.008, Math.cos(a) * rad, H * (0.2 + r() * 0.6), Math.sin(a) * rad), fruitColor(p), 0.3)
        }
      }
      if (/blue|rasp/.test(p.id)) add(stem(H * 0.5, 0.01), WOOD)
      break
    }
    case 'flower': {
      const stems = /sunflower/.test(p.id) ? 1 : /marigold/.test(p.id) ? 6 : 3
      for (let s = 0; s < stems; s++) {
        const yaw = r() * Math.PI * 2
        const lean = stems > 1 ? 0.1 + r() * 0.25 : 0
        const h = H * (0.8 + r() * 0.2)
        add(stem(h, /sunflower/.test(p.id) ? 0.015 : 0.004, undefined, lean, yaw), STEM)
        const tx = -Math.sin(lean) * h * Math.cos(yaw)
        const tz = Math.sin(lean) * h * Math.sin(yaw)
        const ty = Math.cos(lean) * h
        for (let k = 1; k < 5; k++) add(put(leaf(W * 0.15, W * 0.25, 0.2, /cannabis/.test(p.id) ? 'blade' : 'oval'), tx * (k / 5), ty * (k / 5), tz * (k / 5), r() * 6.28, 0.2), leafC)
        const fr = /sunflower/.test(p.id) ? 0.12 : 0.03
        const head = new THREE.CylinderGeometry(fr, fr * 0.6, fr * 0.3, 14)
        add(put(head, tx, ty, tz, 0, /sunflower/.test(p.id) ? 0.5 : 0), fruitColor(p), 0.2)
        if (/sunflower/.test(p.id)) add(put(new THREE.CylinderGeometry(fr * 0.5, fr * 0.5, fr * 0.32, 14), tx, ty + 0.01, tz + 0.01, 0, 0.5), new THREE.Color('#4A2E1A'), 0)
      }
      break
    }
    case 'big-leaf':
    case 'palm': {
      const n = shape === 'palm' ? 9 : 8
      if (shape === 'palm' && p.id.includes('banana')) add(stem(H * 0.5, 0.06), new THREE.Color('#7A8A4A'))
      const base = shape === 'palm' && p.id.includes('banana') ? H * 0.5 : 0.02
      for (let i = 0; i < n; i++) {
        const yaw = (i / n) * Math.PI * 2 + r() * 0.3
        const l = p.id.includes('pineapple') ? H * 0.8 : W * 0.55
        const w = p.id.includes('pineapple') ? 0.04 : p.id.includes('banana') ? l * 0.4 : l * 0.75
        add(put(leaf(w, l, 0.35, p.id.includes('pineapple') ? 'blade' : p.id.includes('monstera') ? 'lobed' : 'round'), 0, base + r() * 0.05, 0, yaw, 0.5 + r() * 0.4), DARK.clone().offsetHSL(0, 0, r() * 0.06))
        if (!p.id.includes('pineapple') && !p.id.includes('banana')) add(put(stem(l * 0.4, 0.004), 0, 0, 0, yaw, 0.8), STEM)
      }
      if (p.id.includes('pineapple')) add(ball(0.06, 0, H * 0.45, 0, 1.4), new THREE.Color('#C9962A'), 0.2)
      break
    }
    case 'carpet': {
      const n = 60
      for (let i = 0; i < n; i++) {
        const x = (r() - 0.5) * W
        const z = (r() - 0.5) * W
        add(put(leaf(0.012, H, 0.1, 'blade'), x, 0, z, r() * 6.28, 1.3), new THREE.Color(p.id.includes('wheat') ? '#6FAE3A' : '#86BE52'))
      }
      break
    }
    case 'mushroom': {
      for (let i = 0; i < 7; i++) {
        const a = r() * Math.PI * 2
        const d = r() * W * 0.25
        const cap = new THREE.SphereGeometry(0.03 + r() * 0.02, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)
        cap.scale(1.4, 0.5, 1)
        add(put(cap, Math.cos(a) * d, 0.06 + r() * 0.06, Math.sin(a) * d, a, 0.2), new THREE.Color('#D8D2C4'), 0.3)
      }
      add(new THREE.BoxGeometry(W * 0.5, 0.12, W * 0.5).translate(0, 0.06, 0), new THREE.Color('#C8B48A'), 0)
      break
    }
    case 'vine': {
      // trellis + climbing leaves
      const tw = W * 0.8
      add(stem(H, 0.012, new THREE.Vector3(-tw / 2, 0, 0)), new THREE.Color('#9C7A52'), 0)
      add(stem(H, 0.012, new THREE.Vector3(tw / 2, 0, 0)), new THREE.Color('#9C7A52'), 0)
      for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.003, 0.003, tw, 4).rotateZ(Math.PI / 2).translate(0, H * (0.25 + k * 0.23), 0), new THREE.Color('#888'), 0)
      for (let i = 0; i < 26; i++) {
        const x = (r() - 0.5) * tw
        const y = H * (0.1 + r() * 0.88)
        add(put(leaf(W * 0.16, W * 0.18, 0.1, p.id.includes('pea') ? 'oval' : 'lobed'), x, y, 0.02, (r() - 0.5) * 1.2, 0.1 + r() * 0.3), leafC.clone().offsetHSL(0, 0, (r() - 0.5) * 0.08))
      }
      if (p.id.includes('grape')) for (let b = 0; b < 3; b++) for (let i = 0; i < 6; i++) add(ball(0.012, (b - 1) * tw * 0.3 + (r() - 0.5) * 0.04, H * 0.5 - i * 0.015, 0.05), new THREE.Color('#4B2A5A'), 0.2)
      break
    }
    case 'tree': {
      // simple stand-in; real trees use ez-tree (see TreeModel)
      add(stem(H * 0.45, 0.04), WOOD, 0)
      for (let i = 0; i < 6; i++) add(ball(W * 0.3, (r() - 0.5) * W * 0.4, H * (0.55 + r() * 0.3), (r() - 0.5) * W * 0.4, 0.8), DARK, 0.6)
      break
    }
  }
  addBolt(p, shape, add, H, W, r)
  for (const e of raw) {
    const t = e.g.attributes.aTag as THREE.BufferAttribute
    const o = e.part === PART.leaf ? e.order / Math.max(1, leaves - 1) : e.part === PART.fruit ? 1 : 0
    // old leaves are the low and the outer ones
    const age = e.part === PART.leaf ? Math.min(1, Math.max(0, 0.55 * (1 - e.py / Math.max(0.05, H)) + 0.45 * (1 - o))) : 0.5
    for (let i = 0; i < t.count; i++) {
      t.setY(i, age)
      t.setZ(i, o)
    }
  }
  const merged = mergeGeometries(parts, false)
  for (const g of parts) g.dispose()
  if (!merged) return new THREE.BoxGeometry(0.1, 0.1, 0.1)
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

const cache = new Map<string, THREE.BufferGeometry>()
export function plantGeometry(p: Plant) {
  let g = cache.get(p.id)
  if (!g) {
    g = buildPlant(p)
    cache.set(p.id, g)
  }
  return g
}

/* ------------------------------------------------------------------ far away */

/** the average colour of a plant's foliage, so the far-away stand-in is the same green */
function meanColor(g: THREE.BufferGeometry): THREE.Color {
  const attr = g.attributes.color
  const out = new THREE.Color(0.25, 0.45, 0.2)
  if (!attr) return out
  let r = 0
  let gr = 0
  let b = 0
  const n = attr.count
  if (!n) return out
  for (let i = 0; i < n; i++) {
    r += attr.getX(i)
    gr += attr.getY(i)
    b += attr.getZ(i)
  }
  return out.setRGB(r / n, gr / n, b / n)
}

const standIns = new Map<string, THREE.BufferGeometry>()
/**
 * What a plant looks like when it is only a dozen pixels tall: one 20-triangle blob the size of
 * the plant, in its foliage colour. Past that size the leaves are smaller than a pixel and all
 * that survives is the silhouette, so this is what keeps a 6,000-plant farm at a few draw calls
 * instead of a few thousand. The pick proxy is the same shape, so what you see is what you tap.
 */
export function plantStandIn(p: Plant): THREE.BufferGeometry {
  let g = standIns.get(p.id)
  if (g) return g
  const full = plantGeometry(p)
  full.computeBoundingBox()
  const bb = full.boundingBox ?? new THREE.Box3(new THREE.Vector3(-0.1, 0, -0.1), new THREE.Vector3(0.1, 0.2, 0.1))
  const w = Math.max(0.04, bb.max.x - bb.min.x)
  const h = Math.max(0.04, bb.max.y - bb.min.y)
  const d = Math.max(0.04, bb.max.z - bb.min.z)
  const blob = new THREE.IcosahedronGeometry(0.5, 0)
  blob.scale(w, h, d)
  blob.translate(0, h / 2, 0)
  g = tag(paint(blob, meanColor(full)), 4, 0.5, 0, new THREE.Vector3())
  g.computeBoundingSphere()
  standIns.set(p.id, g)
  return g
}

/** shared by every plant: the clock and how hard the wind blows (0 calm .. 1 gale), driven by `Ambient` */
export const windUniforms = { uTime: { value: 0 }, uWind: { value: 0.3 } }

/** bend the top of every plant in the wind, each at its own phase, in the vertex shader (no per-frame JS per plant) */
export function addWind<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime
    sh.uniforms.uWind = windUniforms.uWind
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3]);
            float isc = length(vec3(instanceMatrix[0]));
          #else
            vec3 ip = vec3(modelMatrix[3]);
            float isc = 1.0;
          #endif
          float ph = ip.x * 1.7 + ip.z * 1.3;
          float h = max(position.y, 0.0);
          float amp = (0.04 + 0.16 * uWind) * h;
          float gust = 0.6 + 0.4 * sin(uTime * 0.35 + ip.x * 0.2 + ip.z * 0.15);
          transformed.x += (sin(uTime * 1.7 + ph + h * 3.0) * 0.6 + sin(uTime * 0.8 + ph * 0.5) * 0.4) * amp * gust;
          transformed.z += cos(uTime * 1.3 + ph * 1.2 + h * 2.0) * 0.5 * amp * gust;
        }`,
      )
  }
  m.customProgramCacheKey = () => 'wind1'
  return m
}


/**
 * The plant shader. Every plant in the garden shares one material; what is different about one plant (how grown it is,
 * what is wrong with it) arrives as three per-instance vec4s, so a farm with a hundred sick lettuces is still one draw call.
 *
 *   aSymA = chlorosis, burn, spots, mould       aSymB = pests, purple, bolt, wilt       aSymC = dead, rot, growth, seed
 *
 * Per vertex, `aTag` = (part, age 0 young..1 old, order 0..1 in which it grows out) and `aPivot` is what a leaf hangs from.
 * Without instancing (previews, thumbnails) everything is healthy and fully grown.
 */
const LOOK_COMMON = /* glsl */ `
varying vec4 vA; varying vec4 vB; varying vec4 vC; varying vec4 vD; varying vec3 vTag; varying vec2 vLuv;
`
const LOOK_VERT_DECL = /* glsl */ `
attribute vec3 aTag; attribute vec3 aPivot;
#ifdef USE_INSTANCING
attribute vec4 aSymA; attribute vec4 aSymB; attribute vec4 aSymC; attribute vec4 aSymD;
#endif
`
const LOOK_VERT = /* glsl */ `
{
  #ifdef USE_INSTANCING
    vA = aSymA; vB = aSymB; vC = aSymC; vD = aSymD;
    vec3 lkIp = vec3(instanceMatrix[3]);
  #else
    vA = vec4(0.0); vB = vec4(0.0); vC = vec4(0.0, 0.0, 1.0, 0.0); vD = vec4(0.0);
    vec3 lkIp = vec3(modelMatrix[3]);
  #endif
  vTag = aTag; vLuv = uv;
  float lkPart = aTag.x;
  float lkGrow = vC.z;
  float lkBolt = vB.z;
  float lkWilt = max(vB.w, vC.x);
  // grow out: leaves unfold one after another, fruit comes late, the flower stalk only when it bolts
  float lkOn = 1.0;
  if (lkPart < 0.5) lkOn = smoothstep(aTag.z * 0.65, aTag.z * 0.65 + 0.3, lkGrow);
  else if (lkPart > 1.5 && lkPart < 2.5) lkOn = smoothstep(0.6, 0.92, lkGrow);
  if (lkPart < 2.5) {
    transformed = aPivot + (transformed - aPivot) * max(lkOn, 0.0005);
    // a bolting plant stretches: the middle rises and the leaves lift
    transformed.y += lkBolt * 0.35 * transformed.y * (1.0 - aTag.y * 0.5);
  } else if (lkPart < 3.5) {
    transformed.y *= mix(0.1, 1.0, lkBolt);
    transformed *= step(0.04, lkBolt);
  }
  // wilting: leaves hang, the whole plant slumps to one side; dead ones fold
  float lkR = length(transformed.xz);
  float lkSg = fract(sin(dot(lkIp.xz, vec2(12.9898, 78.233))) * 43758.5453) > 0.5 ? 1.0 : -1.0;
  float lkH = min(max(transformed.y, 0.0), 0.7);
  if (lkPart < 0.5) transformed.y -= lkWilt * (0.1 + 1.2 * lkR) * lkR;
  transformed.x += lkSg * lkWilt * lkH * lkH * 0.55;
  transformed.y *= 1.0 - 0.3 * vC.x;
  // training: tied up straight, netted flat, bent out low, or topped (shorter and bushier).
  // Every piece moves rigidly with the point it hangs from (per-vertex would tear tubes apart).
  float lkTr = vD.y;
  if (lkTr > 0.5 && lkPart < 3.5) {
    vec3 lkP = lkPart > 0.5 && lkPart < 1.5 ? transformed : aPivot;
    vec3 lkQ = lkP;
    // outward is a scale of the distance from the stem, so the main stem stays put and branches stay attached
    if (lkTr < 1.5) { lkQ.xz *= 0.8; }
    else if (lkTr < 2.5) { float up = max(lkP.y - 0.4, 0.0); lkQ.y -= up * 0.75; lkQ.xz *= 1.0 + up * 0.9; }
    else if (lkTr < 3.5) { lkQ.xz *= 1.0 + lkP.y * 0.5; lkQ.y *= 0.75; }
    else { lkQ.y *= 0.72; lkQ.xz *= 1.25; }
    transformed += lkQ - lkP;
  }
  // pruning: the old, low leaves come off and the plant opens up
  if (lkPart < 0.5 && vD.z > 0.0 && aTag.y > 1.0 - vD.z * 0.6) transformed = aPivot;
}
`
const LOOK_FRAG_DECL = /* glsl */ `
float lkHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lkNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lkHash(i), lkHash(i + vec2(1.0, 0.0)), f.x), mix(lkHash(i + vec2(0.0, 1.0)), lkHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float lkFbm(vec2 p) { return lkNoise(p) * 0.55 + lkNoise(p * 2.1) * 0.3 + lkNoise(p * 4.3) * 0.15; }
`
const LOOK_FRAG_COLOR = /* glsl */ `
float lkRough = 0.7;
float lkGlow = 0.0;
{
  float part = vTag.x;
  float age = vTag.y;
  vec3 col = diffuseColor.rgb;
  float seed = vC.w * 37.0;
  if (part < 0.5) {
    vec2 q = vLuv;
    float au = abs(q.x);
    float t = q.y;
    vec2 p = vec2(q.x * 2.0 + seed, t * 4.0 + seed * 1.7);
    float n1 = lkNoise(p * 2.0);
    float n2 = lkNoise(p * 7.0);
    // veins: a midrib and slanting side veins
    float mid = 1.0 - smoothstep(0.0, 0.09, au);
    float lat = abs(fract(t * 6.0 - au * 1.6 + 0.5) - 0.5) * 2.0;
    float side = (1.0 - smoothstep(0.0, 0.16, lat)) * smoothstep(0.08, 0.3, au) * (1.0 - au * 0.35) * smoothstep(0.02, 0.1, t) * (1.0 - smoothstep(0.82, 1.0, t));
    float vein = max(mid * (1.0 - t * 0.45), side * 0.6);
    col *= 0.62 + 0.4 * smoothstep(0.0, 0.7, t) - 0.08 * au;
    col *= 0.9 + 0.2 * n1 - 0.08 * n2;
    col = mix(col, col * 1.35 + vec3(0.05, 0.07, 0.0), vein * 0.8);
    lkRough = 0.5 + 0.2 * n2;
    lkGlow = gl_FrontFacing ? 0.04 : 0.13;

    // yellowing between the veins, old leaves first
    float ageY = mix(age, 1.0 - age, vD.x);
    float k = clamp(vA.x * (0.45 + ageY) + vA.x * (n1 - 0.5) * 0.4, 0.0, 1.0);
    col = mix(col, vec3(0.8, 0.74, 0.2), k * (1.0 - vein * 0.75));
    // purple veins and undersides
    float pu = vB.y * (0.4 + 0.6 * age) * (0.55 + 0.45 * au);
    col = mix(col, vec3(0.36, 0.1, 0.3), clamp(pu, 0.0, 1.0) * (0.7 + 0.3 * vein));
    // leaf spots with a yellow halo
    vec2 sp = vec2(q.x * 3.5 + seed, t * 6.0 - seed);
    vec2 cell = floor(sp); vec2 off = vec2(lkHash(cell), lkHash(cell + 7.7)) * 0.6 + 0.2;
    float d = length(fract(sp) - off);
    float rad = vA.z * 0.3 * lkHash(cell + 3.3);
    float spot = 1.0 - smoothstep(rad * 0.7, rad, d);
    float halo = (1.0 - smoothstep(rad, rad * 1.9, d)) * step(0.001, rad);
    col = mix(col, vec3(0.7, 0.62, 0.15), halo * 0.55);
    col = mix(col, vec3(0.16, 0.09, 0.04), spot);
    // burnt tips and margins
    float edge = max(pow(au, 3.0), pow(t, 5.0));
    float thr = 1.0 - vA.y * (0.4 + 0.45 * ageY);
    float b = smoothstep(thr - 0.14, thr, edge + (n2 - 0.5) * 0.35);
    col = mix(col, vec3(0.34, 0.2, 0.07), b);
    col *= 1.0 - 0.25 * smoothstep(0.8, 1.0, b);
    // root rot: dull, brown, slimy
    col = mix(col, vec3(0.4, 0.33, 0.12), vC.y * 0.65);
    col *= 1.0 - 0.25 * vC.y * n2;
    // powdery mildew
    float mf = lkFbm(p * 2.6 + 3.0);
    float m = smoothstep(1.0 - vA.w * 0.8, 1.0 - vA.w * 0.8 + 0.1, mf) * step(0.001, vA.w);
    col = mix(col, vec3(0.86, 0.88, 0.84), m * 0.92);
    lkRough = mix(lkRough, 1.0, m);
    // dead: dry and brown
    col = mix(col, vec3(0.37, 0.27, 0.14) * (0.8 + 0.4 * n1), vC.x);
    lkRough = mix(lkRough, 1.0, vC.x);
    lkGlow *= 1.0 - vC.x;
    // pests: bites out of the margin and holes through the blade
    float chew = vB.x;
    if (chew > 0.001) {
      float bite = lkNoise(vec2(t * 9.0 + seed, q.x * 3.0)) ;
      if (au + bite * 0.35 > 1.12 - chew * 0.55 && au > 0.55) discard;
      vec2 hp = vec2(q.x * 4.0 - seed, t * 7.0 + seed);
      vec2 hc = floor(hp); vec2 ho = vec2(lkHash(hc + 1.3), lkHash(hc + 5.1)) * 0.5 + 0.25;
      if (length(fract(hp) - ho) < chew * 0.28 * lkHash(hc + 9.0)) discard;
    }
  } else if (part < 1.5) {
    col *= 0.92 + 0.16 * lkNoise(vec2(seed, vLuv.y * 12.0));
    col = mix(col, vec3(0.36, 0.1, 0.3), vB.y * 0.7);
    col = mix(col, vec3(0.32, 0.24, 0.1), vC.y * 0.6);
    col = mix(col, vec3(0.33, 0.25, 0.14), vC.x);
    lkRough = 0.8;
  } else if (part < 2.5) {
    // fruit: green until it ripens, glossy, rotten when the plant is
    col = mix(vec3(0.3, 0.5, 0.17), col, smoothstep(0.8, 1.0, vC.z));
    col = mix(col, vec3(0.3, 0.22, 0.12), max(vC.y, vC.x) * 0.8);
    col = mix(col, vec3(0.85, 0.87, 0.84), vA.w * 0.5);
    lkRough = 0.38;
  } else {
    lkRough = 0.7;
  }
  diffuseColor.rgb = col;
}
`

function addLook<T extends THREE.Material>(m: T): T {
  const wind = m.onBeforeCompile
  m.onBeforeCompile = (sh, r) => {
    wind(sh, r)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${LOOK_COMMON}${LOOK_VERT_DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${LOOK_VERT}`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${LOOK_COMMON}${LOOK_FRAG_DECL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LOOK_FRAG_COLOR}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = lkRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * lkGlow;')
  }
  m.customProgramCacheKey = () => 'wind1+look2'
  return m
}

let mat: THREE.MeshStandardMaterial | undefined

export function plantMaterial() {
  if (!mat) mat = addLook(addWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })))
  return mat
}

let pickMat: THREE.MeshBasicMaterial | undefined
/** the material of the invisible pick boxes: never drawn, still hit by a ray */
export function plantPickMaterial() {
  if (!pickMat) pickMat = new THREE.MeshBasicMaterial({ visible: false })
  return pickMat
}

/** the three per-instance attributes the plant shader reads (see `addLook`), for `n` instances, healthy and fully grown */
export function symptomAttributes(n: number) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
  const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
  const c = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
  const d = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
  for (const at of [a, b, c, d]) at.setUsage(THREE.DynamicDrawUsage)
  for (let i = 0; i < n; i++) c.setZ(i, 1)
  return { a, b, c, d }
}

/** a geometry that shares another's buffers but has its own instanced attributes (the cached plant geometry is shared by every garden) */
export function instancedShell(src: THREE.BufferGeometry, attrs: ReturnType<typeof symptomAttributes>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k] as THREE.BufferAttribute)
  if (src.index) g.setIndex(src.index)
  g.boundingBox = src.boundingBox
  g.boundingSphere = src.boundingSphere
  g.setAttribute('aSymA', attrs.a)
  g.setAttribute('aSymB', attrs.b)
  g.setAttribute('aSymC', attrs.c)
  g.setAttribute('aSymD', attrs.d)
  return g
}
