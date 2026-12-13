/**
 * The simulation as the UI sees it: a zustand store that owns the engine.
 *
 *   const sim = useSim()
 *   sim.load(garden, { weather })     // build a world (call again after the garden changes)
 *   sim.play(60)                      // 1 | 60 | 3600 | 86400  = real time, 1 min/s, 1 h/s, 1 day/s
 *   sim.snap?.items[id]               // latest Snapshot: moisture, level, on, wilt, growth ... (see engine/types.ts)
 *   sim.log                           // plain-English events, newest last
 *
 * The engine runs in a Web Worker (`engine/worker.ts`). Where Workers are not available (tests, odd browsers) the same
 * code runs on the main thread through `SimRunner`. `makeSim({ sync: true, manual: true })` gives a store with no
 * timers: call `tick(ms)` to advance, which is what tests use.
 */
import { create } from 'zustand'
import type { Poke } from '@/engine/control'
import type { Rule } from '@/engine/rules'
import { buildHub } from '@/engine/emu/build'
import { SimRunner } from '@/engine/runner'
import type { SimEvent, Snapshot } from '@/engine/types'
import type { FromWorker, ToWorker } from '@/engine/worker'
import type { LoadOptions } from '@/engine/world'
import type { Garden } from '@/model/garden'

export const SIM_SPEEDS = [
  { id: 1, label: 'Real time' },
  { id: 60, label: '1 min/s' },
  { id: 3600, label: '1 h/s' },
  { id: 21600, label: '6 h/s' },
  { id: 86400, label: '1 day/s' },
] as const

export interface SimStore {
  /** a world is loaded */
  ready: boolean
  running: boolean
  speed: number
  /** UTC ms the current run started at (elapsed and rewind maths) */
  start: number
  /** the latest picture of the world */
  snap?: Snapshot
  /** everything that happened since load, newest last (capped) */
  log: SimEvent[]
  /** what emulated boards printed (Serial monitor), whole lines, newest last (capped) */
  serial: { board: string; line: string }[]
  error?: string
  mode: 'worker' | 'sync'
  load: (garden: Garden, opts?: LoadOptions) => void
  play: (speed?: number) => void
  pause: () => void
  toggle: () => void
  setSpeed: (speed: number) => void
  /** start the run again from the beginning of the loaded garden */
  reset: () => void
  /** jump the clock (UTC ms). Forward simulates the gap, backward restarts there */
  setTime: (ms: number) => void
  /** force a pump on, break a sensor, fill a tank, make it rain... see `Poke` in engine/control.ts */
  poke: (id: string, patch: Poke) => void
  /** swap the rules while running */
  setRules: (rules: Rule[]) => void
  /** stop and free the worker */
  stop: () => void
  /** sync mode only: advance by `ms` of real time (the store has no timer when `manual` is set) */
  tick: (ms: number) => void
}

const LOG_MAX = 300
const SERIAL_MAX = 400

/** keep whole lines per board (a chunk can end mid-line) */
const partial: Record<string, string> = {}
function addSerial(prev: SimStore['serial'], chunks: { board: string; text: string }[]): SimStore['serial'] {
  const out = [...prev]
  for (const c of chunks) {
    const all = ((partial[c.board] ?? '') + c.text).replace(/\r/g, '').split('\n')
    partial[c.board] = all.pop() ?? ''
    for (const line of all) if (line.length) out.push({ board: c.board, line })
  }
  return out.slice(-SERIAL_MAX)
}

export interface SimDriverOptions {
  /** run on the main thread instead of a Worker */
  sync?: boolean
  /** no timers: you call `tick(ms)` yourself (tests) */
  manual?: boolean
}

