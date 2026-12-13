'use client'
/**
 * The tool belt: what you carry, what is selected, and what each tool does when you use it on something.
 *
 * Parts are generic with real specs (no brands). Meters read the live number plus the instrument's own error, so a
 * cheap pen that has not been calibrated is a little wrong, like in real life, and you calibrate it in buffer.
 * Bottles hold a real volume and pour in millilitres; the dose maths is the same one the dosing pumps use.
 * Nothing costs money: running out just means going to the shelf and refilling.
 */
import { create } from 'zustand'
import { digUp, type Held, plantOut, prune, takeCutting, train } from './care'
import { DOSE_INFO, type DoseKind, dosePours } from './dosing'
import { pickPlant } from './schedule'
import { useSim } from './sim'
import { useGarden } from './store'
import { usePlay } from './play'
import { useWalk } from './walk'
import { RESERVOIRS } from '@/catalog/smart'
import type { ItemState } from '@/engine/types'
import type { Garden, Item } from '@/model/garden'

export type MeterId = 'ph-pen' | 'ec-meter' | 'do-meter' | 'thermometer' | 'par-meter' | 'moisture-probe'
export type BottleId = 'bottle-nutrient' | 'bottle-ph-down' | 'bottle-ph-up' | 'jug'
export type HandToolId = 'hand' | 'scissors' | 'ties' | 'trowel' | 'clone-kit'
export type ToolId = MeterId | BottleId | HandToolId

export interface ToolDef {
  id: ToolId
  name: string
  kind: 'hand' | 'meter' | 'bottle' | 'tool'
  /** one line: what it does */
  does: string
  /** the real spec of the thing it stands for */
  spec: string
}

export const TOOLS: ToolDef[] = [
  { id: 'hand', name: 'Hands', kind: 'hand', does: 'Look closer at anything (E or click).', spec: 'No tool needed' },
  { id: 'ph-pen', name: 'pH pen', kind: 'meter', does: 'Dip it in a tank to read pH. Calibrate it in buffer now and then.', spec: '0.00–14.00 pH · ±0.1 pH · auto temperature compensation' },
  { id: 'ec-meter', name: 'EC meter', kind: 'meter', does: 'Dip it in a tank to read feed strength.', spec: '0–9.99 mS/cm · ±2 % · auto temperature compensation' },
  { id: 'do-meter', name: 'Dissolved oxygen meter', kind: 'meter', does: 'Dip it in a tank or bucket to read oxygen.', spec: '0–20 mg/L · ±0.2 mg/L' },
  { id: 'thermometer', name: 'Thermometer', kind: 'meter', does: 'Reads water or air temperature.', spec: '−10–60 °C · ±0.5 °C' },
  { id: 'par-meter', name: 'Light meter (PAR)', kind: 'meter', does: 'Hold it at the canopy to read light.', spec: '0–2000 µmol/m²/s · ±5 %' },
  { id: 'moisture-probe', name: 'Moisture probe', kind: 'meter', does: 'Push it into a bed or pot to read how wet the soil is.', spec: '0–100 % volumetric · ±3 %' },
  { id: 'bottle-nutrient', name: 'Nutrients A+B', kind: 'bottle', does: 'Pours nutrient concentrate into a tank: raises EC.', spec: '1 L · 2-part concentrate, half A and half B · adds nitrogen, calcium, phosphorus, potassium' },
  { id: 'bottle-ph-down', name: 'pH Down', kind: 'bottle', does: 'Pours acid into a tank: lowers pH.', spec: '500 mL · phosphoric acid 25 % · adds phosphorus' },
  { id: 'bottle-ph-up', name: 'pH Up', kind: 'bottle', does: 'Pours base into a tank: raises pH.', spec: '500 mL · potassium hydroxide, diluted · adds potassium' },
  { id: 'jug', name: 'Water jug', kind: 'bottle', does: 'Tops a tank up with plain water: dilutes EC.', spec: '10 L · plain water' },
  { id: 'scissors', name: 'Pruning scissors', kind: 'tool', does: 'Harvest a ripe plant, or prune a grown one for a bigger crop.', spec: 'Bypass blades · 60 mm cut' },
  { id: 'ties', name: 'Plant ties', kind: 'tool', does: 'Tie a plant to its support so it catches more light.', spec: 'Soft garden twine' },
  { id: 'trowel', name: 'Transplant trowel', kind: 'tool', does: 'Lift a plant out, then click a bed, pot or channel to plant it there.', spec: 'Narrow blade · 150 mm' },
  { id: 'clone-kit', name: 'Cloning kit', kind: 'tool', does: 'Take a cutting from a grown plant, then plant it somewhere.', spec: 'Sterile blade · rooting gel' },
]

