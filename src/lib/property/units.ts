/**
 * Lengths and areas in the units a project uses. Everything is stored in metres; these only read and write text.
 *
 * Accepted input (case and spaces don't matter):
 *   metric:   "4.2", "4.2 m", "420cm", "4200 mm", "4,2"
 *   imperial: "13", "13'", "13 ft", "13' 9\"", "13ft 9in", "165\"", "165 in", "13'9"
 * A bare number means metres in a metric project and feet in an imperial one.
 */
import type { Units } from '@/model/property'

export const M_PER_FT = 0.3048
export const M_PER_IN = 0.0254

export function parseLength(text: string, units: Units = 'metric'): number | undefined {
  const s = text.trim().toLowerCase().replace(/,(?=\d)/g, '.').replace(/[’′]/g, "'").replace(/[”″]/g, '"')
  if (!s) return undefined
  // feet and inches together: 13' 9", 13ft 9in, 13'9
  const fi = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(\d+(?:\.\d+)?)?\s*(?:"|in|inch|inches)?$/)
  if (fi) {
    const ft = Number(fi[1])
    const inch = fi[2] ? Number(fi[2]) : 0
    return ok(ft * M_PER_FT + Math.sign(ft || 1) * inch * M_PER_IN)
  }
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(mm|cm|m|metres?|meters?|"|in|inch|inches)?$/)
  if (!m) return undefined
  const n = Number(m[1])
  switch (m[2]) {
    case 'mm':
      return ok(n / 1000)
    case 'cm':
      return ok(n / 100)
    case 'm':
    case 'metre':
    case 'metres':
    case 'meter':
    case 'meters':
      return ok(n)
    case '"':
    case 'in':
    case 'inch':
    case 'inches':
      return ok(n * M_PER_IN)
    default:
      return ok(units === 'imperial' ? n * M_PER_FT : n)
  }
}

const ok = (x: number) => (Number.isFinite(x) ? Math.round(x * 10000) / 10000 : undefined)

/** "4.2 × 5.8", "4.2x5.8 m", "13' x 19'6\"" → [w, d] in metres */
export function parseDims(text: string, units: Units = 'metric'): [number, number] | undefined {
  const parts = text.split(/\s*(?:x|×|by|\*)\s*/i)
  if (parts.length !== 2) return undefined
  // a unit written once at the end applies to both ("4.2 x 5.8 m")
  const unit = parts[1].match(/[a-z"']+\s*$/i)?.[0]
  const a = parseLength(/[a-z"']/i.test(parts[0]) || !unit ? parts[0] : `${parts[0]}${unit}`, units)
  const b = parseLength(parts[1], units)
  return a !== undefined && b !== undefined && a > 0 && b > 0 ? [a, b] : undefined
}

/** a length for display: "4.20 m" / "85 cm" (metric), "13' 9\"" (imperial) */
export function formatLength(m: number, units: Units = 'metric', opts: { short?: boolean } = {}): string {
  if (!Number.isFinite(m)) return '—'
  if (units === 'imperial') {
    const totalIn = Math.round(Math.abs(m) / M_PER_IN)
    const ft = Math.floor(totalIn / 12)
    const inch = totalIn % 12
    const sign = m < 0 ? '−' : ''
    if (ft === 0) return `${sign}${inch}"`
    return inch === 0 ? `${sign}${ft}'` : `${sign}${ft}' ${inch}"`
  }
  if (Math.abs(m) < 1 && !opts.short) return `${Math.round(m * 100)} cm`
  return `${trim(m.toFixed(2))} m`
}

const trim = (s: string) => s.replace(/\.?0+$/, '') || '0'

/** a length as an editable value in the project's main unit (no unit suffix for metres) */
export function editLength(m: number, units: Units = 'metric'): string {
  return units === 'imperial' ? formatLength(m, units) : trim(m.toFixed(3))
}

export function formatArea(m2: number, units: Units = 'metric'): string {
  if (units === 'imperial') return `${Math.round(m2 / (M_PER_FT * M_PER_FT)).toLocaleString('en')} ft²`
  return `${m2 < 10 ? m2.toFixed(1) : Math.round(m2).toLocaleString('en')} m²`
}

export const formatDims = (w: number, d: number, units: Units = 'metric') => `${formatLength(w, units, { short: true })} × ${formatLength(d, units, { short: true })}`
