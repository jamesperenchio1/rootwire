/**
 * Every placeable thing and smart part, taken through its whole life in a garden:
 * create, place, move, turn, edit, save, reload, duplicate, undo, redo, delete.
 * The garden always stays valid (no hard problems), serialisable, and free of dangling references.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import '@/catalog/smart'
import { smartParts } from '@/catalog/smart'
import { things } from '@/catalog/things'
import { Garden, newGarden } from '@/model/garden'
import { duplicateItems } from './input/clipboard'
import { deleteItems, moveItems, rotateItems } from './input/transform'
import { placeSmart } from './mount'
import { preview } from './placement'
import { useGarden } from './store'
import { validateGarden } from './validate'

/** a garden with a host for everything: soil beds, tanks, a tent, a box, a tap */
function host(): Garden {
  const g = newGarden('farm', { w: 40, d: 25 })
  g.items.push(
    { id: 'h-bed', thing: 'raised-bed', x: -6, z: -4, rot: 0 },
    { id: 'h-pot', thing: 'pot-l', x: -3, z: -4, rot: 0 },
    { id: 'h-tank', thing: 'tank', x: 0, z: -4, rot: 0 },
    { id: 'h-barrel', thing: 'rain-barrel', x: 3, z: -4, rot: 0 },
    { id: 'h-tent', thing: 'tent', x: 7, z: -4, rot: 0 },
    { id: 'h-dwc', thing: 'dwc-bucket', x: -6, z: 4, rot: 0 },
    { id: 'h-tap', thing: 'tap', x: 10, z: -4, rot: 0 },
    { id: 'h-box', thing: 'enclosure', x: 12, z: 4, rot: 0 },
  )
  return g
}

const sound = (g: Garden) => {
  const ids = new Set(g.items.map((i) => i.id))
  for (const i of g.items) if (i.parent) expect(ids.has(i.parent), `${i.thing} has a parent`).toBe(true)
  for (const p of g.pipes) for (const e of [p.from, p.to]) if (e.item) expect(ids.has(e.item) || g.pipes.some((q) => q.id === e.item), 'pipe end exists').toBe(true)
  for (const w of g.wires) {
    expect(ids.has(w.from.item), 'wire from exists').toBe(true)
    expect(ids.has(w.to.item), 'wire to exists').toBe(true)
  }
  expect(Garden.safeParse(JSON.parse(JSON.stringify(g))).success).toBe(true)
  expect(validateGarden(g).filter((f) => f.level === 'problem' && !f.id.startsWith('housed:h-'))).toEqual([])
}

beforeEach(() => useGarden.getState().set(host()))

const addThing = (id: string) => {
  const s = useGarden.getState()
  const g = s.garden as Garden
  const p = preview(g, { kind: 'thing', id }, 3, 8)
  expect(p.ok, p.say).toBe(true)
  s.edit((d) => void d.items.push(...p.adds))
  return p.adds[0]?.id as string
}
const addSmart = (id: string) => {
  const s = useGarden.getState()
  let ids: string[] = []
  s.edit((d) => {
    const r = placeSmart(d, id, 0, 0)
    if (r.ok) ids = r.items.map((i) => i.id)
    else ids = []
  })
  return ids
}

describe('every thing in the catalog', () => {
  for (const t of things) {
    it(`${t.id}: place, move, turn, edit, save, duplicate, undo, redo, delete`, () => {
      const s = useGarden.getState()
      const before = (s.garden as Garden).items.length
      const id = addThing(t.id)
      let g = useGarden.getState().garden as Garden
      expect(g.items.find((i) => i.id === id)?.thing).toBe(t.id)
      sound(g)

      // move + turn
      useGarden.getState().edit((d) => {
        moveItems(d, [id], 1, 0.5, { overlap: false })
        rotateItems(d, [id], Math.PI / 2)
      })
      g = useGarden.getState().garden as Garden
      expect(g.items.find((i) => i.id === id)?.rot).toBeCloseTo(Math.PI / 2, 2)

      // edit
      useGarden.getState().edit((d) => void (d.items.find((i) => i.id === id)!.label = 'Renamed'))
      expect((useGarden.getState().garden as Garden).items.find((i) => i.id === id)?.label).toBe('Renamed')

      // save + reload
      const reloaded = Garden.parse(JSON.parse(JSON.stringify(useGarden.getState().garden)))
      expect(reloaded.items.find((i) => i.id === id)?.label).toBe('Renamed')

      // duplicate
      let dup: string[] = []
      useGarden.getState().edit((d) => {
        dup = duplicateItems(d, [id])?.ids ?? []
      })
      expect(dup.length).toBeGreaterThan(0)
      sound(useGarden.getState().garden as Garden)

      // undo all the way back, then redo one step
      for (let n = 0; n < 8; n++) useGarden.getState().undo()
      expect((useGarden.getState().garden as Garden).items.length).toBe(before)
      useGarden.getState().redo()
      expect((useGarden.getState().garden as Garden).items.some((i) => i.id === id)).toBe(true)

      // delete
      useGarden.getState().edit((d) => void deleteItems(d, [id]))
      expect((useGarden.getState().garden as Garden).items.some((i) => i.id === id)).toBe(false)
      sound(useGarden.getState().garden as Garden)
    })
  }
})

describe('every smart part in the catalog', () => {
  for (const p of smartParts.filter((x) => !x.helper)) {
    it(`${p.id}: place where it belongs, turn, save, duplicate, undo, delete`, () => {
      const ids = addSmart(p.id)
      expect(ids.length, `a valid spot for ${p.id}`).toBeGreaterThan(0)
      const id = ids[ids.length - 1] as string
      sound(useGarden.getState().garden as Garden)
      useGarden.getState().edit((d) => void rotateItems(d, [id], Math.PI / 2))
      const reloaded = Garden.parse(JSON.parse(JSON.stringify(useGarden.getState().garden)))
      expect(reloaded.items.some((i) => i.id === id)).toBe(true)
      useGarden.getState().edit((d) => void duplicateItems(d, [id]))
      sound(useGarden.getState().garden as Garden)
      useGarden.getState().undo()
      useGarden.getState().undo()
      useGarden.getState().undo()
      expect((useGarden.getState().garden as Garden).items.some((i) => i.id === id)).toBe(false)
      useGarden.getState().redo()
      useGarden.getState().edit((d) => void deleteItems(d, [id]))
      expect((useGarden.getState().garden as Garden).items.some((i) => i.id === id)).toBe(false)
      sound(useGarden.getState().garden as Garden)
    })
  }
})
