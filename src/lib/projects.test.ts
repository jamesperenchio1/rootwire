import { describe, expect, it } from 'vitest'
import { newGarden } from '@/model/garden'
import { starterProperty } from './property/starter'
import { LEGACY_LIBRARY_KEY, migrateLegacyLibrary, deleteProject, duplicateProject, INDEX_KEY, listProjects, memoryKv, openProject, renameProject, saveProject, summarize, upsert } from './projects'

describe('projects', () => {
  it('saves, lists newest first, opens, renames, duplicates and deletes', async () => {
    const kv = memoryKv()
    const a = { ...newGarden('backyard', { w: 8, d: 6 }), name: 'Veg plot', updatedAt: '2026-01-01T00:00:00.000Z' }
    const b = { ...starterProperty().garden, name: 'House', updatedAt: '2026-02-01T00:00:00.000Z' }
    await saveProject(a, kv)
    await saveProject(b, kv)
    expect((await listProjects(kv)).map((m) => m.name)).toEqual(['House', 'Veg plot'])
    expect((await openProject(a.id, kv))?.name).toBe('Veg plot')

    await renameProject(a.id, 'Kitchen garden', kv)
    const list = await listProjects(kv)
    expect(list[0].name).toBe('Kitchen garden')

    const copy = await duplicateProject(b.id, kv)
    expect(copy?.id).not.toBe(b.id)
    expect(copy?.property?.buildings[0].floors[0].rooms).toHaveLength(11)
    expect(await listProjects(kv)).toHaveLength(3)

    await deleteProject(b.id, kv)
    expect((await listProjects(kv)).map((m) => m.id)).not.toContain(b.id)
    expect(await openProject(b.id, kv)).toBeUndefined()
  })

  it('ignores a corrupt index and an unreadable document', async () => {
    const kv = memoryKv()
    await kv.set(INDEX_KEY, 'nonsense')
    expect(await listProjects(kv)).toEqual([])
    await kv.set('rootwire:doc:x', { v: 99 })
    expect(await openProject('x', kv)).toBeUndefined()
  })

  it('summarizes houses and gardens', () => {
    expect(summarize(starterProperty().garden)).toMatch(/11 rooms · 8 outdoor areas · 30 × 40 m/)
    expect(summarize(newGarden('balcony', { w: 2, d: 1 }))).toBe('2 × 1 m')
    expect(upsert([{ id: 'a', name: 'A', kind: 'x', updatedAt: '1' }], { id: 'a', name: 'B', kind: 'x', updatedAt: '2' })).toHaveLength(1)
  })

  it('moves gardens parked by the old switcher into the list once, keeping the newer copy', async () => {
    const kv = memoryKv()
    const old = { ...newGarden('balcony', { w: 2, d: 1 }), name: 'Parked', updatedAt: '2026-03-01T00:00:00.000Z' }
    const mine = { ...newGarden('backyard', { w: 8, d: 6 }), name: 'Newer here', updatedAt: '2026-05-01T00:00:00.000Z' }
    await saveProject(mine, kv)
    await kv.set(LEGACY_LIBRARY_KEY, { [old.id]: old, [mine.id]: { ...mine, name: 'Stale', updatedAt: '2026-01-01T00:00:00.000Z' }, junk: { nope: 1 } })
    expect(await migrateLegacyLibrary(kv)).toBe(1)
    expect((await listProjects(kv)).map((m) => m.name).sort()).toEqual(['Newer here', 'Parked'])
    expect(kv.data.has(LEGACY_LIBRARY_KEY)).toBe(false)
    expect(await migrateLegacyLibrary(kv)).toBe(0)
  })
})
