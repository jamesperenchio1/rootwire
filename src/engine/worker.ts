/// <reference lib="webworker" />
/**
 * Web Worker entry. Messages (all plain JSON, structured-cloned):
 *
 * to the worker (`ToWorker`)
 *   { type:'load', garden, weather?, seed?, startMs?, options?, rules?, levels? }  build a new world (replaces the old one)
 *   { type:'play', speed? }      start (or resume) at `speed` sim seconds per real second
 *   { type:'pause' }
 *   { type:'setSpeed', speed }   1 | 60 | 3600 | 86400, or any number
 *   { type:'setTime', ms }       jump the clock to UTC ms: forward simulates the gap, backward restarts the run there
 *   { type:'poke', id, patch }   see `Poke` in control.ts (force a pump on, break a sensor, set a tank level, weather...)
 *   { type:'rules', rules }      swap the rules while running
 *   { type:'reset' }             restart the same garden from the beginning
 *   { type:'snapshot' }          ask for a snapshot now
 *
 * from the worker (`FromWorker`)
 *   { type:'ready' }                      the worker is up
 *   { type:'snapshot', snap: Snapshot }   about every 100 ms while running, and after every command
 *   { type:'error', message }
 */
import type { Garden } from '@/model/garden'
import { buildHub } from './emu/build'
import type { Poke } from './control'
import type { Rule } from './rules'
import { SimRunner } from './runner'
import type { Snapshot } from './types'
import type { LoadOptions } from './world'

export type ToWorker =
  | ({ type: 'load'; garden: Garden } & LoadOptions)
  | { type: 'play'; speed?: number }
  | { type: 'pause' }
  | { type: 'setSpeed'; speed: number }
  | { type: 'setTime'; ms: number }
  | { type: 'poke'; id: string; patch: Poke }
  | { type: 'rules'; rules: Rule[] }
  | { type: 'reset' }
  | { type: 'snapshot' }

export type FromWorker = { type: 'ready' } | { type: 'snapshot'; snap: Snapshot } | { type: 'error'; message: string }

// hydraulics.ts reads process.env.HDBG while solving; a worker has no `process`
const g = globalThis as unknown as { process?: { env: Record<string, string | undefined> } }
g.process ??= { env: {} }

const ctx = self as unknown as DedicatedWorkerGlobalScope
const runner = new SimRunner()
const post = (m: FromWorker) => ctx.postMessage(m)
let last = performance.now()
let lastSnap = 0
let timer: ReturnType<typeof setInterval> | undefined

function tick() {
  const now = performance.now()
  const dt = now - last
  last = now
  try {
    if (runner.running) runner.advance(dt)
    if (runner.world && (runner.running ? now - lastSnap >= 100 : false)) {
      lastSnap = now
      post({ type: 'snapshot', snap: runner.snapshot() })
    }
  } catch (e) {
    runner.pause()
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}

const send = () => {
  if (runner.world) post({ type: 'snapshot', snap: runner.snapshot() })
}

// messages are handled one at a time, in order (a load may have to fetch the MicroPython image first)
let queue: Promise<void> = Promise.resolve()
ctx.onmessage = (ev: MessageEvent<ToWorker>) => {
  queue = queue.then(() => handle(ev.data)).catch((e) => post({ type: 'error', message: e instanceof Error ? e.message : String(e) }))
}

async function handle(m: ToWorker) {
  try {
    switch (m.type) {
      case 'load': {
        const { type: _t, garden, emuPrograms, ...opts } = m
        void _t
        runner.pause()
        let emu: LoadOptions['emu']
        if (emuPrograms?.length) {
          try {
            emu = await buildHub(emuPrograms)
          } catch (e) {
            post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
          }
        }
        runner.load(garden, { ...opts, emu })
        send()
        break
      }
      case 'play':
        last = performance.now()
        runner.play(m.speed)
        if (!timer) timer = setInterval(tick, 25)
        send()
        break
      case 'pause':
        runner.pause()
        send()
        break
      case 'setSpeed':
        runner.setSpeed(m.speed)
        send()
        break
      case 'setTime':
        runner.setTime(m.ms)
        send()
        break
      case 'poke':
        runner.poke(m.id, m.patch)
        send()
        break
      case 'rules':
        runner.setRules(m.rules)
        break
      case 'reset':
        runner.reset()
        send()
        break
      case 'snapshot':
        send()
        break
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
post({ type: 'ready' })
export {}
