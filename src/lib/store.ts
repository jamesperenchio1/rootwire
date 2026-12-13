'use client'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { produce } from 'immer'
import { create } from 'zustand'
import { Garden, type Item } from '@/model/garden'
import { markFresh } from './fresh'
import { reattachPipes } from './pipes'
import { migrateLegacyLibrary, saveProject } from './projects'
import { sfx } from './sound'
import { pruneDone } from './schedule'
import { pruneWiring } from './wiring/apply'

export const KEY = 'rootwire:garden'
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
  /** the one selected item (undefined when none or several are selected) */
  selected?: string
  /** everything selected (one id, or many with Shift+click, a box or Ctrl+A) */
  selection: string[]
  /** extra turn (radians) for the thing being placed: R while the ghost is out */
  placeRot: number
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
  /** set when the browser refused to keep the garden (storage full, private mode) */
  saveError?: string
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
  /** close this project and go back to onboarding to start another (the project stays in the projects list) */
  startOver: () => void
  /** every change to the garden goes through here; `label` names the undo step ("Move wall", "AI: warmer living room"); `quiet`: no undo step (the garden tending itself) */
  edit: (fn: (g: Garden) => void, opts?: { coalesce?: string; label?: string; quiet?: boolean }) => void
  undo: () => void
  redo: () => void
  select: (id?: string) => void
  selectMany: (ids: string[]) => void
  toggleSelect: (id: string) => void
  setPlaceRot: (r: number) => void
  /** start/stop one undo step that covers many live edits (dragging a ring or handle) */
  beginGesture: () => void
  endGesture: (label?: string) => void
  selectPipe: (id?: string) => void
  connect: (c?: State['connecting']) => void
  place: (p: Placing) => void
  openTab: (t?: Tab) => void
  setView: (v: '3d' | '2d') => void
  setDragging: (id?: string) => void
}

/** while a gesture runs, edits update the garden but add no undo steps; `gestureBase` is the garden before it */
let gestureBase: Garden | undefined
/** consecutive edits with the same key within this time (arrow-key nudges) become one undo step */
let lastCoalesce: { key: string; at: number } | undefined
const COALESCE_MS = 700

/** while something returns true (an assistant proposal on show), edits, undo and redo are refused */
let editLock: (() => boolean) | undefined
export const lockEdits = (fn: () => boolean) => {
  editLock = fn
}

/** the label of the change that produced each garden state (keyed by the immutable state, so undo/redo need no bookkeeping) */
const labels = new WeakMap<Garden, string>()
export const labelOf = (g: Garden | undefined) => (g ? labels.get(g) : undefined)
/** the undo history, oldest first: each entry is the change that led to that state */
export function historyOf(s: { past: Garden[]; garden?: Garden; future: Garden[] }) {
  const done = [...s.past.slice(1), ...(s.garden ? [s.garden] : [])].map((g) => labels.get(g) ?? 'Edit')
  const undone = s.future.map((g) => labels.get(g) ?? 'Edit')
  return { done: s.past.length ? done : [], undone }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
/** only shout about a refused write once per session, not on every keystroke */
let warned = false
function save(g: Garden) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    Promise.all([idbSet(KEY, g), saveProject(g)])
      .then(() => {
        if (!warned) return
        warned = false
        useGarden.setState({ saveError: undefined })
      })
      .catch(() => {
        // the garden only exists in this browser, so a refused write is the one failure worth a toast
        if (warned) return
        warned = true
        useGarden.setState({ saveError: 'This browser refused to store the garden. Your work is safe on screen — save a copy from Settings.' })
        useGarden.getState().say('Couldn’t save — storage is full or blocked. Save a copy in Settings.', true)
      })
  }, 300)
}

