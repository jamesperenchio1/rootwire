'use client'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { produce } from 'immer'
import { create } from 'zustand'
import { Garden, type Item } from '@/model/garden'
import { reattachPipes } from './pipes'
import { pruneWiring } from './wiring/apply'

const KEY = 'rootwire:garden'
const onPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
const LIMIT = 100

export type Tab = 'plants' | 'beds' | 'hydro' | 'water' | 'structures' | 'smart' | 'today'
import type { Placing as P } from './placement'
/** what the next tap on the ground places */
export type Placing = P | undefined

interface State {
  garden?: Garden
  loaded: boolean
  past: Garden[]
  future: Garden[]
  selected?: string
  /** the pipe whose bends and options are showing */
  selectedPipe?: string
  /** the Connect water tool: on when set, `from` once a source was picked */
  connecting?: { from?: { item?: string; pipe?: string; fitting?: string } }
  placing: Placing
  tab?: Tab
  view: '3d' | '2d'
  /** id of the item a drag is moving (camera stays still) */
  dragging?: string
  /** show plants as they are today, or fully grown */
  growth: 'now' | 'grown'
  toast?: { text: string; at: number; bad?: boolean }
  setGrowth: (g: 'now' | 'grown') => void
  /** the board whose wiring bench is open (an item id) */
  bench?: string
  openBench: (boardId?: string) => void
  /** the puzzle-block brain editor: open for a board (or for the whole garden when it has no board) */
  brain?: { board?: string }
  openBrain: (boardId?: string) => void
  closeBrain: () => void
  say: (text: string, bad?: boolean) => void

  load: () => Promise<void>
  set: (g: Garden) => void
  edit: (fn: (g: Garden) => void) => void
  undo: () => void
  redo: () => void
  select: (id?: string) => void
  selectPipe: (id?: string) => void
  connect: (c?: State['connecting']) => void
  place: (p: Placing) => void
  openTab: (t?: Tab) => void
  setView: (v: '3d' | '2d') => void
  setDragging: (id?: string) => void
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
function save(g: Garden) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void idbSet(KEY, g).catch(() => {}), 300)
}

export const useGarden = create<State>((set, get) => ({
  loaded: false,
  past: [],
  future: [],
  placing: undefined,
  view: '3d',
  growth: 'grown',
  setGrowth: (growth) => set({ growth }),
  say: (text, bad) => set({ toast: { text, bad, at: Date.now() } }),
  openBench: (bench) => set({ bench, placing: undefined, connecting: undefined }),
  openBrain: (board) => set({ brain: { board }, placing: undefined, connecting: undefined }),
  closeBrain: () => set({ brain: undefined }),

  load: async () => {
    const raw = await idbGet(KEY).catch(() => undefined)
    const parsed = Garden.safeParse(raw)
    set({ garden: parsed.success ? parsed.data : undefined, loaded: true })
  },
  set: (g) => {
    save(g)
    set({ garden: g, past: [], future: [], selected: undefined })
  },
  edit: (fn) => {
    const g = get().garden
    if (!g) return
    const next = produce(g, (d) => {
      fn(d)
      reattachPipes(d)
      pruneWiring(d)
      d.updatedAt = new Date().toISOString()
    })
    if (next === g) return
    save(next)
    set({ garden: next, past: [...get().past, g].slice(-LIMIT), future: [] })
  },
  undo: () => {
    const { past, garden, future } = get()
    const prev = past[past.length - 1]
    if (!prev || !garden) return
    save(prev)
    set({ garden: prev, past: past.slice(0, -1), future: [garden, ...future] })
  },
  redo: () => {
    const { past, garden, future } = get()
    const next = future[0]
    if (!next || !garden) return
    save(next)
    set({ garden: next, past: [...past, garden], future: future.slice(1) })
  },
  // on phones the picker sheet and the inspector share the bottom of the screen: only one at a time
  select: (id) => set({ selected: id, selectedPipe: undefined, placing: id ? undefined : get().placing, ...(id && onPhone() ? { tab: undefined } : {}) }),
  selectPipe: (id) => set({ selectedPipe: id, selected: undefined, placing: undefined, ...(id && onPhone() ? { tab: undefined } : {}) }),
  connect: (c) => set({ connecting: c, placing: undefined, selected: c ? undefined : get().selected, selectedPipe: c ? undefined : get().selectedPipe }),
  place: (p) => set({ placing: p, selected: undefined, selectedPipe: undefined, connecting: undefined }),
  openTab: (t) => set({ tab: get().tab === t ? undefined : t, ...(t && onPhone() ? { selected: undefined, selectedPipe: undefined } : {}) }),
  setView: (v) => set({ view: v }),
  setDragging: (id) => set({ dragging: id }),
}))

/** helpers that read the current garden */
export const childrenOf = (g: Garden, id: string): Item[] => g.items.filter((i) => i.parent === id)

/** where the pointer is on the ground (kept out of the main store so it can change every frame) */
export const usePointer = create<{ x: number; z: number; on: boolean; set: (x: number, z: number, on: boolean) => void }>((set) => ({
  x: 0,
  z: 0,
  on: false,
  set: (x, z, on) => set({ x, z, on }),
}))
