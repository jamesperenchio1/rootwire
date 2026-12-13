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

/** keep only the attributes every part shares so merging never fails */
function clean(g: THREE.BufferGeometry) {
  const out = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) out.deleteAttribute(k)
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2))
  return out
}

/** a leaf blade: width w, length l, curling down by `curl` along its length */
function leaf(w: number, l: number, curl: number, shape: 'oval' | 'blade' | 'round' | 'lobed' = 'oval') {
  const s = new THREE.Shape()
  if (shape === 'blade') {
    s.moveTo(-w / 2, 0)
    s.quadraticCurveTo(-w / 2, l * 0.6, 0, l)
    s.quadraticCurveTo(w / 2, l * 0.6, w / 2, 0)
  } else if (shape === 'round') {
    s.moveTo(0, 0)
    s.bezierCurveTo(-w * 0.9, l * 0.1, -w * 0.7, l, 0, l)
    s.bezierCurveTo(w * 0.7, l, w * 0.9, l * 0.1, 0, 0)
  } else if (shape === 'lobed') {
    s.moveTo(0, 0)
    s.bezierCurveTo(-w * 0.6, l * 0.05, -w * 0.75, l * 0.45, -w * 0.3, l * 0.55)
    s.bezierCurveTo(-w * 0.7, l * 0.7, -w * 0.3, l, 0, l)
    s.bezierCurveTo(w * 0.3, l, w * 0.7, l * 0.7, w * 0.3, l * 0.55)
    s.bezierCurveTo(w * 0.75, l * 0.45, w * 0.6, l * 0.05, 0, 0)
  } else {
    s.moveTo(0, 0)
    s.bezierCurveTo(-w * 0.55, l * 0.15, -w * 0.5, l * 0.8, 0, l)
    s.bezierCurveTo(w * 0.5, l * 0.8, w * 0.55, l * 0.15, 0, 0)
  }
  const g = new THREE.ShapeGeometry(s, 6)
  // lay it along +Z and curl it down; cup it a little across the width
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const t = y / l
    p.setXYZ(i, x, -curl * t * t * l + Math.abs(x) * 0.25, y)
  }
  g.computeVertexNormals()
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
  return g
}

function stem(h: number, r: number, from = new THREE.Vector3(), lean = 0, yaw = 0) {
  const g = new THREE.CylinderGeometry(r * 0.7, r, h, 5, 1)
  g.translate(0, h / 2, 0)
  g.applyMatrix4(new THREE.Matrix4().makeRotationZ(lean))
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw))
  g.translate(from.x, from.y, from.z)
  return g
}

function ball(r: number, x: number, y: number, z: number, squash = 1) {
  const g = new THREE.SphereGeometry(r, 8, 6)
  g.scale(1, squash, 1)
  g.translate(x, y, z)
  return g
}

const GREEN = new THREE.Color('#4E8A3A')
const DARK = new THREE.Color('#2F6A2A')
const STEM = new THREE.Color('#5C7A34')
const WOOD = new THREE.Color('#6B4E36')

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
  const add = (g: THREE.BufferGeometry, c: THREE.Color, j = 1) => parts.push(clean(paint(g, c, j, r)))
  const leafC = new THREE.Color(p.category === 'leafy' && /romaine|butterhead|arugula/.test(p.id) ? '#7DB54A' : '#4E8A3A')
  if (/kale|cabbage|broccoli|cauliflower/.test(p.id)) leafC.set('#5E8E7A')
  if (/chard/.test(p.id)) leafC.set('#3E7A30')
  const shape = shapeOf(p)

  switch (shape) {
    case 'rosette':
    case 'head': {
      const n = shape === 'head' ? 12 : 14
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
      const stems = 11
      for (let s = 0; s < stems; s++) {
        const yaw = r() * Math.PI * 2
        const lean = 0.15 + r() * 0.35
        const h = H * (0.7 + r() * 0.3)
        add(stem(h, 0.004, undefined, lean, yaw), STEM)
        for (let k = 1; k <= 5; k++) {
          const t = k / 5.5
          const x = Math.sin(lean) * h * t * Math.cos(-yaw)
          const z = Math.sin(lean) * h * t * Math.sin(-yaw)
          const y = Math.cos(lean) * h * t
          const ls = Math.max(0.03, W * 0.22) * (1.1 - t * 0.5)
          add(put(leaf(ls * 0.7, ls, 0.2, /basil|mint|oregano/.test(p.id) ? 'oval' : 'blade'), x, y, z, r() * 6.28, 0.3), leafC.clone().offsetHSL(0, 0, (r() - 0.5) * 0.08))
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
          const ls = L * (pepper ? 0.55 : 0.36) * (1 - u * 0.25)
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
        const tx = Math.sin(lean) * h * Math.cos(-yaw)
        const tz = Math.sin(lean) * h * Math.sin(-yaw)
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
  g = paint(blob, meanColor(full))
  g.computeBoundingSphere()
  standIns.set(p.id, g)
  return g
}

let mat: THREE.MeshStandardMaterial | undefined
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

export function plantMaterial() {
  if (!mat) mat = addWind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }))
  return mat
}

let pickMat: THREE.MeshBasicMaterial | undefined
/** the material of the invisible pick boxes: never drawn, still hit by a ray */
export function plantPickMaterial() {
  if (!pickMat) pickMat = new THREE.MeshBasicMaterial({ visible: false })
  return pickMat
}
