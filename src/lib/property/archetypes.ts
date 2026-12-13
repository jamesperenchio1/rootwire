/**
 * Procedural furniture and fittings. Each archetype turns a size (w across, d front-to-back, h tall, metres) into a
 * few primitive parts — boxes, cylinders, spheres, cones — in the object's own frame: origin on the floor at the
 * centre of its footprint, front facing +z, as in catalog/design/objects. Parts name a material slot (`fabric`,
 * `frame`, `metal`, `counter`), a catalogue material id, or a plain colour; the scene resolves them.
 *
 * Pure data so it can be tested and cached; the scene draws every part with one shared unit geometry per shape.
 */
import type { Archetype } from '@/catalog/design'

export type Shape = 'box' | 'cyl' | 'sph' | 'cone'
export type V3 = [number, number, number]

export interface Part {
  k: Shape
  /** centre */
  p: V3
  /** full size along x, y, z (a cylinder's diameter is x and z) */
  s: V3
  /** rotation, radians (x, y, z) */
  r?: V3
  /** slot name, catalogue material id, or #rrggbb */
  m: string
  /** light-emitting surface (lamp shades, screens); 0..1 */
  glow?: number
}

const box = (m: string, x: number, y: number, z: number, w: number, h: number, d: number, r?: V3): Part => ({ k: 'box', p: [x, y, z], s: [w, h, d], m, r })
const cyl = (m: string, x: number, y: number, z: number, dia: number, h: number, r?: V3, dz = dia): Part => ({ k: 'cyl', p: [x, y, z], s: [dia, h, dz], m, r })
const sph = (m: string, x: number, y: number, z: number, dx: number, dy = dx, dz = dx): Part => ({ k: 'sph', p: [x, y, z], s: [dx, dy, dz], m })
const cone = (m: string, x: number, y: number, z: number, dia: number, h: number): Part => ({ k: 'cone', p: [x, y, z], s: [dia, h, dia], m })
const glow = (p: Part, g = 1): Part => ({ ...p, glow: g })

/** four legs inset from the corners */
function legs(m: string, w: number, d: number, h: number, t = 0.04, inset = 0.04, round = false): Part[] {
  const x = w / 2 - inset - t / 2
  const z = d / 2 - inset - t / 2
  return [
    [-x, -z],
    [x, -z],
    [-x, z],
    [x, z],
  ].map(([lx, lz]) => (round ? cyl(m, lx, h / 2, lz, t, h) : box(m, lx, h / 2, lz, t, h, t)))
}

/** a carcass with doors or drawers drawn on its front */
function carcass(w: number, d: number, h: number, opts: { rows?: number; cols?: number; plinth?: number; top?: string; legs?: boolean } = {}): Part[] {
  const plinth = opts.plinth ?? (opts.legs ? 0.12 : 0.06)
  const out: Part[] = []
  if (opts.legs) out.push(...legs('metal', w, d, plinth, 0.025, 0.05, true))
  else out.push(box('#2b2b2b', 0, plinth / 2, -0.02, w - 0.04, plinth, d - 0.06))
  out.push(box('frame', 0, plinth + (h - plinth) / 2, 0, w, h - plinth, d))
  if (opts.top) out.push(box(opts.top, 0, h + 0.015, 0, w + 0.01, 0.03, d + 0.02))
  const rows = opts.rows ?? 1
  const cols = opts.cols ?? Math.max(1, Math.round(w / 0.6))
  const fh = (h - plinth - 0.02) / rows
  const fw = (w - 0.02) / cols
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const cx = -w / 2 + 0.01 + fw * (j + 0.5)
      const cy = plinth + 0.01 + fh * (i + 0.5)
      out.push(box('frame', cx, cy, d / 2 + 0.006, fw - 0.008, fh - 0.008, 0.012))
      out.push(box('metal', rows > 1 ? cx : cx + (j % 2 ? -1 : 1) * (fw / 2 - 0.05), rows > 1 ? cy + fh / 2 - 0.06 : cy, d / 2 + 0.02, rows > 1 ? Math.min(0.2, fw * 0.4) : 0.015, rows > 1 ? 0.015 : Math.min(0.25, fh * 0.4), 0.015))
    }
  return out
}

