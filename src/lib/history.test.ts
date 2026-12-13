import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { historyOf, useGarden } from './store'

describe('labelled history', () => {
  it('names each undo step and keeps a gesture as one step', () => {
    const s = useGarden.getState()
    s.set(newGarden('backyard', { w: 8, d: 6 }))
    s.edit((g) => void (g.name = 'A'), { label: 'Rename' })
    s.beginGesture()
    s.edit((g) => void (g.size.w = 9))
    s.edit((g) => void (g.size.w = 10))
    useGarden.getState().endGesture('Resize lot')
    let h = historyOf(useGarden.getState())
    expect(h.done).toEqual(['Rename', 'Resize lot'])
    useGarden.getState().undo()
    h = historyOf(useGarden.getState())
    expect(h.done).toEqual(['Rename'])
    expect(h.undone).toEqual(['Resize lot'])
    useGarden.getState().redo()
    expect(historyOf(useGarden.getState()).done).toEqual(['Rename', 'Resize lot'])
    expect(useGarden.getState().garden?.size.w).toBe(10)
  })
})
