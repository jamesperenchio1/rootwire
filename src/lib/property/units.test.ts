import { describe, expect, it } from 'vitest'
import { formatArea, formatLength, parseDims, parseLength } from './units'

describe('parseLength', () => {
  it('reads metric', () => {
    expect(parseLength('4.2')).toBe(4.2)
    expect(parseLength('4,2 m')).toBe(4.2)
    expect(parseLength('420cm')).toBe(4.2)
    expect(parseLength('4200 mm')).toBe(4.2)
  })
  it('reads imperial', () => {
    expect(parseLength("13'", 'metric')).toBeCloseTo(3.9624)
    expect(parseLength('13\' 9"')).toBeCloseTo(4.191)
    expect(parseLength('13ft 9in')).toBeCloseTo(4.191)
    expect(parseLength("13'9")).toBeCloseTo(4.191)
    expect(parseLength('165"')).toBeCloseTo(4.191)
    expect(parseLength('10', 'imperial')).toBeCloseTo(3.048)
  })
  it('rejects nonsense', () => {
    expect(parseLength('')).toBeUndefined()
    expect(parseLength('four')).toBeUndefined()
    expect(parseLength('4 m 3')).toBeUndefined()
  })
})

describe('parseDims', () => {
  it('reads both sides with a shared unit', () => {
    expect(parseDims('4.2 × 5.8')).toEqual([4.2, 5.8])
    expect(parseDims('420 x 580 cm')).toEqual([4.2, 5.8])
    expect(parseDims('2.2 by 1')).toEqual([2.2, 1])
    const imp = parseDims("13' x 19' 6\"") as [number, number]
    expect(imp[0]).toBeCloseTo(3.9624)
    expect(imp[1]).toBeCloseTo(5.9436)
  })
  it('rejects one side', () => {
    expect(parseDims('4.2')).toBeUndefined()
  })
})

describe('format', () => {
  it('formats lengths and areas', () => {
    expect(formatLength(4.2)).toBe('4.2 m')
    expect(formatLength(0.85)).toBe('85 cm')
    expect(formatLength(4.191, 'imperial')).toBe('13\' 9"')
    expect(formatLength(0.3048, 'imperial')).toBe("1'")
    expect(formatArea(24.36)).toBe('24 m²')
    expect(formatArea(8.4)).toBe('8.4 m²')
    expect(formatArea(9.290304, 'imperial')).toBe('100 ft²')
  })
})
