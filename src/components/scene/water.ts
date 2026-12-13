import * as THREE from 'three'

/** the water's own clock (seconds), moved by `FxClock` in SimFx so a paused garden holds its ripples */
export const waterUniforms = { uWt: { value: 0 } }

/**
 * Water you can believe: a glassy body that ripples under the light, darker and more opaque the deeper you look, with a
 * bright rim where it meets the walls. One shader, shared by tanks, buckets, puddles and channels; only the tint changes per
 * material (`color`), and the ripples are computed from world position so neighbouring tanks do not ripple in lockstep.
 */
export function makeWaterMaterial(opts: { color?: string; opacity?: number; ripple?: number } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: opts.color ?? '#3D9BD6',
    transparent: true,
    opacity: opts.opacity ?? 0.72,
    roughness: 0.04,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    ior: 1.33,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const ripple = opts.ripple ?? 1
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWt = waterUniforms.uWt
    sh.uniforms.uRip = { value: ripple }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uWt; uniform float uRip;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 p = vWp.xz * 22.0 + vWp.y * 3.0;
          float t = uWt;
          vec3 pert = vec3(
            sin(p.x * 1.1 + t * 1.7) + sin(p.y * 0.8 - t * 1.3) * 0.7 + sin((p.x + p.y) * 0.6 + t * 0.9) * 0.6,
            0.0,
            cos(p.y * 1.2 + t * 1.5) + cos(p.x * 0.7 - t * 1.1) * 0.7 + cos((p.x - p.y) * 0.5 + t * 0.8) * 0.6);
          normal = normalize(normal + (viewMatrix * vec4(pert * 0.014 * uRip, 0.0)).xyz);
        }`,
      )
      // water looks deeper at a glancing angle and lighter straight down
      .replace('#include <opaque_fragment>', 'float lkF = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);\ndiffuseColor.a = clamp(diffuseColor.a + lkF * 0.25, 0.0, 1.0);\n#include <opaque_fragment>')
  }
  m.customProgramCacheKey = () => 'water1'
  return m
}

const clearWater = new THREE.Color('#6cc3ea')
const richWater = new THREE.Color('#b9c46a')
const murkWater = new THREE.Color('#5f7d3c')
const tmp = new THREE.Color()

/** what the solution looks like: clear when weak, amber-green as the nutrient strength climbs, murky when something grows in it */
export function waterTint(out: THREE.Color, ec = 0, murk = 0): THREE.Color {
  out.copy(clearWater).lerp(richWater, Math.min(1, ec / 3.2) * 0.75)
  return out.lerp(tmp.copy(murkWater), Math.min(1, murk))
}
