'use client'
/**
 * The light map: a colour sheet over the canopy that shows how many photons land where. Blue and hatched is too dim for
 * leaves, green is a good growing range, yellow to red is more than most crops can use. Computed per pixel from the lamps
 * (see lib/lightmap.ts for the maths), so moving a light moves the map at once.
 */
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { BEAM, canopyHeight, lampsOf } from '@/lib/lightmap'
import { useLightMap } from '@/lib/lightmapUi'
import { usePlay } from '@/lib/play'
import type { Garden } from '@/model/garden'

/** lamps the map can hold: they travel in a float texture, so a farm's light bars all count */
const MAX = 2048

const vert = /* glsl */ `varying vec3 vWp; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWp = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const frag = /* glsl */ `
varying vec3 vWp;
uniform sampler2D uT;
uniform int uN;
uniform float uY;
uniform float uM;
vec3 ramp(float v) {
  vec3 c0 = vec3(0.16, 0.11, 0.42);
  vec3 c1 = vec3(0.18, 0.43, 0.85);
  vec3 c2 = vec3(0.18, 0.72, 0.42);
  vec3 c3 = vec3(0.93, 0.83, 0.29);
  vec3 c4 = vec3(0.94, 0.54, 0.16);
  vec3 c5 = vec3(0.90, 0.23, 0.23);
  if (v < 100.0) return mix(c0, c1, v / 100.0);
  if (v < 250.0) return mix(c1, c2, (v - 100.0) / 150.0);
  if (v < 500.0) return mix(c2, c3, (v - 250.0) / 250.0);
  if (v < 900.0) return mix(c3, c4, (v - 500.0) / 400.0);
  return mix(c4, c5, clamp((v - 900.0) / 400.0, 0.0, 1.0));
}
void main() {
  float e = 0.0;
  float near = 99.0;
  for (int i = 0; i < uN; i++) {
    vec4 l = texelFetch(uT, ivec2(i, 0), 0);
    float dh = l.y - uY;
    if (dh < 0.01) continue;
    float h = max(0.12, dh);
    vec2 d = vWp.xz - l.xz;
    float r2 = dot(d, d);
    float c = h / sqrt(h * h + r2);
    e += l.w * pow(c, uM + 3.0) / (h * h);
    near = min(near, sqrt(r2) / max(1.0, 2.0 * dh));
  }
  vec3 col = ramp(e);
  // contour every 100 umol, and hatching where it is too dim to grow in
  float f = e / 100.0;
  float line = 1.0 - smoothstep(0.0, 0.06, abs(fract(f + 0.5) - 0.5) * 2.0 / max(0.5, fwidth(f) * 18.0));
  col = mix(col, vec3(1.0), line * 0.35);
  float hatch = step(0.5, fract((vWp.x + vWp.z) * 14.0)) * (1.0 - smoothstep(80.0, 120.0, e));
  col = mix(col, vec3(0.05, 0.03, 0.12), hatch * 0.5);
  float a = 0.62 * (1.0 - smoothstep(0.9, 1.5, near));
  if (uN == 0) a = 0.0;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

export function LightMap({ g }: { g: Garden }) {
  const on = useLightMap((s) => s.on)
  const y = useMemo(() => canopyHeight(g), [g.items]) // eslint-disable-line react-hooks/exhaustive-deps
  const tex = useMemo(() => {
    const t = new THREE.DataTexture(new Float32Array(MAX * 4), MAX, 1, THREE.RGBAFormat, THREE.FloatType)
    t.minFilter = t.magFilter = THREE.NearestFilter
    t.needsUpdate = true
    return t
  }, [])
  const mat = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      depthTest: false, // shows through a tent's roof: the map is a diagram, not a surface
      side: THREE.DoubleSide,
      extensions: { derivatives: true } as never,
      uniforms: { uT: { value: tex }, uN: { value: 0 }, uY: { value: 0.3 }, uM: { value: BEAM } },
    })
    return m
  }, [tex])
  const last = useRef('')
  useFrame(() => {
    if (!on) return
    const snap = usePlay.getState().snap
    const lamps = lampsOf(g, snap ? (id) => snap.items[id]?.duty : undefined).slice(0, MAX)
    const key = `${y}|${lamps.map((l) => `${l.id}${l.x}${l.y}${l.z}${l.flux}`).join(',')}`
    if (key === last.current) return
    last.current = key
    const arr = tex.image.data as Float32Array
    lamps.forEach((l, i) => arr.set([l.x, l.y, l.z, (l.flux * (BEAM + 1)) / (2 * Math.PI)], i * 4))
    tex.needsUpdate = true
    mat.uniforms.uN!.value = lamps.length
    mat.uniforms.uY!.value = y
  })
  if (!on) return null
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={y} material={mat} renderOrder={6} raycast={() => null}>
      <planeGeometry args={[g.size.w + 4, g.size.d + 4]} />
    </mesh>
  )
}
