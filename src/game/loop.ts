'use client'
/**
 * The game loop: watches the simulation's snapshots and the garden, and does what the farm does by itself: starts the
 * world on the game clock, lets the market forget, runs the crews, ticks goals off, catches up after time away.
 */
import { getPlant } from '@/catalog'
import { plantSpot } from '@/lib/layout'
import { nowIso } from '@/lib/clock'
import { startSim, stopSim, usePlay } from '@/lib/play'
import { pickPlant } from '@/lib/schedule'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { type Garden, uid } from '@/model/garden'
import { crewRate, cropOf } from './balance'
import { GOALS } from './goals'
import { advance, DAY_MS, plantName, sell, seedPrice, upLevel } from './state'
import { useGame } from './store'

/** most plants a crew picks in one tick: keeps a single edit small at the fastest speed */
const MAX_PER_TICK = 150
const MAX_OFFLINE_DAYS = 30

let crewCap = 0
let lastTime = 0
let startedFor: string | undefined
let caughtUp = false
/** plants a crew has just picked (perennials stay in the bed and look ripe until the world is rebuilt) */
const justPicked = new Map<string, number>()

function resetRun() {
  crewCap = 0
  lastTime = 0
  caughtUp = false
  justPicked.clear()
}

/** every ripe, sellable plant in the garden, by what the simulation says */
export function ripePlants(g: Garden, snap: NonNullable<ReturnType<typeof usePlay.getState>['snap']>) {
  const out: { id: string; plantId: string; grams: number; fraction: number }[] = []
  for (const it of g.items) {
    if (it.thing !== 'plant' || !it.plantId) continue
    const st = snap.items[it.id]
    if (!st || st.dead || st.stage !== 'harvest-ready') continue
    const eco = cropOf(it.plantId)
    const y = getPlant(it.plantId)?.yieldG ?? 0
    if (!eco?.sellable || y <= 0) continue
    const grams = st.yieldG ?? 0
    if (grams <= 0) continue
    out.push({ id: it.id, plantId: it.plantId, grams, fraction: grams / y })
  }
  return out
}

/** pick up to `max` ripe plants and sell them. Used by crews and by the Pick all ripe button. */
export function pickRipe(max: number): { n: number; coins: number } {
  const g = useGarden.getState().garden
  const snap = usePlay.getState().snap
  if (!g?.game || !snap) return { n: 0, coins: 0 }
  const now = Date.now()
  const ripe = ripePlants(g, snap)
    .filter((r) => (justPicked.get(r.id) ?? 0) < now - 15_000)
    .sort((a, b) => (cropOf(b.plantId)?.unit ?? 0) - (cropOf(a.plantId)?.unit ?? 0))
    .slice(0, Math.max(0, Math.min(max, MAX_PER_TICK)))
  if (!ripe.length) return { n: 0, coins: 0 }

  const taken: typeof ripe = []
  const spots: { parent?: string; x: number; z: number; plantId: string }[] = []
  useGarden.getState().edit(
    (d) => {
      for (const r of ripe) {
        const it = d.items.find((i) => i.id === r.id)
        const p = pickPlant(d, r.id, r.grams)
        if (!p) continue
        taken.push(r)
        if (it && !p.perennial && it.parent) spots.push({ parent: it.parent, x: it.x, z: it.z, plantId: r.plantId })
      }
      // the pick log is for people to read; the game keeps its own books
      d.harvested = (d.harvested ?? []).slice(-60)
    },
    { free: true, quiet: true },
  )
  for (const r of taken) justPicked.set(r.id, now)

  let coins = 0
  let level: number | undefined
  const done: string[] = []
  const game = useGame.getState()
  game.update((d) => {
    // one sale per kind keeps the books short; each plant still moves the market a step
    const kinds = new Map<string, { n: number; fr: number }>()
    for (const r of taken) {
      const k = kinds.get(r.plantId) ?? { n: 0, fr: 0 }
      k.n++
      k.fr += r.fraction
      kinds.set(r.plantId, k)
    }
    for (const [plantId, k] of kinds) {
      const s0 = sell(d, plantId, k.fr / k.n, k.n)
      coins += s0.coins
      if (s0.levelUp) level = s0.levelUp
      if (s0.finished) done.push(plantName(s0.finished.plantId))
    }
  })
  if (spots.length) useGame.setState((x) => ({ spots: [...x.spots, ...spots].slice(-400) }))
  for (const name of done) game.say(`Contract done: ${name}`, 'gold')
  if (level) game.say(`Level ${level}! New seeds and parts are in the shop.`, 'good')
  return { n: taken.length, coins }
}

