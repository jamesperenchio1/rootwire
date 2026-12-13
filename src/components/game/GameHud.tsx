'use client'
import { BasketIcon, CoinsIcon, PauseIcon, PlayIcon, StorefrontIcon, TrophyIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { levelOf, xpForLevel } from '@/game/balance'
import { GOALS } from '@/game/goals'
import { pickRipe, ripePlants, setGameSpeed } from '@/game/loop'
import { GAME_SPEEDS, incomePerDay } from '@/game/state'
import { type FeedLine, useGame } from '@/game/store'
import { usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'

const nf = (n: number) => Math.floor(n).toLocaleString()

/** a number that counts up to its new value, so income can be felt */
function useCount(target: number) {
  const [v, setV] = useState(target)
  useEffect(() => {
    if (Math.abs(target - v) < 1) return void setV(target)
    const t = setTimeout(() => setV((x) => x + (target - x) * 0.3), 40)
    return () => clearTimeout(t)
  }, [target, v])
  return v
}

const TONE: Record<FeedLine['tone'], string> = { good: 'bg-sprout', info: 'bg-white', bad: 'bg-bloom text-paper', gold: 'bg-sun' }

function Feed() {
  const feed = useGame((s) => s.feed)
  const [now, setNow] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const live = feed.filter((f) => now - f.at < 6000).slice(-3)
  if (!live.length) return null
  return (
    <div className="pointer-events-none flex flex-col items-center gap-1" aria-live="polite">
      {live.map((f) => (
        <div key={f.id} className={`rounded-full border-2 border-ink px-3 py-0.5 text-xs font-bold shadow-[var(--shadow-tile)] ${TONE[f.tone]}`}>
          {f.text}
        </div>
      ))}
    </div>
  )
}

function GoalPill() {
  const s = useGame((x) => x.s)
  const garden = useGarden((x) => x.garden)
  const setPanel = useGame((x) => x.setPanel)
  if (!s || !garden) return null
  const goal = GOALS[s.goal]
  if (!goal) {
    const k = s.contracts[0]
    return (
      <button type="button" onClick={() => setPanel('contracts')} className="pointer-events-auto flex max-w-[92vw] items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 py-1 text-xs font-semibold shadow-[var(--shadow-tile)]">
        <TrophyIcon size={14} weight="fill" className="text-copper" />
        {k ? `Contract: ${k.have}/${k.need} ${k.plantId.replace(/-/g, ' ')}` : 'Contracts are open'}
      </button>
    )
  }
  return (
    <div data-testid="goal-pill" className="pointer-events-auto flex max-w-[94vw] flex-col items-center rounded-2xl border-2 border-ink bg-paper px-3 py-1 text-center shadow-[var(--shadow-tile)]">
      <div className="flex items-center gap-1.5 text-xs font-bold">
        <TrophyIcon size={14} weight="fill" className="text-copper" />
        {goal.title}
        <span className="rounded-full bg-sun px-1.5 font-mono text-[10px]">+{goal.reward}</span>
        {goal.progress && <span className="font-mono text-[10px] opacity-70">{goal.progress(s, garden)}</span>}
      </div>
      <div className="hidden max-w-md text-[11px] opacity-70 md:block">{goal.hint}</div>
    </div>
  )
}

export function GameHud() {
  const s = useGame((x) => x.s)
  const setPanel = useGame((x) => x.setPanel)
  const garden = useGarden((x) => x.garden)
  const snap = usePlay((x) => x.snap)
  const running = useSim((x) => x.running)
  const coins = useCount(s?.coins ?? 0)
  const walking = false
  if (!s || !garden?.game || walking) return null

  const level = levelOf(s.xp)
  const lo = xpForLevel(level)
  const hi = xpForLevel(level + 1)
  const frac = Math.max(0, Math.min(1, (s.xp - lo) / Math.max(1, hi - lo)))
  const perDay = incomePerDay(s)
  const perSec = (perDay * s.speed) / 86400
  const ripe = snap ? ripePlants(garden, snap).length : 0
  const seg = (on: boolean) => `min-h-8 px-2 text-[11px] font-bold ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[4.4rem] z-20 flex flex-col items-center gap-1.5 px-2 md:top-[4.2rem]" data-testid="game-hud">
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-3xl border-2 border-ink bg-paper px-3 py-1.5 shadow-[var(--shadow-tile)]">
        <div className="flex items-center gap-1.5" title="Coins">
          <CoinsIcon size={22} weight="fill" className="text-copper" />
          <b data-testid="coins" className="font-display text-xl tabular-nums">
            {nf(coins)}
          </b>
        </div>
        <div className="flex min-w-24 flex-col" title={`${nf(s.xp)} XP`}>
          <span className="text-[11px] font-bold">Level {level}</span>
          <span className="h-2 w-24 overflow-hidden rounded-full border-2 border-ink bg-white">
            <span className="block h-full bg-leaf" style={{ width: `${frac * 100}%` }} />
          </span>
        </div>
        <div className="hidden flex-col leading-tight sm:flex" title="Coins made from crops over the last days">
          <span className="font-mono text-[11px] tabular-nums">+{nf(perDay)}/day</span>
          <span className="font-mono text-[10px] opacity-60 tabular-nums">~{perSec >= 10 ? nf(perSec) : perSec.toFixed(1)}/sec</span>
        </div>
        <div className="flex overflow-hidden rounded-full border-2 border-ink">
          <button type="button" aria-label={running ? 'Pause' : 'Play'} onClick={() => useSim.getState().toggle()} className={`flex items-center px-2 ${running ? 'bg-white' : 'bg-sun'}`}>
            {running ? <PauseIcon size={14} weight="fill" /> : <PlayIcon size={14} weight="fill" />}
          </button>
          {GAME_SPEEDS.map((sp) => (
            <button key={sp.id} type="button" onClick={() => setGameSpeed(sp.id)} className={seg(s.speed === sp.id)}>
              {sp.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="pick-all"
          disabled={!ripe}
          onClick={() => {
            const r = pickRipe(500)
            if (r.n) useGame.getState().say(`Picked ${r.n} for ${nf(r.coins)} coins`, 'gold')
          }}
          className="flex min-h-8 items-center gap-1 rounded-full border-2 border-ink bg-sun px-3 py-0.5 text-xs font-bold disabled:bg-white disabled:opacity-50"
        >
          <BasketIcon size={14} weight="bold" /> Pick all ripe{ripe ? ` (${ripe})` : ''}
        </button>
        <button type="button" data-testid="farm-open" onClick={() => setPanel('contracts')} className="flex min-h-8 items-center gap-1 rounded-full border-2 border-ink bg-ink px-3 py-0.5 text-xs font-bold text-paper">
          <StorefrontIcon size={14} weight="bold" /> Farm
        </button>
      </div>
      <GoalPill />
      <Feed />
    </div>
  )
}
