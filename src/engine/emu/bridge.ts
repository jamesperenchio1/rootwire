/**
 * The bridge between the world and an emulated board: what each sensor puts on its pin (volts, a switch to ground, a DHT22
 * frame) and what a relay pin means for the part behind it. The numbers match the calibration constants the generators
 * write into the code, so "dry" in the world is "dry" for the program.
 */
import { getPart } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import type { ActuatorHw, BoardHw, SensorHw } from '@/lib/blocks/generators/hw'
import { readSensor } from '../electronics'
import type { World } from '../types'
import type { PinDrive } from './types'

/** sensor kinds the emulators can wire up */
export const EMULATED_SENSORS = new Set(['sensor-soil', 'sensor-rain', 'sensor-float', 'sensor-dht22'])

/** the ADC reference of the board in volts (Uno 5 V, Pico 3.3 V) */
export const vrefOf = (hw: Pick<BoardHw, 'family'>) => (hw.family === 'uno' ? 5 : 3.3)

/** can this board's program be run for real? and if not, why (plain words) */
export function emulationSupport(hw: BoardHw, used?: Set<string>): { ok: boolean; why: string[] } {
  const why: string[] = []
  if (hw.family === 'esp32') why.push('The ESP32 has no emulator yet, so the garden runs your blocks as rules. The code is still real: download it and flash it.')
  for (const s of hw.sensors) {
    if (used && !used.has(s.item)) continue
    if (!EMULATED_SENSORS.has(s.smartId)) why.push(`${s.name} is not in the emulator yet (it needs ${s.smartId === 'sensor-light' ? 'I2C' : s.smartId === 'sensor-level' ? 'an ultrasonic echo' : 'a digital bus'}), so the garden runs your blocks as rules.`)
  }
  for (const a of hw.actuators) if (!a.pin) why.push(`${a.name} has no relay pin yet, so the garden runs your blocks as rules.`)
  return { ok: why.length === 0, why }
}

function soilFrac(smartId: string, m: number): number {
  const ph = (getPart(getSmart(smartId)?.catalogId ?? '')?.physics ?? {}) as Record<string, number>
  const air = ph.airV_per_supplyV ?? 0.88
  const wet = ph.waterV_per_supplyV ?? 0.4
  return air - (air - wet) * (Math.max(0, Math.min(100, m)) / 100)
}

/** what every wired sensor of the board puts on its pin right now, by GPIO number */
export function sensorDrives(w: World, hw: BoardHw): Record<number, PinDrive> {
  const out: Record<number, PinDrive> = {}
  const vref = vrefOf(hw)
  for (const s of hw.sensors) {
    const rd = (ch: string) => {
      const r = readSensor(w, s.item, ch)
      return r && !Number.isNaN(r.value) ? r.value : undefined
    }
    switch (s.smartId) {
      case 'sensor-soil': {
        const p = s.pins.moisture
        if (!p) break
        const m = rd('moisture')
        // a broken probe reads like an open pin: 0 V
        out[p.gpio] = { kind: 'analog', volts: m === undefined ? 0 : vref * soilFrac(s.smartId, m) }
        break
      }
      case 'sensor-rain': {
        const a = s.pins.rain
        const d = s.pins.raining
        if (a) {
          const r = rd('rain')
          out[a.gpio] = { kind: 'analog', volts: r === undefined ? vref * 0.95 : vref * (0.95 - 0.75 * (r / 100)) }
        }
        if (d) out[d.gpio] = { kind: 'digital', high: !((rd('raining') ?? 0) >= 0.5) } // the comparator pulls low when wet
        break
      }
      case 'sensor-float': {
        const p = s.pins.level
        if (!p) break
        const lvl = rd('level')
        // float up closes the switch to GND (pin LOW); a dead switch leaves the pull-up high = "low water"
        out[p.gpio] = { kind: 'digital', high: lvl === undefined ? true : lvl < 0.5 }
        break
      }
      case 'sensor-dht22': {
        const p = s.pins.temperature ?? s.pins.humidity
        if (!p) break
        const t = rd('temperature')
        const h = rd('humidity')
        out[p.gpio] = t === undefined || h === undefined ? { kind: 'dht', missing: true } : { kind: 'dht', tempC: t, humidity: h }
        break
      }
    }
  }
  return out
}

/** relay energised (0..1) for a part from its pin's duty, taking active-low relays into account */
export const relayLevel = (a: ActuatorHw, pinDuty: number) => (a.activeLow ? 1 - pinDuty : pinDuty)

export type { ActuatorHw, SensorHw }
