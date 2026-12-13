/**
 * Landscape plants as simple sculpted forms, sized from the catalogue's mature height and spread: a rounded shrub, a
 * tall column of cypress, a palm's crown, a clump of grass, a mat of groundcover, flowers in their months. Each plant
 * varies a little by its id so a row of lavender is not a row of clones. Pure data, drawn like furniture parts.
 */
import type { LandscapePlant } from '@/catalog/design/landscape'
import type { Part, V3 } from './archetypes'

/** a small seeded random, so the same plant always looks the same */
export function rng(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

const BARK = '#5E4A3A'

const sph = (m: string, p: V3, s: V3): Part => ({ k: 'sph', p, s, m })
const cyl = (m: string, p: V3, s: V3, r?: V3): Part => ({ k: 'cyl', p, s, m, r })
const cone = (m: string, p: V3, s: V3, r?: V3): Part => ({ k: 'cone', p, s, m, r })

/** shade a hex colour lighter (k > 0) or darker (k < 0) */
export function shade(hex: string, k: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(k > 0 ? c + (255 - c) * k : c * (1 + k))))
  const r = f((n >> 16) & 255)
  const g = f((n >> 8) & 255)
  const b = f(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/** a cloud of foliage blobs filling an ellipsoid (centre y, half-sizes) */
function canopy(r: () => number, col: string, cy: number, rx: number, ry: number, n: number): Part[] {
  const out: Part[] = [sph(col, [0, cy, 0], [rx * 1.7, ry * 1.7, rx * 1.7])]
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2
    const u = r() * 0.9 + 0.1
    const y = (r() - 0.4) * ry * 1.1
    const s = (0.45 + r() * 0.35) * rx
    out.push(sph(shade(col, (r() - 0.5) * 0.25), [Math.cos(a) * rx * 0.6 * u, cy + y, Math.sin(a) * rx * 0.6 * u], [s * 1.3, s * 1.1, s * 1.3]))
  }
  return out
}

/** the parts of a landscape plant at a fraction of its mature size (1 = grown) */
export function landscapeParts(lp: LandscapePlant, seed: string, growth = 1, month = new Date().getMonth() + 1): Part[] {
  const r = rng(seed)
  const k = Math.max(0.15, growth) * (0.9 + r() * 0.2)
  const H = lp.height * k
  const W = lp.spread * k
  const leaf = lp.foliage
  const flowering = !!lp.flowerColor && lp.flowers.includes(month)
  const out: Part[] = []
  switch (lp.form) {
    case 'tree': {
      const slim = lp.height / lp.spread > 2.2
      const trunkH = slim ? H * 0.12 : H * 0.38
      const trunkD = Math.max(0.06, Math.min(0.6, W * 0.06))
      out.push(cyl(BARK, [0, trunkH / 2, 0], [trunkD, trunkH, trunkD]))
      if (slim) out.push(...canopy(r, leaf, trunkH + (H - trunkH) / 2, W / 2, (H - trunkH) / 2, 5))
      else {
        out.push(cyl(BARK, [W * 0.08, trunkH + H * 0.08, 0], [trunkD * 0.55, H * 0.22, trunkD * 0.55], [0, 0, -0.5]))
        out.push(...canopy(r, leaf, trunkH + (H - trunkH) * 0.5, W / 2, (H - trunkH) / 2, 9))
      }
      break
    }
    case 'palm': {
      const n = 7 + Math.floor(r() * 4)
      out.push(cyl('#8B7355', [0, H / 2, 0], [Math.max(0.15, W * 0.05), H, Math.max(0.15, W * 0.05)]))
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r() * 0.3
        const L = W * 0.55
        // fronds: long flattened cones leaning out and down from the crown
        out.push(cone(shade(leaf, (r() - 0.5) * 0.2), [Math.cos(a) * L * 0.45, H - 0.15, Math.sin(a) * L * 0.45], [0.35, L, 0.08], [Math.PI / 2 - 0.35, -a + Math.PI / 2, 0]))
      }
      break
    }
    case 'hedge':
    case 'shrub':
    case 'succulent':
    case 'fern':
    case 'perennial':
    case 'annual': {
      const blobs = lp.form === 'perennial' || lp.form === 'annual' ? 4 : 6
      out.push(...canopy(r, leaf, H * 0.5, W / 2, H / 2, blobs))
      break
    }
    case 'grass':
    case 'bamboo': {
      const n = lp.form === 'bamboo' ? 14 : 18
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2
        const d = r() * W * 0.3
        const h = H * (0.6 + r() * 0.4)
        const lean = (r() - 0.5) * (lp.form === 'bamboo' ? 0.15 : 0.6)
        out.push(
          lp.form === 'bamboo'
            ? cyl(shade(leaf, (r() - 0.5) * 0.2), [Math.cos(a) * d, h / 2, Math.sin(a) * d], [0.04, h, 0.04], [lean, 0, lean])
            : cone(shade(leaf, (r() - 0.5) * 0.3), [Math.cos(a) * d, h / 2, Math.sin(a) * d], [0.05, h, 0.05], [Math.sin(a) * lean, 0, Math.cos(a) * lean]),
        )
      }
      if (lp.form === 'bamboo') out.push(...canopy(r, leaf, H * 0.8, W / 2, H * 0.2, 4))
      break
    }
    case 'groundcover':
      out.push(sph(leaf, [0, Math.max(0.03, H / 2), 0], [W, Math.max(0.06, H), W]))
      break
    case 'climber':
      out.push(cyl(BARK, [0, H / 2, 0], [0.03, H, 0.03]), ...canopy(r, leaf, H * 0.6, W / 2, H * 0.4, 5))
      break
    case 'aquatic':
      out.push(cyl(leaf, [0, 0.01, 0], [W, 0.02, W]))
      break
  }
  if (flowering && lp.flowerColor) {
    // blooms dotted over the top half
    const n = lp.form === 'tree' ? 18 : 10
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r()) * W * 0.42
      const y = H * (0.55 + r() * 0.42)
      const s = Math.max(0.05, Math.min(0.18, W * 0.07))
      out.push(sph(lp.flowerColor, [Math.cos(a) * d, y, Math.sin(a) * d], [s, s, s]))
    }
  }
  return out
}