export const toolOf = (id: ToolId) => TOOLS.find((t) => t.id === id) as ToolDef

export const BOTTLE_FULL: Record<BottleId, number> = { 'bottle-nutrient': 1000, 'bottle-ph-down': 500, 'bottle-ph-up': 500, jug: 10_000 }
export const BOTTLE_KIND: Partial<Record<BottleId, DoseKind>> = { 'bottle-nutrient': 'nutrient', 'bottle-ph-down': 'ph-down', 'bottle-ph-up': 'ph-up' }
/** mL per pour, per bottle, to pick from (the jug pours litres) */
export const POURS: Record<BottleId, number[]> = { 'bottle-nutrient': [1, 5, 20], 'bottle-ph-down': [0.5, 2, 10], 'bottle-ph-up': [0.5, 2, 10], jug: [1000, 5000] }

const KEY = 'rootwire:tools'

type Saved = { ml: Record<BottleId, number>; drift: Record<MeterId, number>; pour: Record<BottleId, number> }
const fresh = (): Saved => ({
  ml: { ...BOTTLE_FULL },
  drift: { 'ph-pen': 0.12, 'ec-meter': 0, 'do-meter': 0, thermometer: 0, 'par-meter': 0, 'moisture-probe': 0 },
  pour: { 'bottle-nutrient': 5, 'bottle-ph-down': 2, 'bottle-ph-up': 2, jug: 5000 },
})
function load(): Saved {
  const base = fresh()
  if (typeof localStorage === 'undefined') return base
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (raw) return { ml: { ...base.ml, ...raw.ml }, drift: { ...base.drift, ...raw.drift }, pour: { ...base.pour, ...raw.pour } }
  } catch {
    // a broken save: start again
  }
  return base
}

export type Reading = { tool: MeterId; target: string; label: string; text: string; value: number; at: number }

export interface ToolStore extends Saved {
  selected: ToolId
  /** a plant or cutting in your hand (trowel, cloning kit) */
  held?: Held
  last?: Reading
  /** the latest reading of each meter on each thing, by `target:meter` (what a close-up panel shows) */
  seen: Record<string, Reading>
  /** what the last use said, for the HUD */
  say?: { text: string; bad: boolean; n: number }
  inventoryOpen: boolean
  select: (id: ToolId) => void
  cycle: (by: number) => void
  setPour: (b: BottleId, ml: number) => void
  setInventory: (open: boolean) => void
  /** refill every bottle and calibrate every meter (a trip to the shelf) */
  restock: () => void
  calibrate: (m: MeterId) => void
  /** use the selected tool on an item */
  use: (targetId: string | undefined, asTool?: ToolId) => void
  /** put what you are holding back where it came from */
  dropHeld: () => void
}

const save = (s: Saved) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ml: s.ml, drift: s.drift, pour: s.pour }))
  } catch {
    // storage full or blocked: carry on without saving
  }
}

/* ------------------------------------------------------------------ reading a meter */

/** a number from 0..1 that is the same for the same inputs (so a test can rely on it) */
function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

const SPEC: Record<MeterId, { err: number; rel?: boolean; digits: number; unit: string; label: string }> = {
  'ph-pen': { err: 0.05, digits: 2, unit: '', label: 'pH' },
  'ec-meter': { err: 0.015, rel: true, digits: 2, unit: ' mS/cm', label: 'EC' },
  'do-meter': { err: 0.1, digits: 1, unit: ' mg/L', label: 'Oxygen' },
  thermometer: { err: 0.25, digits: 1, unit: ' °C', label: 'Temperature' },
  'par-meter': { err: 0.03, rel: true, digits: 0, unit: ' µmol/m²/s', label: 'Light' },
  'moisture-probe': { err: 1.5, digits: 0, unit: ' %', label: 'Soil moisture' },
}

/** which number a meter takes from a thing's state, if it can */
function truthFor(m: MeterId, st: ItemState | undefined): number | undefined {
  if (!st) return undefined
  switch (m) {
    case 'ph-pen':
      return st.ph
    case 'ec-meter':
      return st.ec
    case 'do-meter':
      return st.doMgL
    case 'thermometer':
      return st.tempC
    case 'par-meter':
      return st.ppfd
    case 'moisture-probe':
      return st.moisture
  }
}

/**
 * What the meter shows for the true value: the true value, a little noise (different every time), and for the pH pen
 * the drift it has picked up since it was last calibrated. Exported so tests can pin it down.
 */
