'use client'
/**
 * Real top-side artwork from @wokwi/elements (MIT). Those are Lit web components that draw SVG in
 * a shadow root. We mount one off-screen, copy its SVG (plus the component's CSS) out, rasterise
 * that through an <img> onto a canvas, and hand three.js a texture. Browser only; cached per tag.
 */
import * as THREE from 'three'

export type WokwiTag = 'wokwi-arduino-uno' | 'wokwi-esp32-devkit-v1' | 'wokwi-dht22' | 'wokwi-hc-sr04'

const loaders: Record<WokwiTag, () => Promise<unknown>> = {
  'wokwi-arduino-uno': () => import('@wokwi/elements/dist/esm/arduino-uno-element'),
  'wokwi-esp32-devkit-v1': () => import('@wokwi/elements/dist/esm/esp32-devkit-v1-element'),
  'wokwi-dht22': () => import('@wokwi/elements/dist/esm/dht22-element'),
  'wokwi-hc-sr04': () => import('@wokwi/elements/dist/esm/hc-sr04-element'),
}

export interface WokwiArt {
  texture: THREE.CanvasTexture
  /** svg size in millimetres */
  mmW: number
  mmH: number
  /** svg viewBox origin (user units == mm for most elements) */
  vbX: number
  vbY: number
  vbW: number
}

const cache = new Map<WokwiTag, Promise<WokwiArt | undefined>>()

function cssOf(root: ShadowRoot): string {
  let css = ''
  for (const s of Array.from(root.querySelectorAll('style'))) css += s.textContent ?? ''
  for (const sheet of root.adoptedStyleSheets ?? []) for (const r of Array.from(sheet.cssRules)) css += r.cssText
  return css
}

async function build(tag: WokwiTag): Promise<WokwiArt | undefined> {
  if (typeof document === 'undefined') return undefined
  await loaders[tag]()
  const el = document.createElement(tag) as HTMLElement & { updateComplete?: Promise<unknown> }
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:10px;height:10px;overflow:hidden;pointer-events:none'
  host.appendChild(el)
  document.body.appendChild(host)
  try {
    await el.updateComplete
    const root = el.shadowRoot
    const svg = root?.querySelector('svg')
    if (!root || !svg) return undefined
    const clone = svg.cloneNode(true) as SVGSVGElement
    const wmm = Number.parseFloat(svg.getAttribute('width') ?? '')
    const hmm = Number.parseFloat(svg.getAttribute('height') ?? '')
    const vb = (svg.getAttribute('viewBox') ?? '0 0 1 1').split(/[\s,]+/).map(Number)
    const PX = 28 // pixels per mm
    clone.setAttribute('width', String(Math.round(wmm * PX)))
    clone.setAttribute('height', String(Math.round(hmm * PX)))
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = cssOf(root)
    clone.insertBefore(style, clone.firstChild)
    const xml = new XMLSerializer().serializeToString(clone)
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((res, rej) => {
      img.onload = () => res()
      img.onerror = () => rej(new Error('svg failed to load'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(wmm * PX)
    canvas.height = Math.round(hmm * PX)
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(url)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    texture.needsUpdate = true
    return { texture, mmW: wmm, mmH: hmm, vbX: vb[0] ?? 0, vbY: vb[1] ?? 0, vbW: vb[2] ?? wmm }
  } finally {
    host.remove()
  }
}

/** Load (once) the artwork for a Wokwi element. Resolves undefined when it can't be rendered. */
export function wokwiArt(tag: WokwiTag): Promise<WokwiArt | undefined> {
  let p = cache.get(tag)
  if (!p) {
    p = build(tag).catch(() => undefined)
    cache.set(tag, p)
  }
  return p
}
