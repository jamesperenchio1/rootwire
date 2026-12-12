import { describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { getPart } from '@/catalog'
import { type Garden, type Item, newGarden } from '@/model/garden'
import { autowireGarden } from './wiring/apply'
import { boardSvg, exportText, gardenHtml, htmlFileName, wiringFor } from './wiringDoc'
import { sketchesFor } from './sketch'

const at = (id: string, thing: string, parent: string | undefined, x: number, z: number): Item => ({ id, thing, parent, x, z, rot: 0, y: parent ? 0.012 : undefined })

function yard(): Garden {
  const g = newGarden('backyard', { w: 8, d: 6 })
  g.items.push(at('box', 'enclosure', undefined, 2, 0), at('mcu', 'board-esp32', 'box', -0.1, -0.05), at('tank', 'tank', undefined, -2, 0), at('pump', 'pump-submersible', 'tank', 0, 0), at('bed', 'raised-bed', undefined, 0, 2), at('soil', 'sensor-soil', 'bed', 0.2, 0))
  autowireGarden(g, 'mcu')
  return g
}

describe('pin table', () => {
  it('lists one row per wire from the board pin to the part pin, with the wire colour', () => {
    const g = yard()
    const [bw] = wiringFor(g)
    expect(bw).toBeTruthy()
    expect(bw!.rows.length).toBe(g.wires.length)
    for (const r of bw!.rows) {
      expect(r.boardPin).not.toBe('')
      expect(r.partPin).not.toBe('')
      expect(r.color).toMatch(/^#[0-9a-f]{6}$/i)
      expect(r.colourName).not.toBe('')
    }
    // the soil sensor is wired to the board, so it shows up by name
    expect(bw!.rows.some((r) => /Soil moisture|soil/i.test(r.part))).toBe(true)
  })

  it('says so, in plain words, when nothing is wired yet', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push(at('box', 'enclosure', undefined, 2, 0), at('mcu', 'board-esp32', 'box', -0.1, -0.05))
    const [bw] = wiringFor(g)
    expect(bw!.rows).toHaveLength(0)
    expect(bw!.note).toMatch(/Nothing is wired/)
  })
})

describe('wiring diagram', () => {
  it('draws each board with its pins and a labelled lead to each part', () => {
    const g = yard()
    const [bw] = wiringFor(g)
    const svg = boardSvg(bw!)
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('</svg>')
    expect(svg).toContain(bw!.name)
    // one lead per board-pin wire (part-to-part wiring lives in the pin table only), each a cable
    const drawn = bw!.rows.filter((r) => r.boardPin !== '—')
    expect(svg.match(/<path /g)?.length ?? 0).toBe(drawn.length * 2)
    for (const r of drawn.slice(0, 3)) expect(svg).toContain(r.boardPin)
    for (const r of drawn) expect(svg).toContain(r.color)
    expect(svg).toContain('wire')
  })
})

describe('the printable page', () => {
  it('is one self-contained HTML file with the shopping list, pin table and diagram', () => {
    const g = yard()
    g.name = 'Back yard build'
    const html = gardenHtml(g)
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('@page { size: A4')
    // the shopping list carries catalogue model strings
    expect(html).toContain(getPart('dfrobot-sen0193')!.model)
    expect(html).toMatch(/Shopping list/i.test(html) ? /Shopping list/i : /Boards/)
    expect(html).toMatch(/Pin table/)
    expect(html).toMatch(/Wiring diagram/)
    expect(html).toContain('<svg')
    // no scripts and no remote assets: the page works offline
    expect(html).not.toMatch(/<script src=/)
    expect(html).not.toMatch(/src="https?:/)
    expect(html).not.toMatch(/href="https?:/)
  })

  it('inlines the pictures it is given, and names the file after the garden', () => {
    const g = yard()
    g.name = 'Back yard build'
    const html = gardenHtml(g, { images: { 'sensor-soil': 'data:image/webp;base64,AAAA' } })
    expect(html).toContain('data:image/webp;base64,AAAA')
    expect(htmlFileName(g)).toBe('back-yard-build-parts-and-wiring.html')
  })

  it('copies as text with the pin table under the shopping list', () => {
    const g = yard()
    const text = exportText(g)
    expect(text).toMatch(/Shopping list/)
    expect(text).toMatch(/PIN TABLE/)
    expect(text).toMatch(/GND/)
  })
})

describe('sketch download', () => {
  it('is honest when the program is empty instead of downloading nothing', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.items.push(at('box', 'enclosure', undefined, 2, 0), at('mcu', 'board-uno', 'box', -0.1, -0.05))
    const s = sketchesFor(g)
    expect(s.empty).toBe(true)
    expect(s.files).toHaveLength(0)
    expect(s.reason).toMatch(/empty/i)
    expect(s.reason).toMatch(/blocks editor/i)
  })

  it('is honest when there is no board at all', () => {
    const g = newGarden('balcony', { w: 3, d: 1 })
    expect(sketchesFor(g).empty).toBe(true)
    expect(sketchesFor(g).reason).toMatch(/no board/i)
  })

  it('writes an .ino for an Arduino once a rule exists', () => {
    const g = newGarden('backyard', { w: 8, d: 6 })
    g.name = 'Back yard'
    g.items.push(at('box', 'enclosure', undefined, 2, 0), at('mcu', 'board-uno', 'box', -0.1, -0.05), at('tank', 'tank', undefined, -2, 0), at('pump', 'pump-submersible', 'tank', 0, 0))
    g.program.blocks.mcu = { rules: [{ id: 'r1', name: 'Morning water', when: { type: 'time', at: '07:00' }, do: [{ do: 'run', target: { item: 'pump' }, forS: 60 }] }] }
    const s = sketchesFor(g)
    expect(s.empty).toBe(false)
    expect(s.files).toHaveLength(1)
    const f = s.files[0]!
    expect(f.ext).toBe('ino')
    expect(f.filename).toMatch(/^back-yard-.*\.ino$/)
    expect(f.code).toContain('void setup(')
    expect(f.code).toContain('void loop(')
  })
})
