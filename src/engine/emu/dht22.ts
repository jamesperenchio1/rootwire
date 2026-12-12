/**
 * A DHT22 / AM2302 on one wire, seen from the other side: it waits for the board's "start" (line held low for about a
 * millisecond), then answers with the 40-bit frame (humidity x10, temperature x10, checksum) using the real pulse timing.
 * It does not know about boards: the AVR and RP2040 emulators hand it the pin's state changes and let it drive the line.
 */
export interface WireIO {
  /** microseconds on the emulated clock */
  nowUs(): number
  /** pull the line low (false) or let it rest high (true) from the sensor's side */
  drive(high: boolean): void
  /** run `fn` after `us` microseconds of emulated time */
  after(us: number, fn: () => void): void
}

export type McuState = 'low' | 'high' | 'released'

/** the bytes the sensor sends for a reading */
export function dhtFrame(tempC: number, humidity: number): number[] {
  const h = Math.max(0, Math.min(1000, Math.round(humidity * 10)))
  const t = Math.round(Math.abs(tempC) * 10)
  const tw = Math.min(0x7fff, t) | (tempC < 0 ? 0x8000 : 0)
  const b = [h >> 8, h & 255, tw >> 8, tw & 255]
  return [...b, (b[0] + b[1] + b[2] + b[3]) & 255]
}

export class Dht22 {
  /** what the sensor would report now; undefined = not answering (broken or unpowered) */
  reading?: { tempC: number; humidity: number }
  private lowSince = -1
  private busy = false
  private last: McuState = 'released'
  /** answers given, for tests and the status line */
  answers = 0

  constructor(private io: WireIO) {
    io.drive(true)
  }

  /** call whenever the board's side of the wire changes */
  onMcu(state: McuState) {
    if (state === this.last) return
    const was = this.last
    this.last = state
    if (this.busy) return
    if (state === 'low') {
      this.lowSince = this.io.nowUs()
      return
    }
    // released (or left high) after a long low = a start signal
    if (was === 'low' && this.lowSince >= 0 && this.io.nowUs() - this.lowSince >= 800) {
      this.lowSince = -1
      this.respond()
    }
  }

  private respond() {
    const r = this.reading
    if (!r || Number.isNaN(r.tempC) || Number.isNaN(r.humidity)) return
    const frame = dhtFrame(r.tempC, r.humidity)
    this.busy = true
    const steps: [boolean, number][] = [
      [false, 80],
      [true, 80],
    ]
    for (const byte of frame)
      for (let i = 7; i >= 0; i--) {
        steps.push([false, 50])
        steps.push([true, (byte >> i) & 1 ? 70 : 27])
      }
    steps.push([false, 50])
    let t = 40 // the sensor answers 20-40 us after the start signal ends
    for (const [level, us] of steps) {
      const at = t
      this.io.after(at, () => this.io.drive(level))
      t += us
    }
    this.io.after(t, () => {
      this.io.drive(true)
      this.busy = false
      this.answers++
    })
  }
}
