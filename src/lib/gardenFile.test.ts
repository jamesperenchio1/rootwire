import { describe, expect, it } from 'vitest'
import { Garden, newGarden } from '@/model/garden'
import { gardenFileBlob, gardenFileName, readGardenFile } from './gardenFile'

const garden = () => {
  const g = newGarden('backyard', { w: 6, d: 4 })
  g.name = 'Back Yard — Spring'
  g.items.push({ id: 'p1', thing: 'plant', plantId: 'tomato', plantedAt: g.createdAt, x: 1, z: 2, rot: 0 })
  return g
}

describe('garden file', () => {
  it('round-trips through the gzipped file', async () => {
    const g = garden()
    const back = await readGardenFile(gardenFileBlob(g))
    const parsed = Garden.parse(back)
    expect(parsed.name).toBe('Back Yard — Spring')
    expect(parsed.items.map((i) => i.id)).toEqual(['p1'])
    expect(parsed.size).toEqual(g.size)
  })

  it('also opens plain JSON someone exported by hand', async () => {
    const g = garden()
    const back = await readGardenFile(new Blob([JSON.stringify(g)]))
    expect(back.id).toBe(g.id)
  })

  it('refuses a file that is not a garden', async () => {
    await expect(readGardenFile(new Blob(['not json at all']))).rejects.toThrow(/not a Rootwire garden/)
    await expect(readGardenFile(new Blob([JSON.stringify({ hello: 'world' })]))).rejects.toThrow(/different version/)
  })

  it('names the file after the garden, without unsafe characters', () => {
    expect(gardenFileName(garden())).toBe(`rootwire-back-yard-spring-${garden().updatedAt.slice(0, 10)}.rwg`)
    expect(gardenFileName({ ...garden(), name: '  ' })).toMatch(/^rootwire-garden-/)
  })
})
