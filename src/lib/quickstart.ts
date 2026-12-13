/**
 * Quick-start setups: one tap builds a complete starting configuration (parts, plants, pipes, wiring) that
 * you can then change like anything else. Each is a few lines over the same builders the panels use
 * (`buildTent`, `hydroGardenItems`, the kits), so a quick start can never be something the app cannot edit.
 */
import { type Garden, type Item, uid } from '@/model/garden'
import { runAction } from './agent'
import { hydroDefaults, hydroGardenItems, hydroSpot } from './hydro'
import { fillContainer } from './layout'
import { freeGroundNear } from './mount'
import { buildTent, type TentConfig, tentDefaults, tentSpot } from './tent'
import { nowIso } from '@/lib/clock'

export interface QuickStart {
  id: string
  name: string
  hint: string
  /** build into a draft garden; says what happened (or why not) in plain words */
  build: (g: Garden) => { ok: boolean; say: string }
}

const tent = (name: string, hint: string, id: string, over: Partial<TentConfig>): QuickStart => ({
  id,
  name,
  hint,
  build: (g) => {
    const c = { ...tentDefaults(), ...over }
    const at = tentSpot(g, c)
    if (!at) return { ok: false, say: 'There is no room for that tent in this garden.' }
    const r = buildTent(g, c, at)
    return r.ok ? { ok: true, say: `${name} is up: ${c.plants} plants, ${c.lights} light${c.lights === 1 ? '' : 's'}, ${c.fans} fan${c.fans === 1 ? '' : 's'}, all wired.` } : { ok: false, say: r.reason ?? 'That does not fit.' }
  },
})

const hydro = (id: string, name: string, hint: string, method: string, over: Record<string, number> = {}): QuickStart => ({
  id,
  name,
  hint,
  build: (g) => {
    const cfg = { ...hydroDefaults(method), ...over }
    const at = hydroSpot(g, cfg)
    if (!at) return { ok: false, say: `There is no room for ${name.toLowerCase()} in this garden.` }
    const placed = hydroGardenItems(g, cfg, at)
    if (!placed.ok) return { ok: false, say: placed.reason ?? 'That does not fit here.' }
    g.items.push(...placed.items)
    g.pipes.push(...placed.pipes)
    return { ok: true, say: `${name} built: ${placed.items.length} parts and ${placed.pipes.length} pipe runs.` }
  },
})

export const QUICKSTARTS: QuickStart[] = [
  tent('4×4 grow tent', '1.2 m tent, 4 plants in DWC, a light, a fan and a climate sensor', 'tent-4x4', {}),
  tent('Big tent with trellis', '1.8 m tent, 6 plants, 2 lights, 2 fans, trellis net', 'tent-big', { size: 1.8, plants: 6, lights: 2, fans: 2, trellis: true, waterSensor: false }),
  hydro('dwc-4', '4-plant DWC', 'Four buckets with air stones', 'dwc', { sites: 4 }),
  hydro('nft', 'NFT lettuce channels', 'Channels with a pump and reservoir', 'nft'),
  hydro('tower', 'Hydroponic tower', 'Upright tower with a pump', 'vertical-tower'),
  hydro('drip', 'Drip irrigation garden', 'Pots on a drip line with a pump', 'drip'),
  {
    id: 'auto-bed',
    name: 'Automatic raised bed',
    hint: 'A raised bed of lettuce with tank, pump, soil sensor and brain',
    build: (g) => {
      const free = freeGroundNear(g, { w: 1.4, d: 0.8 }, 0, 0)
      if (!free) return { ok: false, say: 'There is no room for a bed.' }
      const bed: Item = { id: uid('t'), thing: 'raised-bed', x: free.x, z: free.z, rot: 0, look: 'pine' }
      g.items.push(bed)
      fillContainer(g, bed, 'lettuce-butterhead', nowIso())
      const r = runAction(g, { type: 'AUTOMATE_WATERING', target: bed.id })
      return { ok: r.ok, say: r.ok ? `Raised bed planted and set to water itself. ${r.say}` : r.say }
    },
  },
  {
    id: 'herb-balcony',
    name: 'Balcony herb garden',
    hint: 'Four pots: basil, mint, parsley and thyme',
    build: (g) => {
      const herbs = ['basil-sweet', 'mint', 'parsley', 'thyme']
      let n = 0
      let at = { x: 0, z: 0 }
      for (const h of herbs) {
        const free = freeGroundNear(g, { w: 0.4, d: 0.4 }, at.x, at.z)
        if (!free) break
        const pot: Item = { id: uid('t'), thing: 'pot-m', x: free.x, z: free.z, rot: 0, look: 'terracotta' }
        g.items.push(pot)
        fillContainer(g, pot, h, nowIso())
        at = free
        n++
      }
      return n ? { ok: true, say: `${n} herb pots planted.` } : { ok: false, say: 'There is no room for pots.' }
    },
  },
]

export const getQuickStart = (id: string) => QUICKSTARTS.find((q) => q.id === id)