export const useGarden = create<State>((set, get) => ({
  loaded: false,
  past: [],
  future: [],
  placing: undefined,
  selection: [],
  placeRot: 0,
  view: '3d',
  growth: 'grown',
  setGrowth: (growth) => set({ growth }),
  say: (text, bad) => {
    if (bad) sfx('nope')
    set({ toast: { text, bad, at: Date.now() } })
  },
  openBench: (bench) => set({ bench, placing: undefined, connecting: undefined }),
  openBrain: (board) => set({ brain: { board }, placing: undefined, connecting: undefined }),
  closeBrain: () => set({ brain: undefined }),

  load: async () => {
    // gardens parked by the old "My gardens" switcher join the project list (once)
    await migrateLegacyLibrary().catch(() => 0)
    const raw = await idbGet(KEY).catch(() => undefined)
    const parsed = Garden.safeParse(raw)
    if (parsed.success) {
      // a garden from before projects existed joins the list the first time it is opened
      void saveProject(parsed.data).catch(() => {})
      return set({ garden: parsed.data, loaded: true })
    }
    if (raw === undefined) return set({ garden: undefined, loaded: true })
    // a stored garden we cannot read is not the same as no garden: keep a copy so the next edit cannot erase it
    void idbSet(`rootwire:garden:unreadable:${new Date().toISOString()}`, raw).catch(() => {})
    set({
      garden: undefined,
      loaded: true,
      saveError: 'The saved garden could not be read, so it was set aside instead of overwritten. Open a backup file from Settings if you have one.',
    })
  },
  startOver: () => {
    clearTimeout(saveTimer)
    // the pending autosave is cancelled, so the project's latest state is written now
    const cur = get().garden
    if (cur) void saveProject(cur).catch(() => {})
    void idbSet(KEY, undefined).catch(() => {})
    set({
      garden: undefined,
      past: [],
      future: [],
      selected: undefined,
      selection: [],
      selectedPipe: undefined,
      placing: undefined,
      toast: undefined,
      saveError: undefined,
    })
  },
  set: (g) => {
    save(g)
    set({ garden: g, past: [], future: [], selected: undefined })
  },
  edit: (fn, opts) => {
    const g = get().garden
    if (!g) return
    // a proposal on show: background tending waits silently, a person's edit gets told why
    if (editLock?.()) return opts?.quiet ? undefined : get().say('Accept or reject the assistant’s proposal first.', true)
    const next = produce(g, (d) => {
      fn(d)
      reattachPipes(d)
      pruneWiring(d)
      pruneDone(d)
      d.updatedAt = new Date().toISOString()
    })
    if (next === g) return
    if (opts?.label) labels.set(next, opts.label)
    else if (gestureBase) labels.set(next, labels.get(g) ?? 'Edit')
    save(next)
    if (next.items.length > g.items.length) {
      markFresh(g, next)
      sfx('place')
    } else if (next.items.length < g.items.length) sfx('remove')
    if (opts?.quiet) return set({ garden: next })
    if (gestureBase) return set({ garden: next, future: [] })
    const now = Date.now()
    const merge = !!opts?.coalesce && lastCoalesce?.key === opts.coalesce && now - lastCoalesce.at < COALESCE_MS && get().past.length > 0
    lastCoalesce = opts?.coalesce ? { key: opts.coalesce, at: now } : undefined
    set({ garden: next, past: merge ? get().past : [...get().past, g].slice(-LIMIT), future: [] })
  },
  beginGesture: () => {
    if (!gestureBase) gestureBase = get().garden
    lastCoalesce = undefined
  },
  endGesture: (label) => {
    const base = gestureBase
    gestureBase = undefined
    const g = get().garden
    if (g && label) labels.set(g, label)
    if (base && g && base !== g) set({ past: [...get().past, base].slice(-LIMIT), future: [] })
  },
  undo: () => {
    if (editLock?.()) return
    lastCoalesce = undefined
    const { past, garden, future } = get()
    const prev = past[past.length - 1]
    if (!prev || !garden) return
    save(prev)
    set({ garden: prev, past: past.slice(0, -1), future: [garden, ...future] })
  },
  redo: () => {
    if (editLock?.()) return
    lastCoalesce = undefined
    const { past, garden, future } = get()
    const next = future[0]
    if (!next || !garden) return
    save(next)
    set({ garden: next, past: [...past, garden], future: future.slice(1) })
  },
  // on phones the picker sheet and the inspector share the bottom of the screen: only one at a time
  selectMany: (ids) => set({ selection: ids, selected: ids.length === 1 ? ids[0] : undefined, selectedPipe: undefined, placing: ids.length ? undefined : get().placing, connecting: undefined }),
  toggleSelect: (id) => {
    const cur = get().selection
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
    get().selectMany(next)
  },
  setPlaceRot: (placeRot) => set({ placeRot }),
  select: (id) => set({ selection: id ? [id] : [], selected: id, selectedPipe: undefined, placing: id ? undefined : get().placing, ...(id && onPhone() ? { tab: undefined } : {}) }),
  selectPipe: (id) => set({ selectedPipe: id, selected: undefined, placing: undefined, ...(id && onPhone() ? { tab: undefined } : {}) }),
  connect: (c) => set({ connecting: c, placing: undefined, selected: c ? undefined : get().selected, selectedPipe: c ? undefined : get().selectedPipe }),
  place: (p) => set({ placing: p, placeRot: 0, selection: [], selected: undefined, selectedPipe: undefined, connecting: undefined }),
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

// keep `selection` and `selected` in step however they were set, and drop ids that no longer exist
useGarden.subscribe((s, prev) => {
  if (s.selected !== prev.selected && s.selected !== undefined && !(s.selection.length === 1 && s.selection[0] === s.selected)) useGarden.setState({ selection: [s.selected] })
  else if (s.selected !== prev.selected && s.selected === undefined && s.selection.length === 1 && s.selection[0] === prev.selected) useGarden.setState({ selection: [] })
  else if (s.garden !== prev.garden && s.selection.length) {
    const ids = new Set(s.garden?.items.map((i) => i.id))
    const keep = s.selection.filter((id) => ids.has(id))
    if (keep.length !== s.selection.length) useGarden.setState({ selection: keep, selected: keep.length === 1 ? keep[0] : undefined })
  }
})
