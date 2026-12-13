/**
 * How a plant should look, as numbers the shader can use.
 *
 * The engine says what is wrong in `ItemState` (wilt, health, a plain-English `problem`, and, where it
 * knows, an explicit `sym`). This turns that into the nine things a grower can actually see on a leaf.
 * Everything is 0..1. The scene reads it; nothing here touches three.js, so it is cheap to test.
 */
import type { ItemState } from '@/engine/types'
import { create } from 'zustand'

export type Symptoms = {
  /** yellowing between the veins (nitrogen, magnesium, iron lockout), worst on old leaves */
  chlorosis: number
  /** brown crisp tips and margins (nutrient burn, heat, salt) */
  burn: number
  /** dark leaf spots with a yellow halo (fungal, bacterial) */
  spots: number
  /** white powdery patches */
  mould: number
  /** chewed edges and holes */
  pests: number
  /** purple stems and veins (phosphorus, cold) */
  purple: number
  /** stretched flower stalk (lettuce, herbs, brassicas) */
  bolt: number
  /** leaves hanging */
  wilt: number
  /** brown, slimy, collapsing: roots rotting */
  rot: number
  dead: number
  /** 0 = yellowing and burn show on the old leaves first, 1 = on the new growth (calcium, iron, boron) */
  young: number
}

export const NO_SYMPTOMS: Readonly<Symptoms> = Object.freeze({ chlorosis: 0, burn: 0, spots: 0, mould: 0, pests: 0, purple: 0, bolt: 0, wilt: 0, rot: 0, dead: 0, young: 0 })

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))

/** the same keys the engine may put on `ItemState.sym` */
export type SymptomsPatch = Partial<Symptoms>

/**
 * What the engine's hands-on signs (see engine/hydro/crops.ts) look like on a leaf. Each sign is a nutrient or a stress, and
 * where it shows (old or new leaves) decides which leaves the shader damages first.
 */
function fromSigns(s: Symptoms, signs: { id: string; sev: number; part?: string }[]) {
  const bump = (k: keyof Symptoms, v: number) => {
    s[k] = Math.max(s[k], clamp(v))
  }
  let young = 0
  let w = 0
  for (const sg of signs) {
    const v = clamp(sg.sev * 1.2)
    const [dir, el] = sg.id.split('-')
    if (sg.id === 'salt') bump('burn', v)
    else if (sg.id === 'ph') bump('chlorosis', v * 0.5)
    else if (sg.id === 'nh4') bump('wilt', v * 0.2)
    else if (dir === 'low') {
      if (el === 'P') bump('purple', v)
      else if (el === 'K' || el === 'Ca' || el === 'B') bump('burn', v * 0.9)
      else bump('chlorosis', v)
    } else if (dir === 'high') {
      if (el === 'Mn' || el === 'Fe' || el === 'P') bump('spots', v * 0.7)
      else if (el === 'B') bump('burn', v)
      else if (el === 'Cu' || el === 'Zn') bump('chlorosis', v * 0.5)
    }
    if (sg.part === 'new leaves' || sg.part === 'tips') young += v
    w += v
  }
  if (w > 0) s.young = young / w
}

/** words in `problem` to a symptom and how strong it is on its own */
const WORDS: [RegExp, keyof Symptoms, number][] = [
  [/too dry|thirst|dry/i, 'wilt', 0.6],
  [/too hot|heat|scorch/i, 'burn', 0.45],
  [/too strong|nutrient burn|salt|ec high|burn/i, 'burn', 0.7],
  [/hungry|deficien|low ec|nitrogen|too weak|yellow|lockout|\bph\b/i, 'chlorosis', 0.55],
  [/cold|frost|chill|phosph/i, 'purple', 0.55],
  [/root rot|\brot|waterlog|no oxygen|low oxygen|slime/i, 'rot', 0.7],
  [/mou?ld|mildew|humid|damp|fung/i, 'mould', 0.6],
  [/spot|blight|bacteri|disease/i, 'spots', 0.6],
  [/pest|aphid|mite|thrip|gnat|caterpillar|whitefly|slug/i, 'pests', 0.6],
  [/bolt|flower(ing)? too|long day/i, 'bolt', 0.8],
]

/** what a plant should look like from what the engine knows about it */
export function symptomsOf(st: ItemState | undefined, over?: SymptomsPatch): Symptoms {
  const s: Symptoms = { ...NO_SYMPTOMS }
  if (st) {
    s.wilt = clamp(st.wilt ?? 0)
    s.dead = st.dead ? 1 : 0
    const stress = clamp(1 - (st.health ?? 1))
    if (st.problem && !st.dead) {
      for (const [re, key, amt] of WORDS) if (re.test(st.problem)) s[key] = Math.max(s[key], clamp(amt * (0.5 + stress)))
    }
    if (st.signs?.length && !st.dead) fromSigns(s, st.signs)
    const sym = (st as ItemState & { sym?: SymptomsPatch }).sym
    if (sym) for (const k of Object.keys(sym) as (keyof Symptoms)[]) s[k] = clamp(sym[k] ?? 0)
  }
  if (over) for (const k of Object.keys(over) as (keyof Symptoms)[]) s[k] = clamp(over[k] ?? 0)
  return s
}

/**
 * Overrides for looking at a symptom without waiting for it to happen: the plant gallery uses this, and so does the
 * console (`__look.getState().set('itemId', { burn: 1 })`). `'*'` applies to every plant.
 */
export const useLook = create<{
  over: Record<string, SymptomsPatch>
  rev: number
  set: (id: string, p: SymptomsPatch | undefined) => void
}>((set) => ({
  over: {},
  rev: 0,
  set: (id, p) =>
    set((s) => {
      const over = { ...s.over }
      if (p) over[id] = p
      else delete over[id]
      return { over, rev: s.rev + 1 }
    }),
}))

// dev and test helper (like window.__garden): `__look.getState().set('*', { mould: 1 })`
if (typeof window !== 'undefined') (window as unknown as { __look: typeof useLook }).__look = useLook
