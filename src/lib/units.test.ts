import { describe, expect, it } from 'vitest'
import { fmtFlow, fmtLen, fmtMm, fmtTemp, fmtVol, fromTempUnit, toTempUnit } from './units'

describe('units', () => {
  it('converts temperature both ways', () => {
    expect(fmtTemp(20, 'metric')).toBe('20 °C')
    expect(fmtTemp(20, 'imperial')).toBe('68 °F')
    expect(fromTempUnit(toTempUnit(21.5, 'imperial'), 'imperial')).toBeCloseTo(21.5)
  })
  it('converts volume and flow to US gallons', () => {
    expect(fmtVol(3.785411784, 'imperial')).toBe('1 gal')
    expect(fmtVol(60, 'metric')).toBe('60 L')
    expect(fmtFlow(3.785411784, 'imperial')).toBe('1 gal/min')
  })
  it('prints lengths in feet and inches', () => {
    expect(fmtLen(2.4, 'metric')).toBe('2.4 m')
    expect(fmtLen(1.2192, 'imperial')).toBe('4′')
    expect(fmtLen(3.048, 'imperial')).toBe('10 ft')
    expect(fmtMm(25.4, 'imperial')).toBe('1 in')
  })
})