export function makeSim(o: SimDriverOptions = {}) {
  return create<SimStore>()((set, get) => {
    let worker: Worker | undefined
    let runner: SimRunner | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    let lastWall = 0
    let lastPush = 0
    const wantSync = () => o.sync || typeof Worker === 'undefined'

    const accept = (snap: Snapshot) =>
      set((s) => ({
        snap,
        running: snap.running,
        speed: snap.speed,
        ready: true,
        log: snap.events.length ? [...s.log, ...snap.events].slice(-LOG_MAX) : s.log,
        serial: snap.serial?.length ? addSerial(s.serial, snap.serial) : s.serial,
      }))

    const ensureWorker = (): Worker | undefined => {
      if (worker) return worker
      try {
        const w = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' })
        w.onmessage = (ev: MessageEvent<FromWorker>) => {
          const m = ev.data
          if (m.type === 'snapshot') accept(m.snap)
          else if (m.type === 'error') set({ error: m.message, running: false })
        }
        w.onerror = (e) => {
          // a worker that cannot start: fall back to the main thread with the same garden
          set({ error: e.message || 'The simulation worker failed to start', mode: 'sync' })
        }
        worker = w
        set({ mode: 'worker' })
        return w
      } catch {
        return undefined
      }
    }
    const send = (m: ToWorker) => worker?.postMessage(m)

    const loop = () => {
      if (!runner) return
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      runner.advance(now - lastWall)
      lastWall = now
      if (now - lastPush >= 100) {
        lastPush = now
        accept(runner.snapshot())
      }
    }
    const ensureTimer = () => {
      if (o.manual || timer) return
      lastWall = typeof performance !== 'undefined' ? performance.now() : Date.now()
      timer = setInterval(loop, 25)
    }

    return {
      ready: false,
      running: false,
      speed: 60,
      start: 0,
      log: [],
      serial: [],
      mode: wantSync() ? 'sync' : 'worker',
      load(garden, opts = {}) {
        set({ log: [], serial: [], error: undefined, snap: undefined, ready: false, start: opts.startMs ?? Date.now() })
        if (!wantSync() && ensureWorker()) {
          // structured clone drops nothing the engine needs; the garden is plain JSON
          send({ type: 'load', garden: JSON.parse(JSON.stringify(garden)), ...opts })
          return
        }
        runner ??= new SimRunner()
        set({ mode: 'sync' })
        const r = runner
        const { emuPrograms, ...rest } = opts
        if (emuPrograms?.length)
          void buildHub(emuPrograms)
            .then((emu) => accept(r.load(garden, { ...rest, emu })))
            .catch((e) => {
              set({ error: e instanceof Error ? e.message : String(e) })
              accept(r.load(garden, rest))
            })
        else accept(r.load(garden, rest))
      },
      play(speed) {
        if (worker) send({ type: 'play', speed })
        else if (runner) {
          runner.play(speed)
          ensureTimer()
          accept(runner.snapshot())
        }
      },
      pause() {
        if (worker) send({ type: 'pause' })
        else if (runner) {
          runner.pause()
          accept(runner.snapshot())
        }
      },
      toggle() {
        if (get().running) get().pause()
        else get().play()
      },
      setSpeed(speed) {
        set({ speed })
        if (worker) send({ type: 'setSpeed', speed })
        else if (runner) runner.setSpeed(speed)
      },
      reset() {
        set({ log: [], serial: [] })
        if (worker) send({ type: 'reset' })
        else if (runner) {
          const s = runner.reset()
          if (s) accept(s)
        }
      },
      setTime(ms) {
        if (worker) send({ type: 'setTime', ms })
        else if (runner) {
          runner.setTime(ms)
          accept(runner.snapshot())
        }
      },
      poke(id, patch) {
        if (worker) send({ type: 'poke', id, patch })
        else if (runner) {
          runner.poke(id, patch)
          accept(runner.snapshot())
        }
      },
      setRules(rules) {
        if (worker) send({ type: 'rules', rules })
        else runner?.setRules(rules)
      },
      stop() {
        if (timer) clearInterval(timer)
        timer = undefined
        worker?.terminate()
        worker = undefined
        runner = undefined
        set({ running: false, ready: false, snap: undefined, log: [], serial: [] })
      },
      tick(ms) {
        if (!runner) return
        runner.advance(ms)
        accept(runner.snapshot())
      },
    }
  })
}

/** the app's simulation (client only: creating the Worker happens on first `load`) */
export const useSim = makeSim()
