/**
 * Air in a room, tent or greenhouse: heat, moisture and CO2 balanced against ventilation, fans, and the devices
 * you put in it (dehumidifier, humidifier, AC, heater, circulation fan).
 *
 * Moisture is tracked as absolute humidity (g of water per m3 of air), the only way to get the physics right:
 * warming the air lowers the relative humidity, plants add vapour as they transpire, venting swaps the room's
 * vapour for the outside's.
 */
import { satVp } from '../weather'

/** g of water per m3 of saturated air at a temperature */
export const ahSat = (tempC: number) => (2167.4 * satVp(tempC)) / (tempC + 273.15)

/** the relative humidity of air holding `ah` g/m3 at `tempC` (it cannot exceed 100: the rest condenses) */
export const rhFrom = (ah: number, tempC: number) => Math.max(3, Math.min(100, (ah / ahSat(tempC)) * 100))

export type RoomDeviceKind = 'dehumidifier' | 'humidifier' | 'ac' | 'heater' | 'circ-fan'

export interface RoomDeviceSpec {
  kind: RoomDeviceKind
  name: string
  /** electrical power, W */
  watts: number
  /** the setpoint the built-in thermostat/hygrostat starts at */
  setpoint: number
  /** unit of the setpoint: % RH or deg C (circ fans have none) */
  unit: '%' | 'C' | ''
  hint: string
}

export const ROOM_DEVICES: RoomDeviceSpec[] = [
  { kind: 'dehumidifier', name: 'Dehumidifier', watts: 300, setpoint: 55, unit: '%', hint: 'Pulls about 20 litres of water a day out of a humid room and adds the heat of its compressor.' },
  { kind: 'humidifier', name: 'Humidifier', watts: 30, setpoint: 65, unit: '%', hint: 'An ultrasonic mister: 300 ml an hour into the air.' },
  { kind: 'ac', name: 'Air conditioner', watts: 600, setpoint: 24, unit: 'C', hint: 'Takes 1.5 kW of heat out of the room and dries the air a little as it cools.' },
  { kind: 'heater', name: 'Heater', watts: 800, setpoint: 18, unit: 'C', hint: 'Keeps the room above its setpoint on cold nights.' },
  { kind: 'circ-fan', name: 'Circulation fan', watts: 30, setpoint: 0, unit: '', hint: 'Stirs the air without exchanging it: dries leaf surfaces, strengthens stems, and keeps mould away.' },
]
export const roomDevice = (k: RoomDeviceKind): RoomDeviceSpec => ROOM_DEVICES.find((d) => d.kind === k) as RoomDeviceSpec

export interface RoomDevice {
  id: string
  kind: RoomDeviceKind
  setpoint: number
  /** switched on by hand/rules; the thermostat decides whether it runs */
  enabled: boolean
  running: boolean
}

export interface RoomState {
  volumeM3: number
  tempC: number
  ah: number
  co2ppm: number
  /** leakage air changes per hour with no fan */
  leakAch: number
  /** m3/h moved out by exhaust fans this step */
  fanM3h: number
  ua: number
  baseTempC: number
  baseAh: number
  baseCo2: number
  /** W: lights, solar gain... */
  heatW: number
  solarW: number
  /** g/h of vapour the plants and water give off, and mg/s of CO2 they take in */
  vaporGh: number
  co2UseMgS: number
  devices: RoomDevice[]
}

export interface RoomResult {
  rhPct: number
  /** m/s-ish index 0..1 of how well the air moves around the leaves */
  airflow: number
  /** air changes per hour */
  ach: number
  /** W of electricity the devices drew */
  watts: number
  /** litres the dehumidifier collected this step */
  collectedL: number
}

/** advance a room by `dt` seconds */
export function stepRoom(r: RoomState, dt: number): RoomResult {
  const V = Math.max(0.2, r.volumeM3)
  const rhNow = rhFrom(r.ah, r.tempC)
  let heat = r.heatW + r.solarW - r.vaporGh * 0.68 // evaporating water takes heat out of the air (0.68 W per g/h)
  let vaporSrc = r.vaporGh
  let watts = 0
  let circ = 0
  let collectedG = 0
  for (const d of r.devices) {
    const spec = roomDevice(d.kind)
    let run = false
    switch (d.kind) {
      case 'dehumidifier':
        run = d.enabled && (d.running ? rhNow > d.setpoint - 2 : rhNow > d.setpoint + 2)
        if (run) {
          const g = 830 * Math.max(0.3, Math.min(1.3, rhNow / 80)) * Math.max(0.5, Math.min(1.2, (r.tempC + 5) / 30))
          const removed = Math.min(g, (r.ah * V) / (dt / 3600)) // cannot remove more than is there
          vaporSrc -= removed
          collectedG += (removed * dt) / 3600
          heat += spec.watts
        }
        break
      case 'humidifier':
        run = d.enabled && (d.running ? rhNow < d.setpoint + 2 : rhNow < d.setpoint - 2)
        if (run) vaporSrc += 300
        break
      case 'ac':
        run = d.enabled && (d.running ? r.tempC > d.setpoint - 0.5 : r.tempC > d.setpoint + 0.5)
        if (run) {
          const q = Math.min(1500, 700 * Math.max(0.5, r.tempC - d.setpoint + 1))
          heat -= q
          // cold coil condenses water out of the air: about 30 % of the cooling is latent when the air is humid
          vaporSrc -= (q * 0.3 * Math.max(0.2, Math.min(1, rhNow / 70))) / 0.68
        }
        break
      case 'heater':
        run = d.enabled && (d.running ? r.tempC < d.setpoint + 0.5 : r.tempC < d.setpoint - 0.5)
        if (run) heat += 800
        break
      case 'circ-fan':
        run = d.enabled
        if (run) {
          circ += 1
          heat += spec.watts * 0.8
        }
        break
    }
    d.running = run
    if (run) watts += spec.watts
  }
  // air exchange with the outside
  const q = V * r.leakAch + r.fanM3h
  const gVent = (1200 * q) / 3600
  const g = r.ua + gVent
  const teq = r.baseTempC + heat / Math.max(1, g)
  const tau = (1200 * V * 12) / Math.max(1, g)
  r.tempC += (teq - r.tempC) * (1 - Math.exp(-dt / tau))
  // moisture: well mixed, source g/h per m3 against exchange with outside air
  const exch = Math.max(1e-3, q)
  const ahEq = r.baseAh + vaporSrc / exch
  const kAh = 1 - Math.exp((-dt / 3600) * (exch / V))
  r.ah = Math.max(0, ahEq + (r.ah - ahEq) * (1 - kAh))
  const sat = ahSat(r.tempC)
  if (r.ah > sat) r.ah = sat
  // CO2: plants draw it down, exchange with outside restores it
  const ppmEq = r.baseCo2 - ((r.co2UseMgS * 3600) / 1.8 / V) / Math.max(0.05, exch / V)
  r.co2ppm = Math.max(150, ppmEq + (r.co2ppm - ppmEq) * (1 - kAh))
  const ach = exch / V
  // circulation: a fan in the room, or a strong air exchange, moves the air over the leaves
  const airflow = Math.max(0, Math.min(1, 0.12 + 0.5 * circ + Math.min(0.45, ach / 40)))
  return { rhPct: rhFrom(r.ah, r.tempC), airflow, ach, watts, collectedL: collectedG / 1000 }
}

/** relative growth from CO2: saturating, 1.0 at ambient 420 ppm */
export const co2Factor = (ppm: number) => Math.max(0.5, Math.min(1.5, (ppm / (ppm + 350)) / (420 / 770)))
