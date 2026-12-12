/**
 * A Raspberry Pi Pico in rp2040js (MIT) running the official MicroPython firmware. `main.py` is typed into the board over
 * its USB serial port (paste mode), like pasting into Thonny, so the program runs exactly as the generated file reads.
 * The emulated clock only advances when the world runs it: sleeping in `time.sleep_ms` costs almost nothing.
 *
 * The Pico 2 W in the catalogue has an RP2350; this model is the RP2040 Pico, whose MicroPython is the same for these programs.
 */
import { GPIOPinState, type Logger, Simulator, USBCDC } from 'rp2040js'
import { bootromB1 } from './bootrom'
import { Dht22 } from './dht22'
import type { EmuBoard, PinDrive } from './types'

const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {} }
const NS_PER_CYCLE = 8 // 125 MHz

/** the UF2 flash image (MicroPython) into the emulated flash */
export function loadUf2(mcu: Simulator['rp2040'], uf2: Uint8Array) {
  const dv = new DataView(uf2.buffer, uf2.byteOffset, uf2.byteLength)
  for (let o = 0; o + 512 <= uf2.length; o += 512) {
    if (dv.getUint32(o, true) !== 0x0a324655) continue
    const addr = dv.getUint32(o + 12, true)
    const n = dv.getUint32(o + 16, true)
    mcu.flash.set(uf2.subarray(o + 32, o + 32 + n), addr - 0x10000000)
  }
}

export class PicoBoard implements EmuBoard {
  readonly kind = 'rp2040' as const
  private sim = new Simulator()
  private cdc: USBCDC
  private serial = ''
  private started = false
  /** the program's first printed line, at the start of a line (the paste echo shows it too, after `=== print("`) */
  private marker: RegExp | undefined = /(^|[\r\n])Rootwire garden brain started\./
  private dht = new Map<number, Dht22>()
  private high = new Map<number, { ns: number; since: number; level: boolean }>()
  private lastLen = 0
  private connected = false
  private pending = ''

  constructor(uf2: Uint8Array, private main: string, o: { relayPins?: number[]; dhtPins?: number[] } = {}) {
    const mcu = this.sim.rp2040
    mcu.logger = quiet
    mcu.loadBootrom(bootromB1)
    loadUf2(mcu, uf2)
    this.cdc = new USBCDC(mcu.usbCtrl)
    this.cdc.onDeviceConnected = () => {
      this.connected = true
    }
    this.cdc.onSerialData = (v) => {
      this.serial += new TextDecoder().decode(v)
    }
    for (let g = 0; g < 30; g++) mcu.gpio[g]?.setInputValue(true) // pull-ups: pins rest high
    for (const g of o.relayPins ?? []) {
      const pin = mcu.gpio[g]
      if (!pin) continue
      const rec = { ns: 0, since: this.sim.clock.nanos, level: pin.value === GPIOPinState.High }
      this.high.set(g, rec)
      pin.addListener((state) => {
        const now = state === GPIOPinState.High
        if (now === rec.level) return
        const t = this.sim.clock.nanos
        if (rec.level) rec.ns += t - rec.since
        rec.level = now
        rec.since = t
      })
    }
    for (const g of o.dhtPins ?? []) {
      const pin = mcu.gpio[g]
      if (!pin) continue
      const clock = this.sim.clock
      const d = new Dht22({
        nowUs: () => clock.nanos / 1000,
        drive: (h) => pin.setInputValue(h),
        after: (us, fn) => {
          clock.createAlarm(fn).schedule(Math.max(1, Math.round(us * 1000)))
        },
      })
      pin.addListener((state) => d.onMcu(state === GPIOPinState.Low ? 'low' : state === GPIOPinState.High ? 'high' : 'released'))
      this.dht.set(g, d)
    }
    mcu.core.PC = 0x10000000
  }

  get time() {
    return this.sim.clock.nanos / 1e9
  }

  private advance(seconds: number) {
    const { clock, rp2040: mcu } = this.sim
    const end = clock.nanos + seconds * 1e9
    while (clock.nanos < end) {
      if (mcu.core.waiting) {
        const next = clock.nanosToNextAlarm
        clock.tick(Math.max(1, Math.min(next > 0 ? next : 1000, end - clock.nanos)))
      } else clock.tick(mcu.core.executeInstruction() * NS_PER_CYCLE)
    }
  }

  private type(text: string) {
    for (const b of new TextEncoder().encode(text)) this.cdc.sendSerialByte(b)
  }

  /** boot MicroPython and paste the program (a few emulated seconds, done once) */
  private boot() {
    this.started = true
    for (let i = 0; i < 400 && !this.connected; i++) this.advance(0.01)
    this.advance(0.2)
    this.type('\x03\x03')
    this.advance(0.2)
    this.type('\x05') // paste mode
    this.advance(0.1)
    const lines = this.main.replace(/\r/g, '').split('\n')
    for (const l of lines) {
      this.type(`${l}\r`)
      this.advance(0.004)
    }
    this.type('\x04')
    this.pending = ''
  }

  run(seconds: number, inputs: Record<number, PinDrive>) {
    if (!this.started) this.boot()
    const mcu = this.sim.rp2040
    for (const [k, d] of Object.entries(inputs)) {
      const g = Number(k)
      if (d.kind === 'analog') {
        const ch = g - 26
        if (ch >= 0 && ch < 4) mcu.adc.channelValues[ch] = Math.max(0, Math.min(4095, Math.round((d.volts / 3.3) * 4095)))
      } else if (d.kind === 'digital') mcu.gpio[g]?.setInputValue(d.high)
      else if (d.kind === 'dht') {
        const dht = this.dht.get(g)
        if (dht) dht.reading = 'missing' in d && d.missing ? undefined : { tempC: d.tempC as number, humidity: d.humidity as number }
      }
    }
    const t0 = this.sim.clock.nanos
    for (const rec of this.high.values()) {
      rec.ns = 0
      rec.since = t0
    }
    this.advance(seconds)
    this.lastLen = this.sim.clock.nanos - t0
    for (const rec of this.high.values()) if (rec.level) rec.ns += this.sim.clock.nanos - rec.since
  }

  duty(gpio: number): number {
    const rec = this.high.get(gpio)
    return !rec || this.lastLen <= 0 ? 0 : Math.max(0, Math.min(1, rec.ns / this.lastLen))
  }

  dhtAnswers(gpio: number) {
    return this.dht.get(gpio)?.answers ?? 0
  }

  takeSerial(): string {
    // everything before the program's own first line is the paste-mode echo
    this.pending += this.serial
    this.serial = ''
    if (!this.marker) {
      const out = this.pending
      this.pending = ''
      return out
    }
    const m = this.marker.exec(this.pending)
    if (!m) return ''
    const out = this.pending.slice(m.index + m[1]!.length)
    this.pending = ''
    this.marker = undefined
    return out
  }
}
