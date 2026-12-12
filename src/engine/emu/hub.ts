/**
 * The emulator hub: owns the emulated boards of one world and, every engine step, runs them, and hands back what their
 * relay pins did. The engine's rule runner stays the default: a board only appears here when the garden is in code mode and
 * the board can be emulated, and the hub is switched off at speeds the emulator cannot keep up with.
 */
import { EMU_MAX_SPEED, type EmuBoard, type EmuProgram } from './types'
import { AvrBoard } from './avr'
import { PicoBoard } from './rp2040'
import { relayLevel, sensorDrives } from './bridge'
import type { World } from '../types'

export interface SerialChunk {
  board: string
  text: string
}

export interface HubOutput {
  /** item id -> level (0..1) the emulated relay pin asks for */
  levels: Record<string, number>
  serial: SerialChunk[]
}

interface Running {
  program: EmuProgram
  board: EmuBoard
  /** serial bytes not yet split into lines */
  rest: string
}

export class EmuHub {
  /** switched off when the world runs faster than the emulators can follow */
  enabled = true
  readonly boards: Running[] = []
  /** the item ids this hub drives (so the rule runner can leave them alone) */
  readonly driven = new Set<string>()
  constructor(
    private programs: EmuProgram[],
    private assets: { uf2?: Uint8Array } = {},
  ) {
    this.restart()
  }

  /** power-cycle every board (a new run of the same garden) */
  restart() {
    this.boards.length = 0
    this.driven.clear()
    const { programs, assets } = this
    for (const p of programs) {
      const relayPins = p.hw.actuators.flatMap((a) => (a.pin ? [a.pin.gpio] : []))
      const dhtPins = p.hw.sensors.filter((s) => s.smartId === 'sensor-dht22').flatMap((s) => Object.values(s.pins).map((x) => x.gpio))
      let board: EmuBoard
      if (p.kind === 'avr') board = new AvrBoard(p.hex ?? '', { relayPins, dhtPins })
      else {
        if (!assets.uf2) throw new Error('The MicroPython image for the Pico is missing.')
        board = new PicoBoard(assets.uf2, p.main ?? '', { relayPins, dhtPins })
      }
      this.boards.push({ program: p, board, rest: '' })
      for (const a of p.hw.actuators) if (a.pin) this.driven.add(a.item)
    }
  }

  /** run every board for `dt` seconds of world time; returns relay levels and what was printed */
  tick(w: World, dt: number): HubOutput {
    const out: HubOutput = { levels: {}, serial: [] }
    for (const b of this.boards) {
      const { program, board } = b
      board.run(dt, sensorDrives(w, program.hw))
      for (const a of program.hw.actuators) if (a.pin) out.levels[a.item] = relayLevel(a, board.duty(a.pin.gpio))
      const text = board.takeSerial()
      if (text) out.serial.push({ board: program.board, text })
    }
    return out
  }

  /** the speed limit: sim seconds per real second the emulators can follow */
  static maxSpeed = EMU_MAX_SPEED
}

/** split printed text into whole lines (keeps the unfinished tail for next time) */
export function lines(b: { rest: string }, chunk: string): string[] {
  const all = (b.rest + chunk).replace(/\r/g, '').split('\n')
  b.rest = all.pop() ?? ''
  return all.filter((l) => l.length)
}