export function readMeter(m: MeterId, truth: number, drift: number, n: number): { value: number; text: string } {
  const s = SPEC[m]
  const noise = (hash01(n) - 0.5) * 2 * (s.rel ? s.err * Math.abs(truth) : s.err)
  const v = Math.max(0, truth + noise + (m === 'ph-pen' ? drift : 0))
  const q = 10 ** s.digits
  const value = Math.round(v * q) / q
  return { value, text: `${value.toFixed(s.digits)}${s.unit}` }
}

const DRIFT_PER_USE = 0.025
const DRIFT_MAX = 0.5

/** the item whose state a thing's reading comes from: a plant reads as its bed or pot */
function stateHolder(g: Garden, it: Item): Item {
  if (it.thing === 'plant' && it.parent) return g.items.find((i) => i.id === it.parent) ?? it
  return it
}

export const isReservoir = (it: Item | undefined) => !!it && RESERVOIRS.includes(it.thing)

let counter = 0

export const useTools = create<ToolStore>((set, get) => ({
  ...load(),
  selected: 'hand',
  seen: {},
  inventoryOpen: false,
  select: (id) => set({ selected: id }),
  cycle: (by) => {
    const i = TOOLS.findIndex((t) => t.id === get().selected)
    set({ selected: (TOOLS[(i + by + TOOLS.length) % TOOLS.length] as ToolDef).id })
  },
  setPour: (b, ml) => {
    set((s) => ({ pour: { ...s.pour, [b]: ml } }))
    save(get())
  },
  setInventory: (inventoryOpen) => set({ inventoryOpen }),
  restock: () => {
    const f = fresh()
    set({ ml: f.ml, drift: { ...f.drift, 'ph-pen': 0 }, say: { text: 'Refilled the bottles and calibrated the meters.', bad: false, n: ++counter } })
    save(get())
  },
  calibrate: (m) => {
    set((s) => ({ drift: { ...s.drift, [m]: 0 }, say: { text: `${toolOf(m).name} calibrated in buffer.`, bad: false, n: ++counter } }))
    save(get())
  },
  dropHeld: () => {
    const h = get().held
    if (!h) return
    const say = (text: string, bad: boolean) => set({ say: { text, bad, n: ++counter } })
    if (h.kind === 'cutting' || !h.from) {
      set({ held: undefined })
      return say('Put the cutting down.', false)
    }
    // a plant goes back where it came from; if that is gone or full it stays in your hand
    let ok = false
    useGarden.getState().edit((d) => {
      ok = plantOut(d, h, h.from?.parent ?? '').ok
    })
    if (ok) {
      set({ held: undefined })
      say('Put the plant back.', false)
    } else say('There is no room to put it back. Click a bed, pot or channel to plant it.', true)
  },
  use: (targetId, asTool) => {
    const say = (text: string, bad = false) => set({ say: { text, bad, n: ++counter } })
    const st = get()
    const g = useGarden.getState().garden
    if (!g) return
    const tool = toolOf(asTool ?? st.selected)
    const it = targetId ? g.items.find((i) => i.id === targetId) : undefined

    // something in your hand: the next click puts it down
    if (st.held && !asTool) {
      if (!it) return say('Aim at a bed, pot or channel to plant it, or press X to put it back.', true)
      let res: ReturnType<typeof plantOut> | undefined
      useGarden.getState().edit((d) => {
        res = plantOut(d, st.held as Held, it.id)
      })
      if (res?.ok) set({ held: undefined })
      return say(res?.say ?? 'Could not plant that there.', !res?.ok)
    }

    if (tool.kind === 'hand') {
      if (it) useGarden.getState().select(it.id)
      return
    }
    if (!it) return say('Aim at something first.', true)

    if (tool.kind === 'meter') {
      const m = tool.id as MeterId
      const holder = stateHolder(g, it)
      const snap = usePlay.getState().snap
      if (!snap) return say('Run the system first: there is nothing live to measure.', true)
      const truth = truthFor(m, snap.items[holder.id])
      if (truth === undefined) {
        const what = { 'ph-pen': 'pH', 'ec-meter': 'EC', 'do-meter': 'dissolved oxygen', thermometer: 'temperature', 'par-meter': 'light', 'moisture-probe': 'soil moisture' }[m]
        return say(`${tool.name}: there is no ${what} to read on ${it.label ?? it.thing}. Try ${m === 'par-meter' ? 'a bed under a light' : m === 'moisture-probe' ? 'a bed or pot' : 'a tank or bucket'}.`, true)
      }
      const drift = st.drift[m]
      const r = readMeter(m, truth, drift, ++counter + Math.floor(truth * 1000))
      const nextDrift = m === 'ph-pen' ? Math.min(DRIFT_MAX, drift + DRIFT_PER_USE) : drift
      set((s) => ({
        drift: { ...s.drift, [m]: nextDrift },
        last: { tool: m, target: holder.id, label: SPEC[m].label, text: r.text, value: r.value, at: snap.time },
        seen: { ...s.seen, [`${holder.id}:${m}`]: { tool: m, target: holder.id, label: SPEC[m].label, text: r.text, value: r.value, at: snap.time } },
      }))
      save(get())
      return say(`${tool.name}: ${SPEC[m].label} ${r.text}${m === 'ph-pen' && nextDrift >= 0.25 ? ' (the pen is drifting: calibrate it)' : ''}`)
    }

    if (tool.kind === 'bottle') {
      const b = tool.id as BottleId
      if (!isReservoir(it)) return say(`${tool.name}: aim at a tank, bucket or barrel to pour.`, true)
      const snapNow = usePlay.getState().snap
      if (!snapNow) return say('Run the system first, then dose the tank.', true)
      if (snapNow.items[it.id]?.ph === undefined) return say(`${it.label ?? it.thing} holds no nutrient solution to dose.`, true)
      const have = st.ml[b]
      if (have <= 0) return say(`The ${tool.name.toLowerCase()} is empty. Refill it from the shelf (Tab).`, true)
      const ts = snapNow.items[it.id]
      const volumeL = ts?.volumeL ?? 0
      const capacityL = ts?.level ? volumeL / ts.level : volumeL
      let ml = Math.min(st.pour[b], have)
      if (b === 'jug') {
        // only what fits goes in; the rest stays in the jug
        ml = Math.min(ml, Math.max(0, (capacityL - volumeL) * 1000))
        if (ml < 1) return say(`${it.label ?? it.thing} is already full.`, true)
        useSim.getState().poke(it.id, { topUpL: ml / 1000 })
      } else {
        if (volumeL < 0.5) return say(`${it.label ?? it.thing} is empty: there is nothing to dose.`, true)
        for (const d of dosePours(BOTTLE_KIND[b] as DoseKind, ml)) useSim.getState().poke(it.id, { dose: d })
      }
      set((s) => ({ ml: { ...s.ml, [b]: Math.max(0, s.ml[b] - ml) } }))
      save(get())
      return say(b === 'jug' ? `Poured ${+(ml / 1000).toFixed(1)} L of plain water into ${it.label ?? it.thing}.` : `Poured ${ml} mL of ${DOSE_INFO[BOTTLE_KIND[b] as DoseKind].name} into ${it.label ?? it.thing}.`)
    }

    // plant tools
    if (it.thing !== 'plant') return say(`${tool.name}: aim at a plant.`, true)
    const now = new Date(usePlay.getState().snap?.time ?? Date.now())
    let res: { ok: boolean; say: string } | undefined
    let held: Held | undefined
    useGarden.getState().edit((d) => {
      if (tool.id === 'scissors') {
        const live = usePlay.getState().snap?.items[it.id]
        if (live?.stage === 'harvest-ready' && (live.yieldG ?? 0) > 0) {
          const r = pickPlant(d, it.id, live.yieldG ?? 0, now)
          res = { ok: !!r, say: r ? `Picked ${Math.round(r.picked.g)} g of ${r.name.toLowerCase()}.` : 'Nothing to pick.' }
        } else res = prune(d, it.id, now)
      } else if (tool.id === 'ties') res = train(d, it.id, now, usePlay.getState().snap?.items[it.id]?.stage)
      else if (tool.id === 'trowel') {
        const r = digUp(d, it.id, now)
        held = r.held
        res = { ok: !!r.held, say: r.say }
      } else if (tool.id === 'clone-kit') {
        const r = takeCutting(d, it.id, now)
        held = r.held
        res = { ok: !!r.held, say: r.say }
      }
    })
    if (held) set({ held })
    say(res?.say ?? 'Nothing happened.', !res?.ok)
  },
}))

// stepping out of first person with a plant in your hand puts it back rather than losing it
if (typeof window !== 'undefined') {
  Object.assign(window, { __tools: useTools })
  let was = useWalk.getState().on
  useWalk.subscribe((w) => {
    if (was && !w.on && useTools.getState().held) useTools.getState().dropHeld()
    was = w.on
  })
}
