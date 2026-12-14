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
import { getCity } from '@/engine/cities'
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
  /** how often things break by themselves: 0 never, 1 realistic, 3 a bad year */
  faultRate: number
  setFaultRate: (n: number) => void
  /** the water from the tap: see WATERS in engine/hydro/products.ts */
  tapWater: string
  setTapWater: (id: string) => void
  /** simulate a city's climate (undefined = where the garden is) ; with real weather on, the garden's own real weather is used and the city is ignored */
  cityId?: string
  realWeather: boolean
  setCity: (id: string | undefined) => void
  setRealWeather: (on: boolean) => void
  /** real code (M4): what the emulators are doing, in plain words, and whether a build is under way */
  emuNotes: string[]
  emuBusy: boolean
  /** leave play mode: the editor goes back to its normal look */
  clear: () => void
}

export const usePlay = create<PlayUi>((set) => ({
  feedOpen: false,
  setFeed: (feedOpen) => set({ feedOpen }),
  flyTo: (id) => set((s) => ({ fly: { id, n: (s.fly?.n ?? 0) + 1 } })),
  gardener: true,
  faultRate: 1,
  setFaultRate: (faultRate) => set({ faultRate }),
  tapWater: 'tap',
  setTapWater: (tapWater) => set({ tapWater }),
  cityId: undefined,
  realWeather: true,
  setCity: (cityId) => set({ cityId }),
  setRealWeather: (realWeather) => set({ realWeather }),
  emuNotes: [],
  emuBusy: false,
  setGardener: (gardener) => set({ gardener }),
  clear: () => set({ snap: undefined }),
}))

if (typeof window !== 'undefined') {
  useSim.subscribe((s) => {
    if (s.snap && s.snap !== usePlay.getState().snap) usePlay.setState({ snap: s.snap })
  })
}

/** the weather the engine should use: what climate.ts already fetched (or its own typical weather); toggled off, a chosen city's typical climate */
export function weatherOpts(): LoadOptions['weather'] {
  const { cityId, realWeather } = usePlay.getState()
  // a chosen city with real weather off: its typical weather, whatever the garden's own place says
  if (cityId && !realWeather) return undefined
  const wx = useClimate.getState().wx
  if (!wx) return undefined
  return { days: [...wx.past, ...wx.days] }
}

/** the options every load of the garden uses */
export function loadOpts(startMs?: number): LoadOptions {
  const o: LoadOptions = { weather: weatherOpts(), options: { gardener: usePlay.getState().gardener, faultRate: usePlay.getState().faultRate, tapWater: usePlay.getState().tapWater } }
  const city = getCity(usePlay.getState().cityId ?? '')
  if (city && !usePlay.getState().realWeather) o.climate = { lat: city.lat, lon: city.lon, timezone: city.timezone, normals: city.normals }
  if (startMs !== undefined) o.startMs = startMs
  return o
}

/** the garden the running world was built from (to notice edits) */
let loaded: Garden | undefined
export const loadedGarden = () => loaded

/** does the running world still match this garden? Renaming it or changing game bookkeeping needs no rebuild. */
export function sameWorld(a: Garden | undefined, b: Garden | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.items === b.items && a.pipes === b.pipes && a.wires === b.wires && a.program === b.program && a.soil === b.soil && a.watering === b.watering && a.size === b.size && a.kind === b.kind && a.place === b.place
}

/**
 * Load the garden into the sim. A garden in code mode first gets its boards' programs ready (the Uno sketch is compiled in
 * the browser); boards that cannot run real code are left to the rule runner and the notes say why.
 */
async function loadGarden(g: Garden, startMs?: number, carry?: boolean) {
  const o = loadOpts(startMs)
  if (carry) o.carry = true
  if (g.program.mode === 'code') {
    usePlay.setState({ emuBusy: true })
    try {
      const { prepareEmu } = await import('@/engine/emu/prepare')
      const { browserCompile } = await import('@/engine/emu/browserCompile')
      const p = await prepareEmu(g, { startMs: startMs ?? Date.now(), compile: browserCompile })
      o.emuPrograms = p.programs
      usePlay.setState({ emuNotes: p.notes })
    } catch (e) {
      usePlay.setState({ emuNotes: [`Real code could not start (${e instanceof Error ? e.message : 'unknown error'}); the rule runner is used.`] })
    }
    usePlay.setState({ emuBusy: false })
  } else if (usePlay.getState().emuNotes.length) usePlay.setState({ emuNotes: [] })
  if (loaded !== g) return false // stopped or edited while we were busy
  useSim.getState().load(g, o)
  return true
}

export function startSim(speed?: number, startMs?: number) {
  const g = useGarden.getState().garden
  if (!g) return
  const sim = useSim.getState()
  if (!sim.ready && !usePlay.getState().snap) {
    loaded = g
    if (g.program.mode === 'code') {
      void loadGarden(g, startMs).then((ok) => ok && useSim.getState().play(speed))
      return
    }
    void loadGarden(g, startMs)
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
  if (g.program.mode === 'code') {
    void loadGarden(g, snap.time, true).then((ok) => {
      if (!ok) return
      if (wasRunning) useSim.getState().play(speed)
      else useSim.getState().setSpeed(speed)
    })
    return
  }
  void loadGarden(g, snap.time, true)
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