/** a padded seat: base, seat cushions, back cushions, arms */
function sofa(w: number, d: number, h: number, seats: number, arms = 0.18): Part[] {
  const sh = Math.min(0.45, h * 0.55)
  const base = 0.12
  const backD = Math.min(0.22, d * 0.25)
  const inner = w - arms * 2
  const out: Part[] = [
    box('frame', 0, base / 2, 0, w - 0.06, base, d - 0.06),
    box('fabric', 0, base + (sh - base - 0.12) / 2, 0, w, sh - base - 0.12, d),
    box('fabric', -w / 2 + arms / 2, (sh + 0.18) / 2 + base / 2, 0.01, arms, sh + 0.18 - base, d - 0.02),
    box('fabric', w / 2 - arms / 2, (sh + 0.18) / 2 + base / 2, 0.01, arms, sh + 0.18 - base, d - 0.02),
    box('fabric', 0, (h + base) / 2, -d / 2 + backD / 2, w - 0.02, h - base, backD),
  ]
  const n = Math.max(1, seats)
  const cw = inner / n
  for (let i = 0; i < n; i++) {
    const cx = -inner / 2 + cw * (i + 0.5)
    out.push(box('fabric', cx, sh - 0.06, backD / 2 + 0.02, cw - 0.015, 0.13, d - backD - 0.04))
    out.push(box('fabric', cx, sh + (h - sh) / 2 + 0.02, -d / 2 + backD + 0.08, cw - 0.03, h - sh - 0.04, 0.16, [-0.15, 0, 0]))
  }
  return out
}

function chair(w: number, d: number, h: number, padded = false): Part[] {
  const sh = Math.min(0.46, h * 0.52)
  return [
    ...legs('frame', w, d, sh - 0.03, 0.035, 0.02),
    box(padded ? 'fabric' : 'frame', 0, sh - 0.015, 0, w, padded ? 0.06 : 0.03, d),
    box('frame', -w / 2 + 0.035, (sh + h) / 2, -d / 2 + 0.035, 0.035, h - sh, 0.035),
    box('frame', w / 2 - 0.035, (sh + h) / 2, -d / 2 + 0.035, 0.035, h - sh, 0.035),
    box(padded ? 'fabric' : 'frame', 0, h - (h - sh) * 0.3, -d / 2 + 0.03, w - 0.04, (h - sh) * 0.5, 0.03, [-0.08, 0, 0]),
  ]
}

function bed(w: number, d: number, h: number, crib = false): Part[] {
  const frameH = crib ? 0.25 : 0.3
  const matt = crib ? 0.12 : 0.24
  const head = Math.max(h, frameH + matt + 0.3)
  const out: Part[] = [
    box('frame', 0, frameH / 2, 0.02, w, frameH, d - 0.04),
    box('cotton-white', 0, frameH + matt / 2, 0.03, w - 0.06, matt, d - 0.1),
    box('fabric', 0, frameH + matt + 0.02, 0.18, w - 0.02, 0.05, d * 0.62),
    // the blanket's fold over the foot of the bed
    box('fabric', 0, frameH + matt - 0.08, d / 2 - 0.02, w + 0.02, 0.22, 0.02),
    box('frame', 0, head / 2, -d / 2 + 0.04, w + 0.04, head, 0.08),
  ]
  if (!crib) {
    const pw = w > 1.2 ? (w - 0.3) / 2 : w - 0.3
    const xs = w > 1.2 ? [-pw / 2 - 0.05, pw / 2 + 0.05] : [0]
    for (const x of xs) out.push(box('cotton-white', x, frameH + matt + 0.07, -d / 2 + 0.28, pw, 0.12, 0.36))
  } else {
    for (let i = -4; i <= 4; i++) out.push(box('frame', (i / 9) * w, frameH + 0.35, d / 2 - 0.02, 0.025, 0.6, 0.025))
    for (let i = -4; i <= 4; i++) out.push(box('frame', (i / 9) * w, frameH + 0.35, -d / 2 + 0.02, 0.025, 0.6, 0.025))
  }
  return out
}

