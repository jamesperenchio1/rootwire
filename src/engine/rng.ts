/** Tiny seeded random numbers. Everything in the engine that is "random" comes from here, so a run is repeatable. */

/** mulberry32: returns a generator of floats in [0,1) */
export function rngFrom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** a stable hash of numbers/strings to a 32-bit seed */
export function hashSeed(...parts: (number | string)[]): number {
  let h = 2166136261 >>> 0
  for (const p of parts) {
    const s = String(p)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    h ^= 0x9e3779b9
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

/** a deterministic uniform [0,1) from a hash, without keeping state */
export const unit = (...parts: (number | string)[]) => rngFrom(hashSeed(...parts))()

/** standard normal from two uniforms (Box-Muller) */
export function gauss(r: () => number): number {
  const u = Math.max(1e-9, r())
  const v = r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
