'use client'
import { create } from 'zustand'

/**
 * How hard the 3D scene is allowed to work. A big garden with soft shadows, a 4k
 * environment map and 2× pixels per point will melt a laptop; the same garden at
 * dpr 1, no shadows and a small env map still looks like Rootwire.
 */
export type Tier = 'low' | 'balanced' | 'high'

export type Quality = {
  /** device pixel ratio cap */
  dpr: number | [number, number]
  shadows: boolean
  /** size of the generated environment cube map */
  envRes: number
  /** texture anisotropy */
  aniso: number
  /** floating sensor gauges that may be on screen at once */
  gauges: number
  /** how much water, rain and spray is drawn (100 = the full effect) */
  particles: number
  /** at most this many plants are drawn leaf by leaf; the rest are stand-in silhouettes */
  detail: number
  /** a plant has to look this many pixels tall before it earns its own leaves */
  detailPx: number
}

export const QUALITY: Record<Tier, Quality> = {
  low: { dpr: 1, shadows: false, envRes: 32, aniso: 1, gauges: 6, particles: 40, detail: 300, detailPx: 12 },
  balanced: { dpr: [1, 1.5], shadows: true, envRes: 128, aniso: 4, gauges: 16, particles: 96, detail: 900, detailPx: 9 },
  high: { dpr: [1, 2], shadows: true, envRes: 256, aniso: 8, gauges: 40, particles: 160, detail: 2000, detailPx: 6 },
}

const KEY = 'rootwire:quality'

/** best first, so `stepDown` can walk the list when frames drop */
export const ORDER: Tier[] = ['high', 'balanced', 'low']

/** a rough guess at what this machine can do; the scene also steps down on its own when it can't keep up */
export function detectTier(): Tier {
  if (typeof window === 'undefined') return 'balanced'
  const cores = navigator.hardwareConcurrency ?? 4
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4
  const small = window.matchMedia('(max-width: 767px)').matches
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let score = 0
  if (cores >= 8) score += 2
  else if (cores >= 4) score += 1
  if (mem >= 8) score += 1
  if (!small) score += 1
  if (score >= 4) return calm || small ? 'balanced' : 'high'
  if (score >= 2) return 'balanced'
  return 'low'
}

type QualityStore = {
  tier: Tier
  /** true when the tier was picked from the device instead of by hand */
  auto: boolean
  setTier: (t: Tier) => void
  useAuto: () => void
  /** the scene could not keep up: drop one step, keep following the device */
  stepDown: () => void
}

const start = (): { tier: Tier; auto: boolean } => {
  if (typeof window === 'undefined') return { tier: 'balanced', auto: true }
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'low' || saved === 'balanced' || saved === 'high') return { tier: saved, auto: false }
  } catch {
    /* private mode — fall through to detection */
  }
  return { tier: detectTier(), auto: true }
}

const remember = (tier: Tier | null) => {
  try {
    if (tier) localStorage.setItem(KEY, tier)
    else localStorage.removeItem(KEY)
  } catch {
    /* nothing we can do */
  }
}

export const useQuality = create<QualityStore>((set) => ({
  ...start(),
  setTier: (tier) => {
    remember(tier)
    set({ tier, auto: false })
  },
  useAuto: () => {
    remember(null)
    set({ tier: detectTier(), auto: true })
  },
  stepDown: () => {
    const i = ORDER.indexOf(useQuality.getState().tier)
    if (i >= ORDER.length - 1) return
    set({ tier: ORDER[i + 1], auto: true })
  },
}))

/** the numbers for the current tier, read outside React (materials, one-off setup) */
export const qualityNow = () => QUALITY[useQuality.getState().tier]

/**
 * Pixels per point while one thing is being looked at closely. A close-up is the one time the scene is asked for
 * sharpness rather than smoothness, so this is the best the screen can do (capped, because a 3× phone screen would
 * otherwise quadruple the fill cost for one barrel). It never goes below the tier's own cap, so a low tier gets the
 * same honest lift.
 */
export function focusDpr(tier: Tier): number {
  const base = QUALITY[tier].dpr
  const floor = Array.isArray(base) ? base[1] : base
  const device = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  return Math.max(floor, Math.min(2.5, device))
}

