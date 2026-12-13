import { describe, expect, it } from 'vitest'
import { starterProperty } from '@/lib/property/starter'
import { designContext, opsJsonSchema, parseDesign, parseModelReply, previewOps, sanitizeOps, systemPrompt } from './design'

const g = () => starterProperty().garden

describe('design assistant', () => {
  it('describes the house compactly, with ids the ops can use', () => {
    const c = designContext(g())
    expect(c.rooms.length).toBeGreaterThan(5)
    expect(c.rooms.every((r) => r.id && r.w > 0 && r.d > 0)).toBe(true)
    expect(JSON.stringify(c).length).toBeLessThan(30000)
  })

  it('gives the model a schema and a catalogue that fit in a request', () => {
    const schema = JSON.stringify(opsJsonSchema())
    expect(schema).toContain('ADD_OBJECT')
    expect(systemPrompt().length).toBeLessThan(60000)
  })

  it('keeps valid ops and drops invented ones', () => {
    const { ops, dropped } = sanitizeOps([{ op: 'SET_STYLE', style: 'japandi' }, { op: 'TELEPORT', where: 'moon' }, { op: 'ADD_OBJECT' }])
    expect(ops).toHaveLength(1)
    expect(dropped).toBe(2)
  })

  it('reads a fenced JSON reply', () => {
    const r = parseModelReply('```json\n{"ops":[{"op":"SET_ROOF","kind":"gable"}],"reply":"A gable roof."}\n```')
    expect(r.ops[0]).toMatchObject({ op: 'SET_ROOF', kind: 'gable' })
    expect(r.reply).toBe('A gable roof.')
  })

  it('previews on a copy without touching the design', () => {
    const doc = g()
    const before = JSON.stringify(doc)
    const living = doc.property!.buildings[0].floors[0].rooms.find((r) => r.type === 'living')!
    const p = previewOps(doc, [{ op: 'ADD_OBJECT', object: 'armchair-lounge', room: living.id }, { op: 'ADD_OBJECT', object: 'nope', room: living.id }])
    expect(JSON.stringify(doc)).toBe(before)
    expect(p.doc.items.length).toBe(doc.items.length + 1)
    expect(p.lines.map((l) => l.ok)).toEqual([true, false])
    expect(p.lines[1].error).toBeTruthy()
  })

  it('understands the common requests offline', () => {
    const doc = g()
    expect(parseDesign('make it japandi', doc).ops[0]).toMatchObject({ op: 'SET_STYLE', style: 'japandi' })
    expect(parseDesign('I want a gable roof', doc).ops[0]).toMatchObject({ op: 'SET_ROOF', kind: 'gable' })
    const sofa = parseDesign('add a loveseat to the living room', doc).ops[0]
    expect(sofa).toMatchObject({ op: 'ADD_OBJECT', object: 'sofa-2' })
    const kitchen = doc.property!.buildings[0].floors[0].rooms.find((r) => r.type === 'kitchen')!
    const paint = parseDesign('paint the kitchen walls sage', doc).ops[0]
    expect(paint).toMatchObject({ op: 'SET_MATERIAL', target: kitchen.id, slot: 'wall' })
    expect(parseDesign('what is the meaning of life', doc).ops).toHaveLength(0)
  })

  it('applies an offline request for real', () => {
    const doc = g()
    const { ops } = parseDesign('add a loveseat to the living room', doc)
    const p = previewOps(doc, ops)
    expect(p.lines[0].ok).toBe(true)
  })
})
