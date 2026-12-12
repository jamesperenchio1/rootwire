/** What a pin is, in plain words, and what colour a wire between two pins should be. */
import type { Board, BoardPin, Part, PartPin } from '@/catalog'

export type PinClass = 'power' | 'ground' | 'sda' | 'scl' | 'analog' | 'pwm' | 'digital' | 'onewire' | 'load' | 'other'

export interface PinMeta {
  name: string
  cls: PinClass
  /** short friendly label: "D7 – digital pin" */
  friendly: string
  /** longer sentence for tooltips */
  detail: string
  volts?: number
  /** can only be an input, or an output, or both */
  note?: string
}

export const WIRE_COLORS = {
  red: '#D7263D',
  black: '#14110F',
  blue: '#1A8CFF',
  green: '#1FBF5B',
  yellow: '#FFC21A',
  orange: '#D9822B',
  white: '#F2EFE6',
} as const
export const COLOR_CHOICES: { name: string; value: string }[] = [
  { name: 'Red', value: WIRE_COLORS.red },
  { name: 'Black', value: WIRE_COLORS.black },
  { name: 'Yellow', value: WIRE_COLORS.yellow },
  { name: 'Green', value: WIRE_COLORS.green },
  { name: 'Blue', value: WIRE_COLORS.blue },
  { name: 'Orange', value: WIRE_COLORS.orange },
  { name: 'White', value: WIRE_COLORS.white },
]
export const colorName = (hex: string) => COLOR_CHOICES.find((c) => c.value.toLowerCase() === hex.toLowerCase())?.name ?? 'Custom'

const volts = (v: number) => `${Math.round(v * 10) / 10}`

export function boardPinMeta(b: Board, p: BoardPin): PinMeta {
  const base = { name: p.name }
  if (p.kind === 'ground') return { ...base, cls: 'ground', friendly: `${p.name} – ground`, detail: 'Ground. The common return path every part shares.' }
  if (p.kind === 'power') {
    const v = p.supplyV ?? 0
    return {
      ...base,
      cls: 'power',
      volts: p.supplyV,
      friendly: p.name === 'VIN' ? `${p.name} – power in` : `${p.name} – ${volts(v)} V power`,
      detail: p.name === 'VIN' ? 'Feeds the board from outside. Not for powering parts.' : `${volts(v)} volt power for small sensors${p.maxMa ? `, up to about ${p.maxMa} mA` : ''}.`,
    }
  }
  if (p.kind === 'reset') return { ...base, cls: 'other', friendly: `${p.name} – reset`, detail: 'Restarts the board. Leave it alone.' }
  if (p.kind !== 'gpio') return { ...base, cls: 'other', friendly: `${p.name} – not used`, detail: 'Not a pin you can use.' }
  const caps = new Set(p.caps)
  const bits: string[] = []
  if (caps.has('analog')) bits.push('can read a dial-like (analog) signal')
  if (caps.has('pwm')) bits.push('can dim or slow things (PWM)')
  if (caps.has('input-only')) bits.push('listens only, cannot switch things')
  if (caps.has('i2c-sda')) bits.push('the usual I2C data pin')
  if (caps.has('i2c-scl')) bits.push('the usual I2C clock pin')
  if (caps.has('strapping')) bits.push('used when the board starts up, so avoid it')
  if (caps.has('reserved')) bits.push('used by the board itself, never use it')
  const label = caps.has('reserved') ? 'reserved pin' : caps.has('input-only') ? 'input-only pin' : caps.has('analog') ? 'analog pin' : 'digital pin'
  return {
    ...base,
    // the part at the other end decides the signal colour, so a board pin is always just "digital"
    cls: 'digital',
    friendly: `${p.name} – ${label}`,
    detail: `A general-purpose pin${bits.length ? `: ${bits.join(', ')}` : ''}.`,
    note: p.note,
  }
}

