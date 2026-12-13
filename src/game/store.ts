'use client'
/**
 * The game's store: one `GameState` for the active game garden, saved in IndexedDB beside the garden (not inside it, so
 * undo can never take your coins back and a coin ticking up never re-renders the 3D scene).
 */
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { produce } from 'immer'
import { create } from 'zustand'
import { setClockSource } from '@/lib/clock'
import type { Garden } from '@/model/garden'
import { START_DATE } from './balance'
import { DEFAULT_SPEED, fillContracts, type GameState, newGame } from './state'

export type Tone = 'good' | 'info' | 'bad' | 'gold'
export interface FeedLine {
  id: number
  text: string
  tone: Tone
  at: number
}
export type PanelTab = 'contracts' | 'upgrades' | 'land' | 'market'

const key = (id: string) => `rootwire:game:${id}`

interface GameStore {
  s?: GameState
  feed: FeedLine[]
  /** the Farm panel: closed, or the tab it shows */
  panel?: PanelTab
  setPanel: (p?: PanelTab) => void
  /** spots left by picked plants, for the replanting crew */
  spots: { parent?: string; x: number; z: number; plantId: string }[]
  /** make the game state match the garden that is open (load it, or create it for a garden that just became a game) */
  sync: (g?: Garden) => Promise<void>
  update: (fn: (s: GameState) => void) => void
  say: (text: string, tone?: Tone) => void
  /** a fresh state for a garden that has just started a game */
  begin: (gardenId: string, startMs?: number) => void
}

let nextId = 1
let timer: ReturnType<typeof setTimeout> | undefined
function persist(s: GameState) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    idbSet(key(s.gardenId), { ...s, savedAt: Date.now() }).catch(() => {})
  }, 1000)
}

export const useGame = create<GameStore>((set, get) => ({
  feed: [],
  spots: [],
  setPanel: (panel) => set({ panel }),
  say: (text, tone = 'info') => set((st) => ({ feed: [...st.feed, { id: nextId++, text, tone, at: Date.now() }].slice(-8) })),
  update: (fn) => {
    const s = get().s
    if (!s) return
    const next = produce(s, fn)
    if (next === s) return
    set({ s: next })
    persist(next)
  },
  begin: (gardenId, startMs) => {
    const s = produce(newGame(gardenId, startMs), (d) => void fillContracts(d))
    set({ s, feed: [], spots: [], panel: undefined })
    persist(s)
    attachClock()
  },
  sync: async (g) => {
    if (!g?.game) {
      if (get().s) set({ s: undefined, spots: [] })
      setClockSource(undefined)
      return
    }
    if (get().s?.gardenId === g.id) return
    const raw = (await idbGet(key(g.id)).catch(() => undefined)) as GameState | undefined
    // the garden may have changed while we waited
    if (raw && raw.v === 1 && raw.gardenId === g.id) {
      const s = produce(raw, (d) => {
        d.speed ||= DEFAULT_SPEED
        fillContracts(d)
      })
      set({ s, feed: [], spots: [] })
    } else {
      // a game garden with no saved game (copied, or restored from a file): carry on from its newest planting
      const planted = g.items.map((i) => (i.plantedAt ? Date.parse(i.plantedAt) : 0)).filter(Number.isFinite)
      get().begin(g.id, planted.length ? Math.max(START_DATE, ...planted) : undefined)
    }
    attachClock()
  },
}))

function attachClock() {
  setClockSource(() => useGame.getState().s?.clock ?? Date.now())
}

if (typeof window !== 'undefined') Object.assign(window, { __game: useGame })
