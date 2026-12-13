'use client'
import { ArrowLeftIcon, DropIcon, FlaskIcon, PlayIcon, PowerIcon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import type { ItemState } from '@/engine/types'
import { getSmart, RESERVOIRS } from '@/catalog/smart'
import { useCloseUp } from '@/lib/closeup'
import { startSim, useLive, usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { labelFor, readingsFor } from '@/lib/walk'
import type { Item } from '@/model/garden'

/** where a healthy reading sits, for the colour of each gauge */
const BANDS = {
  ph: { min: 4, max: 9, lo: 5.5, hi: 6.5, label: 'pH', unit: '' },
  ec: { min: 0, max: 4, lo: 1.0, hi: 2.2, label: 'EC', unit: 'mS/cm' },
  doMgL: { min: 0, max: 12, lo: 6, hi: 12, label: 'Dissolved O₂', unit: 'mg/L' },
  tempC: { min: 5, max: 35, lo: 18, hi: 22, label: 'Water temp', unit: '°C' },
} as const

function Gauge({ k, value }: { k: keyof typeof BANDS; value?: number }) {
  const b = BANDS[k]
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - b.min) / (b.max - b.min)) * 100))}%`
  const ok = value !== undefined && value >= b.lo && value <= b.hi
  return (
    <div className="rounded-2xl bg-white/10 p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-semibold tracking-wide uppercase opacity-70">{b.label}</span>
        <span className={`font-mono text-2xl font-bold tabular-nums ${value === undefined ? 'opacity-40' : ok ? 'text-[#7CFFB2]' : 'text-[#FFB347]'}`}>
          {value === undefined ? '--' : value.toFixed(k === 'ph' || k === 'ec' ? 2 : 1)}
          <span className="ml-1 text-xs font-normal opacity-70">{b.unit}</span>
        </span>
      </div>
      <div className="relative mt-2 h-3 rounded-full bg-black/40">
        <div className="absolute inset-y-0 rounded-full bg-[#7CFFB2]/35" style={{ left: pct(b.lo), width: `calc(${pct(b.hi)} - ${pct(b.lo)})` }} />
        {value !== undefined && <div className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded bg-white shadow" style={{ left: pct(value) }} />}
      </div>
    </div>
  )
}

function TankArt({ level, ph, ec }: { level: number; ph?: number; ec?: number }) {
  // the water darkens toward amber as the feed gets strong, and tints with pH: a flat, readable cue, not a simulation of colour
  const strength = Math.min(1, (ec ?? 0) / 3)
  const water = `hsl(${Math.round(205 - 55 * strength)} 70% 58%)`
  const h = 260 * Math.max(0, Math.min(1, level))
  return (
    <svg viewBox="0 0 320 320" className="h-full max-h-[420px] w-full" role="img" aria-label={`Tank ${Math.round(level * 100)}% full`}>
      <rect x="40" y="30" width="240" height="270" rx="18" fill="#1b2a38" stroke="#cfe3ee" strokeWidth="6" />
      <clipPath id="tankclip">
        <rect x="46" y="36" width="228" height="258" rx="14" />
      </clipPath>
      <g clipPath="url(#tankclip)">
        <rect x="46" y={294 - h} width="228" height={h} fill={water} opacity="0.92" />
        <rect x="46" y={294 - h} width="228" height="6" fill="#fff" opacity="0.35" />
      </g>
      {[0.25, 0.5, 0.75].map((t) => (
        <g key={t}>
          <line x1="262" x2="280" y1={294 - 258 * t} y2={294 - 258 * t} stroke="#cfe3ee" strokeWidth="3" />
          <text x="296" y={298 - 258 * t} fill="#cfe3ee" fontSize="13" textAnchor="start" fontFamily="monospace">
            {Math.round(t * 100)}
          </text>
        </g>
      ))}
      <text x="160" y="170" textAnchor="middle" fill="#fff" fontSize="44" fontWeight="800" fontFamily="sans-serif" opacity="0.9">
        {Math.round(level * 100)}%
      </text>
      {ph !== undefined && <title>{`pH ${ph}`}</title>}
    </svg>
  )
}

const btn = 'flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-white/30 bg-white/10 px-4 py-2 text-left text-sm font-bold hover:bg-white/20 active:translate-y-px disabled:opacity-40'

function ReservoirPanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  const say = useGarden((s) => s.say)
  const act = (patch: Parameters<typeof poke>[1], msg: string) => {
    poke(it.id, patch)
    say(msg)
  }
  const cap = st?.volumeL !== undefined && st.level ? st.volumeL / st.level : undefined
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-auto p-6 md:grid-cols-[minmax(260px,1fr)_minmax(340px,1.2fr)]">
      <div className="flex items-center justify-center">
        <TankArt level={st?.level ?? 0} ph={st?.ph} ec={st?.ec} />
      </div>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Gauge k="ph" value={st?.ph} />
          <Gauge k="ec" value={st?.ec} />
          <Gauge k="doMgL" value={st?.doMgL} />
          <Gauge k="tempC" value={st?.tempC} />
        </div>
        {!live ? (
          <div className="rounded-2xl bg-white/10 p-4 text-sm">
            The system is not running, so there is no solution to work on yet.
            <button type="button" className={`${btn} mt-3 bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
              <PlayIcon size={18} weight="fill" /> Run the system
            </button>
          </div>
        ) : (
          <>
            <div className="text-xs font-semibold tracking-wide uppercase opacity-70">Mix the solution</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={btn} onClick={() => act({ ecDelta: 0.2 }, 'Added nutrients: EC +0.2')}>
                <FlaskIcon size={20} /> Nutrients A+B <span className="ml-auto font-mono opacity-70">+0.2 EC</span>
              </button>
              <button type="button" className={btn} onClick={() => act({ ecDelta: 0.5 }, 'Added nutrients: EC +0.5')}>
                <FlaskIcon size={20} /> Big dose <span className="ml-auto font-mono opacity-70">+0.5 EC</span>
              </button>
              <button type="button" className={btn} onClick={() => act({ phDelta: -0.2 }, 'pH down: −0.2')}>
                <DropIcon size={20} /> pH down <span className="ml-auto font-mono opacity-70">−0.2</span>
              </button>
              <button type="button" className={btn} onClick={() => act({ phDelta: 0.2 }, 'pH up: +0.2')}>
                <DropIcon size={20} /> pH up <span className="ml-auto font-mono opacity-70">+0.2</span>
              </button>
              <button type="button" className={btn} onClick={() => act({ topUpL: 5 }, 'Topped up with 5 L of plain water')}>
                <DropIcon size={20} weight="fill" /> Top up water <span className="ml-auto font-mono opacity-70">+5 L</span>
              </button>
              <button type="button" className={btn} onClick={() => act({ flush: true }, 'Flushed and refilled with fresh water')}>
                <DropIcon size={20} /> Flush and refill
              </button>
            </div>
            <p className="text-xs leading-relaxed opacity-60">
              Plants drink water faster than they use feed, so EC creeps up as the level falls and pH drifts upward. Top up with plain water to dilute, dose to bring EC back,
              and keep pH between 5.5 and 6.5.{cap ? ` This holds ${Math.round(cap)} L.` : ''}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function DevicePanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  const rows = readingsFor(it, st)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
      <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-5">
        <div className={`flex h-20 w-20 items-center justify-center rounded-full border-4 ${st?.on ? 'border-[#7CFFB2] text-[#7CFFB2]' : 'border-white/30 text-white/40'}`}>
          <PowerIcon size={40} weight="bold" />
        </div>
        <div>
          <div className="text-2xl font-extrabold">{st?.on ? 'Running' : 'Off'}</div>
          {st?.flowLpm !== undefined && <div className="font-mono text-sm opacity-80">{st.flowLpm.toFixed(1)} L/min</div>}
        </div>
      </div>
      {live ? (
        <div className="grid max-w-xl grid-cols-3 gap-2">
          <button type="button" className={btn} onClick={() => poke(it.id, { on: true })}>
            Force on
          </button>
          <button type="button" className={btn} onClick={() => poke(it.id, { on: false })}>
            Force off
          </button>
          <button type="button" className={btn} onClick={() => poke(it.id, { on: null })}>
            Automatic
          </button>
        </div>
      ) : (
        <button type="button" className={`${btn} max-w-xs bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
          <PlayIcon size={18} weight="fill" /> Run the system
        </button>
      )}
      <ReadingList rows={rows} />
    </div>
  )
}

function ReadingList({ rows }: { rows: { label: string; value: string }[] }) {
  if (!rows.length) return null
  return (
    <div className="grid max-w-xl grid-cols-2 gap-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between rounded-xl bg-white/10 px-3 py-2">
          <span className="text-xs opacity-70">{r.label}</span>
          <span className="font-mono font-bold">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

export function CloseUp() {
  const id = useCloseUp((s) => s.id)
  const close = useCloseUp((s) => s.close)
  const item = useGarden((s) => (id ? s.garden?.items.find((i) => i.id === id) : undefined))
  const st = usePlay((s) => (id ? s.snap?.items[id] : undefined))
  const live = useLive()
  useEffect(() => {
    if (!id) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [id, close])
  useEffect(() => {
    if (id && !item) close()
  }, [id, item, close])
  if (!id || !item) return null
  const kind = RESERVOIRS.includes(item.thing) ? 'reservoir' : st?.on !== undefined || getSmart(item.thing)?.role === 'actuator' ? 'device' : 'other'
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1b26] text-white" data-testid="closeup" role="dialog" aria-label={`${labelFor(item)} close-up`}>
      <div className="flex items-center gap-3 border-b border-white/15 px-5 py-3">
        <button type="button" data-testid="closeup-back" onClick={close} className="flex items-center gap-2 rounded-full border-2 border-white/40 px-4 py-1.5 text-sm font-bold hover:bg-white/10">
          <ArrowLeftIcon size={16} weight="bold" /> Back
        </button>
        <h2 className="font-display text-xl font-extrabold">{labelFor(item)}</h2>
        <span className="font-mono text-xs opacity-50">Esc to leave</span>
      </div>
      {kind === 'reservoir' ? (
        <ReservoirPanel it={item} st={st} live={live} />
      ) : kind === 'device' ? (
        <DevicePanel it={item} st={st} live={live} />
      ) : (
        <div className="p-6">
          <ReadingList rows={readingsFor(item, st)} />
          {!st && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm opacity-60">Run the system to see live numbers for this part.</p>
              <button type="button" className={`${btn} bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
                <PlayIcon size={18} weight="fill" /> Run the system
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
