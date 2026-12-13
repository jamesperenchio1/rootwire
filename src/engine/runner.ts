/**
 * SimRunner: owns a world and turns wall-clock time into sim steps. The Web Worker wraps one of these; tests and the
 * fallback in `lib/sim.ts` use it directly on the main thread.
 *
 * Speeds are sim seconds per real second: 1 (real time), 60 (1 min/s), 3600 (1 h/s), 86400 (1 day/s).
 * The step size grows with speed (1 s up to 60 s) so a farm stays fast at one day per second.
 */
import type { Garden } from '@/model/garden'
import { carryState } from './carry'
import { fastForward, jumpTo, poke as pokeWorld, type Poke, replaceRules } from './control'
import { EMU_MAX_SPEED } from './emu/types'
import type { Rule } from './rules'
import { makeSnapshot } from './snapshot'
import { step } from './step'
import type { Snapshot, World } from './types'
import { createWorld, type LoadOptions } from './world'

export const SPEEDS = [1, 60, 3600, 86400] as const

/** step size in sim seconds for a speed */
export const stepSizeFor = (speed: number) => Math.max(1, Math.min(60, speed / 20))

export class SimRunner {
  world?: World
  speed = 60
  running = false
  private carry = 0
  private lastSeq = 0
  private garden?: Garden
  private opts: LoadOptions = {}

  load(garden: Garden, opts: LoadOptions = {}): Snapshot {
    this.garden = garden
    this.opts = { ...opts, carry: false }
    const prev = this.world
    this.world = createWorld(garden, opts)
    if (opts.carry && prev) carryState(prev, this.world)
    this.syncEmu()
    this.carry = 0
    this.lastSeq = 0
    return this.snapshot()
  }

  /** start the same garden again from the beginning */
  reset(): Snapshot | undefined {
    if (!this.garden) return undefined
    this.running = false
    this.opts.emu?.restart()
    return this.load(this.garden, this.opts)
  }

  play(speed?: number) {
    if (speed) this.speed = speed
    this.running = true
    this.syncEmu()
  }
  pause() {
    this.running = false
  }
  setSpeed(speed: number) {
    this.speed = Math.max(0.1, speed)
    this.syncEmu()
  }

  /** real code only runs when the world is slow enough for the emulators to follow; above that the rules take over */
  private syncEmu() {
    const emu = this.world?.emu
    if (emu) emu.enabled = this.speed <= EMU_MAX_SPEED
  }

  /** advance by real time. `budgetMs` stops the loop early on a slow device (the sim then runs slower than asked). */
  advance(wallMs: number, budgetMs = 45): number {
    const w = this.world
    if (!w || !this.running) return 0
    this.carry += (Math.min(wallMs, 500) / 1000) * this.speed
    // emulated boards need small steps so their clocks stay smooth (and the worker stays responsive)
    const h = w.emu?.enabled ? Math.min(0.05, stepSizeFor(this.speed)) : stepSizeFor(this.speed)
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
    let n = 0
    while (this.carry >= h) {
      step(w, h)
      this.carry -= h
      n++
      if ((n & (w.emu?.enabled ? 0 : 15)) === 0) {
        const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
        if (t1 - t0 > budgetMs) {
          this.carry = Math.min(this.carry, h * 2)
          break
        }
      }
    }
    return n
  }

  /** simulate `seconds` right now (tests, "skip ahead") */
  run(seconds: number, h = stepSizeFor(this.speed)) {
    if (this.world) fastForward(this.world, seconds, h)
  }

  setTime(ms: number): boolean {
    if (!this.world) return false
    if (ms < this.world.t) {
      if (!this.garden) return false
      this.opts.emu?.restart()
      this.load(this.garden, { ...this.opts, startMs: ms })
      return true
    }
    return jumpTo(this.world, ms)
  }

  poke(id: string, patch: Poke) {
    if (this.world) pokeWorld(this.world, id, patch)
  }

  setRules(rules: Rule[]) {
    if (this.world) replaceRules(this.world, rules)
  }

  /** the picture of the world now. `events` holds only what is new since the last snapshot. */
  snapshot(): Snapshot {
    const w = this.world as World
    const snap = makeSnapshot(w, { speed: this.speed, running: this.running, sinceSeq: this.lastSeq })
    this.lastSeq = w.seq
    return snap
  }
}
