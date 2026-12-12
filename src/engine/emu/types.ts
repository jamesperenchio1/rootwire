import type { BoardHw } from '@/lib/blocks/generators/hw'

/** a program for one board, ready to run in an emulator (JSON: crosses the worker boundary) */
export interface EmuProgram {
  board: string
  kind: 'avr' | 'rp2040'
  /** AVR: Intel hex of the compiled sketch */
  hex?: string
  /** RP2040: MicroPython source (main.py) */
  main?: string
  /** which pins the sensors and relays sit on */
  hw: BoardHw
  language: 'arduino' | 'micropython'
}

/** what the world puts on a pin this moment */
export type PinDrive = { kind: 'analog'; volts: number } | { kind: 'digital'; high: boolean } | { kind: 'dht'; tempC: number; humidity: number } | { kind: 'dht'; missing: true; tempC?: undefined; humidity?: undefined }

/** An emulated board: run it for some seconds of emulated time with the sensors as given */
export interface EmuBoard {
  readonly kind: 'avr' | 'rp2040'
  /** advance `seconds` of emulated time */
  run(seconds: number, inputs: Record<number, PinDrive>): void
  /** each relay pin (by GPIO number): share of the last run it was driven high, 0..1 */
  duty(gpio: number): number
  /** text the program printed since the last call */
  takeSerial(): string
  /** emulated seconds so far */
  readonly time: number
}

/** the fastest the world may run for real code to keep up (sim seconds per real second) */
export const EMU_MAX_SPEED = 1