export function partPinMeta(part: Part, p: PartPin): PinMeta {
  const base = { name: p.name }
  const ch = part.channels.find((c) => c.pin === p.name)
  switch (p.role) {
    case 'vcc':
      return { ...base, cls: 'power', friendly: `${p.name} – power in`, detail: `Power for the part${p.minV && p.maxV ? ` (${volts(p.minV)} to ${volts(p.maxV)} V)` : ''}.` }
    case 'gnd':
    case 'supply-':
      return { ...base, cls: 'ground', friendly: `${p.name} – ground`, detail: 'Ground. Joins the common return path.' }
    case 'supply+':
      return { ...base, cls: 'power', volts: part.output?.volts, friendly: `${p.name} – ${part.output ? volts(part.output.volts) + ' V' : ''} power out`, detail: 'Power coming out of the supply.' }
    case 'i2c-sda':
      return { ...base, cls: 'sda', friendly: `${p.name} – I2C data`, detail: 'The data line of the I2C two-wire connection.' }
    case 'i2c-scl':
      return { ...base, cls: 'scl', friendly: `${p.name} – I2C clock`, detail: 'The clock line of the I2C two-wire connection.' }
    case 'onewire':
      return { ...base, cls: 'onewire', friendly: `${p.name} – one-wire data`, detail: 'A single data wire. It needs a pull-up resistor.' }
    case 'signal-out':
      return { ...base, cls: ch?.kind === 'analog' ? 'analog' : 'digital', friendly: `${p.name} – ${ch ? `${ch.name} signal` : 'signal out'}`, detail: ch ? `Sends the ${ch.name} reading to the board.` : 'Sends a signal to the board.' }
    case 'signal-in':
      return { ...base, cls: ch?.kind === 'pwm' ? 'pwm' : 'digital', friendly: `${p.name} – control in`, detail: 'The board sends its on/off signal here.' }
    case 'gate':
      return { ...base, cls: 'pwm', friendly: `${p.name} – control (gate)`, detail: 'The board sends its on/off or dimming signal here.' }
    case 'load+':
      return { ...base, cls: 'load', friendly: `${p.name} – positive (+)`, detail: 'Where the plus side of the power goes.' }
    case 'load-':
      return { ...base, cls: 'load', friendly: `${p.name} – negative (−)`, detail: 'Where the minus side of the power goes.' }
    case 'contact-com':
      return { ...base, cls: 'load', friendly: `${p.name} – common (switch in)`, detail: 'Power goes in here. The relay passes it to NO when it clicks on.' }
    case 'contact-no':
      return { ...base, cls: 'load', friendly: `${p.name} – switched out`, detail: 'Gets the power only while the relay is on.' }
    case 'contact-nc':
      return { ...base, cls: 'load', friendly: `${p.name} – switched out (normally on)`, detail: 'Has power while the relay is off.' }
    case 'drain':
      return { ...base, cls: 'load', friendly: `${p.name} – switched side (drain)`, detail: 'The device you switch connects here.' }
    case 'source':
      return { ...base, cls: 'ground', friendly: `${p.name} – ground side (source)`, detail: 'Connects to ground.' }
    case 'anode':
      return { ...base, cls: 'load', friendly: `${p.name} – anode (+ side)`, detail: 'The diode lets current in here.' }
    case 'cathode':
      return { ...base, cls: 'load', friendly: `${p.name} – cathode (stripe)`, detail: 'The striped end of the diode.' }
    case 'passive':
      return { ...base, cls: ch ? 'digital' : 'other', friendly: `${p.name} – leg ${p.name}`, detail: 'One leg of a simple two-leg part.' }
    default:
      return { ...base, cls: 'other', friendly: p.name, detail: 'A terminal.' }
  }
}

/** colour a wire between two pins by what it carries: red power, black ground, others by signal */
export function wireColor(a: PinMeta, b: PinMeta): string {
  const has = (c: PinClass) => a.cls === c || b.cls === c
  if (has('ground')) return WIRE_COLORS.black
  if (has('power')) return WIRE_COLORS.red
  if (has('sda')) return WIRE_COLORS.green
  if (has('scl')) return WIRE_COLORS.white
  if (has('analog')) return WIRE_COLORS.yellow
  if (has('pwm') || has('load')) return WIRE_COLORS.orange
  if (has('digital') || has('onewire')) return WIRE_COLORS.blue
  return WIRE_COLORS.white
}

/** the meta of a named pin on a board or part node */
export function metaOf(node: { board?: Board; part?: Part }, pin: string): PinMeta | undefined {
  if (node.board) {
    const p = node.board.pins.find((x) => x.name === pin)
    return p ? boardPinMeta(node.board, p) : undefined
  }
  const p = node.part?.pins.find((x) => x.name === pin)
  return p && node.part ? partPinMeta(node.part, p) : undefined
}

/** the short label printed next to a pad on a drawn card */
export function padLabel(name: string, meta: PinMeta): string {
  if (name === '+') return '+ plus'
  if (name === '-') return '− minus'
  if (meta.friendly.includes('anode')) return `${name} · in`
  if (meta.friendly.includes('cathode')) return `${name} · stripe`
  if (/^\d$/.test(name)) return `leg ${name}`
  return name
}
