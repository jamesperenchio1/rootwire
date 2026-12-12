'use client'
/**
 * Everything the play UI shares: the picture of the world to draw (kept while a re-load is under way, so nothing
 * flickers), the event feed's open state, "fly the camera to this item" requests, and the start/stop helpers.
 */
import { create } from 'zustand'
import type { Snapshot } from '@/engine/types'
import type { LoadOptions } from '@/engine/world'
import type { Garden } from '@/model/garden'
import { useGarden } from './store'
import { useSim } from './sim'
import { useClimate } from './useClimate'

interface PlayUi {
  /** the world as last reported; stays put while the garden is re-loaded after an edit */
  snap?: Snapshot
  feedOpen: boolean
  setFeed: (open: boolean) => void
  /** ask the camera to fly to an item */
  fly?: { id: string; n: number }
  flyTo: (id: string) => void
  /** the virtual gardener (waters by hand when plants are very dry) */
  gardener: boolean
  setGardener: (on: boolean) => void
  /** leave play mode: the editor goes back to its normal look */
  clear: () => void
}

export const usePlay = create<PlayUi>((set) => ({
  feedOpen: false,
  setFeed: (feedOpen) => set({ feedOpen }),
  flyTo: (id) => set((s) => ({ fly: { id, n: (s.fly?.n ?? 0) + 1 } })),
  gardener: true,
  setGardener: (gardener) => set({ gardener }),
  clear: () => set({ snap: undefined }),
}))

if (typeof window !== 'undefined') {
  useSim.subscribe((s) => {
    if (s.snap && s.snap !== usePlay.getState().snap) usePlay.setState({ snap: s.snap })
  })
}

/** the weather the engine should use: what climate.ts already fetched (or its own typical weather) */
export function weatherOpts(): LoadOptions['weather'] {
  const wx = useClimate.getState().wx
  if (!wx) return undefined
  return { days: [...wx.past, ...wx.days] }
}

/** the options every load of the garden uses */
export function loadOpts(startMs?: number): LoadOptions {
  const o: LoadOptions = { weather: weatherOpts(), options: { gardener: usePlay.getState().gardener } }
  if (startMs !== undefined) o.startMs = startMs
  return o
}

/** the garden the running world was built from (to notice edits) */
let loaded: Garden | undefined
export const loadedGarden = () => loaded

export function startSim(speed?: number, startMs?: number) {
  const g = useGarden.getState().garden
  if (!g) return
  const sim = useSim.getState()
  if (!sim.ready && !usePlay.getState().snap) {
    loaded = g
    sim.load(g, loadOpts(startMs))
  }
  sim.play(speed)
}

// dev and test helpers (like window.__garden)
if (typeof window !== 'undefined') Object.assign(window, { __sim: useSim, __play: usePlay, __startSim: startSim })

/** build the world again from the edited garden, carrying on from the same moment */
export function reloadSim() {
  const g = useGarden.getState().garden
  const sim = useSim.getState()
  const snap = usePlay.getState().snap
  if (!g || !snap) return
  const wasRunning = sim.running
  const speed = sim.speed
  loaded = g
  sim.load(g, loadOpts(snap.time))
  if (wasRunning) sim.play(speed)
  else sim.setSpeed(speed)
}

export function stopSim() {
  loaded = undefined
  useSim.getState().stop()
  usePlay.getState().clear()
}

export function resetSim() {
  useSim.getState().reset()
}

/** is the world showing right now (running or paused) */
export const useLive = () => usePlay((s) => !!s.snap)