/** the replanting crew sows the spots that were picked, paying for seed */
function replant() {
  const game = useGame.getState()
  const s = game.s
  const g = useGarden.getState().garden
  if (!s || !g || !upLevel(s, 'replant') || !game.spots.length) return
  const sown: { parent?: string; x: number; z: number; plantId: string }[] = []
  let spent = 0
  let budget = s.coins
  const keep: typeof game.spots = []
  const at = nowIso()
  useGarden.getState().edit(
    (d) => {
      let n = 0
      for (const sp of game.spots) {
        const box = sp.parent ? d.items.find((i) => i.id === sp.parent) : undefined
        const price = seedPrice(s, sp.plantId)
        if (!box || n >= MAX_PER_TICK) {
          if (box) keep.push(sp)
          continue
        }
        if (budget < price) {
          keep.push(sp)
          continue
        }
        const spot = plantSpot(d, box, sp.plantId, sp.x, sp.z)
        if ('error' in spot) continue
        d.items.push({ id: uid('p'), thing: 'plant', plantId: sp.plantId, plantedAt: at, parent: box.id, x: spot.x, z: spot.z, rot: Math.random() * Math.PI * 2 })
        budget -= price
        spent += price
        sown.push(sp)
        n++
      }
    },
    { free: true, quiet: true },
  )
  if (sown.length || keep.length !== game.spots.length) {
    useGame.setState({ spots: keep })
    if (spent) game.update((d) => void (d.coins -= spent))
  }
}

function checkGoals(g: Garden) {
  const game = useGame.getState()
  for (let guard = 0; guard < 4; guard++) {
    const s = useGame.getState().s
    const goal = s && GOALS[s.goal]
    if (!s || !goal || !goal.done(s, g)) return
    game.update((d) => {
      d.coins += goal.reward
      d.goal++
    })
    game.say(`Goal done: ${goal.title}. +${goal.reward} coins`, 'good')
  }
}

function onSnap() {
  const snap = usePlay.getState().snap
  const g = useGarden.getState().garden
  const game = useGame.getState()
  const s = game.s
  if (!snap || !g?.game || !s || s.gardenId !== g.id) return

  if (!caughtUp) {
    caughtUp = true
    // time away: the garden carries on for a while, at a gentler rate than when you watch
    const away = (Date.now() - s.savedAt) / 3_600_000
    const days = Math.min(MAX_OFFLINE_DAYS, Math.floor(away * 2))
    if (days >= 1 && snap.time >= s.clock - 1000) {
      useSim.getState().setTime(snap.time + days * DAY_MS)
      game.say(`While you were away ${days} days went by on the farm.`, 'info')
      lastTime = 0
      return
    }
  }

  const dt = lastTime ? Math.max(0, (snap.time - lastTime) / DAY_MS) : 0
  lastTime = snap.time
  if (snap.time > s.clock) game.update((d) => advance(d, snap.time))

  const crew = crewRate(upLevel(s, 'crew'))
  if (crew > 0 && dt > 0) {
    crewCap = Math.min(crewCap + crew * dt, crew * 2 + 1)
    if (crewCap >= 1) {
      const r = pickRipe(Math.floor(crewCap))
      crewCap -= r.n
      if (!r.n) crewCap = Math.min(crewCap, crew * 0.5)
    }
  }
  replant()
  const g2 = useGarden.getState().garden
  if (g2) checkGoals(g2)
}

/** Call once. Returns the cleanup. */
export function startGameLoop(): () => void {
  const un1 = usePlay.subscribe((st, prev) => {
    if (st.snap !== prev.snap) onSnap()
  })
  const wake = () => {
    const g = useGarden.getState().garden
    void useGame.getState().sync(g)
    if (!g?.game) {
      if (startedFor) {
        startedFor = undefined
        resetRun()
      }
      return
    }
    const s = useGame.getState().s
    if (!s || s.gardenId !== g.id || startedFor === g.id) return
    if (startedFor || useSim.getState().ready || usePlay.getState().snap) stopSim()
    startedFor = g.id
    resetRun()
    startSim(s.speed, s.clock)
  }
  const un2 = useGarden.subscribe((st, prev) => {
    if (st.garden?.id !== prev.garden?.id || !!st.garden?.game !== !!prev.garden?.game) wake()
  })
  const un3 = useGame.subscribe((st, prev) => {
    if (!prev.s && st.s) wake()
  })
  wake()
  return () => {
    un1()
    un2()
    un3()
  }
}

export function setGameSpeed(speed: number) {
  useGame.getState().update((d) => void (d.speed = speed))
  useSim.getState().setSpeed(speed)
}
