import { describe, expect, it } from 'vitest'
import { pumpedGarden } from '@/engine/testkit'
import { bomFor } from './bom'
import { gardenHtml } from './wiringDoc'

describe('the export of a build with dosing pumps', () => {
  it('lists the dosers with their flow, and the printable page carries them', () => {
    const g = pumpedGarden()
    g.items.push({ id: 'esp', thing: 'board-esp32', x: -3, z: 3.6, rot: 0 })
    g.items.push({ id: 'down', thing: 'doser-ph-down', x: -2.4, z: 2.2, rot: 0 })
    const row = bomFor(g).groups.flatMap((x) => x.rows).find((r) => r.name.includes('pH Down'))
    expect(row?.spec).toMatch(/12 V/)
    expect(row?.spec).toMatch(/1\.2 mL\/s/)
    const html = gardenHtml(g)
    expect(html).toContain('Dosing pump: pH Down')
    expect(html).toContain('<svg')
  })
})
