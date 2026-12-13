import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { smartParts } from '@/catalog/smart'
import { things } from '@/catalog/things'

// every catalog entry needs a colour for its fallback tile, so no picture slot is ever blank
describe('catalog fallbacks', () => {
  it('every thing has a name and a swatch', () => {
    for (const t of things) {
      expect(t.name, t.id).toBeTruthy()
      expect(t.looks[0]?.swatch, t.id).toBeTruthy()
    }
  })
  it('every smart part has a name and a colour', () => {
    for (const p of smartParts) {
      expect(p.name, p.id).toBeTruthy()
      expect(p.color, p.id).toBeTruthy()
    }
  })
})
