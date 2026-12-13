import { describe, expect, it } from 'vitest'
import { smartParts } from '@/catalog/smart'
import { things } from '@/catalog/things'
import { newGarden } from '@/model/garden'
import { canHouse, canLink, kindOf, profileOf, whyNotHoused } from './domain'
import { addToBox } from './mount'

describe('domain classification', () => {
  it('classifies every thing and smart part (nothing falls through to "other" by accident)', () => {
    const other = [...things.map((t) => t.id), ...smartParts.map((s) => s.id)].filter((id) => kindOf(id) === 'other')
    expect(other).toEqual(['watering-can'])
  })
  it('knows a box is not a pump, a pump is not electronics', () => {
    expect(kindOf('enclosure')).toBe('enclosure')
    expect(kindOf('pump-submersible')).toBe('pump')
    expect(kindOf('relay-1ch')).toBe('driver')
    expect(profileOf('pump-submersible').caps).toContain('fluid-mover')
    expect(profileOf('light-bar').caps).toContain('light-source')
  })
})

describe('what a weatherproof box may hold', () => {
  it('holds boards, relays and power supplies', () => {
    for (const id of ['board-esp32', 'board-uno', 'relay-1ch', 'mosfet-driver', 'psu-12v', 'buck-5v', 'helper-fuse', 'helper-diode']) expect(canHouse('enclosure', id)).toBe(true)
  })
  it('refuses pumps, valves, lights, sensors and other boxes, with a reason', () => {
    for (const id of ['pump-submersible', 'pump-inline', 'pump-air', 'valve-solenoid', 'light-bar', 'sensor-soil', 'enclosure']) {
      expect(canHouse('enclosure', id)).toBe(false)
      expect(whyNotHoused('enclosure', id)).toMatch(/\w/)
    }
    expect(whyNotHoused('enclosure', 'pump-submersible')).toMatch(/moves water/)
  })
  it('addToBox enforces it', () => {
    const g = newGarden('backyard', { w: 5, d: 5 })
    g.items.push({ id: 'b1', thing: 'enclosure', x: 0, z: 0, rot: 0 })
    const r = addToBox(g, 'b1', 'pump-submersible')
    expect('reason' in r && r.reason).toMatch(/moves water/)
    expect(g.items).toHaveLength(1)
    expect('id' in addToBox(g, 'b1', 'relay-1ch')).toBe(true)
  })
})

describe('what can be joined to what', () => {
  it('pipes water from a tank to a pump, a bed from a pump', () => {
    expect(canLink('tank', 'pump-inline')).toMatchObject({ ok: true, how: 'pipe' })
    expect(canLink('pump-inline', 'raised-bed')).toMatchObject({ ok: true, how: 'pipe' })
  })
  it('wires power and control', () => {
    expect(canLink('psu-12v', 'pump-submersible')).toMatchObject({ ok: true, how: 'wire' })
    expect(canLink('relay-1ch', 'light-bar')).toMatchObject({ ok: true, how: 'wire' })
    expect(canLink('sensor-soil', 'board-esp32')).toMatchObject({ ok: true, how: 'signal' })
  })
  it('refuses nonsense in plain words', () => {
    expect(canLink('light-bar', 'tank').ok).toBe(false)
    expect(canLink('enclosure', 'pump-submersible')).toMatchObject({ ok: false })
    expect(canLink('tank', 'light-bar').reason).toMatch(/light/)
  })
})