function lampShade(x: number, y: number, z: number, dia: number, h: number): Part[] {
  return [glow({ k: 'cyl', p: [x, y, z], s: [dia, h, dia], m: 'linen-natural' }, 0.9)]
}

function plant(h: number, w: number, pot = 'terracotta'): Part[] {
  const ph = Math.min(0.4, h * 0.3)
  const potCol = pot === 'terracotta' ? '#B5643A' : pot
  return [cyl(potCol, 0, ph / 2, 0, Math.min(w, 0.5), ph), sph('foliage', 0, ph + (h - ph) / 2, 0, w * 0.95, h - ph, w * 0.95), sph('foliage', w * 0.18, ph + (h - ph) * 0.65, -w * 0.1, w * 0.6, (h - ph) * 0.6, w * 0.6)]
}

/** the parts of an archetype at a given size (never a part with no size: small objects keep a sliver) */
export function archetypeParts(a: Archetype, w: number, d: number, h: number): Part[] {
  return rawParts(a, w, d, h).map((p) => (p.s.every((x) => x > 0.004) ? p : { ...p, s: p.s.map((x) => Math.max(0.004, x)) as V3 }))
}

function rawParts(a: Archetype, w: number, d: number, h: number): Part[] {
  switch (a) {
    case 'box':
      return [box('frame', 0, h / 2, 0, w, h, d)]
    case 'cabinet':
      return carcass(w, d, h, { rows: h > 1.2 ? 2 : 1 })
    case 'dresser':
      return carcass(w, d, h, { rows: Math.max(3, Math.round(h / 0.22)), cols: w > 1.2 ? 2 : 1, legs: true })
    case 'nightstand':
      return carcass(w, d, h, { rows: 2, cols: 1, legs: true })
    case 'wardrobe':
      return carcass(w, d, h, { rows: 1, cols: Math.max(2, Math.round(w / 0.5)) })
    case 'counter':
      return [...carcass(w, d, h - 0.03, { rows: 1, top: 'counter' }), ...(w > 1.6 ? [box('frame', 0, 1.45, -d / 2 + 0.18, w, 0.7, 0.35)] : [])]
    case 'island':
      return [...carcass(w, d - 0.25, h - 0.03, { rows: 1, top: undefined }), box('counter', 0, h - 0.015, -0.1, w + 0.02, 0.04, d)]
    case 'table':
      return [box('frame', 0, h - 0.02, 0, w, 0.04, d), ...legs('frame', w, d, h - 0.04, 0.06, 0.06)]
    case 'round-table':
      return [cyl('frame', 0, h - 0.02, 0, w, 0.04, undefined, d), cyl('frame', 0, (h - 0.04) / 2, 0, 0.12, h - 0.04), cyl('frame', 0, 0.02, 0, Math.min(w, d) * 0.55, 0.04)]
    case 'coffee-table':
      return [box('frame', 0, h - 0.025, 0, w, 0.05, d), box('frame', 0, 0.12, 0, w - 0.1, 0.03, d - 0.1), ...legs('metal', w, d, h - 0.05, 0.03, 0.03)]
    case 'chair':
      return chair(w, d, h)
    case 'stool':
      return [cyl('fabric', 0, h - 0.03, 0, Math.min(w, d), 0.06), ...legs('metal', w * 0.8, d * 0.8, h - 0.06, 0.025, 0.02, true), box('metal', 0, h * 0.35, 0, w * 0.75, 0.02, 0.02), box('metal', 0, h * 0.35, 0, 0.02, 0.02, d * 0.75)]
    case 'armchair':
      return sofa(w, d, h, 1, Math.min(0.15, w * 0.18))
    case 'sofa':
      return sofa(w, d, h, Math.max(2, Math.round((w - 0.4) / 0.65)))
    case 'sectional': {
      const arm = 0.95
      return [...sofa(w, Math.min(d, 1), h, Math.max(2, Math.round((w - 0.4) / 0.7))).map((p) => ({ ...p, p: [p.p[0], p.p[1], p.p[2] - (d - Math.min(d, 1)) / 2] as V3 })), box('fabric', w / 2 - arm / 2, 0.22, d / 2 - (d - 1) / 2, arm, 0.44, d - 1 + 0.02)]
    }
    case 'bed':
      return bed(w, d, h)
    case 'crib':
      return bed(w, d, h, true)
    case 'desk':
      return [box('frame', 0, h - 0.02, 0, w, 0.04, d), box('frame', -w / 2 + 0.02, (h - 0.04) / 2, 0, 0.04, h - 0.04, d - 0.04), box('frame', w / 2 - 0.2, (h - 0.04) / 2, 0, 0.38, h - 0.04, d - 0.04), box('metal', w / 2 - 0.2, h - 0.16, d / 2 - 0.01, 0.2, 0.015, 0.015)]
    case 'shelf': {
      const out: Part[] = [box('frame', -w / 2 + 0.015, h / 2, 0, 0.03, h, d), box('frame', w / 2 - 0.015, h / 2, 0, 0.03, h, d), box('frame', 0, h / 2, -d / 2 + 0.005, w, h, 0.01)]
      const n = Math.max(2, Math.round(h / 0.38))
      const books = ['#8C3B2E', '#2F4858', '#C9A227', '#556B2F', '#6D4C41', '#E0D7C6']
      for (let i = 0; i <= n; i++) {
        const y = (i / n) * (h - 0.02) + 0.01
        out.push(box('frame', 0, y, 0, w - 0.06, 0.025, d))
        if (i < n) {
          let x = -w / 2 + 0.06
          let k = i * 3
          while (x < w / 2 - 0.12 && (k - i * 3) < 14) {
            const bw = 0.03 + ((k * 7) % 5) * 0.008
            const bh = Math.min(0.32, (h / n) * (0.6 + ((k * 3) % 4) * 0.08))
            if ((k * 5) % 7 !== 0) out.push(box(books[k % books.length], x + bw / 2, y + 0.0125 + bh / 2, 0.02, bw, bh, d * 0.7))
            x += bw + 0.004
            k++
          }
        }
      }
      return out
    }
    case 'tv':
      return [box('#111111', 0, h / 2, 0, w, h, Math.min(d, 0.05)), glow(box('#1d2a36', 0, h / 2, Math.min(d, 0.05) / 2 + 0.001, w - 0.02, h - 0.02, 0.002), 0.15)]
    case 'floor-lamp':
      return [cyl('metal', 0, 0.015, 0, Math.min(w, 0.35), 0.03), cyl('metal', 0, (h - 0.3) / 2, 0, 0.025, h - 0.3), ...lampShade(0, h - 0.16, 0, Math.min(w, 0.45), 0.3)]
    case 'table-lamp':
      return [cyl('frame', 0, h * 0.25, 0, w * 0.45, h * 0.5), ...lampShade(0, h * 0.72, 0, w, h * 0.45)]
    case 'pendant':
      // hangs from the ceiling: h is the drop below it (the scene raises it)
    {
      const sh = Math.min(0.28, h * 0.5)
      return [cyl('metal', 0, (sh + h) / 2, 0, 0.012, h - sh), glow(cone('metal', 0, sh / 2, 0, w, sh), 0.7)]
    }
    case 'ceiling-light':
      return [glow(cyl('cotton-white', 0, h / 2, 0, w, h), 1)]
    case 'downlight':
      return [glow(cyl('#fffaf0', 0, h / 2, 0, w, h), 1)]
    case 'wall-light':
      return [box('metal', 0, h / 2, -d / 2 + 0.01, w * 0.4, h * 0.4, 0.02), glow(cyl('linen-natural', 0, h / 2, 0, w, h, undefined, d), 0.8)]
    case 'rug':
      return [box('fabric', 0, 0.006, 0, w, 0.012, d)]
    case 'curtain': {
      const out: Part[] = [cyl('metal', 0, h - 0.03, 0, 0.025, w + 0.2, [0, 0, Math.PI / 2])]
      const n = Math.max(4, Math.round(w / 0.12))
      for (let i = 0; i < n; i++) out.push(cyl('fabric', -w / 2 + (w / n) * (i + 0.5), (h - 0.06) / 2, (i % 2) * 0.03, w / n + 0.02, h - 0.06, undefined, 0.05))
      return out
    }
    case 'mirror':
      return [box('frame', 0, h / 2, 0, w, h, Math.max(0.02, d)), box('#cfd8dc', 0, h / 2, Math.max(0.02, d) / 2 + 0.002, w - 0.06, h - 0.06, 0.004)]
    case 'art':
      return [box('frame', 0, h / 2, 0, w, h, Math.max(0.025, d)), box('#E9DCC9', 0, h / 2, 0.014, w - 0.08, h - 0.08, 0.004), box('#B4532A', -w * 0.12, h * 0.55, 0.017, w * 0.35, h * 0.4, 0.002), box('#2F4858', w * 0.15, h * 0.4, 0.018, w * 0.3, h * 0.3, 0.002)]
    case 'vase':
      return [cyl('frame', 0, h * 0.35, 0, w, h * 0.7), sph('foliage', 0, h * 0.8, 0, w * 1.4, h * 0.45, w * 1.4)]
    case 'potted-plant':
      return plant(h, Math.min(w, d))
    case 'planter':
      return [box('frame', 0, Math.min(h, 0.6) / 2, 0, w, Math.min(h, 0.6), d), box('soil', 0, Math.min(h, 0.6) - 0.02, 0, w - 0.06, 0.02, d - 0.06), sph('foliage', 0, Math.min(h, 0.6) + Math.max(0.2, h - 0.6) / 2, 0, w * 0.9, Math.max(0.3, h - 0.6), d * 0.9)]
    case 'fridge':
      return [box('metal', 0, h / 2, 0, w, h, d), box('#1a1a1a', 0, h * 0.62, d / 2 + 0.001, w - 0.01, 0.006, 0.002), box('#cfcfcf', w / 2 - 0.06, h * 0.75, d / 2 + 0.03, 0.02, 0.5, 0.03), box('#cfcfcf', w / 2 - 0.06, h * 0.35, d / 2 + 0.03, 0.02, 0.4, 0.03)]
    case 'range':
      return [box('metal', 0, h / 2, 0, w, h, d), box('#111', 0, h * 0.42, d / 2 + 0.002, w - 0.12, h * 0.42, 0.004), box('#1a1a1a', 0, h + 0.005, 0, w, 0.01, d), ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl('#333', (sx * w) / 4, h + 0.015, (sz * d) / 4, 0.18, 0.01)))]
    case 'cooktop':
      return [box('#111111', 0, h / 2, 0, w, Math.max(h, 0.01), d), ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl('#2a2a2a', (sx * w) / 4, h + 0.002, (sz * d) / 4, 0.18, 0.004)))]
    case 'dishwasher':
      return [box('metal', 0, h / 2, 0, w, h, d), box('#cfcfcf', 0, h - 0.08, d / 2 + 0.02, w * 0.7, 0.02, 0.03)]
    case 'washer':
      return [box('porcelain-white', 0, h / 2, 0, w, h, d), cyl('#2c3e50', 0, h * 0.45, d / 2 + 0.005, w * 0.55, 0.02, [Math.PI / 2, 0, 0]), cyl('#9fb3c8', 0, h * 0.45, d / 2 + 0.015, w * 0.4, 0.01, [Math.PI / 2, 0, 0])]
    case 'sink':
      return [box('frame', 0, (h - 0.04) / 2, 0, w, h - 0.04, d), box('counter', 0, h - 0.02, 0, w, 0.04, d), box('metal', 0, h - 0.06, 0.02, w * 0.6, 0.12, d * 0.55), cyl('metal', 0, h + 0.15, -d / 2 + 0.1, 0.03, 0.3), cyl('metal', 0, h + 0.29, -d / 2 + 0.18, 0.025, 0.18, [Math.PI / 2, 0, 0])]
    case 'toilet':
      return [box('porcelain-white', 0, h * 0.78, -d / 2 + 0.1, w, h * 0.45, 0.18), cyl('porcelain-white', 0, 0.2, 0.06, w * 0.55, 0.4, undefined, d * 0.55), cyl('porcelain-white', 0, 0.41, 0.08, w * 0.9, 0.03, undefined, d * 0.7)]
    case 'bathtub':
      return [box('porcelain-white', 0, h / 2, 0, w, h, d), box('#d8e6ee', 0, h - 0.06, 0, w - 0.14, 0.02, d - 0.14), cyl('metal', w / 2 - 0.12, h + 0.08, 0, 0.03, 0.16)]
    case 'shower':
      return [box('tile-white', 0, 0.03, 0, w, 0.06, d), box('glass', 0, 1.0, d / 2 - 0.01, w, 2.0, 0.01), box('glass', w / 2 - 0.005, 1.0, 0, 0.01, 2.0, d), cyl('metal', 0, 2.05, -d / 2 + 0.25, 0.25, 0.02), cyl('metal', 0, 1.6, -d / 2 + 0.03, 0.02, 0.9)]
    case 'vanity':
      return [...carcass(w, d, h - 0.05, { rows: 1, cols: Math.max(1, Math.round(w / 0.6)), top: 'counter' }), cyl('porcelain-white', 0, h + 0.03, 0.02, Math.min(0.45, w * 0.7), 0.1, undefined, d * 0.6), cyl('metal', 0, h + 0.15, -d / 2 + 0.06, 0.025, 0.2)]
    case 'lounger':
      return [box('frame', 0, 0.2, 0.15, w, 0.06, d * 0.7), box('frame', 0, 0.42, -d / 2 + d * 0.15, w, 0.06, d * 0.36, [0.85, 0, 0]), box('fabric', 0, 0.25, 0.15, w - 0.04, 0.05, d * 0.68), ...legs('metal', w, d, 0.18, 0.03, 0.04)]
    case 'umbrella':
      return [cyl('metal', 0, 0.04, 0, 0.5, 0.08), cyl('frame', 0, h / 2, 0, 0.04, h), cone('fabric', 0, h - 0.25, 0, w, 0.5)]
    case 'grill':
      return [box('metal', 0, h * 0.35, 0, w, h * 0.7, d), box('#222', 0, h * 0.8, 0, w * 0.7, h * 0.25, d * 0.85), box('frame', w / 2 + 0.15, h * 0.68, 0, 0.3, 0.03, d)]
    case 'firepit':
      return [cyl('limestone', 0, h / 2, 0, w, h, undefined, d), cyl('#1b1b1b', 0, h, 0, w * 0.7, 0.02, undefined, d * 0.7), glow(cone('#ff8a3d', 0, h + 0.12, 0, w * 0.35, 0.25), 1)]
    case 'pergola': {
      const out: Part[] = legs('frame', w, d, h, 0.12, 0.06)
      out.push(box('frame', 0, h - 0.1, -d / 2 + 0.12, w, 0.2, 0.08), box('frame', 0, h - 0.1, d / 2 - 0.12, w, 0.2, 0.08))
      const n = Math.max(5, Math.round(w / 0.4))
      for (let i = 0; i <= n; i++) out.push(box('frame', -w / 2 + (w / n) * i, h + 0.04, 0, 0.05, 0.12, d + 0.3))
      return out
    }
    case 'gazebo':
      return [...legs('frame', w, d, h * 0.7, 0.12, 0.08), box('frame', 0, 0.06, 0, w, 0.12, d), cone('roof-metal-dark', 0, h * 0.7 + (h * 0.3) / 2, 0, Math.max(w, d) * 1.3, h * 0.3)]
    case 'shed':
      return [box('frame', 0, (h * 0.75) / 2, 0, w, h * 0.75, d), box('#5c4033', 0, 0.9, d / 2 + 0.01, 0.8, 1.8, 0.02), box('roof-metal-dark', 0, h * 0.75 + (h * 0.25) / 2, 0, w + 0.2, h * 0.25, d + 0.2)]
    case 'bench':
      return [box('frame', 0, Math.min(h, 0.45) - 0.025, 0, w, 0.05, Math.min(d, 0.45)), box('metal', -w / 2 + 0.1, (Math.min(h, 0.45) - 0.05) / 2, 0, 0.04, Math.min(h, 0.45) - 0.05, Math.min(d, 0.45) - 0.04), box('metal', w / 2 - 0.1, (Math.min(h, 0.45) - 0.05) / 2, 0, 0.04, Math.min(h, 0.45) - 0.05, Math.min(d, 0.45) - 0.04), ...(h > 0.6 ? [box('frame', 0, h - 0.12, -d / 2 + 0.03, w, 0.2, 0.04, [-0.12, 0, 0])] : [])]
    case 'hammock':
      return [box('frame', -w / 2 + 0.05, h / 2, 0, 0.08, h, 0.08), box('frame', w / 2 - 0.05, h / 2, 0, 0.08, h, 0.08), box('frame', 0, 0.04, 0, w, 0.08, 0.08), cyl('fabric', 0, h * 0.45, 0, d * 0.9, w - 0.4, [0, 0, Math.PI / 2], d * 0.25)]
    case 'heater':
      return [cyl('metal', 0, 0.03, 0, 0.45, 0.06), cyl('metal', 0, h / 2, 0, 0.08, h - 0.3), glow(cone('metal', 0, h - 0.15, 0, w, 0.3), 0.4)]
    case 'outdoor-shower':
      return [box('teak', 0, 0.03, 0, w, 0.06, d), cyl('metal', 0, h / 2, -d / 2 + 0.05, 0.04, h), cyl('metal', 0, h - 0.05, -d / 2 + 0.2, 0.25, 0.02)]
    case 'trampoline':
      return [cyl('#222', 0, h, 0, w, 0.02, undefined, d), cyl('#2E7D32', 0, h - 0.02, 0, w + 0.2, 0.06, undefined, d + 0.2), ...[0, 1, 2, 3, 4, 5].map((i) => cyl('metal', (Math.cos((i * Math.PI) / 3) * w) / 2, h / 2, (Math.sin((i * Math.PI) / 3) * d) / 2, 0.05, h))]
    case 'car':
      return [box('metal', 0, 0.45, 0, w, 0.55, d), box('#1d2a36', 0, 0.95, -0.15, w * 0.9, 0.45, d * 0.5), ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl('#151515', (sx * w) / 2 - sx * 0.08, 0.33, (sz * d) / 2 - sz * 0.75, 0.66, 0.22, [0, 0, Math.PI / 2])))]
    case 'bollard':
      return [cyl('metal', 0, h / 2, 0, w, h, undefined, d), glow(cyl('#fff3d6', 0, h - 0.06, 0, w * 1.01, 0.05), 0.6)]
    case 'water-feature':
      return [cyl('limestone', 0, h * 0.2, 0, w, h * 0.4, undefined, d), cyl('water', 0, h * 0.41, 0, w * 0.85, 0.01, undefined, d * 0.85), cyl('limestone', 0, h * 0.7, 0, w * 0.3, h * 0.6)]
    case 'piano':
      return [box('#111111', 0, h * 0.55, -d * 0.1, w, h * 0.7, d * 0.8), box('#111111', 0, 0.36, d * 0.3, w, 0.06, d * 0.4), box('#f5f5f0', 0, 0.75, d * 0.38, w * 0.9, 0.02, 0.15), ...legs('#111111', w, d * 0.8, 0.5, 0.06, 0.04)]
    case 'treadmill':
      return [box('#222', 0, 0.12, 0.1, w, 0.15, d * 0.85), box('#333', 0, 0.21, 0.1, w * 0.7, 0.02, d * 0.75), box('metal', -w / 2 + 0.03, h / 2, -d / 2 + 0.15, 0.04, h, 0.04), box('metal', w / 2 - 0.03, h / 2, -d / 2 + 0.15, 0.04, h, 0.04), box('#222', 0, h - 0.1, -d / 2 + 0.15, w, 0.2, 0.15)]
    case 'bike':
      return [cyl('#151515', -w * 0.0, 0.34, -d / 2 + 0.35, 0.68, 0.04, [0, 0, Math.PI / 2]), cyl('#151515', 0, 0.34, d / 2 - 0.35, 0.68, 0.04, [0, 0, Math.PI / 2]), box('metal', 0, 0.55, 0, 0.04, 0.04, d * 0.55, [0.3, 0, 0]), box('fabric', 0, 0.9, -d * 0.18, 0.12, 0.04, 0.25)]
    case 'fan':
      return [cyl('metal', 0, h - 0.05, 0, 0.12, 0.1), ...[0, 1, 2].map((i) => box('frame', Math.cos((i * 2 * Math.PI) / 3) * w * 0.25, h - 0.08, Math.sin((i * 2 * Math.PI) / 3) * w * 0.25, w * 0.5, 0.01, 0.12, [0, -(i * 2 * Math.PI) / 3, 0]))]
    case 'string-lights': {
      const out: Part[] = [box('#2b2b2b', 0, h, 0, w, 0.006, 0.006)]
      const n = Math.max(4, Math.round(w / 0.5))
      for (let i = 0; i <= n; i++) out.push(glow(sph('#fff1c1', -w / 2 + (w / n) * i, h - 0.04 - Math.sin((i / n) * Math.PI) * 0.15, 0, 0.06), 1))
      return out
    }
    case 'fence-panel': {
      const out: Part[] = [box('frame', -w / 2 + 0.04, h / 2, 0, 0.08, h, 0.08), box('frame', w / 2 - 0.04, h / 2, 0, 0.08, h, 0.08)]
      const n = Math.max(4, Math.round(w / 0.1))
      for (let i = 0; i < n; i++) out.push(box('frame', -w / 2 + 0.08 + ((w - 0.16) / n) * (i + 0.5), h / 2, 0.02, (w - 0.16) / n - 0.012, h - 0.05, 0.02))
      return out
    }
    case 'swing':
      return [box('frame', -w / 2 + 0.05, h / 2, 0, 0.08, h, 0.08), box('frame', w / 2 - 0.05, h / 2, 0, 0.08, h, 0.08), box('frame', 0, h - 0.04, 0, w, 0.08, 0.08), box('metal', -0.2, h * 0.65, 0, 0.01, h * 0.6, 0.01), box('metal', 0.2, h * 0.65, 0, 0.01, h * 0.6, 0.01), box('frame', 0, h * 0.35, 0, 0.5, 0.04, 0.25)]
  }
  return [box('frame', 0, h / 2, 0, w, h, d)]
}

/** the height an object stands at above its floor: ceiling lights hang down from the ceiling, wall pieces sit at their mount height */
export function mountHeight(def: { mount: 'floor' | 'wall' | 'ceiling' | 'counter'; mountY?: number; size: { h: number } }, h: number, ceiling: number): number {
  if (def.mount === 'ceiling') return Math.max(0, ceiling - h)
  if (def.mount === 'wall') return def.mountY !== undefined ? def.mountY - h / 2 : 1.5 - h / 2
  if (def.mount === 'counter') return def.mountY ?? 0.9
  return 0
}
