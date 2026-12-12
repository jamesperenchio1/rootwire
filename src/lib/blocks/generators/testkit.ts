/** gardens for generator and emulator tests (not shipped) */
import '@/catalog/smart'
import { applyKit } from '@/lib/kits'
import { autowireGarden } from '@/lib/wiring/apply'
import { type Garden, newGarden } from '@/model/garden'

export type Brain = 'board-uno' | 'board-esp32' | 'board-pico'

/** a raised bed with the auto-water kit on the chosen board, wired for real (wires exist, no logical links) */
export function kitGarden(board: Brain = 'board-esp32', kit: 'auto-water' | 'light' | 'watch-tank' = 'auto-water'): { g: Garden; board: string; bed: string } {
  const g = newGarden('backyard', { w: 8, d: 6 }, { name: 'Test', lat: 45, lon: 0, source: 'default' })
  g.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
  if (kit === 'watch-tank') g.items.push({ id: 'tank', thing: 'tank', x: 3, z: 0, rot: 0 })
  applyKit(g, kit, kit === 'watch-tank' ? 'tank' : 'bed')
  const b = g.items.find((i) => i.thing.startsWith('board-'))
  if (!b) throw new Error('kit made no board')
  if (b.thing !== board) {
    b.thing = board
    g.wires = []
    autowireGarden(g, b.id)
  }
  return { g, board: b.id, bed: 'bed' }
}

import { getSmart } from '@/catalog/smart'
import { placeNear } from '@/lib/wiring/apply'

/** add a part next to a board (in its box) */
export function addPart(g: Garden, smartId: string, nearId: string, o: { parent?: string; label?: string } = {}) {
  const near = g.items.find((i) => i.id === nearId)
  if (!near || !getSmart(smartId)) throw new Error(`cannot add ${smartId}`)
  const it = placeNear(g, smartId, near, o.label)
  if (!it) throw new Error(`no room for ${smartId}`)
  if (o.parent) {
    it.parent = o.parent
    it.x = 0
    it.z = 0
    it.y = 0.05
  }
  return it
}

/** everything the generators can read and switch, on one board, wired */
export function richGarden(board: Brain = 'board-uno') {
  const k = kitGarden(board)
  const { g } = k
  const tank = g.items.find((i) => i.thing === 'tank')
  const soil = g.items.find((i) => i.thing === 'sensor-soil')
  const pump = g.items.find((i) => i.thing === 'pump-submersible')
  if (!tank || !soil || !pump) throw new Error('kit incomplete')
  const dht = addPart(g, 'sensor-dht22', k.board)
  const float = addPart(g, 'sensor-float', k.board, { parent: tank.id })
  const light = addPart(g, 'light-bar', k.board, { parent: 'bed' })
  const lightRelay = addPart(g, 'relay-1ch', k.board)
  const lux = addPart(g, 'sensor-light', k.board)
  const rain = addPart(g, 'sensor-rain', k.board)
  autowireGarden(g, k.board)
  return { ...k, tank: tank.id, soil: soil.id, pump: pump.id, dht: dht.id, float: float.id, light: light.id, lightRelay: lightRelay.id, lux: lux.id, rain: rain.id }
}
