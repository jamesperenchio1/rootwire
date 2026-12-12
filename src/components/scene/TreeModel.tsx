'use client'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Plant } from '@/catalog'

type EzTree = THREE.Group & { update: (t: number) => void; generate: () => void; loadPreset: (n: string) => void; options: any }

function presetFor(p: Plant): string {
  if (/pine/.test(p.id)) return 'Pine Medium'
  if (/birch/.test(p.id)) return 'Aspen Medium'
  if (/oak/.test(p.id)) return 'Oak Large'
  if (/maple/.test(p.id)) return 'Ash Small'
  if (/lemon|olive|fig/.test(p.id)) return 'Bush 2'
  if (/mango|avocado/.test(p.id)) return 'Oak Medium'
  return 'Ash Small'
}

const cache = new Map<string, Promise<THREE.Group>>()

/** build (once per species) a realistic procedural tree with ez-tree, scaled to `heightM` */
function loadTree(p: Plant): Promise<THREE.Group> {
  let pr = cache.get(p.id)
  if (!pr) {
    pr = import('@dgreenheck/ez-tree').then(({ Tree }) => {
      const t = new Tree() as unknown as EzTree
      t.loadPreset(presetFor(p))
      t.options.seed = [...p.id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 65536
      if (p.category === 'tree-fruit' && !/pine|olive/.test(p.id)) t.options.leaves.tint = 0xd8f0c0
      if (/maple/.test(p.id)) t.options.leaves.tint = 0xff9070
      t.generate()
      t.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
        }
      })
      const box = new THREE.Box3().setFromObject(t)
      const h = box.max.y - box.min.y || 1
      const g = new THREE.Group()
      g.add(t)
      g.userData.h = h
      return g
    })
    cache.set(p.id, pr)
  }
  return pr
}

export function TreeModel({ plant, scale }: { plant: Plant; scale: number }) {
  const [obj, setObj] = useState<THREE.Object3D>()
  const ref = useRef<THREE.Group>(null)
  useEffect(() => {
    let live = true
    loadTree(plant).then((g) => live && setObj(g.clone(true)))
    return () => {
      live = false
    }
  }, [plant])
  useFrame(({ clock }) => {
    const t = obj?.children[0] as EzTree | undefined
    t?.update?.(clock.elapsedTime)
  })
  const target = Math.min(12, plant.heightCm / 100)
  const s = obj ? (target / (obj.userData.h as number)) * scale : scale
  return (
    <group ref={ref} scale={s}>
      {obj ? (
        <primitive object={obj} />
      ) : (
        <mesh position={[0, 0.5, 0]}>
          <coneGeometry args={[0.3, 1, 8]} />
          <meshStandardMaterial color="#3E6B3A" />
        </mesh>
      )}
    </group>
  )
}
