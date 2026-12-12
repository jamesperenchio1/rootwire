/**
 * Which parts have real @wokwi/elements artwork, and how its pin names map to ours.
 * Wokwi names pins its own way ("D13", "GND.1", "VP"); we use the catalog names ("GPIO13", "GND").
 */
export type WokwiTag = 'wokwi-arduino-uno' | 'wokwi-esp32-devkit-v1' | 'wokwi-dht22' | 'wokwi-hc-sr04'

export const wokwiLoaders: Record<WokwiTag, () => Promise<unknown>> = {
  'wokwi-arduino-uno': () => import('@wokwi/elements/dist/esm/arduino-uno-element'),
  'wokwi-esp32-devkit-v1': () => import('@wokwi/elements/dist/esm/esp32-devkit-v1-element'),
  'wokwi-dht22': () => import('@wokwi/elements/dist/esm/dht22-element'),
  'wokwi-hc-sr04': () => import('@wokwi/elements/dist/esm/hc-sr04-element'),
}

export interface WokwiArt {
  tag: WokwiTag
  /** how big to draw it on the bench (multiplier of its natural size) */
  scale: number
  /** one of our pin names -> the Wokwi pin names that sit for it (first found wins) */
  pin: (ours: string) => string[]
}

const esp32Pin = (n: string): string[] => {
  const m = /^GPIO(\d+)$/.exec(n)
  if (m) {
    const g = Number(m[1])
    if (g === 1) return ['TX0']
    if (g === 3) return ['RX0']
    if (g === 16) return ['RX2']
    if (g === 17) return ['TX2']
    if (g === 36) return ['VP']
    if (g === 39) return ['VN']
    return [`D${g}`]
  }
  if (n === 'GND') return ['GND.1', 'GND.2']
  if (n === '5V') return ['VIN']
  return [n]
}

const unoPin = (n: string): string[] => {
  const m = /^D(\d+)$/.exec(n)
  if (m) return [m[1] as string]
  if (n === '3V3') return ['3.3V']
  if (n === 'GND') return ['GND.1', 'GND.2', 'GND.3']
  if (n === 'SDA') return ['A4.2']
  if (n === 'SCL') return ['A5.2']
  return [n]
}

export const WOKWI: Record<string, WokwiArt> = {
  'board-uno': { tag: 'wokwi-arduino-uno', scale: 1.35, pin: unoPin },
  'board-esp32': { tag: 'wokwi-esp32-devkit-v1', scale: 2.1, pin: esp32Pin },
  'sensor-dht22': { tag: 'wokwi-dht22', scale: 1.5, pin: (n) => (n === 'DATA' ? ['SDA'] : [n]) },
  'sensor-level': { tag: 'wokwi-hc-sr04', scale: 1.1, pin: (n) => (n === '5V' ? ['VCC'] : [n]) },
}
