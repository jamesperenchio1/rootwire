'use client'
/**
 * Catalogue materials (catalog/design/materials) as three.js materials. Property meshes carry texture coordinates
 * in metres, so a texture repeats at the material's real `tile` size. A material's colour is its catalogue colour;
 * the texture adds grain, joints and relief without changing that colour (the texture's own average colour is
 * divided out), so "walnut" and "pale oak" share one wood photo and still look like themselves.
 *
 * Materials are cached per id for the life of the page: hundreds of meshes share a few dozen materials.
 */
import { useTexture } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'
import { getMaterial, TextureKey } from '@/catalog/design'
import { QUALITY, useQuality } from '@/lib/quality'

const KEYS = TextureKey.options
const paths = KEYS.flatMap((k) => [`/textures/${k}/color.jpg`, `/textures/${k}/normal.jpg`, `/textures/${k}/rough.jpg`])

type Set3 = { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture; avg: THREE.Color }
let sets: Map<string, Set3> | undefined
const cache = new Map<string, THREE.Material>()
let cachedTier = ''

/** the mean colour of a texture, so the catalogue colour can replace it */
function meanColor(t: THREE.Texture): THREE.Color {
  const img = t.image as CanvasImageSource & { width: number; height: number }
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 8
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx || !img?.width) throw new Error('no image')
    ctx.drawImage(img, 0, 0, 8, 8)
    const d = ctx.getImageData(0, 0, 8, 8).data
    let r = 0
    let g = 0
    let b = 0
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]
      g += d[i + 1]
      b += d[i + 2]
    }
    const n = d.length / 4
    // average in sRGB, converted to the working (linear) space the material colour lives in
    return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace)
  } catch {
    return new THREE.Color(0.5, 0.5, 0.5)
  }
}

/** load every texture set once (suspends the first time) and get the material lookup */
export function useDesignMaterials(): (id: string) => THREE.Material {
  const tex = useTexture(paths) as THREE.Texture[]
  const tier = useQuality((s) => s.tier)
  return useMemo(() => {
    if (!sets) {
      sets = new Map()
      KEYS.forEach((k, i) => {
        const [map, normal, rough] = [tex[i * 3], tex[i * 3 + 1], tex[i * 3 + 2]]
        map.colorSpace = THREE.SRGBColorSpace
        sets?.set(k, { map, normal, rough, avg: meanColor(map) })
      })
    }
    if (cachedTier !== tier) {
      for (const m of cache.values()) m.dispose()
      cache.clear()
      cachedTier = tier
    }
    return (id: string) => {
      let m = cache.get(id)
      if (!m) {
        m = make(id, tier)
        cache.set(id, m)
      }
      return m
    }
  }, [tex, tier])
}

function repeatOf(t: THREE.Texture, tile: number, aniso: number, color = false) {
  const c = t.clone()
  c.wrapS = c.wrapT = THREE.RepeatWrapping
  c.repeat.set(1 / tile, 1 / tile)
  c.anisotropy = aniso
  if (color) c.colorSpace = THREE.SRGBColorSpace
  c.needsUpdate = true
  return c
}

function make(id: string, tier: keyof typeof QUALITY): THREE.Material {
  const aniso = QUALITY[tier].aniso
  // the core of a cut wall, seen from above in the cutaway
  if (id === 'cap') return new THREE.MeshStandardMaterial({ color: '#3b3a38', roughness: 0.9 })
  if (id.startsWith('#')) return new THREE.MeshStandardMaterial({ color: id, roughness: 0.6 })
  const def = getMaterial(id)
  if (!def) return new THREE.MeshStandardMaterial({ color: '#9a9a9a', roughness: 0.8 })
  if (def.uses.includes('glass')) {
    return tier === 'high'
      ? new THREE.MeshPhysicalMaterial({ color: '#eef6f8', roughness: 0.04, metalness: 0, transmission: 0.92, thickness: 0.01, ior: 1.5, transparent: true, opacity: 1, envMapIntensity: 1.2 })
      : new THREE.MeshStandardMaterial({ color: '#cfe3ea', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false })
  }
  if (def.uses.includes('water')) return waterMaterial()
  const base = new THREE.Color(def.color)
  const set = def.texture ? sets?.get(def.texture) : undefined
  const params: THREE.MeshStandardMaterialParameters = { color: base, roughness: def.roughness, metalness: def.metalness }
  if (def.opacity < 1) Object.assign(params, { transparent: true, opacity: def.opacity })
  if (set) {
    // keep the photo's detail, swap its colour for the catalogue's
    const k = new THREE.Color(base.r / Math.max(0.02, set.avg.r), base.g / Math.max(0.02, set.avg.g), base.b / Math.max(0.02, set.avg.b))
    const hi = Math.max(k.r, k.g, k.b)
    if (hi > 4) k.multiplyScalar(4 / hi)
    params.color = k
    params.map = repeatOf(set.map, def.tile, aniso, true)
    params.normalMap = repeatOf(set.normal, def.tile, aniso)
    params.roughnessMap = repeatOf(set.rough, def.tile, aniso)
    params.normalScale = new THREE.Vector2(0.8, 0.8)
  }
  // polished stone and lacquer catch a clear-coat highlight on the best setting
  if (tier === 'high' && def.roughness < 0.3) return new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 0.6, clearcoatRoughness: 0.15 })
  return new THREE.MeshStandardMaterial(params)
}

/** pool water: tinted, glossy, with a moving ripple normal map (see PropertyModel's Water) */
let ripple: THREE.DataTexture | undefined
export function rippleTexture(): THREE.DataTexture {
  if (ripple) return ripple
  const N = 128
  const data = new Uint8Array(N * N * 4)
  // a few crossing sine waves make a tileable ripple height; its slope is the normal
  const hgt = (x: number, y: number) => {
    const u = (x / N) * Math.PI * 2
    const v = (y / N) * Math.PI * 2
    return Math.sin(u * 3 + v * 2) * 0.5 + Math.sin(u * 5 - v * 4) * 0.3 + Math.sin(u * 7 + v * 9) * 0.2
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = hgt(x + 1, y) - hgt(x - 1, y)
      const dy = hgt(x, y + 1) - hgt(x, y - 1)
      const n = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize()
      const i = (y * N + x) * 4
      data[i] = (n.x * 0.5 + 0.5) * 255
      data[i + 1] = (n.y * 0.5 + 0.5) * 255
      data[i + 2] = (n.z * 0.5 + 0.5) * 255
      data[i + 3] = 255
    }
  ripple = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping
  ripple.repeat.set(0.4, 0.4)
  ripple.needsUpdate = true
  return ripple
}

export function waterMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#3f9fbd',
    roughness: 0.04,
    metalness: 0,
    transmission: 0.35,
    thickness: 1.2,
    ior: 1.33,
    transparent: true,
    opacity: 0.88,
    normalMap: rippleTexture(),
    normalScale: new THREE.Vector2(0.35, 0.35),
    envMapIntensity: 1.3,
  })
}

/** textures are big: start fetching them before the house is opened */
export function preloadDesignTextures() {
  useTexture.preload(paths)
}
