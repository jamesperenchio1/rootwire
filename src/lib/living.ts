'use client'
/**
 * Keeps the garden alive: it starts running by itself when you open it, and a crop that has stood ripe for a few days is
 * picked and sown again, so there is always something growing and nothing just sits finished. Both can be switched
 * off (`rootwire:autoplay` = off in localStorage; the cycle has a switch in the play bar's menu).
 */
import { create } from 'zustand'
import { getPlant } from '@/catalog'
import { plantSpot } from './layout'
import { startSim, usePlay } from './play'
import { pickPlant } from './schedule'
import { useSim } from './sim'
import { useGarden } from './store'
import { uid } from '@/model/garden'

export const AUTO_SPEED = 21600
const DAY = 86_400_000
/** how long a ripe crop stands before it is picked and the spot sown again, game days */
const STAND_DAYS = 3

export const useCycle = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({ on: true, set: (on) => set({ on }) }))

export const autoplayWanted = () => typeof localStorage === 'undefined' || localStorage.getItem('rootwire:autoplay') !== 'off'

const ripeSince = new Map<string, number>()
let busyUntil = 0

function cycle() {
  const snap = usePlay.getState().snap
  const g = useGarden.getState().garden
  if (!snap || !g || !useCycle.getState().on || !snap.running) return
  const now = Date.now()
  if (now < busyUntil) return
  const due: { id: string; grams: number }[] = []
  for (const it of g.items) {
    if (it.thing !== 'plant' || !it.parent || !it.plantId) continue
    const st = snap.items[it.id]
    if (!st || st.dead || st.stage !== 'harvest-ready') {
      ripeSince.delete(it.id)
      continue
    }
    if (getPlant(it.plantId)?.lifecycle === 'perennial') continue
    const since = ripeSince.get(it.id) ?? snap.time
    ripeSince.set(it.id, since)
    if (snap.time - since >= STAND_DAYS * DAY) due.push({ id: it.id, grams: st.yieldG ?? 0 })
  }
  if (!due.length) return
  busyUntil = now + 2500
  const at = new Date(snap.time).toISOString()
  useGarden.getState().edit(
    (d) => {
      for (const x of due.slice(0, 200)) {
        const it = d.items.find((i) => i.id === x.id)
        const box = it?.parent ? d.items.find((i) => i.id === it.parent) : undefined
        if (!it || !box || !it.plantId) continue
        const plantId = it.plantId
        const { x: px, z: pz } = it
        if (!pickPlant(d, x.id, x.grams, new Date(snap.time))) continue
        const spot = plantSpot(d, box, plantId, px, pz)
        if ('error' in spot) continue
        d.items.push({ id: uid('p'), thing: 'plant', plantId, plantedAt: at, parent: box.id, x: spot.x, z: spot.z, rot: Math.random() * Math.PI * 2 })
        ripeSince.delete(x.id)
      }
      d.harvested = (d.harvested ?? []).slice(-200)
    },
    { quiet: true },
  )
}

/** Call once. Returns the cleanup. */
export function startLiving(): () => void {
  let startedFor: string | undefined
  const wake = () => {
    const g = useGarden.getState().garden
    if (!g || startedFor === g.id) return
    startedFor = g.id
    ripeSince.clear()
    // a beat later: the screen mounts (and in development re-mounts) the play bar, whose cleanup stops any run
    const id = g.id
    setTimeout(() => {
      const now = useGarden.getState().garden
      if (now?.id === id && autoplayWanted() && now.items.length > 0 && !useSim.getState().ready && !usePlay.getState().snap) startSim(AUTO_SPEED)
    }, 700)
  }
  const un1 = useGarden.subscribe((st, prev) => {
    if (st.garden?.id !== prev.garden?.id) wake()
  })
  const un2 = usePlay.subscribe((st, prev) => {
    if (st.snap !== prev.snap) cycle()
  })
  wake()
  return () => {
    un1()
    un2()
  }
}
