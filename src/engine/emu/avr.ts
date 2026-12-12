/**
 * An Arduino Uno in avr8js (MIT): the compiled sketch runs on a real ATmega328P model with its timers, ADC, serial port
 * and GPIO. The world feeds it sensor levels (ADC volts, digital inputs, a DHT22 on a pin) and reads its relay pins.
 */
import { AVRADC, adcConfig, AVRIOPort, AVRTimer, AVRUSART, avrInstruction, CPU, PinState, portBConfig, portCConfig, portDConfig, timer0Config, timer1Config, timer2Config, usart0Config } from 'avr8js'
import { Dht22 } from './dht22'
import type { EmuBoard, PinDrive } from './types'

export const AVR_HZ = 16_000_000

/** parse an Intel hex file into 16-bit program memory words */
export function loadHex(hex: string, flashBytes = 0x8000): Uint16Array {
  const prog = new Uint16Array(flashBytes / 2)
  const u8 = new Uint8Array(prog.buffer)
  let base = 0
  for (const raw of hex.split(/\r?\n/)) {
    const l = raw.trim()
    if (!l.startsWith(':')) continue
    const n = Number.parseInt(l.slice(1, 3), 16)
    const addr = Number.parseInt(l.slice(3, 7), 16)
    const type = Number.parseInt(l.slice(7, 9), 16)
    if (type === 0) for (let i = 0; i < n; i++) u8[base + addr + i] = Number.parseInt(l.slice(9 + i * 2, 11 + i * 2), 16)
    else if (type === 2) base = Number.parseInt(l.slice(9, 13), 16) << 4
    else if (type === 4) base = Number.parseInt(l.slice(9, 13), 16) << 16
  }
  return prog
}

/** Uno pin number (D0..D13 = 0..13, A0..A5 = 14..19) -> port and bit */
export function unoPin(gpio: number): { port: 'B' | 'C' | 'D'; bit: number } {
  if (gpio <= 7) return { port: 'D', bit: gpio }
  if (gpio <= 13) return { port: 'B', bit: gpio - 8 }
  return { port: 'C', bit: gpio - 14 }
}

export class AvrBoard implements EmuBoard {
  readonly kind = 'avr' as const
  readonly cpu: CPU
  private ports: Record<'B' | 'C' | 'D', AVRIOPort>
  private adc: AVRADC
  private usart: AVRUSART
  private serial = ''
  private dht = new Map<number, Dht22>()
  /** cycles each watched pin spent high, and the cycle it last changed */
  private high = new Map<number, { cycles: number; since: number; level: boolean }>()
  private lastRunStart = 0
  private lastRunEnd = 0
  private watched = new Set<number>()

  constructor(hex: string, o: { relayPins?: number[]; dhtPins?: number[] } = {}) {
    this.cpu = new CPU(loadHex(hex))
    new AVRTimer(this.cpu, timer0Config)
    new AVRTimer(this.cpu, timer1Config)
    new AVRTimer(this.cpu, timer2Config)
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) }
    this.adc = new AVRADC(this.cpu, adcConfig)
    this.usart = new AVRUSART(this.cpu, usart0Config, AVR_HZ)
    this.usart.onByteTransmit = (b) => {
      this.serial += String.fromCharCode(b)
    }
    // every digital input rests high (the sketches use pull-ups); the world pulls pins low
    for (let g = 0; g <= 19; g++) {
      const p = unoPin(g)
      this.ports[p.port].setPin(p.bit, true)
    }
    for (const g of o.relayPins ?? []) this.watch(g)
    for (const g of o.dhtPins ?? []) {
      const { port, bit } = unoPin(g)
      const prt = this.ports[port]
      const d = new Dht22({
        nowUs: () => this.cpu.cycles / (AVR_HZ / 1e6),
        drive: (h) => prt.setPin(bit, h),
        after: (us, fn) => {
          this.cpu.addClockEvent(fn, Math.max(1, Math.round(us * (AVR_HZ / 1e6))))
        },
      })
      const state = () => {
        const s = prt.pinState(bit)
        return s === PinState.Low ? 'low' : s === PinState.High ? 'high' : 'released'
      }
      prt.addListener(() => d.onMcu(state()))
      this.dht.set(g, d)
    }
  }

  get time() {
    return this.cpu.cycles / AVR_HZ
  }

  private watch(gpio: number) {
    if (this.watched.has(gpio)) return
    this.watched.add(gpio)
    const { port, bit } = unoPin(gpio)
    const prt = this.ports[port]
    const rec = { cycles: 0, since: this.cpu.cycles, level: prt.pinState(bit) === PinState.High }
    this.high.set(gpio, rec)
    prt.addListener(() => {
      const now = prt.pinState(bit) === PinState.High
      if (now === rec.level) return
      if (rec.level) rec.cycles += this.cpu.cycles - rec.since
      rec.level = now
      rec.since = this.cpu.cycles
    })
  }

  run(seconds: number, inputs: Record<number, PinDrive>) {
    for (const [k, d] of Object.entries(inputs)) {
      const g = Number(k)
      const { port, bit } = unoPin(g)
      if (d.kind === 'analog') {
        const ch = g - 14
        if (ch >= 0 && ch < 6) this.adc.channelValues[ch] = Math.max(0, Math.min(5, d.volts))
      } else if (d.kind === 'digital') this.ports[port].setPin(bit, d.high)
      else if (d.kind === 'dht') {
        const dht = this.dht.get(g)
        if (dht) dht.reading = 'missing' in d && d.missing ? undefined : { tempC: d.tempC as number, humidity: d.humidity as number }
      }
    }
    const start = this.cpu.cycles
    for (const rec of this.high.values()) {
      rec.cycles = 0
      rec.since = start
    }
    const end = start + Math.round(seconds * AVR_HZ)
    const cpu = this.cpu
    while (cpu.cycles < end) {
      avrInstruction(cpu)
      cpu.tick()
    }
    this.lastRunStart = start
    this.lastRunEnd = cpu.cycles
    for (const rec of this.high.values()) if (rec.level) rec.cycles += cpu.cycles - rec.since
  }

  duty(gpio: number): number {
    const rec = this.high.get(gpio)
    const len = this.lastRunEnd - this.lastRunStart
    if (!rec || len <= 0) return 0
    return Math.max(0, Math.min(1, rec.cycles / len))
  }

  dhtAnswers(gpio: number) {
    return this.dht.get(gpio)?.answers ?? 0
  }

  takeSerial() {
    const s = this.serial
    this.serial = ''
    return s
  }
}
