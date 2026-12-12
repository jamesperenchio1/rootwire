'use client'
import { useTexture } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'

export type TexName = 'grass' | 'soil' | 'wood' | 'concrete' | 'gravel' | 'paving' | 'bark' | 'plastic'

const paths = (n: TexName) => [`/textures/${n}/color.jpg`, `/textures/${n}/normal.jpg`, `/textures/${n}/rough.jpg`]

/** A tiling PBR material from the CC0 texture set. `repeat` is tiles across the surface. */
export function usePbr(name: TexName, repeat: [number, number], opts: { tint?: string; normalScale?: number } = {}) {
  const [map, normalMap, roughnessMap] = useTexture(paths(name))
  return useMemo(() => {
    const clone = (t: THREE.Texture, color = false) => {
      const c = t.clone()
      c.wrapS = c.wrapT = THREE.RepeatWrapping
      c.repeat.set(repeat[0], repeat[1])
      c.anisotropy = 8
      if (color) c.colorSpace = THREE.SRGBColorSpace
      c.needsUpdate = true
      return c
    }
    return new THREE.MeshStandardMaterial({
      map: clone(map as THREE.Texture, true),
      normalMap: clone(normalMap as THREE.Texture),
      roughnessMap: clone(roughnessMap as THREE.Texture),
      normalScale: new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1),
      color: opts.tint ? new THREE.Color(opts.tint) : new THREE.Color('#ffffff'),
    })
  }, [map, normalMap, roughnessMap, repeat[0], repeat[1], opts.tint, opts.normalScale])
}

/** preload so the first frame has textures */
export function preloadTextures() {
  for (const n of ['grass', 'soil', 'wood', 'concrete', 'gravel', 'paving', 'bark', 'plastic'] as TexName[])
    useTexture.preload(paths(n))
}
