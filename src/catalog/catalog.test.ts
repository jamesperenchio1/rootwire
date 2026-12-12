import { describe, expect, it } from 'vitest'
import {
  boards,
  catalogSources,
  catalogStats,
  cycleDays,
  getBoard,
  getMedium,
  getMethod,
  getPart,
  getPlant,
  growingMedia,
  growingMethods,
  parts,
  pinsOf,
  plants,
  stageAt,
} from './index'

describe('catalog', () => {
  it('loads and validates every entry', () => {
    const s = catalogStats()
    expect(s.boards).toBeGreaterThanOrEqual(12)
    expect(s.parts).toBeGreaterThanOrEqual(40)
    expect(s.plants).toBeGreaterThanOrEqual(60)
    expect(s.methods).toBeGreaterThanOrEqual(24)
    expect(s.media).toBeGreaterThanOrEqual(10)
  })

  it('boards have unique pin names, an I2C pair and quirks', () => {
    for (const b of boards) {
      const names = b.pins.map((p) => p.name)
      expect(new Set(names).size, b.id).toBe(names.length)
      expect(
        names.some((n) => n === 'GND'),
        `${b.id} has GND`,
      ).toBe(true)
      if (b.i2c.sda !== 'NC') {
        expect(names, b.id).toContain(b.i2c.sda)
        expect(names, b.id).toContain(b.i2c.scl)
      }
      expect(b.quirks.length, b.id).toBeGreaterThan(0)
    }
  })

  it('ESP32 encodes ADC2, input-only and flash pins', () => {
    const b = getBoard('esp32-devkitc-32e')!
    const pin = (n: string) => b.pins.find((p) => p.name === n)!
    expect(pin('GPIO25').caps).toContain('adc2')
    expect(pin('GPIO34').caps).toContain('input-only')
    expect(pin('GPIO34').caps).toContain('analog')
    expect(pin('GPIO6').caps).toContain('reserved')
    expect(pin('GPIO0').caps).toContain('strapping')
  })

  it('parts have pins, channels reference real pins, and art', () => {
    for (const p of parts) {
      const names = p.pins.map((x) => x.name)
      expect(new Set(names).size, p.id).toBe(names.length)
      for (const c of p.channels) if (c.pin) expect(names, `${p.id}.${c.name}`).toContain(c.pin)
      expect(p.model.length, p.id).toBeGreaterThan(0)
    }
  })

  it('plants are sourced and reference real methods and plants', () => {
    const keys = new Set(catalogSources.map((s) => s.key))
    for (const p of plants) {
      for (const s of p.sources) expect(keys, `${p.id} source ${s}`).toContain(s)
      for (const m of p.methods) expect(getMethod(m), `${p.id} method ${m}`).toBeDefined()
      for (const c of [...p.companions, ...p.antagonists]) expect(getPlant(c), `${p.id} → ${c}`).toBeDefined()
      expect(p.ph[0]).toBeLessThan(p.ph[1])
      expect(p.tempDayC[0]).toBeLessThanOrEqual(p.tempDayC[1])
      expect(cycleDays(p)).toBeGreaterThan(0)
    }
  })

  it('only cannabis-type plants are flagged regulated, neutrally', () => {
    expect(plants.filter((p) => p.regulated).map((p) => p.id)).toEqual(['cannabis-photoperiod'])
  })

  it('methods reference real media', () => {
    for (const m of growingMethods) expect(getMedium(m.defaultMedium), m.id).toBeDefined()
    expect(growingMedia.find((m) => m.id === 'leca')).toBeDefined()
  })

  it('stageAt walks stages', () => {
    const basil = getPlant('basil-sweet')!
    expect(stageAt(basil, 0).name).toBe('germination')
    expect(stageAt(basil, 10).name).toBe('seedling')
    expect(stageAt(basil, 1000).name).toBe('vegetative')
  })

})
