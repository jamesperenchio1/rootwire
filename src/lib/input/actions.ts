'use client'
/**
 * What the shortcuts, the right-click menu and the buttons actually do. One place, so a key and a menu item
 * can never disagree. Each action makes exactly one undo step.
 */
import { getObject } from '@/catalog/design'
import { getLandscapePlant, isLandscapePlant } from '@/catalog/design/landscape'
import { getBlueprint, setBlueprint } from '@/lib/blueprint'
import { getPlant } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { removeItem, snap } from '@/lib/layout'
import { itemsFor, snapToSpot } from '@/lib/mount'
import { deletePipe } from '@/lib/pipes'
import { preview } from '@/lib/placement'
import { startSim } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden, type Placing } from '@/lib/store'
import type { Garden } from '@/model/garden'
import { copyItems, duplicateItems, pasteClip, rootsOf } from './clipboard'
import { bus } from './bus'
import { deleteItems, moveItems, rotateItems } from './transform'
import { useUi } from './ui'

const st = () => useGarden.getState()
export const garden = () => st().garden as Garden | undefined

/** everything that is currently selected (existing ids only) */
export function selectedIds(): string[] {
  const g = garden()
  const ids = new Set(g?.items.map((i) => i.id))
  return st().selection.filter((id) => ids.has(id))
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function describeIds(ids: string[]): string {
  const g = garden()
  if (!g) return ''
  const roots = rootsOf(g, ids)
  if (roots.length === 1) {
    const it = roots[0]
    return it.label ?? (it.thing === 'plant' ? (getPlant(it.plantId ?? '')?.common ?? 'plant') : (getSmart(it.thing)?.name ?? getThing(it.thing)?.name ?? 'item')).toLowerCase()
  }
  return plural(roots.length, 'thing')
}

export function deleteSelection() {
  const s = st()
  if (s.selectedPipe) {
    const id = s.selectedPipe
    s.edit((d) => deletePipe(d, id))
    s.selectPipe(undefined)
    s.say('Pipe removed. Ctrl+Z brings it back.')
    return true
  }
  const ids = selectedIds()
  if (!ids.length) return false
  const what = describeIds(ids)
  s.edit((d) => void deleteItems(d, ids))
  s.selectMany([])
  s.say(`Removed ${what}. Undo brings ${ids.length > 1 ? 'them' : 'it'} back.`)
  return true
}

export function rotateSelection(delta: number) {
  const s = st()
  const ids = selectedIds()
  if (!ids.length) return false
  s.edit((d) => void rotateItems(d, ids, delta), { coalesce: `rot:${ids.join(',')}` })
  return true
}

export function nudgeSelection(dx: number, dz: number) {
  const s = st()
  const ids = selectedIds()
  if (!ids.length) return false
  let err: string | undefined
  s.edit(
    (d) => {
      err = moveItems(d, ids, dx, dz).error
    },
    { coalesce: `nudge:${ids.join(',')}` },
  )
  if (err) s.say(err, true)
  return true
}

export function copySelection(cut = false) {
  const g = garden()
  const ids = selectedIds()
  if (!g || !ids.length) return false
  const clip = copyItems(g, ids)
  if (!clip) return false
  useUi.getState().setClip(clip)
  const what = describeIds(ids)
  if (cut) {
    st().edit((d) => void deleteItems(d, ids))
    st().selectMany([])
    st().say(`Cut ${what}. Paste with Ctrl+V.`)
  } else st().say(`Copied ${what}. Paste with Ctrl+V.`)
  return true
}

export function pasteAt(x?: number, z?: number) {
  const s = st()
  const clip = useUi.getState().clip
  if (!clip) {
    s.say('Nothing copied yet. Select something and press Ctrl+C.', true)
    return false
  }
  const at = x === undefined || z === undefined ? { x: clip.origin.x + 0.5, z: clip.origin.z + 0.5 } : { x, z }
  let res: ReturnType<typeof pasteClip> | undefined
  s.edit((d) => {
    res = pasteClip(d, clip, at.x, at.z)
  })
  if (!res || !res.roots.length) {
    s.say(res?.error ?? 'Could not paste there.', true)
    return false
  }
  s.selectMany(res.roots)
  if (res.error) s.say(res.error, true)
  return true
}

export function duplicateSelection() {
  const s = st()
  const ids = selectedIds()
  if (!ids.length) return false
  let res: ReturnType<typeof duplicateItems> | undefined
  s.edit((d) => {
    res = duplicateItems(d, ids)
  })
  if (!res?.roots.length) {
    s.say(res?.error ?? 'Could not duplicate that.', true)
    return false
  }
  s.selectMany(res.roots)
  s.say(`Duplicated ${describeIds(ids)}.`)
  return true
}

export function selectAll() {
  const g = garden()
  if (!g) return
  const ids = g.items.filter((i) => !i.parent).map((i) => i.id)
  st().selectMany(ids)
  if (ids.length) st().say(`Selected ${plural(ids.length, 'thing')}.`)
}

/** put something from the sidebar or the search straight onto the garden at a point */
export function commitPlacing(placing: Placing & object, x: number, z: number, rot = 0): boolean {
  const s = st()
  const g = garden()
  if (!g) return false
  if (placing.kind === 'build') {
    const bp = getBlueprint()
    if (!bp) return false
    x = snap(x)
    z = snap(z)
    const why = bp.check(g, x, z)
    if (why) {
      s.say(why, true)
      return false
    }
    if (!bp.commit(x, z)) return false
    useGarden.setState({ placing: undefined, placeRot: 0 })
    setBlueprint(undefined)
    return true
  }
  if (placing.kind === 'smart') {
    const snapped = snapToSpot(g, placing.id, x, z, { rot })
    if (!snapped.ok) {
      s.say(snapped.reason, true)
      return false
    }
    const adds = itemsFor(placing.id, snapped.spot)
    s.edit((d) => void d.items.push(...adds))
    s.selectMany([adds[adds.length - 1]?.id as string])
    useGarden.setState({ placing: undefined })
    s.say(`${getSmart(placing.id)?.name}: ${snapped.spot.label.toLowerCase()}`)
    return true
  }
  const pv = preview(g, placing, x, z, undefined, rot)
  if (!pv.ok) {
    s.say(pv.say ?? 'Can’t go there', true)
    return false
  }
  const name = placing.kind === 'design' ? (getObject(placing.id)?.name ?? getLandscapePlant(placing.id)?.common) : undefined
  s.edit((d) => void d.items.push(...pv.adds), name ? { label: `Add ${name}` } : undefined)
  if (placing.kind === 'design') {
    // plants keep planting (a row of lavender is many taps); furniture is placed once and selected
    if (!isLandscapePlant(placing.id)) {
      useGarden.setState({ placing: undefined, placeRot: 0 })
      s.select(pv.adds[0]?.id)
    }
  } else if (placing.kind === 'thing') {
    useGarden.setState({ placing: undefined, placeRot: 0 })
    s.select(pv.adds[0]?.id)
  } else if (pv.say) s.say(`${getPlant(placing.id)?.common}: ${pv.say.toLowerCase()}`)
  return true
}

/** the speeds the keys 1-4 and [ ] step through */
export const SPEEDS = [1, 60, 3600, 86400] as const

export function togglePlay() {
  const sim = useSim.getState()
  if (sim.running) sim.pause()
  else if (sim.ready) sim.play()
  else startSim()
}

export function setSpeedIndex(i: number) {
  const speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i))] as number
  const sim = useSim.getState()
  if (sim.ready) sim.setSpeed(speed)
  else startSim(speed)
  st().say(`Speed: ${['real time', '1 minute per second', '1 hour per second', '1 day per second'][SPEEDS.indexOf(speed as never)]}`)
}

export function stepSpeed(dir: 1 | -1) {
  const cur = SPEEDS.indexOf(useSim.getState().speed as never)
  setSpeedIndex((cur < 0 ? 0 : cur) + dir)
}

/** frame the selection (or everything) */
export function frame(ids?: string[]) {
  bus.camera?.frame(ids?.length ? ids : undefined)
}

export function removeLooseItem(id: string) {
  st().edit((d) => removeItem(d, id))
}
